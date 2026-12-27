// Passkey wallet option on Chat sign-in and My Account (CTA-126). Same self-hosted Coinbase Smart Wallet kit as /create.
// Non-custodial: the visitor's passkey wallet lives with them (keys.coinbase.com). We never hold keys or money.
(function () {
  "use strict";
  var FLAG = "commons_passkey_wallet", URL_SDK = "/vendor/coinbase-wallet-sdk-4.4.0.js";
  var loading = null, prov = null;
  function flag(v) { try { if (v === undefined) return localStorage.getItem(FLAG) === "1"; if (v) localStorage.setItem(FLAG, "1"); else localStorage.removeItem(FLAG); } catch (e) { return false; } }
  function load() {
    if (window.CoinbaseWalletSDKBundle) return Promise.resolve(window.CoinbaseWalletSDKBundle);
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = URL_SDK; s.async = true;
      s.onload = function () { window.CoinbaseWalletSDKBundle ? res(window.CoinbaseWalletSDKBundle) : (loading = null, rej(new Error("The wallet helper did not load. Please reload and try again."))); };
      s.onerror = function () { loading = null; rej(new Error("The wallet helper did not load. Please check your connection and try again.")); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function get() {
    if (prov) return Promise.resolve(prov);
    return load().then(function (B) {
      if (!prov) prov = B.createCoinbaseWalletSDK({ appName: "The Verified Commons", appLogoUrl: location.origin + "/icon-192.png", appChainIds: [1, 8453], preference: { options: "smartWalletOnly" } }).getProvider();
      return prov;
    });
  }
  function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function friendly(e) {
    var m = String(e && e.message || "");
    if (/popup|blocked/i.test(m)) return "The wallet window didn't open. Please allow pop-ups for this site and try again.";
    if (e && (e.code === 4001 || /reject|denied|cancel|closed/i.test(m))) return "The wallet window was closed before it finished. Nothing was signed. You can try again whenever you're ready.";
    return m ? m.slice(0, 200) : "Something went wrong. Please try again.";
  }
  // If this browser has no wallet extension but the visitor made a passkey wallet here before, use it.
  var restored = Promise.resolve(false);
  if (!window.ethereum && flag()) {
    restored = get().then(function (p) { return p.request({ method: "eth_accounts" }).then(function (a) { if (a && a[0]) { if (!window.ethereum) window.ethereum = p; return true; } return false; }); }).catch(function () { return false; });
  }
  function offer(anchor, primary) {
    if (!anchor || anchor.parentNode.querySelector(".pk-offer")) return;
    var box = mk("div", "pk-offer" + (primary ? " pk-main" : ""));
    box.style.cssText = "margin:12px 0 4px;" + (primary ? "border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:14px;" : "");
    var btn;
    if (primary) {
      var t = mk("b", null, "Don't have a wallet? Make one in 30 seconds"); t.style.cssText = "display:block;font-size:16px;margin:0 0 6px";
      var p = mk("p", null, "Make a free wallet with your face, fingerprint or device PIN. No app to install, no extension, no seed phrase. It's yours: The Commons never holds your keys or your money."); p.style.cssText = "margin:0 0 10px;font-size:14px;line-height:1.5";
      box.appendChild(t); box.appendChild(p);
      btn = mk("button", "btn", "Make my wallet"); btn.type = "button";
    } else {
      btn = mk("button", null, "No wallet? Create one"); btn.type = "button";
      btn.style.cssText = "background:none;border:0;padding:6px 0;font:inherit;font-size:14px;color:inherit;text-decoration:underline;cursor:pointer";
    }
    var st = mk("p", "meta"); st.setAttribute("role", "status");
    box.appendChild(btn); box.appendChild(st);
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
    btn.addEventListener("click", function () {
      st.textContent = "Opening the wallet window… Use your face, fingerprint or device PIN there.";
      get().then(function (pr) { return pr.request({ method: "eth_requestAccounts" }).then(function (a) {
        if (!(a && a[0])) throw new Error("No account was shared.");
        window.ethereum = pr; flag(true);
        st.textContent = "Your passkey wallet is connected (" + String(a[0]).slice(0, 6) + "…" + String(a[0]).slice(-4) + "). Now tap the sign-in button above.";
      }); }).catch(function (e) { st.textContent = friendly(e); });
    });
    load().catch(function () {});
  }
  function place() {
    var acct = document.getElementById("acct-signin");
    var chat = null, bs = document.querySelectorAll("button");
    for (var i = 0; i < bs.length; i++) if (bs[i].textContent.trim() === "Sign in with your wallet") { chat = bs[i]; break; }
    var anchor = acct || chat; if (!anchor) return false;
    restored.then(function (ok) {
      if (ok || window.__pkPlaced) return; window.__pkPlaced = true;
      offer(acct ? acct : (chat.parentNode || chat), !window.ethereum);
    });
    return true;
  }
  if (!place()) {
    var mo = new MutationObserver(function () { if (place()) mo.disconnect(); });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(function () { mo.disconnect(); }, 15000);
  }
})();
