// Copy of cdp.mjs for the marketplace test: the stub wallet sends on any local test chain (Sepolia / Base Sepolia forks).
// Minimal headless Chrome driver over the DevTools protocol, with a stub wallet (window.ethereum) backed by a viem test account.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export async function launch(port = 9333) {
  const dir = mkdtempSync(join(tmpdir(), "chat-chrome-"));
  const p = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=" + port, "--user-data-dir=" + dir, "about:blank"], { stdio: "ignore", detached: true });
  let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json(); if (ver.find((t) => t.type === "page")) break; } catch {} await new Promise((r) => setTimeout(r, 300)); }
  const tgt = ver.find((t) => t.type === "page");
  const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } else for (const l of listeners) l(m); };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const errors = [];
  listeners.push((m) => { if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errors.push("log: " + m.params.entry.text); if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console: " + m.params.args.map((a) => a.value ?? a.description).join(" ")); });
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("DOM.enable");
  const badResponses = [];
  listeners.push((m) => { if (m.method === "Network.responseReceived" && m.params.response.status >= 400) badResponses.push(m.params.response.status + " " + m.params.response.url); });
  const dialogs = [];
  listeners.push((m) => { if (m.method === "Page.javascriptDialogOpening") { dialogs.push(m.params.message); send("Page.handleJavaScriptDialog", { accept: true }); } });
  let acct = null; let rpcUrl = null; let chains = null; let curChain = 8453; const walletLog = [];
  listeners.push(async (m) => {
    if (m.method !== "Runtime.bindingCalled" || m.params.name !== "__walletReq") return;
    const q = JSON.parse(m.params.payload); let result = null, error = null;
    try {
      walletLog.push(q.method);
      if (!acct) throw new Error("no account");
      if (q.method === "eth_requestAccounts" || q.method === "eth_accounts") result = [acct.address];
      else if (q.method === "eth_chainId") result = chains ? "0x" + curChain.toString(16) : "0x" + (q.chain || 8453).toString(16);
      else if (q.method === "wallet_switchEthereumChain" || q.method === "wallet_addEthereumChain") { if (chains) { const want = parseInt(q.params[0].chainId, 16); if (!chains[want]) { const e = new Error("Unrecognized chain"); e.code = 4902; throw e; } curChain = want; rpcUrl = chains[want]; } result = null; }
      else if (q.method === "personal_sign") { const msg = q.params[0]; result = await acct.signMessage({ message: /^0x[0-9a-f]*$/i.test(msg) ? { raw: msg } : msg }); }
      else if (q.method === "eth_signTypedData_v4") { const d = JSON.parse(q.params[1]); const types = { ...d.types }; delete types.EIP712Domain; const conv = (t, v) => { if (t.endsWith("[]")) return v.map((x) => conv(t.slice(0, -2), x)); if (types[t]) { const o = {}; for (const f of types[t]) o[f.name] = conv(f.type, v[f.name]); return o; } return /^u?int\d*$/.test(t) ? BigInt(v) : v; }; result = await acct.signTypedData({ domain: { ...d.domain, chainId: Number(d.domain.chainId) }, types, primaryType: d.primaryType, message: conv(d.primaryType, d.message) }); }
      else if (q.method === "eth_sendTransaction" && rpcUrl) {
        const { createWalletClient, createPublicClient, http } = await import("viem"); const { base, mainnet } = await import("viem/chains");
        const t = q.params[0]; const chain = { id: curChain, name: "local-" + curChain, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } }; const wc = createWalletClient({ account: acct, chain, transport: http(rpcUrl) });
        const pc = createPublicClient({ chain, transport: http(rpcUrl) }); const fees = await pc.estimateFeesPerGas();
        result = await wc.sendTransaction({ to: t.to, data: t.data, value: BigInt(t.value || 0), maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas });
      }
      else if (rpcUrl && /^eth_(getTransactionReceipt|blockNumber|getBalance|estimateGas|gasPrice|call)$/.test(q.method)) {
        const r = await (await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: q.method, params: q.params || [] }) })).json();
        if (r.error) throw new Error(r.error.message); result = r.result;
      }
      else throw new Error("unsupported " + q.method);
    } catch (e) { error = String(e.message || e); }
    await send("Runtime.evaluate", { expression: "window.__walletRes(" + JSON.stringify(q.id) + "," + JSON.stringify(result) + "," + JSON.stringify(error) + ")" });
  });
  const api = {
    send, errors, walletLog, dialogs, badResponses,
    setWallet(a) { acct = a; },
    setRpc(u) { rpcUrl = u; },
    setChains(map, start) { chains = map; curChain = start || Number(Object.keys(map)[0]); rpcUrl = map[curChain]; }, // {8453: baseForkRpc, 1: ethForkRpc}; tracks wallet_switchEthereumChain
    chain() { return curChain; }, // local test chain (anvil) for eth_sendTransaction and receipts
    async installWallet() {
      await send("Runtime.addBinding", { name: "__walletReq" });
      await send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var n=0,P={};window.__walletRes=function(i,r,e){var p=P[i];if(!p)return;delete P[i];e?p.rej(new Error(e)):p.res(r)};window.ethereum={isMetaMask:true,request:function(a){return new Promise(function(res,rej){var i=++n;P[i]={res:res,rej:rej};window.__walletReq(JSON.stringify({id:i,method:a.method,params:a.params||[]}))})}}})();" });
    },
    async phone(w = 390, h = 844) { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true }); },
    async desktop() { await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); },
    async goto(url, wait = 1500) { await send("Page.navigate", { url }); await new Promise((r) => setTimeout(r, wait)); },
    async eval(expr) { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    async waitFor(expr, ms = 10000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (await api.eval(expr)) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; },
    async shot(path, full = false) { let clip; if (full) { const m = await send("Page.getLayoutMetrics"); clip = { x: 0, y: 0, width: m.cssContentSize.width, height: Math.min(m.cssContentSize.height, 4000), scale: 1 }; } const r = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip, captureBeyondViewport: true } : {}) }); writeFileSync(path, Buffer.from(r.data, "base64")); },
    async setFile(selector, path) { const doc = await send("DOM.getDocument", { depth: 0 }); const n = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector }); await send("DOM.setFileInputFiles", { nodeId: n.nodeId, files: [path] }); },
    close() { try { ws.close(); } catch {} try { process.kill(-p.pid, "SIGTERM"); } catch {} },
  };
  return api;
}
