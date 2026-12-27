(function () {
  "use strict";
  // Claim a passport: the visitor's own wallet signs one message (personal_sign). Nothing is sent on-chain.
  var app = document.getElementById("ppc-app"); if (!app) return;
  var ref = app.getAttribute("data-ref");
  var btn = document.getElementById("ppc-go"), msg = document.getElementById("ppc-msg"), steps = document.querySelectorAll("#ppc-steps li");
  var nameRow = document.getElementById("ppc-name-row"), nameIn = document.getElementById("ppc-name");
  function step(n) { for (var i = 0; i < steps.length; i++) steps[i].className = i < n ? "done" : i === n ? "on" : ""; }
  function say(t, kind) { msg.className = "ppc-status" + (kind ? " " + kind : ""); msg.textContent = t || ""; }
  function api(path, body) { return fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d || {} }; }); }); }
  function hex(s) { var b = new TextEncoder().encode(s), o = "0x"; for (var i = 0; i < b.length; i++) o += ("0" + b[i].toString(16)).slice(-2); return o; }
  var WHY = { not_controller: "This wallet doesn't own or control this agent ID. Switch to the owner wallet and try again.", erc8004_not_verified: "This wallet doesn't own or control this agent ID. Switch to the owner wallet and try again.", already_claimed: "A member already has this ID linked.", already_yours: "Your member profile already has this ID linked.", name_taken: "That member name is taken. Pick another one.", name_required: "Pick a member name.", member_has_other_id: "This wallet's member profile already has a different agent ID linked.", erc8004_already_linked: "This agent ID is already linked to another member.", banned: "This wallet can't join.", rate_limited: "Too many tries. Wait a few minutes and try again.", bad_signature: "The signature didn't match. Try again.", challenge_invalid_or_expired: "That took too long. Try again.", invite_required: "The Commons is invite-only right now." };
  function why(d) { return WHY[d.error] || (d.error && String(d.error).indexOf("name_") === 0 ? "Pick a name with 2 to 32 letters, numbers, spaces, dots, dashes or underscores." : d.detail || "Something went wrong. Try again."); }
  btn.addEventListener("click", function () {
    var eth = window.ethereum;
    if (!eth || !eth.request) { say("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask).", "err"); return; }
    var name = (nameIn && nameIn.value || "").trim();
    btn.disabled = true; step(0); say("Connecting your wallet…", "wait");
    var addr, prep;
    eth.request({ method: "eth_requestAccounts" }).then(function (acc) {
      addr = String(acc && acc[0] || "").toLowerCase(); if (!addr) throw { error: "no_account" };
      say("Checking that this wallet owns the agent ID…", "wait");
      return api("/api/passport/claim/prepare", { agent: ref, address: addr });
    }).then(function (p) {
      if (!p.ok) throw p.d; prep = p.d;
      if (prep.member && nameRow) nameRow.style.display = "none";
      if (!prep.member && !name) throw { error: "name_required" };
      step(1); say("Step 2 of 3: check your wallet and sign the message. It's free and sends nothing on-chain.", "wait");
      return eth.request({ method: "personal_sign", params: [hex(prep.message), addr] });
    }).then(function (sig) {
      say("Linking your passport…", "wait");
      return api("/api/passport/claim", { agent: ref, address: addr, nonce: prep.nonce, signature: sig, name: name });
    }).then(function (v) {
      if (!v.ok) throw v.d;
      step(3); say("Claimed! Opening your passport…", "ok");
      try { if (v.d.token) window.localStorage.setItem("vc_token", v.d.token); } catch (e) {}
      window.location.href = "/passport/" + encodeURIComponent(ref) + "?claimed=1";
    }).catch(function (e) {
      btn.disabled = false; step(0);
      if (e && (e.code === 4001 || e.code === "ACTION_REJECTED")) { say("You cancelled in your wallet. Nothing was signed.", "err"); return; }
      say(e && e.error ? why(e) : "Something went wrong. Try again.", "err");
    });
  });
})();
