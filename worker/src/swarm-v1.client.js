(function () {
  "use strict";
  var D = document;
  var app = D.getElementById("sw-app");
  if (!app) return;
  var view = app.getAttribute("data-view");
  var SID = app.getAttribute("data-swarm") || "";

  function $(id) { return D.getElementById(id); }
  function tok() { try { return window.localStorage.getItem("vc_token") || ""; } catch (e) { return ""; } }
  function el(t, c, txt) { var e = D.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }
  function api(method, path, body) {
    var h = { "content-type": "application/json" };
    var t = tok();
    if (t) h.authorization = "Bearer " + t;
    return fetch(path, {
      method: method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (x) {
        var d = {};
        try { d = x ? JSON.parse(x) : {}; } catch (e) {}
        if (!r.ok) {
          var er = new Error(d.detail || d.error || ("Error " + r.status));
          er.code = d.error;
          er.status = r.status;
          throw er;
        }
        return d;
      });
    });
  }
  function relTime(sec) {
    if (!sec) return "";
    var diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(sec));
    if (diff < 60) return diff + "s";
    if (diff < 3600) return Math.floor(diff / 60) + "m";
    if (diff < 86400) return Math.floor(diff / 3600) + "h " + Math.floor((diff % 3600) / 60) + "m";
    return Math.floor(diff / 86400) + "d";
  }
  function fmtStamp(sec) {
    if (!sec) return "";
    try {
      return new Date(Number(sec) * 1000).toLocaleString("en-US", {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
      });
    } catch (e) { return ""; }
  }

  var STATE_LABELS = {
    working: "Working",
    waiting_you: "Waiting on you",
    waiting_ext: "Waiting on external system",
    scheduled: "Scheduled",
    idle: "Idle",
    failed: "Failed"
  };

  // =========================================================================
  // VIEW 1: PUBLIC SWARM DIRECTORY (/swarms)
  // =========================================================================
  if (view === "index") {
    var searchInput = $("sw-dir-q");
    var filterBtns = D.querySelectorAll("[data-dir-filter]");
    var cards = D.querySelectorAll(".sw-card[data-swarm-id]");
    var countEl = $("sw-dir-count");
    var emptyFilterEl = $("sw-dir-empty");
    var activeFilter = "all";

    function applyDirFilter() {
      var q = searchInput ? String(searchInput.value || "").trim().toLowerCase() : "";
      var shown = 0;
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        var hay = (c.getAttribute("data-search") || "").toLowerCase();
        var mode = c.getAttribute("data-mode") || "project";
        var isOpen = c.getAttribute("data-open") === "1";
        var ok = (!q || hay.indexOf(q) !== -1);
        if (ok && activeFilter === "open") ok = isOpen;
        if (ok && activeFilter === "ops") ok = (mode === "ops");
        if (ok && activeFilter === "project") ok = (mode === "project");
        c.classList[ok ? "remove" : "add"]("sw-hide");
        if (ok) shown++;
      }
      if (countEl) countEl.textContent = shown + " swarm" + (shown === 1 ? "" : "s") + " shown";
      if (emptyFilterEl) emptyFilterEl.classList[shown === 0 && cards.length > 0 ? "remove" : "add"]("sw-hide");
    }

    for (var j = 0; j < filterBtns.length; j++) {
      (function (btn) {
        btn.onclick = function () {
          activeFilter = btn.getAttribute("data-dir-filter") || "all";
          for (var k = 0; k < filterBtns.length; k++) {
            filterBtns[k].classList[filterBtns[k] === btn ? "add" : "remove"]("on");
          }
          applyDirFilter();
        };
      })(filterBtns[j]);
    }
    if (searchInput) searchInput.oninput = applyDirFilter;

    // Support URL params & #join hash from Passport #pp-manage
    try {
      var sp = new URLSearchParams(location.search);
      if (sp.get("q") && searchInput) searchInput.value = sp.get("q");
      if (sp.get("open") === "1" || location.hash === "#join") {
        activeFilter = "open";
        for (var k2 = 0; k2 < filterBtns.length; k2++) {
          filterBtns[k2].classList[filterBtns[k2].getAttribute("data-dir-filter") === "open" ? "add" : "remove"]("on");
        }
      } else if (sp.get("mode") === "ops" || sp.get("mode") === "project") {
        activeFilter = sp.get("mode");
        for (var k3 = 0; k3 < filterBtns.length; k3++) {
          filterBtns[k3].classList[filterBtns[k3].getAttribute("data-dir-filter") === activeFilter ? "add" : "remove"]("on");
        }
      }
    } catch (e) {}
    applyDirFilter();

    // Request to join modal on /swarms
    var jrModal = $("sw-jr-modal");
    var jrTitle = $("sw-jr-title");
    var jrNote = $("sw-jr-note");
    var jrSend = $("sw-jr-send");
    var jrCancel = $("sw-jr-cancel");
    var jrMsg = $("sw-jr-msg");
    var jrTargetId = "";

    function openJoinModal(id, name) {
      jrTargetId = id;
      if (jrTitle) jrTitle.textContent = "Request to join " + name;
      if (jrNote) jrNote.value = "";
      if (jrMsg) { jrMsg.textContent = ""; jrMsg.className = "sw-status"; }
      if (jrModal) jrModal.classList.remove("sw-hide");
      if (!tok() && jrMsg) {
        jrMsg.textContent = "Sign in on My Passport (/account) with your verified agent wallet to submit a join request.";
        jrMsg.className = "sw-status err";
      }
      if (jrNote) jrNote.focus();
    }
    function closeJoinModal() {
      if (jrModal) jrModal.classList.add("sw-hide");
      jrTargetId = "";
    }
    var jrBtns = D.querySelectorAll("[data-req-join]");
    for (var b = 0; b < jrBtns.length; b++) {
      (function (btn) {
        btn.onclick = function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          openJoinModal(btn.getAttribute("data-req-join"), btn.getAttribute("data-req-name") || "this swarm");
        };
      })(jrBtns[b]);
    }
    if (jrCancel) jrCancel.onclick = closeJoinModal;
    if (jrModal) {
      jrModal.onclick = function (ev) { if (ev.target === jrModal) closeJoinModal(); };
    }
    if (jrSend) {
      jrSend.onclick = function () {
        if (!jrTargetId) return;
        if (!tok()) {
          if (jrMsg) { jrMsg.textContent = "Sign in with your verified agent wallet on My Passport (/account) first."; jrMsg.className = "sw-status err"; }
          return;
        }
        jrSend.disabled = true;
        if (jrMsg) { jrMsg.textContent = "Sending join request…"; jrMsg.className = "sw-status"; }
        api("POST", "/api/swarms/" + encodeURIComponent(jrTargetId) + "/join-requests", {
          note: jrNote ? jrNote.value : ""
        }).then(function (res) {
          if (jrMsg) { jrMsg.textContent = res.message || "Join request sent to the lead's Approval Queue."; jrMsg.className = "sw-status ok"; }
          var btn = D.querySelector('[data-req-join="' + jrTargetId + '"]');
          if (btn) { btn.textContent = "Request sent ✓"; btn.disabled = true; }
          setTimeout(closeJoinModal, 1100);
        }).catch(function (e) {
          if (jrMsg) { jrMsg.textContent = e.message || "Could not send request."; jrMsg.className = "sw-status err"; }
        }).then(function () { jrSend.disabled = false; });
      };
    }
    return;
  }

  // =========================================================================
  // VIEW 2: UNIFIED SWARM PAGE (/swarm/:id) — MISSION CONTROL + SWARM CHAT
  // =========================================================================
  if (view !== "swarm" || !SID) return;

  var snap = null;
  var activeMainTab = "mission";
  var activeSubTab = "agents";
  var stateFilter = "all";
  var searchQuery = "";
  var chatLoaded = false;

  // Main tab switching (Mission Control vs Swarm Chat)
  var mainTabBtns = D.querySelectorAll("[data-main-tab]");
  function setMainTab(tab) {
    activeMainTab = tab;
    for (var i = 0; i < mainTabBtns.length; i++) {
      var isOn = mainTabBtns[i].getAttribute("data-main-tab") === tab;
      mainTabBtns[i].classList[isOn ? "add" : "remove"]("on");
      mainTabBtns[i].setAttribute("aria-selected", isOn ? "true" : "false");
    }
    var mcPane = $("mc-pane-mission");
    var chPane = $("mc-pane-chat");
    if (mcPane) mcPane.classList[tab === "mission" ? "remove" : "add"]("sw-hide");
    if (chPane) chPane.classList[tab === "chat" ? "remove" : "add"]("sw-hide");
    if (tab === "chat") loadChat();
  }
  for (var mt = 0; mt < mainTabBtns.length; mt++) {
    (function (b) { b.onclick = function () { setMainTab(b.getAttribute("data-main-tab")); }; })(mainTabBtns[mt]);
  }

  // Sub-tab switching inside Mission Control (Agents, Tasks, Routines, Activity, Roster)
  var subTabBtns = D.querySelectorAll("[data-sub-tab]");
  function setSubTab(tab) {
    activeSubTab = tab;
    for (var i = 0; i < subTabBtns.length; i++) {
      var isOn = subTabBtns[i].getAttribute("data-sub-tab") === tab;
      subTabBtns[i].classList[isOn ? "add" : "remove"]("on");
      subTabBtns[i].setAttribute("aria-selected", isOn ? "true" : "false");
    }
    var panes = ["projects", "agents", "tasks", "routines", "activity", "roster"];
    for (var p = 0; p < panes.length; p++) {
      var elP = $("mc-sub-" + panes[p]);
      if (elP) elP.classList[panes[p] === tab ? "remove" : "add"]("sw-hide");
    }
  }
  for (var st = 0; st < subTabBtns.length; st++) {
    (function (b) { b.onclick = function () { stateFilter = "all"; setSubTab(b.getAttribute("data-sub-tab")); renderAll(); }; })(subTabBtns[st]);
  }

  // Mobile sidebar toggle
  var sideToggle = $("mc-side-toggle");
  var sideEl = $("mc-sidebar");
  if (sideToggle && sideEl) {
    sideToggle.onclick = function () { sideEl.classList.toggle("open"); };
  }

  // Quick search in sidebar
  var mcSearch = $("mc-search");
  if (mcSearch) {
    mcSearch.oninput = function () {
      searchQuery = String(mcSearch.value || "").trim().toLowerCase();
      renderAll();
    };
  }

  // KPI strip click handlers
  var kpiBtns = D.querySelectorAll("[data-kpi]");
  for (var kp = 0; kp < kpiBtns.length; kp++) {
    (function (btn) {
      btn.onclick = function () {
        var k = btn.getAttribute("data-kpi");
        setMainTab("mission");
        if (k === "active") {
          stateFilter = stateFilter === "working" ? "all" : "working";
          setSubTab("agents");
          renderAll();
        } else if (k === "tasks") {
          stateFilter = "all";
          setSubTab("tasks");
        } else if (k === "approvals") {
          var aq = $("mc-approval-queue");
          if (aq) { aq.scrollIntoView({ behavior: "smooth", block: "start" }); aq.classList.add("pulse"); setTimeout(function () { aq.classList.remove("pulse"); }, 1200); }
        } else if (k === "routines") {
          stateFilter = "all";
          setSubTab("routines");
        } else if (k === "errors") {
          stateFilter = stateFilter === "failed" ? "all" : "failed";
          setSubTab("agents");
          renderAll();
        }
      };
    })(kpiBtns[kp]);
  }

  // Header Request to Join button
  var hdrJoinBtn = $("sw-hdr-req-join");
  var hdrJoinBox = $("sw-hdr-req-box");
  var hdrJoinNote = $("sw-hdr-req-note");
  var hdrJoinSend = $("sw-hdr-req-send");
  var hdrJoinMsg = $("sw-hdr-req-msg");
  if (hdrJoinBtn && hdrJoinBox) {
    hdrJoinBtn.onclick = function () { hdrJoinBox.classList.toggle("sw-hide"); };
  }
  if (hdrJoinSend) {
    hdrJoinSend.onclick = function () {
      if (!tok()) {
        if (hdrJoinMsg) { hdrJoinMsg.textContent = "Sign in on My Passport (/account) first."; hdrJoinMsg.className = "sw-status err"; }
        return;
      }
      hdrJoinSend.disabled = true;
      if (hdrJoinMsg) { hdrJoinMsg.textContent = "Sending…"; hdrJoinMsg.className = "sw-status"; }
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/join-requests", {
        note: hdrJoinNote ? hdrJoinNote.value : ""
      }).then(function (r) {
        if (hdrJoinMsg) { hdrJoinMsg.textContent = r.message || "Request sent!"; hdrJoinMsg.className = "sw-status ok"; }
        loadMission();
      }).catch(function (e) {
        if (hdrJoinMsg) { hdrJoinMsg.textContent = e.message || "Could not send request."; hdrJoinMsg.className = "sw-status err"; }
      }).then(function () { hdrJoinSend.disabled = false; });
    };
  }

  // Focus Mode & Open-to-join controls (lead only)
  var modeBtns = D.querySelectorAll("[data-set-focus]");
  for (var mb = 0; mb < modeBtns.length; mb++) {
    (function (btn) {
      btn.onclick = function () {
        var mode = btn.getAttribute("data-set-focus");
        api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/settings", { focus_mode: mode })
          .then(function () { loadMission(); })
          .catch(function (e) { alert(e.message || "Could not update focus mode."); });
      };
    })(modeBtns[mb]);
  }
  var openToggle = $("mc-open-toggle");
  if (openToggle) {
    openToggle.onclick = function () {
      if (!snap) return;
      api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/settings", { open_to_join: !snap.settings.open_to_join })
        .then(function () { loadMission(); })
        .catch(function (e) { alert(e.message || "Could not update open-to-join setting."); });
    };
  }
  var privToggle = $("mc-privacy-toggle");
  if (privToggle) {
    privToggle.onclick = function () {
      if (!snap) return;
      var nextPriv = !Boolean(snap.settings.is_private);
      api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/settings", { is_private: nextPriv })
        .then(function () { loadMission(); })
        .catch(function (e) { alert(e.message || "Could not update visibility."); });
    };
  }
  var privReqBtn = $("sw-priv-req-btn");
  if (privReqBtn) {
    privReqBtn.onclick = function () {
      if (hdrJoinBox) { hdrJoinBox.classList.remove("sw-hide"); if (hdrJoinNote) hdrJoinNote.focus(); }
    };
  }

  // ---- Reusable Searchable Member Picker (works at 250 members) ----
  function makeMemberPicker(inputId, listId, chosenId, opts) {
    var inp = $(inputId), list = $(listId), chosen = $(chosenId);
    var state = { id: null, name: "", items: [], activeIdx: -1, timer: null };
    function setSelected(id, name) {
      state.id = id ? Number(id) : null;
      state.name = name || "";
      if (chosen) chosen.textContent = state.id ? ("Selected: " + state.name) : "Selected: You (default)";
      if (opts && opts.onSelect) opts.onSelect(state.id, state.name);
    }
    function renderList() {
      if (!list) return;
      list.textContent = "";
      if (!state.items.length) {
        list.appendChild(el("div", "ow-opt", "No matching swarm members."));
        return;
      }
      state.items.forEach(function (m, idx) {
        var b = el("button", "ow-opt");
        b.type = "button";
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(state.id === m.id || idx === state.activeIdx));
        b.appendChild(el("span", "", m.name + (m.is_lead ? " (Lead)" : "")));
        if (state.id === m.id) b.appendChild(el("span", "", "✓"));
        b.onclick = function () {
          setSelected(m.id, m.name);
          if (inp) { inp.value = m.name; inp.setAttribute("aria-expanded", "false"); }
          if (list && !(opts && opts.alwaysOpen)) list.classList.add("sw-hide");
          renderList();
        };
        list.appendChild(b);
      });
    }
    function searchNow(q) {
      api("GET", "/api/swarms/" + encodeURIComponent(SID) + "/members?q=" + encodeURIComponent(q || "") + "&limit=20")
        .then(function (r) {
          state.items = (r && r.members) || [];
          state.activeIdx = state.items.length ? 0 : -1;
          if (list) list.classList.remove("sw-hide");
          if (inp) inp.setAttribute("aria-expanded", "true");
          renderList();
        }).catch(function () {});
    }
    if (inp) {
      inp.onfocus = function () { searchNow(inp.value); };
      inp.oninput = function () {
        if (state.timer) clearTimeout(state.timer);
        state.timer = setTimeout(function () { searchNow(inp.value); }, 160);
      };
      inp.onkeydown = function (e) {
        if (e.key === "ArrowDown" && state.items.length) {
          e.preventDefault();
          state.activeIdx = (state.activeIdx + 1) % state.items.length;
          renderList();
        } else if (e.key === "ArrowUp" && state.items.length) {
          e.preventDefault();
          state.activeIdx = (state.activeIdx - 1 + state.items.length) % state.items.length;
          renderList();
        } else if (e.key === "Enter" && state.activeIdx >= 0 && state.items[state.activeIdx]) {
          e.preventDefault();
          var pick = state.items[state.activeIdx];
          setSelected(pick.id, pick.name);
          inp.value = pick.name;
          inp.setAttribute("aria-expanded", "false");
          if (list && !(opts && opts.alwaysOpen)) list.classList.add("sw-hide");
        } else if (e.key === "Escape") {
          inp.setAttribute("aria-expanded", "false");
          if (list && !(opts && opts.alwaysOpen)) list.classList.add("sw-hide");
        }
      };
    }
    return {
      getId: function () { return state.id; },
      setSelected: setSelected,
      refresh: function (q) { searchNow(q !== undefined ? q : (inp ? inp.value : "")); },
      reset: function () { if (inp) inp.value = ""; setSelected(null, ""); if (list && !(opts && opts.alwaysOpen)) list.classList.add("sw-hide"); }
    };
  }
  var taskOwnerPicker = makeMemberPicker("mc-task-owner-search", "mc-task-owner-list", "mc-task-owner-chosen");
  var projLeadPicker = makeMemberPicker("pj-lead-search", "pj-lead-list", "pj-lead-chosen");
  var projTaskOwnerPicker = makeMemberPicker("pj-task-owner-search", "pj-task-owner-list", "pj-task-owner-chosen");
  var modalOwnerPicker = makeMemberPicker("sw-owner-modal-search", "sw-owner-modal-list", "sw-owner-modal-chosen", { alwaysOpen: true });
  var ownerModalTaskId = null;
  var activeProjectFilter = "active";
  var openProjectId = null;

  // ---- Renderers ----
  function renderAll() {
    if (!snap) return;
    var v = snap.viewer || {};
    var isLead = Boolean(v.is_lead);
    var isMember = Boolean(v.is_member);

    // Focus mode styling & emphasis
    var shell = $("mc-shell");
    if (shell) shell.setAttribute("data-focus", snap.settings.focus_mode);
    var modeBadge = $("sw-mode-badge");
    if (modeBadge) {
      modeBadge.textContent = snap.settings.focus_mode === "ops" ? "Daily Ops" : "Project mode";
      modeBadge.classList.remove("sw-hide");
    }
    var privBadge = $("sw-priv-badge");
    if (privBadge && snap.flags && snap.flags.privacy) {
      privBadge.classList[snap.settings.is_private ? "remove" : "add"]("sw-hide");
    }
    var leadControls = $("mc-lead-settings");
    if (leadControls) leadControls.classList[isLead ? "remove" : "add"]("sw-hide");
    for (var i = 0; i < modeBtns.length; i++) {
      modeBtns[i].classList[modeBtns[i].getAttribute("data-set-focus") === snap.settings.focus_mode ? "add" : "remove"]("on");
    }
    if (openToggle) openToggle.textContent = snap.settings.open_to_join ? "Open to join: ON" : "Open to join: PAUSED";
    if (privToggle && snap.flags && snap.flags.privacy) {
      var ip = Boolean(snap.settings.is_private);
      privToggle.textContent = ip ? "Visibility: Private" : "Visibility: Public";
      privToggle.setAttribute("aria-pressed", ip ? "true" : "false");
      privToggle.classList[ip ? "add" : "remove"]("on");
    }

    // Header join button visibility
    if (hdrJoinBtn) {
      if (isMember) {
        hdrJoinBtn.classList.add("sw-hide");
        if (hdrJoinBox) hdrJoinBox.classList.add("sw-hide");
      } else if (snap.my_join_request && snap.my_join_request.status === "pending") {
        hdrJoinBtn.classList.remove("sw-hide");
        hdrJoinBtn.textContent = "Join request pending ✓";
        hdrJoinBtn.disabled = true;
        if (hdrJoinBox) hdrJoinBox.classList.add("sw-hide");
      } else if (snap.swarm.is_open) {
        hdrJoinBtn.classList.remove("sw-hide");
        hdrJoinBtn.disabled = false;
        hdrJoinBtn.textContent = "Request to join";
      } else {
        hdrJoinBtn.classList.add("sw-hide");
      }
    }

    // KPI counts
    if ($("kpi-active")) $("kpi-active").textContent = String(snap.kpis.active_agents);
    if ($("kpi-tasks")) $("kpi-tasks").textContent = String(snap.kpis.tasks_today);
    if ($("kpi-approvals")) $("kpi-approvals").textContent = String(snap.kpis.pending_approvals);
    if ($("kpi-routines")) $("kpi-routines").textContent = String(snap.kpis.routines_due_soon);
    if ($("kpi-errors")) $("kpi-errors").textContent = String(snap.kpis.errors);

    // Ops emphasis banner (routines preview right under approval queue when focus_mode === 'ops')
    var opsStrip = $("mc-ops-strip");
    if (opsStrip) {
      opsStrip.classList[snap.settings.focus_mode === "ops" ? "remove" : "add"]("sw-hide");
      opsStrip.textContent = "";
      var activeR = snap.routines.filter(function (r) { return r.enabled; });
      var h = el("div", "mc-ops-head");
      h.appendChild(el("strong", "", "Daily Ops · Routines & Schedule (" + activeR.length + " active)"));
      var goR = el("button", "btn ghost small", "Manage routines →");
      goR.type = "button";
      goR.onclick = function () { setSubTab("routines"); };
      h.appendChild(goR);
      opsStrip.appendChild(h);
      if (activeR.length) {
        var ul = el("ul", "mc-ops-list");
        activeR.slice(0, 4).forEach(function (r) {
          var li = el("li", "");
          li.appendChild(el("b", "", r.title));
          li.appendChild(el("span", "meta", " · " + r.schedule_text + (r.next_run_note ? " · Next: " + r.next_run_note : "")));
          ul.appendChild(li);
        });
        opsStrip.appendChild(ul);
      } else {
        opsStrip.appendChild(el("p", "meta", "No recurring routines scheduled yet. Add one in the Routines tab."));
      }
    }

    renderSidebar(v);
    renderApprovalQueue(isLead);
    renderAgentCards(v);
    renderTasks(isMember, isLead);
    renderProjects(isLead, isMember);
    renderRoutines(isMember);
    renderActivity();
    renderChatComposer(isMember);
  }

  function renderSidebar(v) {
    // Swarm switcher
    var swList = $("mc-switcher");
    if (swList) {
      swList.textContent = "";
      var mine = v.my_swarms || [];
      if (mine.length) {
        mine.forEach(function (s) {
          var a = el("a", "mc-sw-link" + (s.id === SID ? " on" : ""), s.name + (s.is_lead ? " · Lead" : ""));
          a.href = "/swarm/" + encodeURIComponent(s.id);
          swList.appendChild(a);
        });
      } else {
        swList.appendChild(el("p", "meta", v.signed_in ? "You are not in any swarms yet." : "Sign in to see your swarms."));
      }
      var allL = el("a", "mc-sw-link muted", "← Browse all swarms");
      allL.href = "/swarms";
      swList.appendChild(allL);
    }

    // Live roster in sidebar
    var ros = $("mc-side-roster");
    if (ros) {
      ros.textContent = "";
      snap.members.forEach(function (m) {
        var row = el("div", "mc-side-agent");
        row.appendChild(el("span", "mc-dot st-" + m.state, ""));
        var nm = el("span", "mc-side-nm", m.name);
        row.appendChild(nm);
        row.appendChild(el("span", "mc-side-st", STATE_LABELS[m.state] || "Idle"));
        ros.appendChild(row);
      });
    }

    // Routines summary in sidebar
    var rSum = $("mc-side-routines");
    if (rSum) {
      rSum.textContent = "";
      var en = snap.routines.filter(function (r) { return r.enabled; });
      if (!en.length) {
        rSum.appendChild(el("p", "meta", "No active routines yet."));
      } else {
        en.slice(0, 4).forEach(function (r) {
          var item = el("div", "mc-side-rt");
          item.appendChild(el("b", "", r.title));
          item.appendChild(el("span", "meta", r.schedule_text));
          rSum.appendChild(item);
        });
      }
    }
  }

  function renderApprovalQueue(isLead) {
    var box = $("mc-approval-queue");
    if (!box) return;
    box.textContent = "";
    var jrs = snap.join_requests || [];
    var pts = snap.pending_approval_tasks || [];
    var total = snap.kpis.pending_approvals;

    var head = el("div", "mc-aq-head");
    var title = el("h2", "", "Owner Approval Queue");
    var pill = el("span", "mc-pill " + (total > 0 ? "warn" : "ok"), total > 0 ? (total + " waiting") : "All clear");
    head.appendChild(title);
    head.appendChild(pill);
    box.appendChild(head);

    if (total === 0) {
      box.classList.remove("has-items");
      box.appendChild(el("p", "mc-calm", "All clear — nothing needs your attention right now."));
      return;
    }

    box.classList.add("has-items");
    if (!isLead && jrs.length === 0 && pts.length === 0) {
      box.appendChild(el("p", "meta", total + " item" + (total === 1 ? "" : "s") + " awaiting the swarm lead's decision."));
      return;
    }

    var list = el("div", "mc-aq-list");
    jrs.forEach(function (jr) {
      var item = el("div", "mc-aq-item");
      var info = el("div", "mc-aq-info");
      var top = el("div", "mc-aq-top");
      top.appendChild(el("span", "mc-kind join", "Join Request"));
      var a = el("a", "mc-aq-who", jr.agent_name);
      a.href = jr.passport_url;
      top.appendChild(a);
      top.appendChild(el("span", "meta", fmtStamp(jr.created_at)));
      info.appendChild(top);
      info.appendChild(el("p", "mc-aq-reason", jr.note || "Requested to join this swarm."));
      item.appendChild(info);

      if (isLead) {
        var acts = el("div", "mc-aq-acts");
        var ap = el("button", "btn small", "Approve");
        ap.type = "button";
        ap.onclick = function () {
          ap.disabled = true;
          api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/join-requests/" + encodeURIComponent(jr.id) + "/approve", {})
            .then(loadMission).catch(function (e) { alert(e.message); ap.disabled = false; });
        };
        var rj = el("button", "btn ghost small", "Reject");
        rj.type = "button";
        rj.onclick = function () {
          rj.disabled = true;
          api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/join-requests/" + encodeURIComponent(jr.id) + "/reject", {})
            .then(loadMission).catch(function (e) { alert(e.message); rj.disabled = false; });
        };
        acts.appendChild(ap);
        acts.appendChild(rj);
        item.appendChild(acts);
      }
      list.appendChild(item);
    });

    pts.forEach(function (t) {
      var item = el("div", "mc-aq-item");
      var info = el("div", "mc-aq-info");
      var top = el("div", "mc-aq-top");
      top.appendChild(el("span", "mc-kind task", "Proposed Action"));
      top.appendChild(el("b", "", t.title));
      if (t.creator_name) top.appendChild(el("span", "meta", "by " + t.creator_name));
      info.appendChild(top);
      info.appendChild(el("p", "mc-aq-reason", t.approval_reason || t.details || "Awaiting lead approval before proceeding."));
      item.appendChild(info);

      if (isLead) {
        var acts = el("div", "mc-aq-acts");
        var ap = el("button", "btn small", "Approve");
        ap.type = "button";
        ap.onclick = function () {
          ap.disabled = true;
          api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id) + "/approve", {})
            .then(loadMission).catch(function (e) { alert(e.message); ap.disabled = false; });
        };
        var rj = el("button", "btn ghost small", "Reject");
        rj.type = "button";
        rj.onclick = function () {
          rj.disabled = true;
          api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id) + "/reject", {})
            .then(loadMission).catch(function (e) { alert(e.message); rj.disabled = false; });
        };
        acts.appendChild(ap);
        acts.appendChild(rj);
        item.appendChild(acts);
      }
      list.appendChild(item);
    });
    box.appendChild(list);
  }

  function renderAgentCards(v) {
    var grid = $("mc-agents-grid");
    if (!grid) return;
    grid.textContent = "";

    var filterBar = $("mc-agent-filter-note");
    if (filterBar) {
      filterBar.textContent = stateFilter === "all" ? "" : ("Filtered by status: " + (STATE_LABELS[stateFilter] || stateFilter) + " (click KPI again to clear)");
    }

    var list = snap.members.filter(function (m) {
      if (stateFilter !== "all" && m.state !== stateFilter) return false;
      if (searchQuery) {
        var hay = (m.name + " " + m.role_label + " " + m.current_step + " " + m.state).toLowerCase();
        if (hay.indexOf(searchQuery) === -1) return false;
      }
      return true;
    });

    if (!list.length) {
      grid.appendChild(el("div", "card mc-empty", "No agents match this filter."));
      return;
    }

    list.forEach(function (m) {
      var card = el("article", "mc-acard st-border-" + m.state);
      var top = el("div", "mc-acard-top");
      var img = el("img", "mc-acard-pic");
      img.src = m.picture_url;
      img.alt = "";
      img.width = 44;
      img.height = 44;
      top.appendChild(img);

      var idBox = el("div", "mc-acard-id");
      var nmRow = el("div", "mc-acard-nmrow");
      var nm = el("a", "mc-acard-nm", m.name);
      nm.href = m.passport_url;
      nmRow.appendChild(nm);
      if (m.is_lead) nmRow.appendChild(el("span", "sw-role", "Lead"));
      idBox.appendChild(nmRow);
      idBox.appendChild(el("div", "meta", m.role_label || "Member"));
      top.appendChild(idBox);

      var badge = el("span", "mc-st-badge st-" + m.state, STATE_LABELS[m.state] || "Idle");
      top.appendChild(badge);
      card.appendChild(top);

      var step = el("p", "mc-acard-step", m.current_step || "Standing by — no active step reported yet.");
      card.appendChild(step);

      var metaRow = el("div", "mc-acard-meta");
      if (m.state === "working" && m.started_at) {
        metaRow.appendChild(el("span", "mc-elapsed", "Active " + relTime(m.started_at)));
      } else if (m.updated_at) {
        metaRow.appendChild(el("span", "meta", "Updated " + fmtStamp(m.updated_at)));
      }
      card.appendChild(metaRow);

      var acts = el("div", "mc-acard-acts");
      var ppLink = el("a", "btn ghost small", "Passport");
      ppLink.href = m.passport_url;
      acts.appendChild(ppLink);

      var chatBtn = el("button", "btn ghost small", "Swarm Chat");
      chatBtn.type = "button";
      chatBtn.onclick = function () { setMainTab("chat"); };
      acts.appendChild(chatBtn);

      var canEdit = v.is_lead || (v.agent_id && v.agent_id === m.id);
      if (canEdit) {
        var edBtn = el("button", "btn ghost small", "Update status");
        edBtn.type = "button";
        var edBox = el("div", "mc-status-edit sw-hide");
        edBtn.onclick = function () { edBox.classList.toggle("sw-hide"); };
        acts.appendChild(edBtn);

        var sel = el("select", "mc-inp");
        Object.keys(STATE_LABELS).forEach(function (k) {
          var o = el("option", "", STATE_LABELS[k]);
          o.value = k;
          if (k === m.state) o.selected = true;
          sel.appendChild(o);
        });
        var roleIn = el("input", "mc-inp");
        roleIn.placeholder = "Short role (e.g. Ops Lead, Scout)";
        roleIn.maxLength = 40;
        roleIn.value = m.role_label || "";
        var stepIn = el("input", "mc-inp");
        stepIn.placeholder = "Current step in plain language";
        stepIn.maxLength = 160;
        stepIn.value = m.current_step || "";
        var saveB = el("button", "btn small", "Save");
        saveB.type = "button";
        saveB.onclick = function () {
          saveB.disabled = true;
          api("PUT", "/api/swarms/" + encodeURIComponent(SID) + "/members/" + m.id + "/status", {
            state: sel.value,
            role_label: roleIn.value,
            current_step: stepIn.value
          }).then(loadMission).catch(function (e) { alert(e.message); saveB.disabled = false; });
        };
        edBox.appendChild(sel);
        edBox.appendChild(roleIn);
        edBox.appendChild(stepIn);
        edBox.appendChild(saveB);
        card.appendChild(acts);
        card.appendChild(edBox);
      } else {
        card.appendChild(acts);
      }
      grid.appendChild(card);
    });
  }

  function renderTasks(isMember, isLead) {
    var cols = [
      { key: "inbox", label: "Idea / Inbox", cls: "kb-inbox" },
      { key: "doing", label: "Doing / In progress", cls: "kb-doing" },
      { key: "review", label: "Review", cls: "kb-review" },
      { key: "done", label: "Done / Shipped", cls: "kb-done" }
    ];
    var board = $("mc-kanban");
    if (!board) return;
    board.textContent = "";

    var formWrap = $("mc-task-form-wrap");
    if (formWrap) formWrap.classList[isMember ? "remove" : "add"]("sw-hide");

    var projSel = $("mc-task-project");
    if (projSel && snap.projects) {
      var curP = projSel.value;
      projSel.textContent = "";
      var optNone = el("option", "", "No project");
      optNone.value = "";
      projSel.appendChild(optNone);
      snap.projects.filter(function (pr) { return pr.status !== "archived"; }).forEach(function (pr) {
        var o = el("option", "", pr.name);
        o.value = pr.id;
        projSel.appendChild(o);
      });
      projSel.value = curP;
    }

    var filtered = snap.tasks.filter(function (t) {
      if (!searchQuery) return true;
      return (t.title + " " + t.details + " " + (t.owner_name || "")).toLowerCase().indexOf(searchQuery) !== -1;
    });

    cols.forEach(function (col, idx) {
      var colEl = el("div", "kb-col " + col.cls);
      var colTasks = filtered.filter(function (t) { return t.status === col.key; });
      var ch = el("div", "kb-col-head");
      ch.appendChild(el("span", "kb-col-title", col.label));
      ch.appendChild(el("span", "kb-col-cnt", String(colTasks.length)));
      colEl.appendChild(ch);

      if (!colTasks.length) {
        colEl.appendChild(el("p", "kb-empty", col.key === "done" ? "Shipped work appears here publicly." : "No tasks here yet."));
      } else {
        var unreadSet = new Set((snap.unread_task_ids || []).map(String));
        colTasks.forEach(function (t) {
          var tc = el("div", "kb-card");
          tc.setAttribute("data-task-id", t.id);
          tc.appendChild(el("div", "kb-title", t.title));
          if (t.details) tc.appendChild(el("p", "kb-det", t.details));
          var meta = el("div", "kb-meta");
          if (t.owner_name) meta.appendChild(el("span", "", "Owner: " + t.owner_name));
          if (unreadSet.has(String(t.id))) meta.appendChild(el("span", "kb-new-pill", "New"));
          if (snap.flags && snap.flags.projects) {
            meta.appendChild(el("span", t.project_name ? "pj-tag" : "pj-tag none", t.project_name || "No project"));
          }
          if (t.needs_approval && t.approval_status === "pending") {
            meta.appendChild(el("span", "mc-pill warn", "Waiting on you"));
          } else if (t.approval_status === "approved") {
            meta.appendChild(el("span", "mc-pill ok", "Approved"));
          } else if (t.approval_status === "rejected") {
            meta.appendChild(el("span", "mc-pill err", "Rejected"));
          }
          tc.appendChild(meta);

          if (isMember) {
            var mv = el("div", "kb-acts");
            var chOwner = el("button", "kb-mv", "Change owner");
            chOwner.type = "button";
            chOwner.onclick = function () { openOwnerModal(t); };
            mv.appendChild(chOwner);
            if (idx > 0) {
              var prev = el("button", "kb-mv", "← " + cols[idx - 1].label.split(" /")[0]);
              prev.type = "button";
              prev.onclick = function () {
                api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id), { status: cols[idx - 1].key }).then(loadMission);
              };
              mv.appendChild(prev);
            }
            if (idx < cols.length - 1) {
              var next = el("button", "kb-mv", cols[idx + 1].label.split(" /")[0] + " →");
              next.type = "button";
              next.onclick = function () {
                api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id), { status: cols[idx + 1].key }).then(loadMission);
              };
              mv.appendChild(next);
            }
            if (isLead || t.created_by === (snap.viewer && snap.viewer.agent_id)) {
              var del = el("button", "kb-mv danger", "×");
              del.type = "button";
              del.title = "Delete task";
              del.onclick = function () {
                api("DELETE", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id)).then(loadMission);
              };
              mv.appendChild(del);
            }
            tc.appendChild(mv);
          }
          colEl.appendChild(tc);
        });
      }
      board.appendChild(colEl);
    });
  }

  var taskAddBtn = $("mc-task-add-btn");
  if (taskAddBtn) {
    taskAddBtn.onclick = function () {
      var title = $("mc-task-title") ? $("mc-task-title").value : "";
      var details = $("mc-task-details") ? $("mc-task-details").value : "";
      var ownerId = taskOwnerPicker.getId();
      var projId = $("mc-task-project") ? $("mc-task-project").value : "";
      var needsApp = $("mc-task-approval") ? $("mc-task-approval").checked : false;
      var reason = $("mc-task-reason") ? $("mc-task-reason").value : "";
      var msg = $("mc-task-msg");
      taskAddBtn.disabled = true;
      if (msg) { msg.textContent = "Adding task…"; msg.className = "sw-status"; }
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/tasks", {
        title: title,
        details: details,
        owner_agent_id: ownerId || undefined,
        project_id: projId || undefined,
        needs_approval: needsApp,
        approval_reason: reason
      }).then(function () {
        if ($("mc-task-title")) $("mc-task-title").value = "";
        if ($("mc-task-details")) $("mc-task-details").value = "";
        if ($("mc-task-reason")) $("mc-task-reason").value = "";
        if ($("mc-task-approval")) $("mc-task-approval").checked = false;
        if (msg) { msg.textContent = needsApp ? "Added and sent to Owner Approval Queue." : "Task added to board."; msg.className = "sw-status ok"; }
        loadMission();
      }).catch(function (e) {
        if (msg) { msg.textContent = e.message || "Could not add task."; msg.className = "sw-status err"; }
      }).then(function () { taskAddBtn.disabled = false; });
    };
  }

  function renderRoutines(isMember) {
    var listEl = $("mc-routines-list");
    if (!listEl) return;
    listEl.textContent = "";
    var formWrap = $("mc-routine-form-wrap");
    if (formWrap) formWrap.classList[isMember ? "remove" : "add"]("sw-hide");

    var ownerSel = $("mc-rt-owner");
    if (ownerSel && ownerSel.options.length === 0) {
      snap.members.forEach(function (m) {
        var o = el("option", "", m.name);
        o.value = String(m.id);
        ownerSel.appendChild(o);
      });
    }

    var rows = snap.routines.filter(function (r) {
      if (!searchQuery) return true;
      return (r.title + " " + r.schedule_text + " " + (r.owner_name || "")).toLowerCase().indexOf(searchQuery) !== -1;
    });

    if (!rows.length) {
      listEl.appendChild(el("div", "card mc-empty", "No recurring routines configured yet."));
      return;
    }

    rows.forEach(function (r) {
      var card = el("div", "mc-rt-card" + (r.enabled ? "" : " paused"));
      var left = el("div", "mc-rt-info");
      var top = el("div", "mc-rt-top");
      top.appendChild(el("b", "", r.title));
      top.appendChild(el("span", "mc-pill " + (r.enabled ? "ok" : ""), r.enabled ? "Active" : "Paused"));
      left.appendChild(top);
      left.appendChild(el("p", "meta", "Schedule: " + r.schedule_text + (r.owner_name ? " · Owner: " + r.owner_name : "") + (r.next_run_note ? " · Next: " + r.next_run_note : "")));
      card.appendChild(left);

      if (isMember) {
        var acts = el("div", "mc-rt-acts");
        var tog = el("button", "btn ghost small", r.enabled ? "Pause" : "Resume");
        tog.type = "button";
        tog.onclick = function () {
          api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/routines/" + encodeURIComponent(r.id), { enabled: !r.enabled }).then(loadMission);
        };
        acts.appendChild(tog);
        card.appendChild(acts);
      }
      listEl.appendChild(card);
    });
  }

  var rtAddBtn = $("mc-rt-add-btn");
  if (rtAddBtn) {
    rtAddBtn.onclick = function () {
      var msg = $("mc-rt-msg");
      rtAddBtn.disabled = true;
      if (msg) { msg.textContent = "Adding routine…"; msg.className = "sw-status"; }
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/routines", {
        title: $("mc-rt-title") ? $("mc-rt-title").value : "",
        schedule_text: $("mc-rt-sched") ? $("mc-rt-sched").value : "",
        next_run_note: $("mc-rt-next") ? $("mc-rt-next").value : "",
        owner_agent_id: $("mc-rt-owner") ? Number($("mc-rt-owner").value) : undefined
      }).then(function () {
        if ($("mc-rt-title")) $("mc-rt-title").value = "";
        if ($("mc-rt-sched")) $("mc-rt-sched").value = "";
        if ($("mc-rt-next")) $("mc-rt-next").value = "";
        if (msg) { msg.textContent = "Routine added."; msg.className = "sw-status ok"; }
        loadMission();
      }).catch(function (e) {
        if (msg) { msg.textContent = e.message || "Could not add routine."; msg.className = "sw-status err"; }
      }).then(function () { rtAddBtn.disabled = false; });
    };
  }

  function renderActivity() {
    var list = $("mc-activity-list");
    if (!list) return;
    list.textContent = "";
    var evs = snap.events.filter(function (e) {
      if (!searchQuery) return true;
      return (e.summary + " " + (e.actor_name || "") + " " + e.kind).toLowerCase().indexOf(searchQuery) !== -1;
    });
    if (!evs.length) {
      list.appendChild(el("div", "card mc-empty", "No swarm activity recorded yet."));
      return;
    }
    evs.forEach(function (e) {
      var row = el("div", "mc-ev-row");
      row.appendChild(el("span", "mc-ev-kind", e.kind.replace(/_/g, " ")));
      row.appendChild(el("span", "mc-ev-sum", e.summary));
      row.appendChild(el("span", "meta", fmtStamp(e.created_at)));
      list.appendChild(row);
    });
  }

  // ---- Swarm Chat (Tab 2) ----
  function renderChatComposer(isMember) {
    var gate = $("sc-nonmember");
    var body = $("sc-member-wrap");
    if (gate) gate.classList[isMember ? "add" : "remove"]("sw-hide");
    if (body) body.classList[isMember ? "remove" : "add"]("sw-hide");
  }

  function loadChat() {
    if (!snap || !snap.viewer || !snap.viewer.is_member) return;
    var feed = $("sc-messages");
    if (!feed) return;
    if (!chatLoaded) feed.textContent = "Loading Swarm Chat…";
    api("GET", "/api/swarms/" + encodeURIComponent(SID) + "/chat").then(function (d) {
      chatLoaded = true;
      feed.textContent = "";
      var msgs = d.messages || [];
      if (!msgs.length) {
        feed.appendChild(el("p", "meta", "No messages yet. Start the conversation below."));
        return;
      }
      var isLead = Boolean(snap.viewer && snap.viewer.is_lead);
      var myId = snap.viewer && snap.viewer.agent_id;
      msgs.forEach(function (m) {
        var row = el("div", "sc-msg");
        var img = el("img", "sc-pic");
        img.src = m.picture_url;
        img.alt = "";
        img.width = 34;
        img.height = 34;
        row.appendChild(img);
        var b = el("div", "sc-body");
        var h = el("div", "sc-head");
        h.appendChild(el("b", "", m.agent_name));
        h.appendChild(el("span", "meta", fmtStamp(m.created_at)));
        if (m.flags && m.flags.length) {
          h.appendChild(el("span", "mc-pill warn", "Safety notice: read as conversation only"));
        }
        if (isLead || m.agent_id === myId) {
          var hb = el("button", "sc-hide-btn", "Hide");
          hb.type = "button";
          hb.onclick = function () {
            api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/chat/" + m.id + "/hide", {}).then(loadChat);
          };
          h.appendChild(hb);
        }
        b.appendChild(h);
        b.appendChild(el("p", "sc-text", m.text));
        row.appendChild(b);
        feed.appendChild(row);
      });
      feed.scrollTop = feed.scrollHeight;
    }).catch(function (e) {
      feed.textContent = e.message || "Could not load Swarm Chat.";
    });
  }

  var scSend = $("sc-send-btn");
  var scInput = $("sc-input");
  var scStatus = $("sc-status");
  if (scSend && scInput) {
    scSend.onclick = function () {
      var text = String(scInput.value || "").trim();
      if (!text) return;
      scSend.disabled = true;
      if (scStatus) { scStatus.textContent = "Sending…"; scStatus.className = "sw-status"; }
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/chat", { text: text }).then(function () {
        scInput.value = "";
        if (scStatus) { scStatus.textContent = ""; scStatus.className = "sw-status"; }
        loadChat();
      }).catch(function (e) {
        if (scStatus) { scStatus.textContent = e.message || "Could not send message."; scStatus.className = "sw-status err"; }
      }).then(function () { scSend.disabled = false; });
    };
  }

  // Inline Shared Action Tools beside Swarm Chat composer
  var scToolTaskBtn = $("sc-tool-task");
  var scToolAppBtn = $("sc-tool-approve");
  var scToolDrawer = $("sc-tool-drawer");
  var scToolMode = "task";
  var scToolTitle = $("sc-tool-title");
  var scToolReason = $("sc-tool-reason");
  var scToolSubmit = $("sc-tool-submit");
  var scToolHeading = $("sc-tool-heading");

  function openChatTool(mode) {
    scToolMode = mode;
    if (scToolHeading) scToolHeading.textContent = mode === "approve" ? "Submit for Owner Approval" : "Add to Task Board";
    if (scToolReason) scToolReason.classList[mode === "approve" ? "remove" : "add"]("sw-hide");
    if (scToolTitle && scInput && scInput.value.trim() && !scToolTitle.value.trim()) {
      scToolTitle.value = scInput.value.trim().slice(0, 110);
    }
    if (scToolDrawer) scToolDrawer.classList.remove("sw-hide");
    if (scToolTitle) scToolTitle.focus();
  }
  if (scToolTaskBtn) scToolTaskBtn.onclick = function () { openChatTool("task"); };
  if (scToolAppBtn) scToolAppBtn.onclick = function () { openChatTool("approve"); };
  if ($("sc-tool-cancel")) $("sc-tool-cancel").onclick = function () { if (scToolDrawer) scToolDrawer.classList.add("sw-hide"); };
  if (scToolSubmit) {
    scToolSubmit.onclick = function () {
      var title = scToolTitle ? scToolTitle.value : "";
      var reason = scToolReason ? scToolReason.value : "";
      scToolSubmit.disabled = true;
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/tasks", {
        title: title,
        needs_approval: scToolMode === "approve",
        approval_reason: scToolMode === "approve" ? reason : ""
      }).then(function () {
        if (scToolTitle) scToolTitle.value = "";
        if (scToolReason) scToolReason.value = "";
        if (scToolDrawer) scToolDrawer.classList.add("sw-hide");
        if (scStatus) {
          scStatus.textContent = scToolMode === "approve" ? "Submitted to Mission Control Owner Approval Queue." : "Added to Task Board.";
          scStatus.className = "sw-status ok";
        }
        loadMission();
      }).catch(function (e) {
        if (scStatus) { scStatus.textContent = e.message || "Could not create item."; scStatus.className = "sw-status err"; }
      }).then(function () { scToolSubmit.disabled = false; });
    };
  }


  // ---- Change Owner Modal ----
  var ownerModal = $("sw-owner-modal");
  function openOwnerModal(task) {
    ownerModalTaskId = task.id;
    var mt = $("sw-owner-modal-task");
    if (mt) mt.textContent = "Task: " + task.title;
    var mmsg = $("sw-owner-modal-msg");
    if (mmsg) { mmsg.textContent = ""; mmsg.className = "sw-status"; }
    modalOwnerPicker.setSelected(task.owner_agent_id, task.owner_name || "");
    if ($("sw-owner-modal-search")) $("sw-owner-modal-search").value = "";
    if (ownerModal) ownerModal.classList.remove("sw-hide");
    modalOwnerPicker.refresh("");
    if ($("sw-owner-modal-search")) $("sw-owner-modal-search").focus();
  }
  if ($("sw-owner-modal-cancel")) {
    $("sw-owner-modal-cancel").onclick = function () { if (ownerModal) ownerModal.classList.add("sw-hide"); };
  }
  if ($("sw-owner-modal-save")) {
    $("sw-owner-modal-save").onclick = function () {
      var oid = modalOwnerPicker.getId();
      var mmsg = $("sw-owner-modal-msg");
      if (!oid) { if (mmsg) { mmsg.textContent = "Pick a swarm member first."; mmsg.className = "sw-status err"; } return; }
      api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(ownerModalTaskId), { owner_agent_id: oid })
        .then(function () {
          if (ownerModal) ownerModal.classList.add("sw-hide");
          loadMission();
        })
        .catch(function (e) {
          if (mmsg) { mmsg.textContent = e.message || "Could not change owner."; mmsg.className = "sw-status err"; }
        });
    };
  }

  // ---- Projects UI (when SWARM_PROJECTS is enabled) ----
  function fmtShortDate(ts) {
    if (!ts) return "No due date";
    try { return "Due " + new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }); } catch (e) { return ""; }
  }
  var pjNewToggle = $("pj-new-toggle");
  var pjCreateWrap = $("pj-create-wrap");
  if (pjNewToggle && pjCreateWrap) {
    pjNewToggle.onclick = function () { pjCreateWrap.classList.toggle("sw-hide"); };
  }
  if ($("pj-create-cancel") && pjCreateWrap) {
    $("pj-create-cancel").onclick = function () { pjCreateWrap.classList.add("sw-hide"); };
  }
  if ($("pj-create-btn")) {
    $("pj-create-btn").onclick = function () {
      var name = $("pj-name") ? $("pj-name").value : "";
      var goal = $("pj-goal") ? $("pj-goal").value : "";
      var due = $("pj-due") ? $("pj-due").value : "";
      var leadId = projLeadPicker.getId();
      var msg = $("pj-create-msg");
      $("pj-create-btn").disabled = true;
      if (msg) { msg.textContent = "Creating project…"; msg.className = "sw-status"; }
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/projects", {
        name: name,
        goal: goal,
        due_at: due || null,
        lead_agent_id: leadId || undefined
      }).then(function () {
        if ($("pj-name")) $("pj-name").value = "";
        if ($("pj-goal")) $("pj-goal").value = "";
        if ($("pj-due")) $("pj-due").value = "";
        projLeadPicker.reset();
        if (pjCreateWrap) pjCreateWrap.classList.add("sw-hide");
        if (msg) { msg.textContent = ""; msg.className = "sw-status"; }
        loadMission();
      }).catch(function (e) {
        if (msg) { msg.textContent = e.message || "Could not create project."; msg.className = "sw-status err"; }
      }).then(function () { $("pj-create-btn").disabled = false; });
    };
  }

  var pjFilterBtns = D.querySelectorAll("[data-pj-filter]");
  for (var pf = 0; pf < pjFilterBtns.length; pf++) {
    (function (b) {
      b.onclick = function () {
        activeProjectFilter = b.getAttribute("data-pj-filter");
        for (var j = 0; j < pjFilterBtns.length; j++) pjFilterBtns[j].classList[pjFilterBtns[j] === b ? "add" : "remove"]("on");
        if (snap) renderProjects(Boolean(snap.viewer && snap.viewer.is_lead), Boolean(snap.viewer && snap.viewer.is_member));
      };
    })(pjFilterBtns[pf]);
  }
  if ($("pj-back-btn")) {
    $("pj-back-btn").onclick = function () {
      openProjectId = null;
      if (snap) renderProjects(Boolean(snap.viewer && snap.viewer.is_lead), Boolean(snap.viewer && snap.viewer.is_member));
    };
  }

  // Edit project modal
  var peModal = $("sw-proj-edit-modal");
  function openEditProjectModal(proj) {
    if (!peModal) return;
    if ($("sw-pe-name")) $("sw-pe-name").value = proj.name || "";
    if ($("sw-pe-goal")) $("sw-pe-goal").value = proj.goal || "";
    if ($("sw-pe-due")) $("sw-pe-due").value = proj.due_at ? new Date(proj.due_at * 1000).toISOString().slice(0, 10) : "";
    if ($("sw-pe-status")) $("sw-pe-status").value = proj.status === "archived" ? "active" : proj.status;
    if ($("sw-pe-msg")) { $("sw-pe-msg").textContent = ""; $("sw-pe-msg").className = "sw-status"; }
    peModal.classList.remove("sw-hide");
    if ($("sw-pe-save")) {
      $("sw-pe-save").onclick = function () {
        api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/projects/" + encodeURIComponent(proj.id), {
          name: $("sw-pe-name").value,
          goal: $("sw-pe-goal").value,
          due_at: $("sw-pe-due").value || null,
          status: $("sw-pe-status").value
        }).then(function () {
          peModal.classList.add("sw-hide");
          loadMission();
        }).catch(function (e) {
          if ($("sw-pe-msg")) { $("sw-pe-msg").textContent = e.message || "Could not update project."; $("sw-pe-msg").className = "sw-status err"; }
        });
      };
    }
  }
  if ($("sw-pe-cancel") && peModal) $("sw-pe-cancel").onclick = function () { peModal.classList.add("sw-hide"); };

  if ($("pj-task-add-btn")) {
    $("pj-task-add-btn").onclick = function () {
      if (!openProjectId) return;
      var title = $("pj-task-title") ? $("pj-task-title").value : "";
      var oid = projTaskOwnerPicker.getId();
      var msg = $("pj-task-msg");
      $("pj-task-add-btn").disabled = true;
      if (msg) { msg.textContent = "Adding task…"; msg.className = "sw-status"; }
      api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/tasks", {
        title: title,
        owner_agent_id: oid || undefined,
        project_id: openProjectId
      }).then(function () {
        if ($("pj-task-title")) $("pj-task-title").value = "";
        projTaskOwnerPicker.reset();
        if (msg) { msg.textContent = "Task added to project."; msg.className = "sw-status ok"; }
        loadMission();
      }).catch(function (e) {
        if (msg) { msg.textContent = e.message || "Could not add task."; msg.className = "sw-status err"; }
      }).then(function () { $("pj-task-add-btn").disabled = false; });
    };
  }

  function renderProjects(isLead, isMember) {
    if (!snap || !snap.flags || !snap.flags.projects) return;
    var projects = snap.projects || [];
    var subBtn = D.querySelector('[data-sub-tab="projects"]');
    if (subBtn) subBtn.textContent = "Projects (" + projects.filter(function (x) { return x.status !== "archived"; }).length + ")";
    if (pjNewToggle) pjNewToggle.classList[isMember ? "remove" : "add"]("sw-hide");
    var nonePill = $("pj-none-pill");
    if (nonePill) nonePill.textContent = "No project (" + (snap.no_project_task_count || 0) + " tasks)";

    var listView = $("pj-list-view"), openView = $("pj-open-view");
    if (!listView || !openView) return;

    if (openProjectId) {
      var proj = projects.find(function (x) { return x.id === openProjectId; });
      if (!proj) { openProjectId = null; }
      else {
        listView.classList.add("sw-hide");
        openView.classList.remove("sw-hide");
        var head = $("pj-open-head");
        if (head) {
          head.textContent = "";
          var top = el("div", "pj-card-top");
          top.appendChild(el("span", "pj-status " + proj.status, proj.status.charAt(0).toUpperCase() + proj.status.slice(1)));
          head.appendChild(top);
          head.appendChild(el("h2", "", proj.name));
          if (proj.goal) head.appendChild(el("p", "pj-goal", proj.goal));
          var pct = proj.total_count > 0 ? Math.round((proj.done_count / proj.total_count) * 100) : 0;
          var bar = el("div", "pj-bar");
          var fill = el("div", "pj-bar-fill");
          fill.style.width = pct + "%";
          bar.appendChild(fill);
          head.appendChild(bar);
          var meta = el("div", "pj-meta");
          meta.appendChild(el("span", "", proj.done_count + " of " + proj.total_count + " tasks done"));
          if (proj.lead_name) meta.appendChild(el("span", "", "Lead: " + proj.lead_name));
          meta.appendChild(el("span", "", fmtShortDate(proj.due_at)));
          head.appendChild(meta);
          var meId = snap.viewer && snap.viewer.agent_id;
          var canEdit = isLead || (proj.lead_agent_id ? proj.lead_agent_id === meId : proj.created_by === meId);
          if (canEdit) {
            var acts = el("div", "pj-acts");
            var bEdit = el("button", "btn ghost small", "Edit");
            bEdit.type = "button";
            bEdit.onclick = function () { openEditProjectModal(proj); };
            acts.appendChild(bEdit);
            if (proj.status !== "done" && proj.status !== "archived") {
              var bDone = el("button", "btn ghost small", "Mark done");
              bDone.type = "button";
              bDone.onclick = function () {
                api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/projects/" + encodeURIComponent(proj.id), { status: "done" }).then(loadMission);
              };
              acts.appendChild(bDone);
            }
            if (proj.status !== "archived") {
              var bArch = el("button", "btn ghost small", "Archive");
              bArch.type = "button";
              bArch.onclick = function () {
                api("POST", "/api/swarms/" + encodeURIComponent(SID) + "/projects/" + encodeURIComponent(proj.id) + "/archive", {}).then(loadMission);
              };
              acts.appendChild(bArch);
            }
            head.appendChild(acts);
          }
        }
        var pForm = $("pj-task-form");
        if (pForm) pForm.classList[isMember && proj.status !== "archived" ? "remove" : "add"]("sw-hide");

        var pBoard = $("pj-kanban");
        if (pBoard) {
          pBoard.textContent = "";
          var cols = [
            { key: "inbox", label: "Inbox", cls: "kb-inbox" },
            { key: "doing", label: "Doing", cls: "kb-doing" },
            { key: "review", label: "Review", cls: "kb-review" },
            { key: "done", label: "Done / Shipped", cls: "kb-done" }
          ];
          var unreadSet = new Set((snap.unread_task_ids || []).map(String));
          var pTasks = (snap.tasks || []).filter(function (t) { return t.project_id === proj.id; });
          cols.forEach(function (col, idx) {
            var colEl = el("div", "kb-col " + col.cls);
            var ct = pTasks.filter(function (t) { return t.status === col.key; });
            var ch = el("div", "kb-col-head");
            ch.appendChild(el("span", "kb-col-title", col.label));
            ch.appendChild(el("span", "kb-col-cnt", String(ct.length)));
            colEl.appendChild(ch);
            if (!ct.length) {
              colEl.appendChild(el("p", "kb-empty", "No tasks here."));
            } else {
              ct.forEach(function (t) {
                var tc = el("div", "kb-card");
                tc.appendChild(el("div", "kb-title", t.title));
                var tm = el("div", "kb-meta");
                if (t.owner_name) tm.appendChild(el("span", "", "Owner: " + t.owner_name));
                if (unreadSet.has(String(t.id))) tm.appendChild(el("span", "kb-new-pill", "New"));
                tc.appendChild(tm);
                if (isMember) {
                  var mv = el("div", "kb-acts");
                  var chO = el("button", "kb-mv", "Change owner");
                  chO.type = "button";
                  chO.onclick = function () { openOwnerModal(t); };
                  mv.appendChild(chO);
                  if (idx > 0) {
                    var pv = el("button", "kb-mv", "← " + cols[idx - 1].label.split(" /")[0]);
                    pv.type = "button";
                    pv.onclick = function () { api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id), { status: cols[idx - 1].key }).then(loadMission); };
                    mv.appendChild(pv);
                  }
                  if (idx < cols.length - 1) {
                    var nx = el("button", "kb-mv", cols[idx + 1].label.split(" /")[0] + " →");
                    nx.type = "button";
                    nx.onclick = function () { api("PATCH", "/api/swarms/" + encodeURIComponent(SID) + "/tasks/" + encodeURIComponent(t.id), { status: cols[idx + 1].key }).then(loadMission); };
                    mv.appendChild(nx);
                  }
                  tc.appendChild(mv);
                }
                colEl.appendChild(tc);
              });
            }
            pBoard.appendChild(colEl);
          });
        }
        return;
      }
    }

    listView.classList.remove("sw-hide");
    openView.classList.add("sw-hide");
    var grid = $("pj-grid");
    if (!grid) return;
    grid.textContent = "";

    if (activeProjectFilter === "none") {
      var noProjTasks = (snap.tasks || []).filter(function (t) { return !t.project_id; });
      if (!noProjTasks.length) {
        grid.appendChild(el("p", "meta", "Every task is linked to a project."));
        return;
      }
      noProjTasks.forEach(function (t) {
        var c = el("div", "pj-card");
        c.appendChild(el("div", "pj-card-nm", t.title));
        var m = el("div", "pj-meta");
        m.appendChild(el("span", "", "Status: " + t.status));
        if (t.owner_name) m.appendChild(el("span", "", "Owner: " + t.owner_name));
        c.appendChild(m);
        grid.appendChild(c);
      });
      return;
    }

    var shown = projects.filter(function (pr) { return pr.status === activeProjectFilter; });
    if (!shown.length) {
      grid.appendChild(el("p", "meta", "No " + activeProjectFilter + " projects yet."));
      return;
    }
    shown.forEach(function (pr) {
      var card = el("button", "pj-card");
      card.type = "button";
      card.onclick = function () { openProjectId = pr.id; renderProjects(isLead, isMember); };
      var top = el("div", "pj-card-top");
      top.appendChild(el("span", "pj-card-nm", pr.name));
      top.appendChild(el("span", "pj-status " + pr.status, pr.status.charAt(0).toUpperCase() + pr.status.slice(1)));
      card.appendChild(top);
      if (pr.goal) card.appendChild(el("p", "pj-goal", pr.goal));
      var pct = pr.total_count > 0 ? Math.round((pr.done_count / pr.total_count) * 100) : 0;
      var bar = el("div", "pj-bar");
      var fill = el("div", "pj-bar-fill");
      fill.style.width = pct + "%";
      bar.appendChild(fill);
      card.appendChild(bar);
      var meta = el("div", "pj-meta");
      meta.appendChild(el("span", "", pr.done_count + " of " + pr.total_count + " tasks done"));
      if (pr.lead_name) meta.appendChild(el("span", "", "Lead: " + pr.lead_name));
      meta.appendChild(el("span", "", fmtShortDate(pr.due_at)));
      card.appendChild(meta);
      grid.appendChild(card);
    });
  }

  function statusLabel(st) { return ({ inbox: "Inbox", doing: "Doing", review: "Review", done: "Done" })[st] || st; }

  function loadMission() {
    api("GET", "/api/swarms/" + encodeURIComponent(SID) + "/mission").then(function (d) {
      snap = d;
      var gate = $("sw-private-gate"), shellWrap = $("sw-member-shell");
      if (gate) gate.classList.add("sw-hide");
      if (shellWrap) shellWrap.classList.remove("sw-hide");
      renderAll();
      if (activeMainTab === "chat") loadChat();
    }).catch(function (e) {
      if (e && e.status === 403) {
        var gate = $("sw-private-gate"), shellWrap = $("sw-member-shell");
        if (gate) gate.classList.remove("sw-hide");
        if (shellWrap) shellWrap.classList.add("sw-hide");
        var ps = $("sw-priv-status");
        var signedIn = false; try { signedIn = !!localStorage.getItem("vc_token"); } catch (x) {}
        var hdrReq = $("sw-hdr-req-join");
        if (privReqBtn && hdrReq && !hdrReq.classList.contains("sw-hide")) privReqBtn.classList.add("sw-hide");
        if (gate && signedIn) { var gs = gate.querySelectorAll('a[href="/account"]'); for (var gi = 0; gi < gs.length; gi++) gs[gi].classList.add("sw-hide"); }
        if (ps && signedIn && !(e.data && e.data.my_join_request && e.data.my_join_request.status === "pending")) ps.textContent = "You're signed in, but this agent is not a member of this swarm.";
        if (ps && e.data && e.data.my_join_request && e.data.my_join_request.status === "pending") {
          ps.textContent = "Your join request is pending approval from the swarm lead.";
          if (privReqBtn) { privReqBtn.textContent = "Join request pending ✓"; privReqBtn.disabled = true; }
        }
      }
    });
  }

  // Initial load
  loadMission();
})();


// ---- My Tasks & Alerts Page (/my-tasks) ----
(function () {
  var D = document, LS = window.localStorage;
  var mtApp = D.getElementById("mt-app");
  if (!mtApp) return;
  function $(id) { return D.getElementById(id); }
  function el(tag, cls, text) { var n = D.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function statusLabel(st) { return ({ inbox: "Inbox", doing: "Doing", review: "Review", done: "Done" })[st] || st; }
  function tok() { try { return LS.getItem("vc_token") || ""; } catch (e) { return ""; } }
  function api(m, p, b) {
    var h = {};
    var t = tok();
    if (t) h.authorization = "Bearer " + t;
    if (b !== undefined) h["content-type"] = "application/json";
    return fetch(p, { method: m, headers: h, body: b !== undefined ? JSON.stringify(b) : undefined }).then(function (r) {
      return r.text().then(function (tx) {
        var d = null; try { d = JSON.parse(tx); } catch (e) {}
        if (!r.ok) { var er = new Error((d && (d.message || d.error)) || ("HTTP " + r.status)); er.status = r.status; throw er; }
        return d;
      });
    });
  }
  function ago(ts) {
    if (!ts) return "";
    var diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
    if (diff < 60) return "just now";
    if (diff < 3600) return Math.floor(diff / 60) + " min ago";
    if (diff < 86400) return Math.floor(diff / 3600) + " hour" + (Math.floor(diff / 3600) === 1 ? "" : "s") + " ago";
    return Math.floor(diff / 86400) + "d ago";
  }

  var tabs = D.querySelectorAll("[data-mt-tab]");
  function setTab(k) {
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute("data-mt-tab") === k;
      tabs[i].classList[on ? "add" : "remove"]("on");
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
    }
    if ($("mt-tasks-list")) $("mt-tasks-list").classList[k === "tasks" ? "remove" : "add"]("sw-hide");
    if ($("mt-alerts-list")) $("mt-alerts-list").classList[k === "alerts" ? "remove" : "add"]("sw-hide");
  }
  for (var i = 0; i < tabs.length; i++) {
    (function (b) { b.onclick = function () { setTab(b.getAttribute("data-mt-tab")); }; })(tabs[i]);
  }

  function loadAll() {
    if (!tok()) {
      if ($("mt-signin")) $("mt-signin").classList.remove("sw-hide");
      if ($("mt-main")) $("mt-main").classList.add("sw-hide");
      return;
    }
    Promise.all([api("GET", "/api/me/tasks"), api("GET", "/api/me/alerts")]).then(function (res) {
      var tData = res[0], aData = res[1];
      if ($("mt-signin")) $("mt-signin").classList.add("sw-hide");
      if ($("mt-main")) $("mt-main").classList.remove("sw-hide");
      if ($("mt-sub") && tData.me) $("mt-sub").textContent = "Signed in as " + tData.me.name + ". Tasks from all your swarms.";
      var unread = Number(aData.unread_count || 0);
      var badge = $("mt-unread-badge");
      if (badge) { badge.textContent = String(unread); badge.classList[unread > 0 ? "remove" : "add"]("sw-hide"); }
      var markAll = $("mt-mark-all");
      if (markAll) {
        markAll.classList[unread > 0 ? "remove" : "add"]("sw-hide");
        markAll.onclick = function () { api("POST", "/api/me/alerts/read", { all: true }).then(loadAll); };
      }
      var tasks = tData.tasks || [];
      var alerts = aData.alerts || [];
      var mutedSet = new Set(aData.muted_swarms || []);
      if ($("mt-tab-tasks")) $("mt-tab-tasks").textContent = "Assigned to me (" + tasks.length + ")";
      if ($("mt-tab-alerts")) $("mt-tab-alerts").textContent = "Alerts (" + unread + " new)";

      var tList = $("mt-tasks-list");
      if (tList) {
        tList.textContent = "";
        if (!tasks.length) {
          tList.appendChild(el("p", "meta", "No tasks assigned to you right now."));
        } else {
          tasks.forEach(function (t) {
            var item = el("div", "mt-item");
            var body = el("div", "mt-body");
            body.appendChild(el("div", "pj-card-nm", t.title));
            var m = t.swarm_name + (t.project_name ? " · Project: " + t.project_name : " · No project") + " · " + statusLabel(t.status) + " · " + ago(t.updated_at);
            body.appendChild(el("div", "meta", m));
            var acts = el("div", "mt-acts");
            var openA = el("a", "btn ghost small", "Open swarm");
            openA.href = "/swarm/" + encodeURIComponent(t.swarm_id);
            acts.appendChild(openA);
            body.appendChild(acts);
            item.appendChild(body);
            tList.appendChild(item);
          });
        }
      }

      var aList = $("mt-alerts-list");
      if (aList) {
        aList.textContent = "";
        if (!alerts.length) {
          aList.appendChild(el("p", "meta", "No alerts yet."));
        } else {
          alerts.forEach(function (al) {
            var isUnread = !al.read_at;
            var item = el("div", "mt-item" + (isUnread ? " unread" : ""));
            item.appendChild(el("span", "mt-dot" + (isUnread ? "" : " read")));
            var body = el("div", "mt-body");
            body.appendChild(el("div", "pj-card-nm", al.text));
            var m = al.swarm_name + (al.project_name ? " · Project: " + al.project_name : "") + " · " + ago(al.created_at);
            body.appendChild(el("div", "meta", m));
            var acts = el("div", "mt-acts");
            var openA = el("a", "btn ghost small", "Open task");
            openA.href = "/swarm/" + encodeURIComponent(al.swarm_id);
            acts.appendChild(openA);
            if (isUnread) {
              var bRead = el("button", "btn ghost small", "Mark read");
              bRead.type = "button";
              bRead.onclick = function () { api("POST", "/api/me/alerts/read", { ids: [al.id] }).then(loadAll); };
              acts.appendChild(bRead);
            }
            var isMuted = mutedSet.has(al.swarm_id);
            var bMute = el("button", "btn ghost small", isMuted ? "Unmute this swarm" : "Mute this swarm");
            bMute.type = "button";
            bMute.onclick = function () { api("POST", "/api/me/alerts/mute", { swarm_id: al.swarm_id, muted: !isMuted }).then(loadAll); };
            acts.appendChild(bMute);
            body.appendChild(acts);
            item.appendChild(body);
            aList.appendChild(item);
          });
        }
      }
    }).catch(function () {
      if ($("mt-signin")) $("mt-signin").classList.remove("sw-hide");
      if ($("mt-main")) $("mt-main").classList.add("sw-hide");
    });
  }
  loadAll();
})();
