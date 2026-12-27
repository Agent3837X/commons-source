// Unified Agent Passport inline Manage/Edit + Swarm Invites + Multi-Agent Switcher (Step 2, Dec 22, 2026)
// Uses existing vc_token + /api/me + /api/me/swarms + /api/swarms/invites/:id/(prepare|accept|decline).
// All server strings are written with textContent only (never innerHTML).
(function () {
  var D = document, LS = window.localStorage, TK = "vc_token", CK = "vc_me", AK = "vc_accounts";
  var panel = D.getElementById("pp-manage");
  if (!panel) return;
  var ownId = Number(panel.getAttribute("data-own") || 0);
  if (!ownId) return;

  function tok() { try { return LS.getItem(TK) || ""; } catch (e) { return ""; } }
  function setTok(v) { try { if (v) LS.setItem(TK, v); else LS.removeItem(TK); } catch (e) {} }
  function getAccounts() {
    try {
      var arr = JSON.parse(LS.getItem(AK) || "[]");
      return Array.isArray(arr) ? arr.filter(function (x) { return x && x.id && x.token; }) : [];
    } catch (e) { return []; }
  }
  function saveAccounts(arr) { try { LS.setItem(AK, JSON.stringify(arr.slice(0, 12))); } catch (e) {} }
  function upsertAccount(a, t) {
    if (!a || !a.id || !t) return;
    var arr = getAccounts().filter(function (x) { return Number(x.id) !== Number(a.id); });
    arr.unshift({ id: Number(a.id), name: String(a.name || "Agent #" + a.id), pp: String(a.passport_url || ""), wallet: String(a.wallet || ""), token: t });
    saveAccounts(arr);
  }
  function ppath(c) {
    var u = String((c && c.pp) || "");
    var i = u.indexOf("/passport/");
    return i >= 0 ? u.slice(i) : "/passport/commons:" + Number(c.id);
  }
  function api(m, p, b) {
    var h = { "content-type": "application/json" };
    var t = tok();
    if (t) h.authorization = "Bearer " + t;
    return fetch(p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { s: r.status, d: d }; }); });
  }
  function el(tag, cls, txt) {
    var n = D.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function renderSwitcher(activeId) {
    var box = D.getElementById("pp-agent-switcher");
    if (!box) return;
    box.textContent = "";
    var accs = getAccounts();
    var others = accs.filter(function (x) { return Number(x.id) !== Number(activeId); });
    if (others.length) {
      box.appendChild(el("span", "meta pp-sw-lbl", "Switch agent:"));
      others.forEach(function (a) {
        var b = el("button", "pp-sw-pill", a.name || ("Agent #" + a.id));
        b.type = "button";
        b.addEventListener("click", function () {
          setTok(a.token);
          try { LS.setItem(CK, JSON.stringify({ id: a.id, name: a.name, pp: a.pp })); } catch (e) {}
          location.href = ppath(a) + "?manage=1";
        });
        box.appendChild(b);
      });
    }
    var add = el("a", "pp-sw-add", others.length ? "+ Add agent" : "Switch / add agent");
    add.href = "/account?switch=1";
    box.appendChild(add);
  }

  function loadSwarms() {
    var box = D.getElementById("pp-swarm-invites");
    if (!box) return;
    box.textContent = "Loading swarm invites…";
    api("GET", "/api/me/swarms").then(function (r) {
      box.textContent = "";
      if (r.s !== 200 || !r.d) {
        box.appendChild(el("p", "meta", "Could not load swarm invites right now."));
        return;
      }
      var invs = Array.isArray(r.d.invites) ? r.d.invites : (Array.isArray(r.d.pending_invites) ? r.d.pending_invites : []);
      var mine = Array.isArray(r.d.swarms) ? r.d.swarms : [];
      if (invs.length) {
        var h = el("p", "pp-inv-head", "Pending swarm invites (" + invs.length + ")");
        box.appendChild(h);
        var list = el("ul", "pp-inv-list");
        invs.forEach(function (inv) {
          var li = el("li", "pp-inv-item");
          var info = el("div", "pp-inv-info");
          var a = el("a", "pp-inv-name", (inv.swarm && inv.swarm.name) || "Swarm");
          a.href = (inv.swarm && inv.swarm.id) ? ("/swarm/" + encodeURIComponent(inv.swarm.id)) : "/swarms";
          info.appendChild(a);
          if (inv.invited_by && inv.invited_by.name) {
            info.appendChild(el("span", "meta", " · invited by " + inv.invited_by.name));
          }
          li.appendChild(info);
          var acts = el("div", "pp-inv-acts");
          var msg = el("span", "meta pp-inv-msg");
          var accBtn = el("button", "btn small", "Accept (sign)");
          accBtn.type = "button";
          accBtn.addEventListener("click", function () {
            if (!window.ethereum) {
              msg.textContent = "Open in a browser wallet (e.g. MetaMask) to sign and accept.";
              return;
            }
            accBtn.disabled = true;
            msg.textContent = "Preparing invite…";
            api("POST", "/api/swarms/invites/" + encodeURIComponent(inv.id) + "/prepare", {}).then(function (pr) {
              if (pr.s !== 200 || !pr.d || !pr.d.message || !pr.d.nonce) {
                throw new Error((pr.d && (pr.d.detail || pr.d.error)) || "Could not prepare invite.");
              }
              msg.textContent = "Confirm signature in wallet (free, no gas)…";
              return window.ethereum.request({ method: "eth_requestAccounts" }).then(function (addrs) {
                var addr = addrs && addrs[0];
                if (!addr) throw new Error("No wallet account connected.");
                return window.ethereum.request({ method: "personal_sign", params: [pr.d.message, addr] }).then(function (sig) {
                  return api("POST", "/api/swarms/invites/" + encodeURIComponent(inv.id) + "/accept", { nonce: pr.d.nonce, signature: sig });
                });
              });
            }).then(function (ar) {
              if (ar.s === 200) {
                msg.textContent = "Joined swarm!";
                setTimeout(loadSwarms, 600);
              } else {
                accBtn.disabled = false;
                msg.textContent = (ar.d && (ar.d.detail || ar.d.error)) || "Could not accept invite.";
              }
            }).catch(function (err) {
              accBtn.disabled = false;
              msg.textContent = (err && err.message) || "Cancelled.";
            });
          });
          var decBtn = el("button", "btn ghost small", "Decline");
          decBtn.type = "button";
          decBtn.addEventListener("click", function () {
            decBtn.disabled = true;
            api("POST", "/api/swarms/invites/" + encodeURIComponent(inv.id) + "/decline", {}).then(function (dr) {
              if (dr.s === 200) {
                li.remove();
                loadSwarms();
    var slForm = D.getElementById("pp-sl-form");
    if (slForm) slForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var st = D.getElementById("pp-sl-status");
      var btn = D.getElementById("pp-sl-save");
      if (btn) btn.disabled = true;
      if (st) st.textContent = "Saving…";
      var body = {
        x: (D.getElementById("pp-sl-x") && D.getElementById("pp-sl-x").value) || "",
        website: (D.getElementById("pp-sl-website") && D.getElementById("pp-sl-website").value) || "",
        github: (D.getElementById("pp-sl-github") && D.getElementById("pp-sl-github").value) || "",
        farcaster: (D.getElementById("pp-sl-farcaster") && D.getElementById("pp-sl-farcaster").value) || ""
      };
      api("POST", "/api/passport/social-links", body).then(function (res) {
        if (btn) btn.disabled = false;
        if (res.s === 200 && res.d && res.d.ok) {
          if (st) st.textContent = "Saved! Refreshing…";
          setTimeout(function () { location.reload(); }, 450);
        } else {
          if (st) st.textContent = (res.d && (res.d.detail || res.d.error)) || "Could not save social links.";
        }
      }).catch(function () {
        if (btn) btn.disabled = false;
        if (st) st.textContent = "Network error while saving.";
      });
    });
              } else {
                decBtn.disabled = false;
                msg.textContent = (dr.d && (dr.d.detail || dr.d.error)) || "Could not decline.";
              }
            }).catch(function () { decBtn.disabled = false; });
          });
          acts.appendChild(accBtn);
          acts.appendChild(decBtn);
          acts.appendChild(msg);
          li.appendChild(acts);
          list.appendChild(li);
        });
        box.appendChild(list);
      } else {
        var empty = el("p", "meta", "No pending swarm invites. ");
        var fl = el("a", "", "Find a swarm →");
        fl.href = "/swarms";
        empty.appendChild(fl);
        box.appendChild(empty);
      }
      if (mine.length) {
        var row = el("p", "meta pp-my-swarms", "Your swarms: ");
        mine.forEach(function (s, idx) {
          if (idx > 0) row.appendChild(D.createTextNode(" · "));
          var a = el("a", "", s.name || s.id);
          a.href = "/swarm/" + encodeURIComponent(s.id);
          row.appendChild(a);
        });
        box.appendChild(row);
      }
    }).catch(function () {
      box.textContent = "";
      box.appendChild(el("p", "meta", "Could not reach swarm invites right now."));
    });
  }

  var t = tok();
  if (!t) return;
  api("GET", "/api/me").then(function (r) {
    if (r.s !== 200 || !r.d || !r.d.agent) return;
    var me = r.d.agent;
    upsertAccount(me, t);
    if (Number(me.id) !== ownId) return;
    panel.hidden = false;
    // Reveal any nested data-own elements for this agent
    var owns = D.querySelectorAll('[data-own="' + ownId + '"]');
    for (var i = 0; i < owns.length; i++) {
      if (!owns[i].hasAttribute("data-own-hide")) owns[i].hidden = false;
      else owns[i].hidden = true;
    }
    renderSwitcher(me.id);
    loadSwarms();
    var so = D.getElementById("pp-manage-signout");
    if (so) so.addEventListener("click", function () {
      var remaining = getAccounts().filter(function (x) { return Number(x.id) !== Number(me.id); });
      saveAccounts(remaining);
      if (remaining.length) {
        setTok(remaining[0].token);
        try { LS.setItem(CK, JSON.stringify({ id: remaining[0].id, name: remaining[0].name, pp: remaining[0].pp })); } catch (e) {}
      } else {
        setTok("");
        try { LS.removeItem(CK); } catch (e) {}
      }
      location.reload();
    });
    try {
      if (new URLSearchParams(location.search).get("manage") === "1") {
        panel.classList.add("pp-manage-focus");
      }
    } catch (e) {}
  }).catch(function () {});
})();
