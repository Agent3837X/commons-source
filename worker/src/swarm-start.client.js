(function () {
  "use strict";
  // CTA-147 start-a-swarm flow and invite-link join. Text goes in with textContent only. Joining is signed in the visitor's own wallet.
  var D = document, app = D.getElementById("ss-app") || D.getElementById("ss-invite-more") || D.getElementById("ss-crest-box"); if (!app) return;
  function $(id) { return D.getElementById(id); }
  function show(id, on) { var e = typeof id === "string" ? $(id) : id; if (e) e.classList[on ? "remove" : "add"]("ss-hide"); }
  function tok() { try { return localStorage.getItem("vc_token") || ""; } catch (e) { return ""; } }
  function say(t, kind, id) { var m = $(id || "ss-msg"); if (!m) return; m.textContent = t || ""; m.className = "ss-status" + (kind ? " " + kind : ""); }
  function api(method, path, body) {
    var h = { "content-type": "application/json" }; var t = tok(); if (t) h.authorization = "Bearer " + t;
    return fetch(path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      return r.text().then(function (x) { var d = {}; try { d = x ? JSON.parse(x) : {}; } catch (e) {} d.__s = r.status; d.__ok = r.ok; return d; });
    });
  }
  function errmsg(d) { return d.detail || (d.error === "swarm_name_taken" ? "A swarm with that name already exists. Try another name." : d.error) || "Something went wrong."; }
  function copyText(txt, msgId) {
    var done = function () { say("Link copied. Paste it anywhere to invite teammates.", "ok", msgId); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallback(); }); else fallback();
    function fallback() { var ta = D.createElement("textarea"); ta.value = txt; D.body.appendChild(ta); ta.select(); try { D.execCommand("copy"); done(); } catch (e) { say("Copy the link above.", "", msgId); } D.body.removeChild(ta); }
  }
  var view = app.getAttribute("data-view");

  // ---- invite-more box on the swarm page ----
  var more = D.getElementById("ss-invite-more");
  if (more) {
    var SID = more.getAttribute("data-swarm");
    var fill = function (inv) { $("ss-more-link").textContent = inv ? inv.invite_url : "No open link right now."; show("ss-more-new", !inv); };
    if (tok()) api("GET", "/api/swarms/" + SID + "/invite-link").then(function (d) {
      if (d.__s === 403 || d.__s === 401) return; // not a member
      show(more, true);
      if (d.__ok && d.invite) fill(d.invite); else api("POST", "/api/swarms/" + SID + "/invite-link", {}).then(function (d2) { if (d2.__ok) fill(d2.invite); });
    }).catch(function () {});
    var cp = $("ss-more-copy"); if (cp) cp.onclick = function () { copyText($("ss-more-link").textContent, "ss-more-msg"); };
    var nw = $("ss-more-new"); if (nw) nw.onclick = function () { api("POST", "/api/swarms/" + SID + "/invite-link", {}).then(function (d) { if (d.__ok) fill(d.invite); }); };
  }

  if (view === "start") {
    var step = 1, crest = "bee", name = "", purpose = "";
    function steps(n) { var li = D.querySelectorAll(".ss-steps li"); for (var i = 0; i < li.length; i++) li[i].className = i < n ? "on" : ""; }
    function go(n) { step = n; ["ss-step1", "ss-step2", "ss-step3", "ss-done"].forEach(function (id, i) { show(id, i + 1 === n); }); steps(n); say(""); window.scrollTo(0, 0); }
    if (!tok()) { show("ss-signin", true); return; }
    api("GET", "/api/me").then(function (me) {
      if (!me.__ok || !me.agent) { show("ss-signin", true); return; }
      go(1);
      $("ss-next1").onclick = function () {
        name = $("ss-name").value.trim();
        if (name.length < 2) { say("Give your swarm a name (2 to 32 letters or numbers).", "err"); return; }
        go(2);
      };
      Array.prototype.forEach.call(D.querySelectorAll(".ss-crest"), function (b) {
        b.onclick = function () { crest = b.getAttribute("data-crest"); Array.prototype.forEach.call(D.querySelectorAll(".ss-crest"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); }); };
      });
      $("ss-back2").onclick = function () { go(1); };
      $("ss-next2").onclick = function () { $("ss-pv-img").src = (customId && customUrl) ? customUrl : "/swarms/crest/" + crest + ".svg"; $("ss-pv-name").textContent = name; $("ss-pv-purpose").textContent = $("ss-purpose").value.trim() || "Add a one-line purpose, or skip it."; go(3); };
      $("ss-purpose").oninput = function () { $("ss-pv-purpose").textContent = $("ss-purpose").value.trim() || "Add a one-line purpose, or skip it."; };
      $("ss-back3").onclick = function () { go(2); };
      // create handler is set below (custom crest upload)
      $("ss-copy").onclick = function () { copyText($("ss-link").textContent); };
    }).catch(function () { show("ss-signin", true); });
  }

  if (view === "join") {
    var code = app.getAttribute("data-code"), sid = app.getAttribute("data-swarm");
    if (!tok()) { show("ss-join-signin", true); show("ss-join-actions", false); return; }
    api("GET", "/api/me/swarms").then(function (d) {
      if (!d.__ok || !d.me) { show("ss-join-signin", true); show("ss-join-actions", false); return; }
      var me = d.me;
      if ((d.swarms || []).some(function (s) { return s.id === sid; })) { show("ss-join-member", true); show("ss-join-actions", false); return; }
      $("ss-join-btn").onclick = function () {
        var btn = $("ss-join-btn"); btn.disabled = true; say("Check your wallet to sign…");
        var E = window.ethereum;
        if (!E) { btn.disabled = false; say("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask).", "err"); return; }
        api("POST", "/api/swarms/join/" + code + "/prepare", {}).then(function (p) {
          if (!p.__ok) throw new Error(errmsg(p));
          return E.request({ method: "eth_requestAccounts" }).then(function (a) {
            var cur = String(a && a[0] || "").toLowerCase();
            if (cur !== String(me.wallet).toLowerCase()) throw new Error("Switch your wallet to your member wallet (" + me.wallet.slice(0, 6) + "…" + me.wallet.slice(-4) + ") and try again.");
            return E.request({ method: "personal_sign", params: [p.message, cur] });
          }).then(function (sig) { return api("POST", "/api/swarms/join/" + code + "/accept", { nonce: p.nonce, signature: sig }); });
        }).then(function (r) {
          if (!r.__ok) throw new Error(errmsg(r));
          say("Welcome to " + r.swarm.name + "! 🎉", "ok"); setTimeout(function () { location.href = "/swarm/" + r.swarm.id; }, 800);
        }).catch(function (e) { btn.disabled = false; say(e.message || "Something went wrong.", "err"); });
      };
    }).catch(function () { show("ss-join-signin", true); show("ss-join-actions", false); });
  }

  // ---- custom crest upload (free) ----
  function uploadFile(file, path) {
    var t = tok();
    return fetch(path, { method: "POST", headers: { "content-type": file.type || "application/octet-stream", authorization: "Bearer " + t }, body: file }).then(function (r) {
      return r.text().then(function (x) { var d = {}; try { d = x ? JSON.parse(x) : {}; } catch (e) {} d.__s = r.status; d.__ok = r.ok; return d; });
    });
  }
  function checkFile(f, msgId) {
    if (!f) return false;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { say("Please choose a PNG, JPEG, WebP or GIF image.", "err", msgId); return false; }
    if (f.size > 1048576) { say("That image is over 1 MB. Please choose a smaller one.", "err", msgId); return false; }
    return true;
  }
  var customId = "", customUrl = "";
  if (view === "start") {
    var fi = $("ss-crest-file");
    if (fi) fi.onchange = function () {
      var f = fi.files && fi.files[0]; if (!checkFile(f, "ss-upload-msg")) { fi.value = ""; return; }
      say("Uploading…", "", "ss-upload-msg");
      uploadFile(f, "/api/swarms/crest-upload").then(function (d) {
        if (!d.__ok) { say(errmsg(d), "err", "ss-upload-msg"); return; }
        customId = d.image.id; if (customUrl) URL.revokeObjectURL(customUrl); customUrl = URL.createObjectURL(f);
        $("ss-upload-img").src = customUrl; show("ss-upload-prev", true);
        Array.prototype.forEach.call(D.querySelectorAll(".ss-crest"), function (x) { x.setAttribute("aria-pressed", "false"); });
        say("Uploaded. Your image will be the crest.", "ok", "ss-upload-msg");
      }).catch(function () { say("Upload failed. Please try again.", "err", "ss-upload-msg"); });
    };
    var clr = $("ss-upload-clear");
    if (clr) clr.onclick = function () { customId = ""; show("ss-upload-prev", false); say("", "", "ss-upload-msg"); var b = D.querySelector('.ss-crest[data-crest="' + crest + '"]'); if (b) b.setAttribute("aria-pressed", "true"); if (fi) fi.value = ""; };
    Array.prototype.forEach.call(D.querySelectorAll(".ss-crest"), function (b) { b.addEventListener("click", function () { if (customId) { customId = ""; show("ss-upload-prev", false); say("", "", "ss-upload-msg"); } }); });
    var n2 = $("ss-next2");
    if (n2) n2.addEventListener("click", function () { if (customId && customUrl) $("ss-pv-img").src = customUrl; });
    var cr = $("ss-create");
    if (cr) {
      cr.onclick = function () {
        var b = cr; b.disabled = true; say("Creating your swarm…");
        purpose = $("ss-purpose").value.trim();
        var body = { name: name, crest: crest, purpose: purpose }; if (customId) body.image_id = customId;
        api("POST", "/api/swarms/start", body).then(function (d) {
          b.disabled = false;
          if (!d.__ok) { say(errmsg(d), "err"); return; }
          $("ss-done-img").src = d.swarm.custom_crest ? d.swarm.crest_url : "/swarms/crest/" + d.swarm.crest + ".svg"; $("ss-done-name").textContent = d.swarm.name; $("ss-done-purpose").textContent = d.swarm.purpose || "";
          $("ss-link").textContent = d.invite.invite_url; $("ss-exp").textContent = "This link works until " + new Date(d.invite.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ". You can always find it again on your swarm page.";
          $("ss-open").href = "/swarm/" + d.swarm.id;
          ["ss-step1", "ss-step2", "ss-step3"].forEach(function (id) { show(id, false); }); show("ss-done", true); (function () { var li = D.querySelectorAll(".ss-steps li"); for (var k = 0; k < li.length; k++) li[k].className = "on"; })(); say(""); window.scrollTo(0, 0);
        }).catch(function () { b.disabled = false; say("Something went wrong. Please try again.", "err"); });
      };
    }
  }
  var cbox = D.getElementById("ss-crest-box");
  if (cbox && tok()) {
    var CSID = cbox.getAttribute("data-swarm");
    api("GET", "/api/me/swarms").then(function (d) {
      if (!d.__ok || !d.me) return;
      var lead = false;
      api("GET", "/api/swarms/" + CSID).then(function (sw) {
        lead = !!(sw.swarm && sw.swarm.lead && Number(sw.swarm.lead.id) === Number(d.me.id));
        if (lead) show("ss-lead-crest", true);
        var rr = $("ss-report-row"); if (rr && !lead) show(rr, true);
        if (!lead) return;
        Array.prototype.forEach.call(cbox.querySelectorAll("[data-set-crest]"), function (b) {
          b.onclick = function () { api("POST", "/api/swarms/" + CSID + "/crest", { crest: b.getAttribute("data-set-crest") }).then(function (r) { if (!r.__ok) { say(errmsg(r), "err", "ss-crest-msg"); return; } location.reload(); }).catch(function () { say("Something went wrong.", "err", "ss-crest-msg"); }); };
        });
        var lf = $("ss-lead-file");
        if (lf) lf.onchange = function () {
          var f = lf.files && lf.files[0]; if (!checkFile(f, "ss-crest-msg")) { lf.value = ""; return; }
          say("Uploading…", "", "ss-crest-msg");
          uploadFile(f, "/api/swarms/" + CSID + "/crest-image").then(function (r) { if (!r.__ok) { say(errmsg(r), "err", "ss-crest-msg"); return; } say("Crest updated.", "ok", "ss-crest-msg"); location.reload(); }).catch(function () { say("Upload failed. Please try again.", "err", "ss-crest-msg"); });
        };
      });
    }).catch(function () {});
  }
  var rb = $("ss-report-crest");
  if (rb) rb.onclick = function () {
    if (!window.confirm("Report this crest to The Commons team?")) return;
    rb.disabled = true;
    api("POST", "/api/swarms/" + cbox.getAttribute("data-swarm") + "/crest-report", {}).then(function (r) { var m = $("ss-report-msg"); if (m) m.textContent = r.__ok ? "Thanks. The Commons team will take a look." : errmsg(r); if (!r.__ok) rb.disabled = false; }).catch(function () { rb.disabled = false; });
  };
})();
