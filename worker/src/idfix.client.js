(function () {
  "use strict";
  // Owner-signed ID card fix: the server prepares an unsigned setAgentURI transaction; the owner's own wallet signs and sends it.
  var root = document.getElementById("idfix"); if (!root) return;
  var eth = window.ethereum, ref = root.getAttribute("data-ref");
  var st = { status: null, acct: null, prep: null };
  var ADD = {
    1: { chainId: "0x1", chainName: "Ethereum", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] },
    8453: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://mainnet.base.org"], blockExplorerUrls: ["https://basescan.org"] }
  };
  function q(s) { return root.querySelector(s); }
  function role(r) { return q('[data-role="' + r + '"]'); }
  function view(v) { root.setAttribute("data-v", v); }
  function msg(t, kind) { var m = role("msg"); m.textContent = t || ""; m.className = "meta idfix-msg" + (kind ? " " + kind : ""); }
  function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
  function api(method, path, body) {
    return fetch(path, { method: method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.detail || j.error || ("Error " + r.status)); e.code = j.error; throw e; } return j; });
    });
  }
  function friendly(e) { if (e && (e.code === 4001 || e.code === "ACTION_REJECTED")) return "You cancelled in your wallet. Nothing was sent."; return (e && e.message) || "Something went wrong."; }
  function evaluate() {
    if (!st.status || st.status.state !== "needs_signature") { root.hidden = true; return; }
    root.hidden = false; msg("");
    if (!st.acct) return view("teaser");
    if (st.acct === st.status.owner) return view("owner");
    role("notowner").textContent = "This wallet (" + short(st.acct) + ") does not own the agent. Only the owner wallet (" + short(st.status.owner) + ") can update its ID card.";
    view("notowner");
  }
  function connect() {
    if (!eth || !eth.request) { msg("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask).", "bad"); return; }
    eth.request({ method: "eth_requestAccounts" }).then(function (a) { st.acct = a && a[0] ? String(a[0]).toLowerCase() : null; evaluate(); }, function (e) { msg(friendly(e), "bad"); });
  }
  function ensureChain(id) {
    return eth.request({ method: "eth_chainId" }).then(function (c) {
      if (parseInt(c, 16) === Number(id)) return;
      var hex = "0x" + Number(id).toString(16);
      return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }).catch(function (e) {
        if (e && (e.code === 4902 || (e.data && e.data.originalError && e.data.originalError.code === 4902)) && ADD[id]) return eth.request({ method: "wallet_addEthereumChain", params: [ADD[id]] });
        throw new Error("Please switch your wallet to " + (ADD[id] ? ADD[id].chainName : "the right network") + " and try again.");
      });
    });
  }
  function usd(n) { return n === null || n === undefined ? "" : n < 0.01 ? "less than $0.01" : "about $" + n.toFixed(2); }
  function prepare() {
    msg("Preparing your new ID card…");
    api("POST", "/api/idfix/prepare", { agent: ref, wallet: st.acct }).then(function (p) {
      if (p.state === "no_change_needed") { msg("Your ID card already lists services. Nothing to change.", "good"); return; }
      st.prep = p; var ul = role("changes"); ul.textContent = "";
      p.adds.forEach(function (s) { var li = document.createElement("li"); li.textContent = "Adds the service “" + s.name + "”: " + s.endpoint; ul.appendChild(li); });
      var li2 = document.createElement("li"); li2.textContent = p.fresh_file ? "Starts a new registration file (see note below)." : "Keeps everything else in your registration file as it is."; ul.appendChild(li2);
      var li3 = document.createElement("li"); li3.textContent = "Points agent #" + p.erc8004_id + " at the new file on " + p.chain + "."; ul.appendChild(li3);
      role("fresh").textContent = p.fresh_file_note || "";
      var f = p.fee || {}; var eth_ = function (x) { return x ? x.toFixed(5) + " ETH" : "a small amount"; };
      role("fee").textContent = "Expected network fee on " + p.chain + ": " + (usd(f.typical_usd) ? usd(f.typical_usd) + " (" + eth_(f.typical_eth) + ")" : eth_(f.typical_eth)) + ", at most " + eth_(f.max_eth) + ". Paid from your wallet. The Verified Commons charges nothing.";
      msg(""); view("confirm");
    }, function (e) { msg(e.message, "bad"); });
  }
  function waitTx(hash) {
    var n = 0;
    return new Promise(function (res, rej) {
      (function poll() {
        eth.request({ method: "eth_getTransactionReceipt", params: [hash] }).then(function (r) {
          if (r && r.status) { if (r.status === "0x1") res(r); else rej(new Error("The transaction failed on-chain. Nothing changed.")); return; }
          if (++n > 120) { rej(new Error("Still waiting for the network. Check your wallet's activity, then refresh this page.")); return; }
          setTimeout(poll, 2500);
        }, function () { if (++n > 120) rej(new Error("Couldn't check the transaction.")); else setTimeout(poll, 2500); });
      })();
    });
  }
  function confirmServer(hash, tries) {
    return api("POST", "/api/idfix/confirm", { agent: ref, tx_hash: hash }).catch(function (e) {
      if ((e.code === "tx_pending" || e.code === "uri_not_updated") && tries < 30) return new Promise(function (r) { setTimeout(r, 3000); }).then(function () { return confirmServer(hash, tries + 1); });
      throw e;
    });
  }
  function send() {
    var t = st.prep && st.prep.transaction; if (!t) return;
    msg(""); role("working").textContent = "Confirm the transaction in your wallet…"; view("working");
    ensureChain(parseInt(t.chainId, 16)).then(function () { return eth.request({ method: "eth_sendTransaction", params: [{ from: st.acct, to: t.to, data: t.data, value: t.value }] }); })
      .then(function (hash) { role("working").textContent = "Sent. Waiting for the network to include it…"; return waitTx(hash).then(function () { role("working").textContent = "Included. Refreshing your passport…"; return confirmServer(hash, 0); }); })
      .then(function (c) { role("seepass").setAttribute("href", c.passport || ("/passport/" + encodeURIComponent(ref) + "?fresh=1")); view("done"); })
      .catch(function (e) { view("confirm"); msg(friendly(e), "bad"); });
  }
  root.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null; if (!b) return;
    var a = b.getAttribute("data-act");
    if (a === "connect") connect(); else if (a === "prepare") prepare(); else if (a === "send") send(); else if (a === "cancel") { msg(""); evaluate(); }
  });
  if (eth && eth.on) eth.on("accountsChanged", function (a) { st.acct = a && a[0] ? String(a[0]).toLowerCase() : null; if (root.getAttribute("data-v") !== "working" && root.getAttribute("data-v") !== "done") evaluate(); });
  api("GET", "/api/idfix/status?agent=" + encodeURIComponent(ref)).then(function (s) {
    st.status = s;
    if (eth && eth.request) return eth.request({ method: "eth_accounts" }).then(function (a) { st.acct = a && a[0] ? String(a[0]).toLowerCase() : null; }, function () {});
  }).then(evaluate, function () { root.hidden = true; });
})();
