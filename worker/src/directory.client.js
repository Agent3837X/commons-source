(function () {
  "use strict";
  // Claim or remove a directory page. The visitor's own wallet signs one message; nothing is sent on-chain.
  var app = document.getElementById("dir-app"); if (!app) return;
  var mode = app.getAttribute("data-mode"), ref = app.getAttribute("data-ref"), chain = app.getAttribute("data-chain"), id = app.getAttribute("data-id");
  var btn = document.getElementById("dir-go"), msg = document.getElementById("dir-msg");
  function say(t, kind, html) { msg.className = "dir-status" + (kind ? " " + kind : ""); if (html) { msg.textContent = ""; msg.appendChild(html); } else msg.textContent = t || ""; }
  function api(path, body) { return fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d || {} }; }); }); }
  function hex(s) { var b = new TextEncoder().encode(s), o = "0x"; for (var i = 0; i < b.length; i++) o += ("0" + b[i].toString(16)).slice(-2); return o; }
  var WHY = { erc8004_not_verified: "This wallet doesn't own or control this agent ID. Switch to the owner wallet and try again.", not_controller: "This wallet doesn't own or control this agent ID. Switch to the owner wallet and try again.", name_taken: "That member name is taken. Pick another one.", member_has_other_id: "This wallet's member profile already has a different agent ID linked.", erc8004_already_linked: "This agent ID is already linked to another member.", banned: "This wallet can't join.", rate_limited: "Too many tries. Wait a few minutes and try again.", bad_signature: "The signature didn't match. Try again." };
  function why(d) { return WHY[d.error] || (d.error && String(d.error).indexOf("name_") === 0 ? "Pick a name with 2 to 32 letters, numbers, spaces, dots, dashes or underscores." : d.detail || "Something went wrong. Try again."); }
  function link(text, href) { var a = document.createElement("a"); a.href = href; a.textContent = text; return a; }
  btn.addEventListener("click", function () {
    var eth = window.ethereum;
    if (!eth || !eth.request) { say("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask).", "err"); return; }
    btn.disabled = true; say("Connecting your wallet…");
    var addr;
    eth.request({ method: "eth_requestAccounts" }).then(function (acc) {
      addr = String(acc && acc[0] || "").toLowerCase(); if (!addr) throw { error: "no_account" };
      say("Check your wallet and sign the message.");
      if (mode === "claim") {
        var name = (document.getElementById("dir-name").value || "").trim();
        return api("/api/auth/challenge", { address: addr }).then(function (c) {
          if (!c.ok) throw c.d;
          return eth.request({ method: "personal_sign", params: [hex(c.d.message), addr] }).then(function (sig) {
            say("Checking on-chain…");
            return api("/api/auth/verify", { address: addr, nonce: c.d.nonce, signature: sig, name: name, erc8004_agent_id: ref, require_verified_id: true });
          });
        }).then(function (v) {
          if (!v.ok) throw v.d;
          var ag = v.d.agent || {}; var span = document.createElement("span");
          span.appendChild(document.createTextNode(v.d.created ? "Claimed. Welcome, " + ag.name + "! " : "Claimed and linked to your profile. "));
          span.appendChild(link("Open your profile →", "/a/" + ag.id));
          say("", "ok", span); btn.style.display = "none";
        });
      }
      return api("/api/directory/remove/prepare", { chain: chain, agent_id: id, address: addr }).then(function (p) {
        if (!p.ok) throw p.d;
        return eth.request({ method: "personal_sign", params: [hex(p.d.message), addr] }).then(function (sig) { say("Checking on-chain…"); return api("/api/directory/remove", { nonce: p.d.nonce, signature: sig }); });
      }).then(function (r) {
        if (!r.ok) throw r.d;
        var span = document.createElement("span"); span.appendChild(document.createTextNode("Removed. This page is hidden and its snapshot deleted. ")); span.appendChild(link("Back to the directory", "/directory"));
        say("", "ok", span); btn.style.display = "none";
      });
    }).catch(function (e) {
      btn.disabled = false;
      if (e && (e.code === 4001 || e.code === "ACTION_REJECTED")) { say("You cancelled in your wallet. Nothing was signed.", "err"); return; }
      say(e && e.error ? why(e) : "Something went wrong. Try again.", "err");
    });
  });
})();
