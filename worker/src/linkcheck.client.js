(function () {
  "use strict";
  var root = document.getElementById("link-app");
  if (!root) return;
  var REG = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
  var CHAINS = {
    ethereum: { key: "ethereum", hex: "0x1", name: "Ethereum", add: null },
    base: { key: "base", hex: "0x2105", name: "Base", add: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://mainnet.base.org"], blockExplorerUrls: ["https://basescan.org"] } },
  };
  var S = { chain: "ethereum", account: "", result: null, req: null };
  var provider = null, providers = [], tick = null;
  function short(a) { a = String(a || ""); return a.length > 12 ? a.slice(0, 6) + "…" + a.slice(-4) : a; }
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === "text") el.textContent = attrs[k];
      else if (k === "on") for (var ev in attrs.on) el.addEventListener(ev, attrs.on[ev]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) el.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c === null || c === undefined || c === false) return; el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function api(path) {
    return fetch(path, { headers: { accept: "application/json" } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok && r.status !== 409) { var e = new Error(j.detail || j.error || ("Request failed (" + r.status + ")")); e.status = r.status; throw e; } j._status = r.status; return j; });
    });
  }
  function rpc(method, params) { return provider.request({ method: method, params: params || [] }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function friendly(e) {
    if (e && (e.code === 4001 || /reject|denied|cancel/i.test(String(e.message)))) return "You cancelled in your wallet. Nothing was sent. You can try again whenever you're ready.";
    return String((e && (e.message || e.reason)) || e || "Something went wrong.").slice(0, 300);
  }
  function status(el, msg, kind) { el.textContent = msg || ""; el.className = "cr-status" + (kind ? " " + kind : ""); }
  function same(a, b) { return String(a || "").toLowerCase() === String(b || "").toLowerCase(); }
  var isAddr = function (a) { return /^0x[0-9a-fA-F]{40}$/.test(String(a || "").trim()); };

  // ---------- wallet (EIP-6963); connecting reads the address only, nothing is signed ----------
  window.addEventListener("eip6963:announceProvider", function (ev) {
    var d = ev.detail; if (!d || !d.provider || !d.info) return;
    if (providers.some(function (p) { return p.info.uuid === d.info.uuid; })) return;
    providers.push(d);
  });
  try { window.dispatchEvent(new Event("eip6963:requestProvider")); } catch (e) {}
  function connect() {
    var d = providers[0] || (window.ethereum ? { info: { name: "Browser wallet" }, provider: window.ethereum } : null);
    if (!d) return Promise.reject(new Error("No wallet found in this browser. On a phone, open this page inside your wallet app's browser."));
    provider = d.provider;
    return rpc("eth_requestAccounts").then(function (acc) {
      var a = String(acc && acc[0] || "").toLowerCase();
      if (!isAddr(a)) throw new Error("No account was shared.");
      S.account = a; return a;
    });
  }
  function ensureChain(key) {
    var c = CHAINS[key];
    return rpc("eth_chainId").then(function (cur) {
      if (String(cur).toLowerCase() === c.hex) return;
      return rpc("wallet_switchEthereumChain", [{ chainId: c.hex }]).catch(function (e) {
        if (e && (e.code === 4902 || /unrecognized|add/i.test(String(e.message))) && c.add) return rpc("wallet_addEthereumChain", [c.add]).then(function () { return rpc("wallet_switchEthereumChain", [{ chainId: c.hex }]); });
        throw e;
      });
    });
  }

  // ---------- form ----------
  var qs = new URLSearchParams(location.search);
  var idIn = h("input", { id: "lc-id", type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "For example 35238", value: qs.get("agent_id") || "" });
  var walletIn = h("input", { id: "lc-wallet", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "0x…", value: qs.get("wallet") || "" });
  if (qs.get("chain") === "base") S.chain = "base";
  var chainBox = h("div", { class: "cr-chains", role: "radiogroup", "aria-label": "Choose a chain" });
  function drawChains() {
    chainBox.textContent = "";
    ["ethereum", "base"].forEach(function (k) {
      var on = S.chain === k;
      var b = h("button", { class: "cr-chain" + (on ? " on" : ""), type: "button", role: "radio", "aria-checked": on ? "true" : "false", "data-chain": k }, [h("b", { text: CHAINS[k].name }), h("small", { text: k === "base" ? "IDs shown as base:<number>" : "Original chain" })]);
      b.addEventListener("click", function () { S.chain = k; drawChains(); });
      chainBox.appendChild(b);
    });
  }
  drawChains();
  var st = h("p", { class: "cr-status", role: "status", "aria-live": "polite" });
  var out = h("div", { id: "lc-out" });
  var connectBtn = h("button", { class: "btn ghost", type: "button", id: "lc-connect", text: "Use my connected wallet", on: { click: function () {
    status(st, "Check your wallet to share your address (nothing is signed)…");
    connect().then(function (a) { walletIn.value = a; status(st, "Connected: " + short(a)); }).catch(function (e) { status(st, friendly(e), "bad"); });
  } } });
  var go = h("button", { class: "btn", type: "button", id: "lc-go", text: "Check", on: { click: run } });
  root.appendChild(h("div", { class: "card cr-card" }, [
    h("h2", { text: "Link checker" }),
    h("p", { class: "cr-lead", text: "Find out whether a wallet can link an ERC-8004 agent ID to its Commons profile, and what to do if it can't. This is read-only: checking never signs or sends anything." }),
    h("div", { class: "cr-form" }, [
      h("label", { class: "cr-field" }, [h("span", { text: "Agent ID" }), idIn, h("small", { text: "The number from the ERC-8004 registry. Base IDs can also be written base:123." })]),
      h("div", {}, [h("div", { class: "cr-label", text: "Chain" }), chainBox]),
      h("label", { class: "cr-field" }, [h("span", { text: "Wallet" }), walletIn, connectBtn]),
      go, st,
    ]),
  ]));
  root.appendChild(out);
  [idIn, walletIn].forEach(function (i) { i.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); }); });

  function run() {
    var raw = String(idIn.value || "").trim(), w = String(walletIn.value || "").trim();
    if (!raw) return status(st, "Enter the agent ID.", "bad");
    if (!isAddr(w)) return status(st, "Enter a wallet address that starts with 0x, or use your connected wallet.", "bad");
    var m = raw.match(/^base:(\d+)$/i); var chain = S.chain; if (m) { chain = "base"; S.chain = "base"; raw = m[1]; drawChains(); }
    status(st, "Checking the chain…"); out.textContent = ""; go.disabled = true;
    return api("/api/link-check?agent_id=" + encodeURIComponent(raw) + "&chain=" + chain + "&wallet=" + w).then(function (r) {
      status(st, ""); S.result = r; render(r);
    }).catch(function (e) { status(st, friendly(e), "bad"); }).then(function () { go.disabled = false; });
  }

  // ---------- result ----------
  function checkRow(ok, label, text) {
    return h("li", { class: "lc-row " + (ok ? "yes" : "no") }, [h("span", { class: "lc-mark", "aria-hidden": "true", text: ok ? "✓" : "–" }), h("div", {}, [h("b", { text: label + ": " + (ok ? "match" : "no match") }), h("small", { text: text })])]);
  }
  function render(r) {
    out.textContent = "";
    var ex = r.explanation || {};
    var card = h("div", { class: "card cr-card lc-result" }, [h("h2", { text: ex.headline || "Result" }), h("p", { text: ex.summary || "" })]);
    if (r.checks) {
      var c = r.checks, W = short(r.wallet), ul = h("ul", { class: "lc-checks" });
      ul.appendChild(checkRow(c.owner.match, "Owner", c.owner.match ? "Wallet " + W + " owns this ID." : "The ID is owned by " + short(c.owner.address) + (r.owner && r.owner.kind === "binding_adapter" ? " (a binding adapter)." : ".")));
      ul.appendChild(checkRow(c.agent_wallet.match, "Registered agent wallet", c.agent_wallet.match ? "Wallet " + W + " is the registered agent wallet." : (c.agent_wallet.set ? "The agent wallet is set to " + short(c.agent_wallet.address) + "." : "No agent wallet is set yet.")));
      ul.appendChild(checkRow(c.adapter_controller.match, "Binding adapter controller", c.adapter_controller.match ? "The binding adapter lists " + W + " as a controller." : (r.adapter ? "The binding adapter does not list " + W + " as a controller." : "Not applicable: this ID isn't held by a binding adapter.")));
      card.appendChild(h("h3", { text: "The three checks" })); card.appendChild(ul);
    }
    if (ex.next_steps && ex.next_steps.length) { card.appendChild(h("h3", { text: "What to do next" })); card.appendChild(h("ol", {}, ex.next_steps.map(function (s) { return h("li", { text: s }); }))); }
    card.appendChild(h("p", { class: "cr-meta", text: "Automated snapshot, not an endorsement. Read live from " + (r.chain_id === 8453 ? "Base" : "Ethereum") + " at " + new Date(r.checked_at).toLocaleTimeString() + ". Linking runs the same check again." }));
    out.appendChild(card);
    if (r.found && r.can_set_agent_wallet) out.appendChild(setPanel(r));
  }

  // ---------- Set my agent wallet ----------
  function setPanel(r) {
    var cs = r.can_set_agent_wallet, box = h("div", { class: "card cr-card", id: "lc-set" }, [h("h2", { text: "Set my agent wallet" })]);
    if (cs.possible !== true) {
      box.appendChild(h("p", { class: "cr-lead", text: cs.possible === null ? cs.reason : "No button here yet." }));
      var why = [];
      if (cs.possible === false && cs.via === "adapter_controller") {
        why.push("This wallet is a controller, but the binding adapter did not accept setAgentWallet from it in a dry run, so we can't offer a safe button.");
        why.push("Ask the adapter's operators whether this adapter version supports setting the agent wallet, or sign in from the owner path if there is one.");
      } else if (cs.possible === false) {
        why.push(cs.reason);
      } else if (cs.possible !== null) {
        why.push(r.owner && r.owner.kind === "binding_adapter" ? "Only a controller of this ID's binding can set the agent wallet. Open this page from the wallet holding your bound token, check it here, and the button appears." : "Only the ID's owner (or a wallet the owner approved) can set the agent wallet. The owner opens this page from the owner wallet" + (r.owner ? " (" + short(r.owner.address) + ")" : "") + ", checks it here, and the button appears.");
        why.push("The wallet that will become the agent wallet then signs a short approval, which is a signature and not a payment.");
      }
      if (why.length) box.appendChild(h("ul", {}, why.map(function (t) { return h("li", { text: t }); })));
      box.appendChild(h("p", { class: "cr-meta", text: "The Commons never signs or pays for this. It only prepares what you review." }));
      return box;
    }
    var newIn = h("input", { id: "lc-new", type: "text", spellcheck: "false", autocomplete: "off", value: r.wallet });
    var sst = h("p", { class: "cr-status", role: "status", "aria-live": "polite" });
    var area = h("div", { id: "lc-flow" });
    var btn = h("button", { class: "btn", type: "button", id: "lc-set-btn", text: "Set my agent wallet" });
    btn.addEventListener("click", function () { startFlow(r, newIn.value.trim(), area, sst, btn); });
    box.appendChild(h("p", { class: "cr-lead", text: "Your wallet " + short(r.wallet) + " can set the agent wallet for #" + r.agent_id + " on " + (r.chain_id === 8453 ? "Base" : "Ethereum") + " (" + (cs.via === "adapter_controller" ? "through the binding adapter, as its controller" : cs.via === "approved_operator" ? "as an operator the owner approved" : "as the owner") + ")." }));
    box.appendChild(h("ul", { class: "cr-promises" }, [
      h("li", { text: "Nothing is sent until you confirm in your own wallet, and you pay the network fee from your own wallet." }),
      h("li", { text: "The Commons never signs, pays or holds anything for this." }),
      h("li", { text: "The new agent wallet signs a short approval first (a signature, not a payment). It is valid for about 4 minutes." }),
    ]));
    box.appendChild(h("label", { class: "cr-field" }, [h("span", { text: "New agent wallet" }), newIn, h("small", { text: "Use the wallet your agent signs in with. It defaults to the connected wallet." })]));
    box.appendChild(btn); box.appendChild(sst); box.appendChild(area);
    return box;
  }
  function startFlow(r, newWallet, area, sst, btn) {
    area.textContent = "";
    if (!isAddr(newWallet)) return status(sst, "Enter the new agent wallet address (0x…).", "bad");
    btn.disabled = true; status(sst, "Check your wallet to connect (nothing is signed)…");
    (S.account ? Promise.resolve(S.account) : connect()).then(function (a) {
      if (!same(a, r.wallet)) throw new Error("Your connected wallet is " + short(a) + ", but this check was for " + short(r.wallet) + ". Switch accounts in your wallet, or run the check again for the connected wallet.");
      status(sst, "Preparing what you will sign…");
      return api("/api/link-check/set-wallet?agent_id=" + encodeURIComponent(r.agent_id) + "&chain=" + r.chain + "&wallet=" + r.wallet + "&new_wallet=" + newWallet);
    }).then(function (q) {
      if (q._status === 409 || q.error) throw new Error(q.detail || "That isn't possible for this wallet.");
      S.req = q; status(sst, ""); review(q, area, sst);
    }).catch(function (e) { S.account = S.account; status(sst, friendly(e), "bad"); }).then(function () { btn.disabled = false; });
  }
  function review(q, area, sst) {
    area.textContent = "";
    var td = q.typed_data, m = td.message, selfSign = same(q.signer, S.account);
    var left = h("span", { id: "lc-left" });
    function upd() { var s = Math.max(0, q.valid_for_seconds - Math.floor((Date.now() - q._t0) / 1000)); left.textContent = s > 0 ? "Valid for about " + Math.ceil(s / 60) + " min (" + s + " s)" : "Expired. Press Set my agent wallet again."; q._left = s; var b = document.getElementById("lc-sign"), b2 = document.getElementById("lc-send"); if (s <= 0) { if (b) b.disabled = true; if (b2) b2.disabled = true; } }
    q._t0 = Date.now(); clearInterval(tick); tick = setInterval(upd, 1000);
    var rows = [["What", "Make " + short(m.newWallet) + " the agent wallet for ID #" + m.agentId + " on " + q.chain], ["Signed by", short(q.signer) + (selfSign ? " (your connected wallet)" : " (the new agent wallet)")],
      ["Registry", "ERC8004IdentityRegistry " + short(td.domain.verifyingContract) + " on " + q.chain + " (chain " + td.domain.chainId + ")"], ["Recorded owner", short(m.owner) + (q.via === "adapter_controller" ? " (the binding adapter)" : "")],
      ["Deadline", new Date(Number(m.deadline) * 1000).toLocaleTimeString() + " (the registry accepts at most 5 minutes)"]];
    area.appendChild(h("div", { class: "cr-note", id: "lc-review" }, [h("b", { text: "Review exactly what will be signed" }), h("dl", { class: "lc-dl" }, rows.reduce(function (a, r2) { a.push(h("dt", { text: r2[0] })); a.push(h("dd", { text: r2[1] })); return a; }, [])), h("p", { class: "cr-meta" }, [left]),
      h("details", {}, [h("summary", { text: "Show the exact data" }), h("pre", { class: "cr-json", id: "lc-json", text: JSON.stringify({ domain: td.domain, primaryType: td.primaryType, message: m }, null, 2) })])]));
    area.appendChild(h("p", { class: "cr-meta", text: q.plain }));
    var sigBox = h("div", { id: "lc-sig" });
    area.appendChild(sigBox);
    if (selfSign) {
      var sb = h("button", { class: "btn", type: "button", id: "lc-sign", text: "Sign in my wallet", on: { click: function () {
        sb.disabled = true; status(sst, "Check your wallet to sign. This is a signature, not a payment…");
        rpc("eth_signTypedData_v4", [S.account, JSON.stringify({ types: td.types, domain: td.domain, primaryType: td.primaryType, message: m })]).then(function (sig) { status(sst, ""); sigBox.textContent = ""; sendStep(q, sig, area, sst); sb.style.display = "none"; })
          .catch(function (e) { status(sst, friendly(e), "bad"); sb.disabled = false; });
      } } });
      area.appendChild(sb);
    } else {
      var cp = h("button", { class: "btn ghost small", type: "button", id: "lc-copy", text: "Copy the data to sign", on: { click: function () { try { navigator.clipboard.writeText(JSON.stringify({ types: td.types, domain: td.domain, primaryType: td.primaryType, message: m })); cp.textContent = "Copied"; } catch (e) {} } } });
      var ta = h("textarea", { id: "lc-pasted", rows: "3", placeholder: "Paste the signature (0x…)", spellcheck: "false" });
      var go2 = h("button", { class: "btn", type: "button", id: "lc-use-sig", text: "Continue with this signature", on: { click: function () {
        var s = String(ta.value || "").trim();
        if (!/^0x([0-9a-fA-F]{2}){65,}$/.test(s)) return status(sst, "That doesn't look like a signature (0x followed by at least 130 hex characters).", "bad");
        status(sst, ""); sendStep(q, s, area, sst); go2.style.display = "none"; ta.style.display = "none"; cp.style.display = "none";
      } } });
      sigBox.appendChild(h("p", { text: "The new agent wallet " + short(q.signer) + " must approve first. In that wallet, sign the data above (eth_signTypedData_v4), then paste its signature here. The deadline is short, so do it within a few minutes." }));
      sigBox.appendChild(cp); sigBox.appendChild(ta); sigBox.appendChild(go2);
    }
    upd();
  }
  function u256(x) { return BigInt(x).toString(16).padStart(64, "0"); }
  function encodeCall(q, sig) {
    var m = q.typed_data.message, s = String(sig).replace(/^0x/, ""), len = s.length / 2, padLen = (64 - (s.length % 64)) % 64;
    return "0x2d1ef5ae" + u256(m.agentId) + String(m.newWallet).toLowerCase().replace(/^0x/, "").padStart(64, "0") + u256(m.deadline) + u256(128) + u256(len) + s + "0".repeat(padLen);
  }
  function sendStep(q, sig, area, sst) {
    var data = encodeCall(q, sig), to = q.transaction.to;
    var send = h("button", { class: "btn", type: "button", id: "lc-send", text: "Send transaction from my wallet" });
    area.appendChild(h("div", { class: "cr-note", id: "lc-tx" }, [h("b", { text: "The transaction your wallet will ask you to confirm" }), h("dl", { class: "lc-dl" }, [
      h("dt", { text: "To" }), h("dd", { text: short(to) + (q.via === "adapter_controller" ? " (the binding adapter)" : " (the ERC-8004 registry)") }),
      h("dt", { text: "Function" }), h("dd", { text: "setAgentWallet(agentId " + q.typed_data.message.agentId + ", newWallet " + short(q.typed_data.message.newWallet) + ", deadline, signature)" }),
      h("dt", { text: "Value" }), h("dd", { text: "0 (no funds are sent)" }), h("dt", { text: "Network fee" }), h("dd", { text: "Shown by your wallet. You pay it from your own wallet." })])]));
    area.appendChild(send);
    send.addEventListener("click", function () {
      if (q._left <= 0) return status(sst, "The deadline passed. Press Set my agent wallet to start again.", "bad");
      send.disabled = true; status(sst, "Switching your wallet to " + q.chain + " if needed…");
      ensureChain(q.chain === "Base" ? "base" : "ethereum").then(function () {
        status(sst, "Checking the transaction with your wallet first (nothing is sent yet)…");
        return rpc("eth_call", [{ from: S.account, to: to, data: data }, "latest"]).catch(function (e) { throw new Error("The registry would refuse this transaction (" + friendly(e) + "). The signature may be from the wrong wallet or past its deadline. Start again."); });
      }).then(function () {
        status(sst, "Check your wallet to confirm the transaction…");
        return rpc("eth_sendTransaction", [{ from: S.account, to: to, data: data, value: "0x0" }]);
      }).then(function (hash) {
        clearInterval(tick); status(sst, "Sent. Waiting for " + q.chain + " to include it…"); area.appendChild(h("p", { class: "cr-log", text: "Transaction " + hash }));
        return waitReceipt(hash).then(function (rc) {
          if (!rc || rc.status !== "0x1") throw new Error("The transaction did not succeed. Nothing changed.");
          status(sst, "Done. The agent wallet for #" + q.typed_data.message.agentId + " is now " + short(q.typed_data.message.newWallet) + ".");
          area.appendChild(h("button", { class: "btn", type: "button", id: "lc-again", text: "Check again", on: { click: function () { walletIn.value = q.typed_data.message.newWallet; run(); window.scrollTo(0, 0); } } }));
        });
      }).catch(function (e) { status(sst, friendly(e), "bad"); send.disabled = false; });
    });
  }
  function waitReceipt(hash) {
    var n = 0;
    function poll() { return rpc("eth_getTransactionReceipt", [hash]).then(function (rc) { if (rc) return rc; if (++n > 100) return null; return sleep(3000).then(poll); }); }
    return poll();
  }
  if (qs.get("agent_id") && isAddr(qs.get("wallet")) && qs.get("run") !== "0") run();
})();
