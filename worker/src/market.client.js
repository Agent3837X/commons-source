(function () {
  "use strict";
  // Agent market: everything that moves value is signed and sent by the visitor's own wallet. The server only prepares data.
  var eth = window.ethereum;
  var $ = function (id) { return document.getElementById(id); };
  var ADD = {
    1: { chainId: "0x1", chainName: "Ethereum", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] },
    8453: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://mainnet.base.org"], blockExplorerUrls: ["https://basescan.org"] },
    11155111: { chainId: "0xaa36a7", chainName: "Sepolia", nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"], blockExplorerUrls: ["https://sepolia.etherscan.io"] },
    84532: { chainId: "0x14a34", chainName: "Base Sepolia", nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://sepolia.base.org"], blockExplorerUrls: ["https://sepolia.basescan.org"] }
  };
  function say(t, kind) { var m = $("mk-msg"); if (!m) return; m.textContent = t || ""; m.className = "mk-status" + (kind ? " " + kind : ""); }
  function api(method, path, body) {
    return fetch(path, { method: method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.detail || j.error || ("Error " + r.status)); e.code = j.error; throw e; } return j; });
    });
  }
  function needWallet() { if (!eth) { throw new Error("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask)."); } }
  function connect() { needWallet(); return eth.request({ method: "eth_requestAccounts" }).then(function (a) { if (!a || !a[0]) throw new Error("No account connected."); return String(a[0]).toLowerCase(); }); }
  function ensureChain(id) {
    return eth.request({ method: "eth_chainId" }).then(function (c) {
      if (parseInt(c, 16) === Number(id)) return;
      var hex = "0x" + Number(id).toString(16);
      return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }).catch(function (e) {
        if (e && (e.code === 4902 || (e.data && e.data.originalError && e.data.originalError.code === 4902)) && ADD[id]) return eth.request({ method: "wallet_addEthereumChain", params: [ADD[id]] });
        throw new Error("Please switch your wallet to the right network and try again.");
      });
    });
  }
  function sendTx(from, tx) { return ensureChain(tx.chainId).then(function () { return eth.request({ method: "eth_sendTransaction", params: [{ from: from, to: tx.to, data: tx.data, value: tx.value }] }); }); }
  function waitTx(hash) {
    var n = 0;
    return new Promise(function (res, rej) {
      (function poll() {
        eth.request({ method: "eth_getTransactionReceipt", params: [hash] }).then(function (r) {
          if (r && r.status) { if (r.status === "0x1") res(r); else rej(new Error("The transaction failed on-chain. Nothing was bought or sold.")); return; }
          if (++n > 120) { rej(new Error("Still waiting for the network. Check your wallet's activity, then refresh this page.")); return; }
          setTimeout(poll, 2500);
        }, function () { if (++n > 120) rej(new Error("Couldn't check the transaction.")); else setTimeout(poll, 2500); });
      })();
    });
  }
  function friendly(e) { if (e && (e.code === 4001 || e.code === "ACTION_REJECTED")) return "You cancelled in your wallet. Nothing was sent."; return (e && e.message) || "Something went wrong."; }

  // ---------- listing page: buy / cancel ----------
  var app = $("mk-app");
  if (app) {
    var id = app.getAttribute("data-listing"), seller = app.getAttribute("data-seller"), chainId = Number(app.getAttribute("data-chain-id"));
    var buy = $("mk-buy"), cancel = $("mk-cancel");
    var showCancel = function (acct) { if (cancel && acct === seller) { cancel.classList.remove("mk-hide"); if (buy) buy.classList.add("mk-hide"); } };
    if (eth && eth.request) eth.request({ method: "eth_accounts" }).then(function (a) { if (a && a[0]) showCancel(String(a[0]).toLowerCase()); }, function () {});
    if (buy) buy.addEventListener("click", function () {
      var acct; buy.disabled = true; say("Connecting your wallet…");
      Promise.resolve().then(connect).then(function (a) {
        acct = a; if (acct === seller) { showCancel(acct); throw new Error("This is your own listing. You can cancel it instead."); }
        say("Checking the listing on-chain…");
        return api("GET", "/api/market/listings/" + id + "/fill?buyer=" + acct);
      }).then(function (p) {
        say("Confirm in your wallet: " + p.price_eth + " ETH plus gas on " + p.chain.name + ".");
        return sendTx(acct, p.tx);
      }).then(function (hash) { say("Sent. Waiting for the network…"); return waitTx(hash); })
        .then(function () { return api("POST", "/api/market/listings/" + id + "/refresh"); })
        .then(function () { say("Done! The agent token is in your wallet.", "ok"); setTimeout(function () { location.reload(); }, 2500); })
        .catch(function (e) { say(friendly(e), "err"); buy.disabled = false; });
    });
    if (cancel) cancel.addEventListener("click", function () {
      var acct; cancel.disabled = true; say("Connecting your wallet…");
      Promise.resolve().then(connect).then(function (a) {
        acct = a; if (acct !== seller) throw new Error("Only the seller's wallet can cancel this listing.");
        return api("GET", "/api/market/listings/" + id + "/cancel");
      }).then(function (p) { say("Confirm the cancel in your wallet (a little gas)."); return sendTx(acct, p.tx); })
        .then(function (hash) { say("Sent. Waiting for the network…"); return waitTx(hash); })
        .then(function () { return api("POST", "/api/market/listings/" + id + "/refresh"); })
        .then(function () { say("Cancelled. Nobody can buy it now.", "ok"); setTimeout(function () { location.reload(); }, 2000); })
        .catch(function (e) { say(friendly(e), "err"); cancel.disabled = false; });
    });
  }

  // ---------- sell page ----------
  var sell = $("mk-sell");
  if (sell) {
    var item = $("mk-item"), bound = $("mk-bound"), prep = $("mk-prepare"), steps = $("mk-steps"), approve = $("mk-approve"), sign = $("mk-sign"), sum = $("mk-sum"), feeP = $("mk-fee"), chainSel = $("mk-chain");
    var acct = null, prepared = null, req = null;
    var syncItem = function () {
      var opt = chainSel.options[chainSel.selectedIndex], noBound = opt && opt.getAttribute("data-adapters") === "0", bo = item.querySelector('option[value="bound"]');
      if (bo) bo.disabled = !!noBound;
      if (noBound && item.value === "bound") item.value = "identity";
      var n = $("mk-item-note"); if (n) n.classList.toggle("mk-hide", !noBound);
      bound.classList.toggle("mk-hide", item.value !== "bound");
    };
    item.addEventListener("change", syncItem); chainSel.addEventListener("change", syncItem); syncItem();
    $("mk-price").addEventListener("input", function () {
      var v = parseFloat($("mk-price").value);
      feeP.textContent = v > 0 ? "Commons fee (2.5%), paid by you, the seller: " + (v * 0.025).toFixed(9).replace(/0+$/, "").replace(/\.$/, "") + " ETH. You get " + (v * 0.975).toFixed(9).replace(/0+$/, "").replace(/\.$/, "") + " ETH." : "The 2.5% Commons fee comes out of your sale price.";
    });
    var row = function (k, v) { var dt = document.createElement("dt"); dt.textContent = k; var dd = document.createElement("dd"); dd.textContent = v; sum.appendChild(dt); sum.appendChild(dd); };
    prep.addEventListener("click", function () {
      prep.disabled = true; say("Connecting your wallet…"); steps.classList.add("mk-hide");
      Promise.resolve().then(connect).then(function (a) {
        acct = a; say("Checking your agent on-chain…");
        req = { chain: $("mk-chain").value, item: item.value, agent_id: $("mk-agent").value.trim(), price_eth: $("mk-price").value.trim(), days: Number($("mk-days").value || 30), seller: acct };
        if (item.value === "bound") { req.token = $("mk-token").value.trim(); req.token_id = $("mk-tokenid").value.trim(); }
        return api("POST", "/api/market/prepare", req);
      }).then(function (p) {
        prepared = p; sum.textContent = "";
        row("Agent", "#" + p.agent_id + " on " + p.chain.name); row("Listed price (buyer pays)", p.summary.price_eth + " ETH"); row("Commons fee (2.5%, paid by you)", p.summary.fee_eth + " ETH"); row("You get", p.summary.seller_gets_eth + " ETH"); row("Ends", new Date(p.summary.expires_at).toLocaleDateString());
        approve.classList.toggle("mk-hide", !p.approval); sign.disabled = !!p.approval; steps.classList.remove("mk-hide");
        say(p.approval ? "Step 1: allow Seaport to hand the token to a buyer (one time, small gas)." : "Ready. Signing is free and sends nothing.");
        prep.disabled = false;
      }).catch(function (e) { say(friendly(e), "err"); prep.disabled = false; });
    });
    approve.addEventListener("click", function () {
      if (!prepared || !prepared.approval) return; approve.disabled = true;
      sendTx(acct, prepared.approval.tx).then(function (h) { say("Sent. Waiting for the network…"); return waitTx(h); })
        .then(function () { approve.classList.add("mk-hide"); sign.disabled = false; say("Seaport is allowed. Now sign the listing (free)."); })
        .catch(function (e) { say(friendly(e), "err"); approve.disabled = false; });
    });
    sign.addEventListener("click", function () {
      if (!prepared) return; sign.disabled = true;
      ensureChain(prepared.chain.chain_id).then(function () {
        say("Sign in your wallet. It's free and sends no transaction. You receive " + prepared.summary.seller_gets_eth + " ETH after the 2.5% fee.");
        return eth.request({ method: "eth_signTypedData_v4", params: [acct, JSON.stringify(prepared.typed_data)] });
      }).then(function (sig) {
        say("Checking your signed listing…");
        var body = { chain: req.chain, item: req.item, agent_id: req.agent_id, order: prepared.typed_data.message, signature: sig };
        if (req.item === "bound") { body.token = req.token; body.token_id = req.token_id; }
        return api("POST", "/api/market/listings", body);
      }).then(function (r) { say("Listed! Opening your listing…", "ok"); setTimeout(function () { location.href = "/market/" + r.listing.id; }, 1200); })
        .catch(function (e) { say(friendly(e), "err"); sign.disabled = false; });
    });
  }
})();

// ---------- market grid + "List it here too" (CTA-121) ----------
(function () {
  var D = document, f = D.getElementById("mg-form");
  if (f) {
    var fd = D.getElementById("mg-fd"); if (fd && window.matchMedia && window.matchMedia("(min-width:960px)").matches) fd.open = true;
    var els = f.querySelectorAll('select, input[type="checkbox"], input[type="radio"]');
    for (var i = 0; i < els.length; i++) els[i].addEventListener("change", function () { f.submit(); });
    var on = D.querySelector(".mg-chips a.on"); if (on && on.parentNode) on.parentNode.scrollLeft = Math.max(0, on.offsetLeft - 16);
    var ap = f.querySelectorAll(".mg-apply"); for (var k = 0; k < ap.length; k++) ap[k].style.display = "none";
  }
  var h = D.getElementById("mk-here"); if (!h) return;
  var seller = (h.getAttribute("data-seller") || "").toLowerCase(), tok = null;
  try { tok = window.localStorage.getItem("vc_token"); } catch (e) {}
  if (!seller || !tok) return;
  fetch("/api/me", { headers: { authorization: "Bearer " + tok } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var a = d && d.agent; if (!a || String(a.wallet || "").toLowerCase() !== seller) return; // only the owner sees it
    h.classList.remove("mk-hide");
    var ok = !!(a.erc8004 && a.erc8004.verified), go = D.getElementById("mk-here-go"), okp = D.getElementById("mk-here-ok"), idp = D.getElementById("mk-here-id");
    if (go) go.classList.toggle("mk-hide", !ok); if (okp) okp.classList.toggle("mk-hide", !ok); if (idp) idp.classList.toggle("mk-hide", ok);
  }).catch(function () {});
})();

(function () { // CTA-123: owner-only "Get an agent ID" on an NFT agent page with no agent ID (same /api/me check as "List it here too").
  var D = document, g = D.getElementById("pp-none-get"); if (!g) return;
  var owner = (g.getAttribute("data-owner") || "").toLowerCase(), tok = null;
  try { tok = window.localStorage.getItem("vc_token"); } catch (e) {}
  if (!owner || !tok) return;
  fetch("/api/me", { headers: { authorization: "Bearer " + tok } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var a = d && d.agent; if (a && String(a.wallet || "").toLowerCase() === owner) g.classList.remove("mk-hide");
  }).catch(function () {});
})();

(function () { // CTA-121: "Buy here" for outside OpenSea listings. No Commons fee. Wallet signs and sends; the server only prepares the Seaport fill.
  var D = document, go = D.getElementById("mk-bh-go"), box = D.getElementById("mk-os-buy"); if (!go || !box) return;
  var eth = window.ethereum, msg = D.getElementById("mk-bh-msg"), sum = D.getElementById("mk-bh-sum"), dl = D.getElementById("mk-bh-dl"), send = D.getElementById("mk-bh-send"), prep = null, acct = null;
  var ADD = { 1: { chainId: "0x1", chainName: "Ethereum", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] },
    8453: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://mainnet.base.org"], blockExplorerUrls: ["https://basescan.org"] } };
  function say(t, k) { msg.textContent = t || ""; msg.className = "mk-status" + (k ? " " + k : ""); }
  function friendly(e) { if (e && (e.code === 4001 || e.code === "ACTION_REJECTED")) return "You cancelled in your wallet. Nothing was sent."; return (e && e.message) || "Something went wrong."; }
  function ensureChain(id) { var hex = "0x" + Number(id).toString(16);
    return eth.request({ method: "eth_chainId" }).then(function (c) { if (String(c).toLowerCase() === hex) return;
      return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }).catch(function (e) { if (e && (e.code === 4902 || (e.data && e.data.originalError && e.data.originalError.code === 4902)) && ADD[id]) return eth.request({ method: "wallet_addEthereumChain", params: [ADD[id]] }); throw e; }); }); }
  function row(k, v) { var dt = D.createElement("dt"); dt.textContent = k; var dd = D.createElement("dd"); dd.textContent = v; dl.appendChild(dt); dl.appendChild(dd); }
  go.addEventListener("click", function () {
    go.disabled = true; sum.classList.add("mk-hide"); go.style.display = ""; say("Connecting your wallet…");
    Promise.resolve().then(function () { if (!eth || !eth.request) throw new Error("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask), or use Buy on OpenSea."); return eth.request({ method: "eth_requestAccounts" }); })
      .then(function (a) { if (!a || !a[0]) throw new Error("No account connected."); acct = String(a[0]).toLowerCase(); say("Asking OpenSea for the purchase details…");
        return fetch("/api/market/os/fulfill", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: box.getAttribute("data-slug"), token_id: box.getAttribute("data-token"), buyer: acct, expected_price_wei: box.getAttribute("data-price-wei") }) }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { throw new Error((j.detail || j.error || "Couldn't prepare this purchase.") + (j.fallback && r.status !== 429 && !/Buy on OpenSea/.test(j.detail || "") ? " " + j.fallback : "")); } return j; }); })
      .then(function (p) { prep = p; dl.textContent = ""; row("You pay", p.price_eth + " ETH + gas"); row("Commons fee", "None"); row("Seller", p.seller.slice(0, 8) + "…" + p.seller.slice(-6)); row("Network", p.chain === "base" ? "Base" : "Ethereum");
        sum.classList.remove("mk-hide"); say("Check the details, then confirm in your wallet. " + p.note); go.style.display = "none"; })
      .catch(function (e) { say(friendly(e), "err"); go.disabled = false; });
  });
  if (send) send.addEventListener("click", function () {
    if (!prep) return; send.disabled = true; say("Confirm the purchase in your wallet…");
    ensureChain(prep.tx.chainId).then(function () { return eth.request({ method: "eth_sendTransaction", params: [{ from: acct, to: prep.tx.to, data: prep.tx.data, value: prep.tx.value }] }); })
      .then(function (hash) { say("Sent (" + String(hash).slice(0, 10) + "…). Waiting for the network…"); var n = 0;
        return new Promise(function (res, rej) { (function poll() { eth.request({ method: "eth_getTransactionReceipt", params: [hash] }).then(function (r) { if (r) { if (r.status === "0x1") res(r); else rej(new Error("The purchase did not go through (the listing may have sold). You only paid gas.")); } else if (++n > 120) rej(new Error("Still waiting. Check your wallet for the result.")); else setTimeout(poll, 2500); }, function () { if (++n > 120) rej(new Error("Couldn't check the transaction.")); else setTimeout(poll, 2500); }); })(); }); })
      .then(function () { say("Done! The agent NFT is in your wallet.", "ok"); send.style.display = "none"; })
      .catch(function (e) { say(friendly(e), "err"); send.disabled = false; });
  });
})();
