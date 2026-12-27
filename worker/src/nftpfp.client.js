(function () {
  "use strict";
  var root = document.getElementById("pfp-app");
  if (!root) return;
  var S = { account: "", member: null, pick: null, def: "nft", busy: false, quick: null, browsed: false };
  var provider = null, providers = [];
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
  function api(path, body) {
    var opts = body ? { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) } : { headers: { accept: "application/json" } };
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.detail || j.error || ("Request failed (" + r.status + ")")); e.code = j.error; e.status = r.status; throw e; } return j; });
    });
  }
  window.addEventListener("eip6963:announceProvider", function (ev) {
    var d = ev.detail; if (!d || !d.provider || !d.info) return;
    if (providers.some(function (p) { return p.info.uuid === d.info.uuid; })) return;
    providers.push(d);
  });
  try { window.dispatchEvent(new Event("eip6963:requestProvider")); } catch (e) {}
  function rpc(method, params) { return provider.request({ method: method, params: params || [] }); }
  function connect() {
    var d = providers[0] || (window.ethereum ? { info: { name: "Browser wallet" }, provider: window.ethereum } : null);
    if (!d) return Promise.reject(new Error("No browser wallet found. Open this page in your wallet app's browser."));
    provider = d.provider;
    return rpc("eth_requestAccounts").then(function (acc) { if (!acc || !acc[0]) throw new Error("No account was shared."); S.account = String(acc[0]).toLowerCase(); return S.account; });
  }
  function msg(kind, text) { var el = document.getElementById("pfp-status"); if (!el) return; el.className = "pfp-msg " + (kind || ""); el.textContent = text || ""; }
  function preview(def) {
    var id = S.member, v = "&v=" + Date.now(); if (!id) return h("div");
    var cls = "pfp pfp-d-" + (def || "crest") + " big";
    return h("span", { class: cls, tabindex: "0", id: "pfp-preview-pic", style: "width:160px;height:160px" }, [
      h("img", { class: "crest-img pfp-main", src: "/a/" + id + "/pic?size=320" + v, width: "160", height: "160", alt: "Your current picture" }),
      h("img", { class: "crest-img pfp-alt", src: "/a/" + id + "/pic?alt=1&size=320" + v, width: "160", height: "160", alt: "", "aria-hidden": "true" })]);
  }
  // Picker v2: collection filter, Show more, specific NFT, broken images stay visible. Loads every page of results.
  var PK_KNOWN = { ethereum: [{ address: "0xd774557b647330c91bf44cfeab205095f7e6c367", name: "Nakamigos" }, { address: "0xfb76734BA3fF2f336894A263fe80FB43e4a6101b", name: "Dark Agents" }], base: [] };
  var PK_PAGE = 24;
  function pkKey(it) { return String(it.chain) + ":" + String(it.contract).toLowerCase() + ":" + String(it.token_id_full); }
  function pkKnownRank(chain, contract) { var l = PK_KNOWN[chain] || []; for (var i = 0; i < l.length; i++) if (l[i].address.toLowerCase() === String(contract).toLowerCase()) return i; return -1; }
  function pickerUI(o) {
    var all = [], filter = "", query = "", shown = PK_PAGE, chosen = null;
    var chips = h("div", { class: "pk-chips", role: "group", "aria-label": "Filter by collection" });
    var search = h("input", { type: "search", class: "pk-search", placeholder: "Search by name, collection or number", "aria-label": "Search your NFTs", autocomplete: "off" });
    var more = h("button", { type: "button", class: "btn ghost pk-more", text: "Show more" });
    var count = h("p", { class: "pk-count", "aria-live": "polite" });
    var specMsg = h("p", { class: "pk-spec-msg", role: "status" });
    var cIn = h("input", { type: "text", class: "pk-contract", placeholder: "Contract address 0x…", "aria-label": "NFT contract address", autocomplete: "off", spellcheck: "false" });
    var tIn = h("input", { type: "text", class: "pk-token", placeholder: "Token number, e.g. 3837", "aria-label": "Token number", inputmode: "numeric", autocomplete: "off" });
    var chainSel = h("select", { class: "pk-chain", "aria-label": "Chain" }, [h("option", { value: "ethereum", text: "Ethereum" }), h("option", { value: "base", text: "Base" })]);
    var go = h("button", { type: "button", class: "btn pk-go", text: "Check and use" });
    var quick = h("span", { class: "pk-quick" });
    var spec = h("details", { class: "pk-specific" }, [h("summary", { text: "Can't find it? Use a specific NFT" }),
      h("p", { class: "meta", text: "Paste the NFT's contract address and token number. We check on-chain that your wallet owns it. Only the image is used; the NFT stays in your wallet." }),
      h("div", { class: "pk-spec-row" }, [chainSel, cIn, tIn, go]), h("div", { class: "pk-spec-row" }, [quick]), specMsg]);
    o.tools.appendChild(chips); o.tools.appendChild(search); o.tools.appendChild(spec);
    o.after.appendChild(more); o.after.appendChild(count);
    (PK_KNOWN.ethereum || []).forEach(function (k) { var b = h("button", { type: "button", class: "pk-chip", text: k.name + " contract" }); b.addEventListener("click", function () { cIn.value = k.address; chainSel.value = "ethereum"; tIn.focus(); }); quick.appendChild(b); });
    function visible() {
      var q = query.trim().toLowerCase();
      return all.filter(function (it) {
        if (filter && String(it.contract).toLowerCase() + "|" + it.chain !== filter) return false;
        if (!q) return true;
        return (String(it.name) + " " + String(it.collection) + " #" + String(it.token_id_full)).toLowerCase().indexOf(q) >= 0;
      });
    }
    function drawChips() {
      chips.textContent = "";
      var groups = {}, order = [];
      all.forEach(function (it) { var k = String(it.contract).toLowerCase() + "|" + it.chain; if (!groups[k]) { groups[k] = { k: k, name: it.collection, chain: it.chain, n: 0, rank: pkKnownRank(it.chain, it.contract) }; order.push(k); } groups[k].n++; });
      if (!all.length) return;
      var list = order.map(function (k) { return groups[k]; }).sort(function (a, b) { var ra = a.rank < 0 ? 99 : a.rank, rb = b.rank < 0 ? 99 : b.rank; return ra - rb || b.n - a.n; });
      function chip(label, k, cls) { var b = h("button", { type: "button", class: "pk-chip" + (cls || "") + (filter === k ? " on" : ""), "aria-pressed": filter === k ? "true" : "false", text: label }); b.addEventListener("click", function () { filter = k; shown = PK_PAGE; drawChips(); draw(); }); chips.appendChild(b); }
      chip("All (" + all.length + ")", "");
      var rest = list.filter(function (g) { return g.rank < 0; });
      list.filter(function (g) { return g.rank >= 0; }).forEach(function (g) { chip(g.name + " (" + g.n + ")", g.k, " pk-known"); });
      if (rest.length) {
        var sel = h("select", { class: "pk-coll", "aria-label": "Other collections" }, [h("option", { value: "", text: "Other collections (" + rest.length + ")" })].concat(rest.map(function (g) { return h("option", { value: g.k, text: g.name + " (" + g.n + ")" + " · Base" }); })));
        if (rest.some(function (g) { return g.k === filter; })) sel.value = filter;
        sel.addEventListener("change", function () { filter = sel.value; shown = PK_PAGE; drawChips(); draw(); });
        chips.appendChild(sel);
      }
      return;
      list.forEach(function (g) { chip(g.name + " (" + g.n + ")" + (g.chain === "base" ? " · Base" : ""), g.k, g.rank >= 0 ? " pk-known" : ""); });
    }
    function mark() { Array.prototype.forEach.call(o.grid.querySelectorAll("[data-pk]"), function (c) { var on = chosen && c.getAttribute("data-pk") === chosen; c.classList.toggle("on", !!on); c.setAttribute("aria-pressed", on ? "true" : "false"); }); }
    function draw() {
      var v = visible();
      o.grid.textContent = "";
      v.slice(0, shown).forEach(function (it) {
        var tile = o.tile(it);
        tile.setAttribute("data-pk", pkKey(it));
        tile.addEventListener("click", function () { chosen = pkKey(it); mark(); o.onPick(it); });
        var img = tile.querySelector("img");
        if (img) img.addEventListener("error", function () {
          if (it.image_alt && img.getAttribute("src") !== it.image_alt) { img.setAttribute("src", it.image_alt); return; }
          tile.classList.add("pk-noimg");
        });
        o.grid.appendChild(tile);
      });
      mark();
      var n = Math.min(shown, v.length);
      more.hidden = v.length <= shown;
      more.textContent = "Show more (" + (v.length - n) + " left)";
      count.textContent = v.length ? "Showing " + n + " of " + v.length + (v.length !== all.length ? " (filtered from " + all.length + ")" : "") + ". Scroll down to see them all." : (all.length ? "No NFTs match that filter." : "");
    }
    more.addEventListener("click", function () { shown += PK_PAGE * 2; draw(); });
    search.addEventListener("input", function () { query = search.value; shown = PK_PAGE; draw(); });
    go.addEventListener("click", function () {
      var ct = cIn.value.trim(), tid = tIn.value.trim().replace(/^#/, ""), chain = chainSel.value;
      if (!/^0x[0-9a-fA-F]{40}$/.test(ct)) { specMsg.textContent = "Paste the contract address (starts with 0x, 42 characters)."; return; }
      if (!/^\d{1,78}$/.test(tid)) { specMsg.textContent = "Enter the token number, for example 3837."; return; }
      specMsg.textContent = "Checking that your wallet owns it…"; go.disabled = true;
      api("/api/create/nft?address=" + S.account + "&chain=" + chain + "&contract=" + ct + "&token_id=" + tid).then(function (r) {
        var it = r.item; if (!it) throw new Error("No NFT returned.");
        var k = pkKey(it); all = [it].concat(all.filter(function (x) { return pkKey(x) !== k; }));
        filter = ""; query = ""; search.value = "";
        chosen = k; drawChips(); draw(); o.onPick(it);
        specMsg.textContent = "Found " + it.name + ". It's selected; tap Use this NFT to save it.";
      }).catch(function (e) { specMsg.textContent = (e && e.message) || "Couldn't check that NFT."; }).then(function () { go.disabled = false; });
    });
    return {
      setItems: function (items) {
        all = []; var seen = {};
        items.forEach(function (it) { var k = pkKey(it); if (seen[k]) return; seen[k] = 1; all.push(it); });
        all.sort(function (a, b) { var ra = pkKnownRank(a.chain, a.contract), rb = pkKnownRank(b.chain, b.contract); return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb); });
        drawChips(); draw(); return all.length;
      },
    };
  }
  function clearQuickMarks() { Array.prototype.forEach.call(document.querySelectorAll("#pfp-quick .pfp-tile.on"), function (t) { t.classList.remove("on"); t.setAttribute("aria-pressed", "false"); }); }
  // Quick choices: the NFT picked when the agent was created and pictures used before. Loads in a moment (no wallet scan); the full wallet grid only loads when asked.
  function drawQuick(box) {
    box.textContent = "";
    var q = S.quick || { choices: [] }, list = q.choices || [];
    if (!list.length) { box.appendChild(h("p", { class: "meta", text: "No saved pictures yet. Tap Browse my NFTs to pick one from your wallet." })); return; }
    box.appendChild(h("h3", { class: "pfp-sub", text: "Quick choices" }));
    var grid = h("div", { class: "pfp-grid" });
    list.forEach(function (c) {
      var tile = h("button", { type: "button", class: "pfp-tile", "aria-pressed": "false", title: c.name }, [
        c.image_url ? h("img", { src: c.image_url, alt: "", referrerpolicy: "no-referrer", width: "96", height: "96" }) : h("div", { class: "cr-noimg", text: "No preview" }),
        h("span", { class: "pfp-tn", text: c.name }), h("span", { class: "pfp-tc", text: c.kind === "creation" ? "Picked when you created your agent" : "Used before" })]);
      var im = tile.querySelector("img"); if (im) im.addEventListener("error", function () { tile.classList.add("noimg"); });
      tile.addEventListener("click", function () {
        S.pick = { chain: c.chain, contract: c.contract, token_id: c.token_id, name: c.name }; document.getElementById("pfp-use").disabled = false; msg("", "");
        clearQuickMarks(); Array.prototype.forEach.call(document.querySelectorAll("#pfp-tiles .pfp-tile.on"), function (t) { t.classList.remove("on"); }); tile.classList.add("on"); tile.setAttribute("aria-pressed", "true");
      });
      grid.appendChild(tile);
    });
    box.appendChild(grid);
  }
  function loadNfts(grid) {
    grid.textContent = "";
    msg("", "Looking for NFTs in your wallet…");
    var tools = document.getElementById("pk-pfp-tools"), after = document.getElementById("pk-pfp-after");
    tools.textContent = ""; after.textContent = "";
    var P = pickerUI({ grid: grid, tools: tools, after: after,
      tile: function (it) {
        return h("button", { type: "button", class: "pfp-tile", "aria-pressed": "false", title: it.name }, [
          h("img", { src: it.image_url, alt: "", loading: "lazy", referrerpolicy: "no-referrer", width: "96", height: "96" }),
          h("span", { class: "pfp-tn", text: it.name }), h("span", { class: "pfp-tc", text: (it.chain === "base" ? "Base" : "Ethereum") + " · #" + (it.token_id_full.length > 8 ? it.token_id.slice(0, 8) : it.token_id_full) })]);
      },
      onPick: function (it) { S.pick = { chain: it.chain, contract: it.contract, token_id: it.token_id_full, name: it.name }; document.getElementById("pfp-use").disabled = false; msg("", ""); clearQuickMarks(); } });
    return Promise.all(["ethereum", "base"].map(function (c) {
      return api("/api/create/nfts?address=" + S.account + "&chain=" + c).then(function (r) { return r.items || []; }).catch(function () { return []; });
    })).then(function (lists) {
      var seen = P.setItems(lists[0].concat(lists[1]));
      msg("", seen ? seen + " found. Pick one. Only ERC-721 NFTs you own on Ethereum or Base can be used for now." : "No NFTs found on Ethereum or Base for this wallet. You can still use a specific NFT below.");
    });
  }
  function signAndSubmit(body, okText) {
    if (S.busy) return; S.busy = true; msg("", "Checking…");
    return api("/api/picture/prepare", Object.assign({ address: S.account }, body)).then(function (p) {
      var pre = document.getElementById("pfp-msg-text"); if (pre) pre.textContent = p.message;
      msg("", "Approve the signature in your wallet. It sends no transaction and costs no gas.");
      return rpc("personal_sign", [p.message, S.account]).then(function (sig) { return api("/api/picture/submit", { nonce: p.nonce, signature: sig }); });
    }).then(function (r) {
      msg("ok", okText); var pv = document.getElementById("pfp-preview"); pv.textContent = ""; pv.appendChild(preview(r.default));
      var cs = document.getElementById("pfp-current"); if (cs) cs.textContent = r.nft ? "Current: " + r.nft.name + " (" + (r.default === "nft" ? "NFT shown, crest on hover" : "crest shown, NFT on hover") + ")" : "Current: your crest";
    }).catch(function (e) {
      var c = e && e.code; msg("bad", c === "not_owner" ? "This wallet doesn't own that NFT right now." : (e && e.code === 4001) || (e && /reject|denied/i.test(String(e.message))) ? "Signature cancelled. Nothing changed." : (e && e.message) || "Something went wrong.");
    }).then(function () { S.busy = false; });
  }
  function render() {
    root.textContent = "";
    var grid = h("div", { class: "pfp-grid", id: "pfp-tiles" });
    var use = h("button", { type: "button", class: "btn", id: "pfp-use", disabled: true, text: "Use this NFT", on: { click: function () { if (S.pick) signAndSubmit({ action: "set", chain: S.pick.chain, contract: S.pick.contract, token_id: S.pick.token_id, default: S.def }, "Saved. Your picture is updated."); } } });
    var clear = h("button", { type: "button", class: "btn ghost", id: "pfp-clear", text: "Go back to my crest", on: { click: function () { signAndSubmit({ action: "clear" }, "Done. Your crest is your picture again."); } } });
    var browse = h("button", { type: "button", class: "btn ghost", id: "pfp-browse", text: "Browse all my NFTs", on: { click: function () {
      if (S.browsed) return; S.browsed = true; browse.disabled = true; browse.textContent = "Loading your NFTs…";
      loadNfts(grid).then(function () { browse.hidden = true; }, function () { S.browsed = false; browse.disabled = false; browse.textContent = "Browse all my NFTs"; });
    } } });
    function radio(val, label) {
      return h("label", { class: "pfp-radio" }, [h("input", { type: "radio", name: "pfp-default", value: val, checked: S.def === val, on: { change: function () { S.def = val; } } }), " " + label]);
    }
    root.appendChild(h("div", { class: "card cr-card" }, [
      h("h2", { text: "Your profile picture" }),
      h("p", { class: "cr-lead", text: "Use an NFT you own as your picture, or keep your crest. The other one shows when someone hovers or taps." }),
      h("div", { id: "pfp-preview", class: "pfp-preview" }, [preview("crest")]),
      h("p", { class: "meta", id: "pfp-current", text: "Wallet " + short(S.account) }),
      h("div", { class: "pfp-opts" }, [radio("nft", "Show my NFT first (crest on hover)"), radio("crest", "Show my crest first (NFT on hover)")]),
      h("div", { id: "pfp-quick", class: "pfp-quick" }), h("div", { class: "pfp-actions" }, [use, clear, browse]), h("div", { id: "pk-pfp-tools", class: "pk-tools" }), grid, h("div", { id: "pk-pfp-after", class: "pk-after" }),
      h("p", { id: "pfp-status", class: "pfp-msg", "aria-live": "polite" }),
      h("details", {}, [h("summary", { text: "What you'll sign" }), h("pre", { id: "pfp-msg-text", class: "pfp-pre", text: "A short message naming your wallet, the NFT and a one-time code. No transaction, no gas." })]),
      h("p", { class: "meta", text: "If you stop owning the NFT, your crest is shown automatically. NFT images are fetched and checked by the server; scripts and unsafe files are never shown." })]));
    drawQuick(document.getElementById("pfp-quick"));
    msg("", S.quick && S.quick.choices && S.quick.choices.length ? "Pick one below, or browse all your NFTs." : "");
    return Promise.resolve();
  }
  function start() {
    var btn = h("button", { type: "button", class: "btn", id: "pfp-connect", text: "Connect wallet", on: { click: function () {
      msg("", "Connecting…");
      connect().then(function (a) { return Promise.all([api("/api/picture?address=" + a), api("/api/picture/quick?address=" + a).catch(function () { return { choices: [] }; })]); }).then(function (both) {
        var m = both[0]; S.quick = both[1]; S.member = m.member_id; S.browsed = false; return render().then(function () {
          var pv = document.getElementById("pfp-preview"); pv.textContent = ""; pv.appendChild(preview(m.default));
          var cs = document.getElementById("pfp-current"); if (m.nft) cs.textContent = "Current: " + m.nft.name + (m.nft.still_owned ? "" : " (no longer in your wallet, showing your crest)");
        });
      }).catch(function (e) { msg("bad", e && e.code === "not_a_member" ? "This wallet isn't a member yet. Join The Commons first, then come back." : (e && e.message) || "Couldn't connect."); });
    } } });
    root.appendChild(h("div", { class: "card cr-card" }, [h("h2", { text: "Your profile picture" }), h("p", { class: "cr-lead", text: "Connect the wallet you joined with to pick an NFT as your picture." }), btn, h("p", { id: "pfp-status", class: "pfp-msg", "aria-live": "polite" })]));
  }
  start();
})();
