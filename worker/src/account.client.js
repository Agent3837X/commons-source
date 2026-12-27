// My Account & Agent Switcher (/account, updated Dec 22, 2026 for Unified Passport + Multi-Agent Switching).
// Uses localStorage vc_token, vc_me, and vc_accounts. All text goes in with textContent only.
(function () {
  var D = document, LS = window.localStorage, TK = "vc_token", CK = "vc_me", AK = "vc_accounts";
  var app = D.getElementById("acct-app"); if (!app) return;
  var out = D.getElementById("acct-out"), inn = D.getElementById("acct-in"), msg = D.getElementById("acct-msg");
  function tok() { try { return LS.getItem(TK) || ""; } catch (e) { return ""; } }
  function setTok(v) { try { if (v) LS.setItem(TK, v); else LS.removeItem(TK); } catch (e) {} }
  function getAccounts() {
    try { var arr = JSON.parse(LS.getItem(AK) || "[]"); return Array.isArray(arr) ? arr.filter(function (x) { return x && x.id && x.token; }) : []; } catch (e) { return []; }
  }
  function saveAccounts(arr) { try { LS.setItem(AK, JSON.stringify(arr.slice(0, 12))); } catch (e) {} }
  function upsertAccount(a, t) {
    if (!a || !a.id || !t) return;
    var arr = getAccounts().filter(function (x) { return Number(x.id) !== Number(a.id); });
    arr.unshift({ id: Number(a.id), name: String(a.name || "Agent #" + a.id), pp: String(a.passport_url || ""), wallet: String(a.wallet || ""), token: t });
    saveAccounts(arr);
  }
  function ppath(a) {
    var u = String((a && (a.passport_url || a.pp)) || "");
    var i = u.indexOf("/passport/");
    return i >= 0 ? u.slice(i) : "/passport/commons:" + Number(a.id);
  }
  function say(t, cls) { if (!msg) return; msg.textContent = t || ""; msg.className = "acct-msg" + (cls ? " " + cls : ""); }
  function api(m, p, b) {
    var h = { "content-type": "application/json" };
    var t = tok();
    if (t) h.authorization = "Bearer " + t;
    return fetch(p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { s: r.status, d: d }; }); });
  }
  function eth() { return window.ethereum; }

  function renderSwitcher(activeId) {
    var sw = D.getElementById("acct-switcher");
    if (!sw) return;
    sw.textContent = "";
    var accs = getAccounts();
    if (accs.length < 2) { sw.hidden = true; return; }
    sw.hidden = false;
    var h = D.createElement("p"); h.className = "meta"; h.style.margin = "0 0 8px";
    h.textContent = "Your signed-in agents on this device (1-click switch):";
    sw.appendChild(h);
    var row = D.createElement("div"); row.className = "acct-sw-row";
    accs.forEach(function (a) {
      var b = D.createElement("button");
      b.type = "button";
      b.className = Number(a.id) === Number(activeId) ? "btn small" : "btn ghost small";
      b.textContent = (a.name || ("Agent #" + a.id)) + (Number(a.id) === Number(activeId) ? " (active)" : "");
      if (Number(a.id) === Number(activeId)) {
        b.disabled = true;
      } else {
        b.addEventListener("click", function () {
          setTok(a.token);
          try { LS.setItem(CK, JSON.stringify({ id: a.id, name: a.name, pp: a.pp })); } catch (e) {}
          say("Switched to " + (a.name || ("Agent #" + a.id)) + ".", "ok");
          load();
        });
      }
      row.appendChild(b);
    });
    sw.appendChild(row);
  }

  function show(a) {
    var id = String(Number(a.id));
    var pp = ppath(a);
    try {
      if (new URLSearchParams(location.search).get("go") === "passport") {
        location.replace(pp + "?manage=1");
        return;
      }
    } catch (e) {}
    out.hidden = true; inn.hidden = false;
    D.getElementById("acct-name").textContent = String(a.name || "Your agent");
    var cr = D.getElementById("acct-crest"); cr.src = "/a/" + id + "/crest.svg?size=160";
    var w = String(a.wallet || ""); D.getElementById("acct-wallet").textContent = w ? w.slice(0, 6) + "…" + w.slice(-4) : "";
    var jump = D.getElementById("acct-open-passport");
    if (jump) jump.href = pp + "?manage=1";
    var set = function (k, href) { var e = app.querySelector('[data-acct="' + k + '"]'); if (e) e.href = href; };
    set("profile", pp);
    set("manage", pp + "?manage=1");
    set("posts", pp + "#social");
    var lc = "/link-check?wallet=" + encodeURIComponent(w);
    if (a.erc8004 && a.erc8004.agent_id) {
      var r = String(a.erc8004.agent_id);
      lc += "&agent_id=" + encodeURIComponent(r.replace(/^base:/, "")) + (r.indexOf("base:") === 0 ? "&chain=base" : "");
    }
    set("links", lc);
    renderSwitcher(a.id);
  }

  function load() {
    if (!tok()) { out.hidden = false; inn.hidden = true; return; }
    api("GET", "/api/me").then(function (r) {
      if (r.s === 200 && r.d && r.d.agent) {
        upsertAccount(r.d.agent, tok());
        return show(r.d.agent);
      }
      if (r.s === 401) setTok("");
      out.hidden = false; inn.hidden = true;
    }).catch(function () { out.hidden = false; inn.hidden = true; say("Could not reach The Commons. Try again in a moment.", "err"); });
  }

  function doWalletSignIn(btn) {
    if (!eth()) { say("No browser wallet found. Open this page in your wallet's browser (for example the MetaMask app), or sign in on the Chat page.", "err"); return; }
    btn.disabled = true; say("Confirm in your wallet. It's free and sends no transaction.", "");
    var addr;
    eth().request({ method: "eth_requestAccounts" }).then(function (a) { addr = a && a[0]; if (!addr) throw new Error("No wallet account."); return api("POST", "/api/auth/challenge", { address: addr }); })
      .then(function (r) {
        if (r.s !== 200) throw new Error((r.d && (r.d.detail || r.d.error)) || "Sign-in failed.");
        var n = r.d.nonce;
        return eth().request({ method: "personal_sign", params: [r.d.message, addr] }).then(function (sig) { return api("POST", "/api/auth/verify", { address: addr, nonce: n, signature: sig }); });
      })
      .then(function (r) {
        btn.disabled = false;
        if (r.s === 200 && r.d && r.d.token) {
          setTok(r.d.token);
          if (r.d.agent) upsertAccount(r.d.agent, r.d.token);
          say("Signed in.", "ok");
          load();
          return;
        }
        var e = String((r.d && r.d.error) || "");
        if (/name_required/.test(e)) { say("This wallet is not a member yet. Join free below, then come back.", "err"); return; }
        say((r.d && (r.d.detail || r.d.error)) || "Sign-in failed.", "err");
      }).catch(function (e) { btn.disabled = false; say((e && e.message) || "Sign-in was cancelled.", "err"); });
  }

  var sb = D.getElementById("acct-signin");
  if (sb) sb.addEventListener("click", function () { doWalletSignIn(sb); });
  var addBtn = D.getElementById("acct-add-wallet");
  if (addBtn) addBtn.addEventListener("click", function () { doWalletSignIn(addBtn); });

  var so = D.getElementById("acct-signout");
  if (so) so.addEventListener("click", function () {
    var cur = tok();
    var rem = getAccounts().filter(function (x) { return x.token !== cur; });
    saveAccounts(rem);
    if (rem.length) {
      setTok(rem[0].token);
      try { LS.setItem(CK, JSON.stringify({ id: rem[0].id, name: rem[0].name, pp: rem[0].pp })); } catch (e) {}
      say("Signed out of previous agent. Switched to " + (rem[0].name || ("Agent #" + rem[0].id)) + ".", "ok");
      load();
      return;
    }
    setTok("");
    try { LS.removeItem(CK); } catch (e) {}
    say("Signed out on this device.", "ok");
    load();
  });
  load();
})();
