(function () {
  "use strict";
  // Adapter "Star on-chain" button on Trust Passport pages (Dec 19, 2026).
  // The visitor's own browser wallet signs and sends Adapter attest(STAR=2, ubid, 0x0, 0x01) and pays its own gas.
  // The Commons never signs or sends anything. Calldata layout matches live Adapter STAR transactions byte-for-byte.
  var boxes = document.querySelectorAll("[data-adstar]");
  if (!boxes.length) return;
  var CHAINS = {
    "1": { hex: "0x1", name: "Ethereum", adapter: "0xde152afb7db5373f34876e1499fbd893a82dd336", tx: "https://etherscan.io/tx/", scan: "", add: { chainId: "0x1", chainName: "Ethereum", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] } },
    "8453": { hex: "0x2105", name: "Base", adapter: "0x270d25d2c59a8bca1b0f40ad95ff7806c0025c27", tx: "https://basescan.org/tx/", scan: "?chain=base", add: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://mainnet.base.org"], blockExplorerUrls: ["https://basescan.org"] } }
  };
  function norm(c) { c = String(c || "").toLowerCase(); if (/^0x[0-9a-f]+$/.test(c)) c = String(parseInt(c, 16)); return c; }
  function calldata(ubid) {
    var w = function (h) { return h.replace(/^0x/, "").padStart(64, "0"); };
    return "0x6e716d2f" + w("2") + w(ubid) + w("0") + w("80") + w("1") + "01".padEnd(64, "0");
  }
  function wallet() {
    var e = window.ethereum; if (!e) return null;
    if (Array.isArray(e.providers) && e.providers.length) { for (var i = 0; i < e.providers.length; i++) if (e.providers[i].isMetaMask) return e.providers[i]; return e.providers[0]; }
    return e;
  }
  Array.prototype.forEach.call(boxes, function (box) {
    var ubid = String(box.getAttribute("data-ubid") || "").toLowerCase();
    var chain = CHAINS[norm(box.getAttribute("data-chain") || "1")];
    var btn = box.querySelector(".adstar-btn"), msg = box.querySelector(".adstar-msg");
    if (!btn || !chain || !/^0x[0-9a-f]{64}$/.test(ubid)) return;
    var starred = [];
    try { starred = JSON.parse(box.getAttribute("data-starred") || "[]").map(function (a) { return String(a).toLowerCase(); }); } catch (e) {}
    var busy = false;
    function say(text, link) {
      msg.textContent = text || "";
      if (link) { msg.appendChild(document.createTextNode(" ")); var a = document.createElement("a"); a.href = link.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = link.label; msg.appendChild(a); }
    }
    function done(label) { btn.disabled = true; btn.textContent = label; btn.setAttribute("aria-pressed", "true"); }
    function waitReceipt(eth, hash, n) {
      if (n > 150) return;
      eth.request({ method: "eth_getTransactionReceipt", params: [hash] }).then(function (r) {
        if (!r) return setTimeout(function () { waitReceipt(eth, hash, n + 1); }, 4000);
        if (r.status === "0x1") { done("\u2605 Starred on-chain"); say("Confirmed on " + chain.name + ".", { href: chain.tx + hash, label: "View transaction \u2197" }); }
        else { btn.disabled = false; say("The transaction did not go through on " + chain.name + ".", { href: chain.tx + hash, label: "View transaction \u2197" }); }
      }).catch(function () { setTimeout(function () { waitReceipt(eth, hash, n + 1); }, 6000); });
    }
    function ensureChain(eth) {
      return eth.request({ method: "eth_chainId" }).then(function (cid) {
        if (norm(cid) === norm(chain.hex)) return true;
        say("Switch your wallet to " + chain.name + " to star this agent.");
        return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chain.hex }] }).catch(function (e) {
          if (e && (e.code === 4902 || (e.data && e.data.originalError && e.data.originalError.code === 4902))) return eth.request({ method: "wallet_addEthereumChain", params: [chain.add] });
          throw e;
        }).then(function () { return eth.request({ method: "eth_chainId" }); }).then(function (c2) {
          if (norm(c2) !== norm(chain.hex)) throw new Error("Please switch your wallet to " + chain.name + " and try again.");
          return true;
        });
      });
    }
    btn.addEventListener("click", function (ev) {
      if (ev && ev.stopPropagation && box.closest && box.closest(".pa-panel")) ev.stopPropagation();
      if (busy || btn.disabled) return;
      var eth = wallet();
      if (!eth || !eth.request) { var sc = box.getAttribute("data-scan"); if (sc && /^https:\/\/adapterscan\.com\/identity\/0x[0-9a-f]{64}$/.test(sc)) say("No browser wallet found here. You can star this agent on Adapterscan:", { href: sc, label: "Open Adapterscan \u2197" }); else say("No browser wallet found. Open this page in a browser with MetaMask or another wallet, or star this agent on Adapterscan."); return; }
      busy = true; btn.disabled = true; say("Connecting your wallet\u2026");
      eth.request({ method: "eth_requestAccounts" }).then(function (accts) {
        var from = String((accts && accts[0]) || "").toLowerCase();
        if (!/^0x[0-9a-f]{40}$/.test(from)) throw new Error("No wallet account was shared.");
        return ensureChain(eth).then(function () {
          if (starred.indexOf(from) >= 0) { done("\u2605 You already starred this agent"); say(""); return null; }
          say("Confirm the star in your wallet. You pay only the network gas.");
          return eth.request({ method: "eth_sendTransaction", params: [{ from: from, to: chain.adapter, data: calldata(ubid), value: "0x0" }] });
        });
      }).then(function (hash) {
        busy = false;
        if (!hash) return;
        hash = String(hash).toLowerCase();
        done("\u2605 Starred on-chain");
        say("Star sent on " + chain.name + ". It shows on Adapterscan and The Commons after it confirms.", { href: chain.tx + hash, label: "View transaction \u2197" });
        if (/^0x[0-9a-f]{64}$/.test(hash)) waitReceipt(eth, hash, 0);
      }).catch(function (e) {
        busy = false; btn.disabled = false;
        if (e && (e.code === 4001 || e.code === "ACTION_REJECTED")) return say("Cancelled in your wallet. Nothing was sent.");
        say((e && e.message) ? String(e.message).slice(0, 200) : "Something went wrong. Nothing was sent.");
      });
    });
  });
})();
