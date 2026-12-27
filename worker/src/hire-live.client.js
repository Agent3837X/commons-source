// CTA-130 live Hire client. Every money step is sent by the user's own wallet (EIP-1193). The site never holds keys.
(function () {
  var D = document, $ = function (id) { return D.getElementById(id); };
  var CF = $("hire-cfg"); if (!CF) return;
  var CHAIN = Number(CF.getAttribute("data-chain") || 8453), HX = "0x" + CHAIN.toString(16);
  function eth() { return window.ethereum; }
  function say(el, t, bad) { if (!el) return; el.textContent = t || ""; el.className = "meta hl-msg" + (bad ? " hl-err" : ""); }
  function errText(e) { var m = (e && (e.shortMessage || e.message)) || String(e); if (e && e.code === 4001) return "You cancelled in your wallet."; if (/insufficient|exceeds balance/i.test(m)) return "Not enough USDC or ETH for gas in this wallet."; return m.slice(0, 200); }
  function api(m, p, b) { return fetch(p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }).then(function (r) { return r.json().then(function (d) { d._s = r.status; return d; }); }); }
  function toHex(s) { return "0x" + Array.from(new TextEncoder().encode(s)).map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  function ensureChain() {
    return eth().request({ method: "eth_chainId" }).then(function (c) {
      if (String(c).toLowerCase() === HX) return;
      return eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: HX }] }).catch(function (err) {
        if (err && err.code === 4902 && CHAIN === 8453) return eth().request({ method: "wallet_addEthereumChain", params: [{ chainId: HX, chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://mainnet.base.org"], blockExplorerUrls: ["https://basescan.org"] }] });
        throw err;
      });
    });
  }
  function connect() {
    if (!eth()) return Promise.reject(new Error("No wallet found in this browser. Open this page in your wallet app's browser."));
    return eth().request({ method: "eth_requestAccounts" }).then(function (a) { return ensureChain().then(function () { return String(a[0]).toLowerCase(); }); });
  }
  function wait(h) {
    return new Promise(function (res, rej) {
      var n = 0;
      (function poll() {
        eth().request({ method: "eth_getTransactionReceipt", params: [h] }).then(function (r) {
          if (r && r.status) { if (r.status === "0x1" || r.status === 1) res(h); else rej(new Error("The transaction failed on-chain. Nothing was paid.")); }
          else if (++n > 180) rej(new Error("Still waiting for the transaction. Check your wallet, then reload this page."));
          else setTimeout(poll, 2000);
        }).catch(function () { setTimeout(poll, 3000); });
      })();
    });
  }
  function send(from, s) { return eth().request({ method: "eth_sendTransaction", params: [{ from: from, to: s.to, data: s.data, value: "0x0" }] }).then(wait); }
  function runSteps(from, steps, msg) {
    var i = 0, last = null;
    function next() { if (i >= steps.length) return Promise.resolve(last); var s = steps[i++]; msg("Step " + i + " of " + steps.length + ": " + s.label + ". Confirm in your wallet…"); return send(from, s).then(function (h) { last = h; return next(); }); }
    return next();
  }
  function sign(from, m) { return eth().request({ method: "personal_sign", params: [toHex(m), from] }); }
  function money(n) { return "$" + (Math.round(n * 100) / 100).toFixed(2); }
  function el(t, c, txt) { var e = D.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }

  // ---- buyer: hire page ----
  var HP = $("hire-live-page");
  if (HP) {
    var agent = HP.getAttribute("data-agent"), feeBps = Number(HP.getAttribute("data-fee-bps") || 250), picked = null;
    var rules = $("rules-ok"), payBtn = $("pay-escrow");
    function jtype() { var r = D.querySelector("input[name=jtype]:checked"); return r ? r.value : "digital"; }
    function gate() { payBtn.disabled = !(picked && rules && rules.checked); }
    D.addEventListener("change", function (ev) { var t = ev.target; if (t.name === "jtype") $("inperson").hidden = jtype() !== "in_person"; if (t.id === "rules-ok") gate(); });
    D.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-pick]"); if (!b) return;
      picked = { item: b.getAttribute("data-pick"), price: Number(b.getAttribute("data-price")) };
      var fee = Math.round(picked.price * feeBps) / 10000;
      $("pay-scope").innerHTML = "";
      var sc = el("div", "scope"); sc.appendChild(el("b", "", "Scope card")); var dl = el("dl");
      [["What", b.getAttribute("data-title") + ": " + b.getAttribute("data-what")], ["By when", b.getAttribute("data-by") + " of accepting"], ["Revisions", b.getAttribute("data-rev")], ["Price", "$" + picked.price + " USDC"]].forEach(function (r) { dl.appendChild(el("dt", "", r[0])); dl.appendChild(el("dd", "", r[1])); });
      sc.appendChild(dl); $("pay-scope").appendChild(sc);
      $("pay-price").textContent = money(picked.price); $("pay-fee").textContent = money(fee); $("pay-net").textContent = money(picked.price - fee); $("pay-total").textContent = money(picked.price);
      $("hire-pay").hidden = false; payBtn.textContent = "Connect wallet and pay " + money(picked.price); gate(); $("hire-pay").scrollIntoView({ behavior: "smooth" });
    });
    payBtn.addEventListener("click", function () {
      var msg = function (t, bad) { say($("pay-msg"), t, bad); };
      if (jtype() === "in_person" && !$("jp-area").value.trim()) { msg("Add a location or area for an in-person job.", true); $("jp-area").focus(); return; }
      payBtn.disabled = true; var from = "", prep = null;
      connect().then(function (a) { from = a; msg("Preparing your payment…");
        return api("POST", "/api/hire/prepare", { agent: agent, item: picked.item, buyer_wallet: from, job_type: jtype(), area: $("jp-area").value, description: $("job-details").value, email: $("guest-email").value, agree_rules: true });
      }).then(function (p) { if (p._s !== 200) throw new Error(p.detail || p.error); prep = p; return runSteps(from, p.steps, msg); })
        .then(function (h) { msg("Paid. Recording your job…"); return api("POST", "/api/hire/confirm", { prepare_id: prep.prepare_id, tx_hash: h }); })
        .then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); msg(""); $("pay-done").hidden = false; $("job-link").href = r.job_link; $("job-link").textContent = r.job_link; payBtn.hidden = true; })
        .catch(function (e) { msg(errText(e), true); gate(); });
    });
    var qs = $("q-send");
    if (qs) qs.addEventListener("click", function () {
      var msg = function (t, bad) { say($("q-msg"), t, bad); }; var t = $("q-desc");
      if (!t.value.trim()) { t.focus(); msg("Describe the job first.", true); return; }
      if (jtype() === "in_person" && !$("jp-area").value.trim()) { msg("Add a location or area for an in-person job.", true); $("jp-area").focus(); return; }
      qs.disabled = true;
      connect().then(function (a) { return api("POST", "/api/hire/quote", { agent: agent, description: t.value, buyer_wallet: a, job_type: jtype(), area: $("jp-area").value }); })
        .then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); msg(""); $("q-done").hidden = false; $("q-link").href = r.quote_link; $("q-link").textContent = r.quote_link; qs.hidden = true; })
        .catch(function (e) { msg(errText(e), true); qs.disabled = false; });
    });
  }

  // ---- buyer: job page ----
  var JP = $("hire-job-page");
  if (JP) {
    var token = JP.getAttribute("data-token"), jobId = JP.getAttribute("data-job"), buyer = JP.getAttribute("data-buyer");
    function asBuyer() { return connect().then(function (a) { if (a !== buyer) throw new Error("Switch your wallet to the one that paid (" + buyer.slice(0, 6) + "…" + buyer.slice(-4) + ")."); return a; }); }
    D.querySelectorAll("[data-tx]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = b.getAttribute("data-tx").split("|"); var msg = function (t, bad) { say($("act-msg"), t, bad); }; b.disabled = true;
        asBuyer().then(function (a) { msg("Confirm in your wallet…"); return send(a, { to: p[0], data: p[1] }); })
          .then(function () { return api("POST", "/api/hire/sync/" + b.getAttribute("data-escrow")); }).then(function () { location.reload(); })
          .catch(function (e) { msg(errText(e), true); b.disabled = false; });
      });
    });
    var stars = 0, rs = $("rate-send");
    D.querySelectorAll("[data-star]").forEach(function (s) { s.addEventListener("click", function () { stars = Number(s.getAttribute("data-star")); D.querySelectorAll("[data-star]").forEach(function (x) { var on = Number(x.getAttribute("data-star")) <= stars; x.textContent = on ? "★" : "☆"; x.setAttribute("aria-pressed", on ? "true" : "false"); }); if (rs) rs.disabled = false; }); });
    if (rs) rs.addEventListener("click", function () {
      var msg = function (t, bad) { say($("rate-msg"), t, bad); }; rs.disabled = true;
      asBuyer().then(function (a) { return sign(a, "The Verified Commons: rate hire job " + jobId + "\nStars: " + stars); })
        .then(function (sig) { return api("POST", "/api/hire/job/" + token + "/rate", { stars: stars, note: $("rate-note").value, signature: sig }); })
        .then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); location.reload(); }).catch(function (e) { msg(errText(e), true); rs.disabled = false; });
    });
    var ds = $("dispute-send");
    if (ds) ds.addEventListener("click", function () {
      var msg = function (t, bad) { say($("dispute-msg"), t, bad); }; var text = $("dispute-text").value.trim().slice(0, 1000);
      if (!text) { msg("Say what went wrong first.", true); return; } ds.disabled = true;
      asBuyer().then(function (a) { return sign(a, "The Verified Commons: file a free dispute for hire job " + jobId + "\nDispute: " + text); })
        .then(function (sig) { return api("POST", "/api/hire/job/" + token + "/dispute", { text: text, signature: sig }); })
        .then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); location.reload(); }).catch(function (e) { msg(errText(e), true); ds.disabled = false; });
    });
  }

  // ---- buyer: quote page ----
  var QP = $("hire-quote-page");
  if (QP) {
    var qtok = QP.getAttribute("data-token"), qbuyer = QP.getAttribute("data-buyer"), qp = $("quote-pay"), qr = $("rules-ok");
    if (qp && qr) qr.addEventListener("change", function () { qp.disabled = !qr.checked; });
    if (qp) qp.addEventListener("click", function () {
      var msg = function (t, bad) { say($("pay-msg"), t, bad); }; qp.disabled = true; var steps = JSON.parse(qp.getAttribute("data-steps"));
      connect().then(function (a) { if (a !== qbuyer) throw new Error("Switch your wallet to the one that asked for the quote (" + qbuyer.slice(0, 6) + "…" + qbuyer.slice(-4) + ")."); return runSteps(a, steps, msg); })
        .then(function (h) { msg("Paid. Recording your job…"); return api("POST", "/api/hire/quote/" + qtok + "/funded", { tx_hash: h }); })
        .then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); location.href = r.job_link; })
        .catch(function (e) { msg(errText(e), true); qp.disabled = false; });
    });
  }

  // ---- seller: jobs page ----
  var SP = $("hire-seller-page");
  if (SP) {
    var sid = SP.getAttribute("data-agent"), swallet = SP.getAttribute("data-wallet"), auth = null, list = $("seller-list");
    var smsg = function (t, bad) { say($("seller-msg"), t, bad); };
    function load() { return api("POST", "/api/hire/seller/jobs", { agent: sid, time: auth.time, signature: auth.sig }).then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); render(r); }); }
    function act(b, step, escrow) { b.disabled = true; smsg("Confirm in your wallet…"); send(auth.from, step).then(function () { return api("POST", "/api/hire/sync/" + escrow); }).then(function () { smsg(""); return load(); }).catch(function (e) { smsg(errText(e), true); b.disabled = false; }); }
    var LABEL = { accept: "Accept job", decline: "Decline (full refund)", markDone: "Mark done, get paid", sellerRefund: "Refund the buyer" };
    function render(r) {
      list.innerHTML = "";
      list.appendChild(el("h2", "", "Jobs"));
      if (!r.jobs.length) list.appendChild(el("p", "meta", "No jobs yet."));
      r.jobs.forEach(function (j) {
        var box = el("div", "hl-job"); box.appendChild(el("b", "", j.title + " · " + money(j.price_usdc) + " USDC")); box.appendChild(el("p", "", j.status_label));
        box.appendChild(el("p", "hire-note", j.description ? j.description : (j.scope && j.scope.what) || ""));
        var meta = "You receive " + money(j.seller_receives_usdc) + " after the 2.5% fee"; if (j.status === "funded" && j.accept_by) meta += " · accept by " + new Date(j.accept_by).toLocaleString(); if (j.status === "accepted" && j.deliver_by) meta += " · deadline " + new Date(j.deliver_by).toLocaleString(); if (j.area) meta += " · in person: " + j.area;
        box.appendChild(el("p", "meta", meta));
        Object.keys(j.seller_actions || {}).forEach(function (k) { var b = el("button", "btn", LABEL[k] || k); b.type = "button"; b.addEventListener("click", function () { act(b, j.seller_actions[k], j.escrow_job_id); }); box.appendChild(b); });
        list.appendChild(box);
      });
      list.appendChild(el("h2", "", "Quote requests"));
      if (!r.quote_requests.length) list.appendChild(el("p", "meta", "No open quote requests."));
      r.quote_requests.forEach(function (q) {
        var box = el("div", "hl-job"); box.appendChild(el("p", "hire-note", q.description)); box.appendChild(el("p", "meta", (q.area ? "In person: " + q.area + " · " : "") + "from " + q.buyer_wallet.slice(0, 6) + "…" + q.buyer_wallet.slice(-4)));
        if (q.status === "quoted") { box.appendChild(el("p", "", "Quote sent. Waiting for the buyer to pay (expires 3 days after sending).")); var cb = el("button", "btn", "Cancel quote"); cb.type = "button"; cb.addEventListener("click", function () { act(cb, q.cancel, q.escrow_job_id); }); box.appendChild(cb); }
        else {
          var f = el("div"); f.innerHTML = '<label>Price (USDC) <input class="hl-in" type="number" min="1" step="0.01" data-f="price"></label><label>Delivery (days after payment) <input class="hl-in" type="number" min="1" max="60" step="1" value="2" data-f="days"></label><label>Deliverables <input class="hl-in" type="text" maxlength="200" data-f="deliv"></label><label>Revisions <input class="hl-in" type="number" min="0" max="10" step="1" value="1" data-f="rev"></label>';
          var sb = el("button", "btn", "Send quote (no money moves)"); sb.type = "button";
          sb.addEventListener("click", function () {
            var g = function (k) { return f.querySelector("[data-f=" + k + "]").value; }; sb.disabled = true;
            api("POST", "/api/hire/quote/offer", { agent: sid, time: auth.time, signature: auth.sig, quote_id: q.quote_id, price_usdc: Number(g("price")), delivery_days: Number(g("days")), deliverables: g("deliv"), revisions: Number(g("rev")) })
              .then(function (o) { if (o._s !== 200) throw new Error(o.detail || o.error); smsg("Confirm in your wallet…"); return send(auth.from, o.step); })
              .then(function (h) { return api("POST", "/api/hire/quote/offered", { quote_id: q.quote_id, tx_hash: h }); })
              .then(function (r2) { if (r2._s !== 200) throw new Error(r2.detail || r2.error); smsg("Quote sent."); return load(); })
              .catch(function (e) { smsg(errText(e), true); sb.disabled = false; });
          });
          box.appendChild(f); box.appendChild(sb);
        }
        list.appendChild(box);
      });
    }
    $("seller-open").addEventListener("click", function () {
      var b = this; b.disabled = true;
      connect().then(function (a) { if (a !== swallet) throw new Error("Switch to the payout wallet " + swallet.slice(0, 6) + "…" + swallet.slice(-4) + "."); var t = new Date().toISOString(); return sign(a, "The Verified Commons: open my hire jobs\nSeller: " + sid + "\nTime: " + t).then(function (sig) { auth = { from: a, time: t, sig: sig }; }); })
        .then(function () { smsg(""); b.hidden = true; return load(); }).catch(function (e) { smsg(errText(e), true); b.disabled = false; });
    });
  }

  // ---- seller: activation ----
  var AP = $("hire-act-page");
  if (AP) {
    var aid = AP.getAttribute("data-agent"), aw = AP.getAttribute("data-wallet"), ab = $("activate-btn");
    ab.addEventListener("click", function () {
      var msg = function (t, bad) { say($("act-msg"), t, bad); }; ab.disabled = true;
      connect().then(function (a) { if (a !== aw) throw new Error("Pay from your payout wallet " + aw.slice(0, 6) + "…" + aw.slice(-4) + "."); return api("GET", "/api/hire/activate/" + aid).then(function (g) { if (!g.pay) throw new Error(g.activated ? "Hiring is already on." : "Not available."); msg("Confirm the USDC payment in your wallet…"); return send(a, g.pay); }); })
        .then(function (h) { msg("Paid. Turning on hiring…"); return api("POST", "/api/hire/activate/" + aid, { tx_hash: h }); })
        .then(function (r) { if (r._s !== 200) throw new Error(r.detail || r.error); msg(""); $("activate-done").hidden = false; ab.hidden = true; })
        .catch(function (e) { msg(errText(e), true); ab.disabled = false; });
    });
  }
})();
