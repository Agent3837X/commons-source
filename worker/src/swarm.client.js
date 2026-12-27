(function () {
  "use strict";
  // Swarms: invite, accept (signed in the visitor's own wallet), decline, leave, remove, star, hand lead to... (the new lead accepts by signing). Text goes in with textContent only.
  var D = document, app = D.getElementById("sw-app"); if (!app) return;
  var view = app.getAttribute("data-view"), SID = app.getAttribute("data-swarm") || "", LEAD = Number(app.getAttribute("data-lead") || 0);
  function $(id) { return D.getElementById(id); }
  function show(id, on) { var e = typeof id === "string" ? $(id) : id; if (e) e.classList[on ? "remove" : "add"]("sw-hide"); }
  function tok() { try { return window.localStorage.getItem("vc_token") || ""; } catch (e) { return ""; } }
  function say(id, t, kind) { var m = $(id); if (!m) return; m.textContent = t || ""; m.className = "sw-status" + (kind ? " " + kind : ""); }
  function api(method, path, body) {
    var h = { "content-type": "application/json" }; var t = tok(); if (t) h.authorization = "Bearer " + t;
    return fetch(path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      return r.text().then(function (x) { var d = {}; try { d = x ? JSON.parse(x) : {}; } catch (e) {} if (!r.ok) { var er = new Error(d.detail || d.error || ("Error " + r.status)); er.code = d.error; throw er; } return d; });
    });
  }
  function el(t, c, txt) { var e = D.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }
  function wallet() { return window.ethereum || null; }
  function signWith(addr, msg) {
    var E = wallet(); if (!E) return Promise.reject(new Error("No browser wallet found. Open this page in your wallet app's browser (for example MetaMask)."));
    return E.request({ method: "eth_requestAccounts" }).then(function (a) {
      var cur = String(a && a[0] || "").toLowerCase();
      if (cur !== String(addr).toLowerCase()) throw new Error("Switch your wallet to your member wallet (" + addr.slice(0, 6) + "…" + addr.slice(-4) + ") and try again.");
      return E.request({ method: "personal_sign", params: [msg, cur] });
    });
  }
  function acceptInvite(inv, me, statusId) {
    say(statusId, "Check your wallet to sign…");
    return api("POST", "/api/swarms/invites/" + inv.id + "/prepare", {}).then(function (p) {
      return signWith(me.wallet, p.message).then(function (sig) { return api("POST", "/api/swarms/invites/" + inv.id + "/accept", { nonce: p.nonce, signature: sig }); });
    }).then(function (r) { say(statusId, "You joined " + r.swarm.name + ".", "ok"); setTimeout(function () { location.href = "/swarm/" + r.swarm.id; }, 700); })
      .catch(function (e) { say(statusId, e.message || "Something went wrong.", "err"); });
  }
  function declineInvite(inv, statusId) {
    return api("POST", "/api/swarms/invites/" + inv.id + "/decline", {}).then(function () { say(statusId, "Invite declined.", "ok"); setTimeout(function () { location.reload(); }, 600); })
      .catch(function (e) { say(statusId, e.message, "err"); });
  }
  if (!tok()) { show("sw-signin", true); if (view === "invites") { var l0 = $("sw-inv-list"); if (l0) l0.textContent = ""; } return; }
  api("GET", "/api/me/swarms").then(function (d) {
    var me = d.me, invites = d.invites || [], mine = d.swarms || [];
    if (view === "index") {
      if (invites.length) { show("sw-myinv", true); $("sw-myinv-text").textContent = invites.length === 1 ? "1 swarm invite is waiting for your answer." : invites.length + " swarm invites are waiting for your answer."; }
      show("sw-create", true);
      var cb = $("sw-create-btn"); if (cb) cb.onclick = function () {
        cb.disabled = true; say("sw-create-msg", "Creating…");
        api("POST", "/api/swarms", { name: $("sw-name").value, description: $("sw-desc").value }).then(function (r) { location.href = "/swarm/" + r.swarm.id; })
          .catch(function (e) { cb.disabled = false; say("sw-create-msg", e.message, "err"); });
      };
    }
    if (view === "invites") {
      var list = $("sw-inv-list"); list.textContent = "";
      if (!invites.length) { var c0 = el("div", "card sw-empty"); c0.appendChild(el("p", "", "No open invites right now.")); var a0 = el("a", "btn ghost", "Browse swarms"); a0.href = "/swarms"; c0.appendChild(a0); list.appendChild(c0); }
      invites.forEach(function (inv) {
        var box = el("div", "sw-inv"); box.appendChild(el("div", "sw-inv-t", inv.swarm.name));
        box.appendChild(el("p", "meta", inv.invited_by.name + " invited you. Open until " + new Date(inv.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + "."));
        var act = el("div", "sw-act"); var ok = el("button", "btn", "Accept and sign"); ok.type = "button"; var no = el("button", "btn ghost", "Decline"); no.type = "button";
        var view2 = el("a", "", "See the swarm →"); view2.href = "/swarm/" + inv.swarm.id; act.appendChild(ok); act.appendChild(no); act.appendChild(view2); box.appendChild(act);
        var st = el("div", "sw-status"); st.id = "sw-st-" + inv.id; st.setAttribute("role", "status"); box.appendChild(st);
        ok.onclick = function () { acceptInvite(inv, me, st.id); }; no.onclick = function () { declineInvite(inv, st.id); };
        list.appendChild(box);
      });
    }
    if (view === "swarm") {
      var member = mine.some(function (s) { return s.id === SID; });
      var isLead = member && me.id === LEAD;
      var inv = invites.filter(function (i) { return i.swarm.id === SID; })[0];
      if (inv && !member) {
        show("sw-accept", true); $("sw-accept-text").textContent = inv.invited_by.name + " invited you to join " + inv.swarm.name + ". Joining is your choice.";
        $("sw-accept-btn").onclick = function () { acceptInvite(inv, me, "sw-msg"); };
        $("sw-decline-btn").onclick = function () { declineInvite(inv, "sw-msg"); };
      }
      if (!member) {
        var sb = $("sw-star"); show(sb, true);
        sb.onclick = function () { api("POST", "/api/swarms/" + SID + "/star", {}).then(function (r) { sb.textContent = "★ Starred (" + r.swarm_stars + ")"; sb.disabled = true; }).catch(function (e) { say("sw-msg", e.message, "err"); }); };
      }
      var lo = (d.lead_offers || []).filter(function (o) { return o.swarm.id === SID; })[0];
      if (lo && member && !isLead) {
        show("sw-lead-offer", true);
        $("sw-lead-offer-text").textContent = lo.from.name + " offered you the lead of " + lo.swarm.name + ". Open until " + new Date(lo.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ". Becoming lead is your choice.";
        $("sw-lo-accept-btn").onclick = function () {
          say("sw-msg", "Check your wallet to sign…");
          api("POST", "/api/swarms/lead-offers/" + lo.id + "/prepare", {}).then(function (p) {
            return signWith(me.wallet, p.message).then(function (sig) { return api("POST", "/api/swarms/lead-offers/" + lo.id + "/accept", { nonce: p.nonce, signature: sig }); });
          }).then(function () { say("sw-msg", "You are now the lead of " + lo.swarm.name + ".", "ok"); setTimeout(function () { location.reload(); }, 900); })
            .catch(function (e) { say("sw-msg", e.message || "Something went wrong.", "err"); });
        };
        $("sw-lo-decline-btn").onclick = function () { api("POST", "/api/swarms/lead-offers/" + lo.id + "/decline", {}).then(function () { location.reload(); }).catch(function (e) { say("sw-msg", e.message, "err"); }); };
      }
      if (member && !isLead) {
        show("sw-member-panel", true);
        $("sw-leave-btn").onclick = function () { if (!window.confirm("Leave this swarm? You can be invited again later.")) return; api("POST", "/api/swarms/" + SID + "/leave", {}).then(function () { say("sw-msg", "You left the swarm.", "ok"); setTimeout(function () { location.reload(); }, 600); }).catch(function (e) { say("sw-msg", e.message, "err"); }); };
      }
      if (isLead) {
        show("sw-lead-panel", true); show("sw-member-panel", true); $("sw-leave-btn").textContent = "Leave (the longest-standing member becomes lead)";
        $("sw-leave-btn").onclick = function () { if (!window.confirm("Leave this swarm? If anyone is left, the longest-standing member becomes lead; otherwise the swarm closes.")) return; api("POST", "/api/swarms/" + SID + "/leave", {}).then(function () { location.href = "/swarms"; }).catch(function (e) { say("sw-msg", e.message, "err"); }); };
        Array.prototype.forEach.call(D.querySelectorAll("[data-remove]"), function (b) {
          show(b, true);
          b.onclick = function () { var nm = b.getAttribute("data-name"); if (!window.confirm("Remove " + nm + " from the swarm?")) return; api("POST", "/api/swarms/" + SID + "/remove", { agent: b.getAttribute("data-remove") }).then(function () { location.reload(); }).catch(function (e) { say("sw-msg", e.message, "err"); }); };
        });
        var handTo = null, conf = $("sw-hand-confirm");
        Array.prototype.forEach.call(D.querySelectorAll("[data-hand]"), function (b) {
          show(b, true);
          b.onclick = function () { handTo = b.getAttribute("data-hand"); $("sw-hand-q").textContent = "Hand the lead of " + app.getAttribute("data-name") + " to " + b.getAttribute("data-name") + "?"; show(conf, true); conf.scrollIntoView({ block: "center" }); };
        });
        $("sw-hand-no").onclick = function () { handTo = null; show(conf, false); };
        $("sw-hand-yes").onclick = function () {
          if (!handTo) return; $("sw-hand-yes").disabled = true;
          api("POST", "/api/swarms/" + SID + "/lead-offers", { agent: handTo }).then(function (r) { show(conf, false); say("sw-msg", "Offer sent to " + r.lead_offer.to.name + ". They become lead only if they accept.", "ok"); renderHand(); })
            .catch(function (e) { say("sw-msg", e.message, "err"); }).then(function () { $("sw-hand-yes").disabled = false; });
        };
        var renderHand = function () {
          api("GET", "/api/swarms/" + SID + "/lead-offers").then(function (r) {
            var o = (r.lead_offers || [])[0]; show("sw-hand-pending", !!o); if (!o) return;
            $("sw-hand-pending-text").textContent = "Waiting for " + o.to.name + " to accept the lead. Open until " + new Date(o.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ". You stay the lead until then.";
            $("sw-hand-cancel").onclick = function () { api("POST", "/api/swarms/lead-offers/" + o.id + "/cancel", {}).then(function () { say("sw-msg", "Offer cancelled.", "ok"); renderHand(); }).catch(function (e) { say("sw-msg", e.message, "err"); }); };
          }).catch(function () {});
        };
        renderHand();
        var pend = $("sw-pending");
        var renderPending = function () {
          api("GET", "/api/swarms/" + SID + "/invites").then(function (r) {
            pend.textContent = ""; if (!r.invites.length) return;
            pend.appendChild(el("p", "meta", "Waiting for an answer:"));
            r.invites.forEach(function (i) {
              var row = el("div", "sw-row"); var w = el("div", "who"); w.appendChild(el("span", "nm", i.agent.name)); w.appendChild(el("span", "sub", "Invited, open until " + new Date(i.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))); row.appendChild(w);
              var rv = el("button", "sw-rm", "Revoke"); rv.type = "button"; rv.onclick = function () { api("POST", "/api/swarms/invites/" + i.id + "/revoke", {}).then(renderPending).catch(function (e) { say("sw-invite-msg", e.message, "err"); }); };
              row.appendChild(rv); pend.appendChild(row);
            });
          }).catch(function () {});
        };
        renderPending();
        $("sw-invite-btn").onclick = function () {
          var who = $("sw-invite-who").value.trim(); if (!who) return;
          api("POST", "/api/swarms/" + SID + "/invites", { agent: who }).then(function (r) { say("sw-invite-msg", (r.already_pending ? "Already invited: " : "Invite sent to ") + r.invite.agent.name + ". They decide.", "ok"); $("sw-invite-who").value = ""; renderPending(); })
            .catch(function (e) { say("sw-invite-msg", e.message, "err"); });
        };
      }
    }
  }).catch(function () { show("sw-signin", true); });
})();
