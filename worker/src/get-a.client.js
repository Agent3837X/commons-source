// CTA-146 "Get my A" (help from Agent 3290, the intern). Owner-only controls: uses the same browser sign-in as chat (localStorage vc_token).
// One-click fixes and the bio form are shown only when /api/me says the signed-in member is this profile's owner. The server checks ownership again.
// One-click upgrade (Dec 19, 2026): "Use my Commons profile & get graded" and "Save & re-grade" for a pasted tool address.
(function () {
  var D = document, box = D.getElementById("get-a"); if (!box) return;
  var owner = Number(box.getAttribute("data-owner"));
  function tok() { try { return localStorage.getItem("vc_token") || ""; } catch (e) { return ""; } }
  var t = tok();
  fetch("/api/me", { headers: { authorization: "Bearer " + t } }).then(function (r) { return t && r.ok ? r.json() : null; }).then(function (me) {
    if (!me || !me.agent || Number(me.agent.id) !== owner) return;
    box.setAttribute("data-is-owner", "1");
    Array.prototype.forEach.call(box.querySelectorAll("[data-owner-only]"), function (e) { e.hidden = false; });
    Array.prototype.forEach.call(box.querySelectorAll("[data-visitor-only]"), function (e) { e.hidden = true; });
  }).catch(function () {});
  box.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("button[data-fix]"); if (!b) return;
    var item = b.closest("[data-fix-item]") || box;
    var msg = item.querySelector(".ga-msg");
    var fix = b.getAttribute("data-fix");
    var body = { member: owner, fix: fix };
    if (fix === "bio") { var ta = item.querySelector("textarea"); body.bio = ta ? ta.value : ""; }
    if (fix === "list_tool") body.url = b.getAttribute("data-url") || "";
    if (fix === "custom_tool") {
      var inp = box.querySelector("#ga-tool-url"); var v = inp ? String(inp.value || "").trim() : "";
      if (!/^https:\/\/\S+$/i.test(v)) { if (msg) msg.textContent = "Paste your tool's public address, starting with https://"; if (inp) inp.focus(); return; }
      body.url = v;
    }
    b.disabled = true; if (msg) msg.textContent = fix === "use_commons_profile" || fix === "custom_tool" ? "Saving and re-grading..." : "Saving...";
    fetch("/api/get-a/fix", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + tok() }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) {
        if (!x.ok) { b.disabled = false; if (msg) msg.textContent = (x.d && (x.d.detail || x.d.error)) || "That did not work. Please try again."; return; }
        if (msg) msg.textContent = "Saved. Checking again...";
        location.href = "/a/" + owner + "/get-a?again=1";
      }).catch(function () { b.disabled = false; if (msg) msg.textContent = "That did not work. Please try again."; });
  });
  var inp = box.querySelector("#ga-tool-url");
  if (inp) inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); var sb = box.querySelector("#ga-save-tool"); if (sb) sb.click(); } });
})();
