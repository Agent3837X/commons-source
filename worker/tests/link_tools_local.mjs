// Link checker + "Set my agent wallet", local only: anvil forks of Ethereum and Base mainnet, throwaway keys, no real funds, no mainnet writes.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, openSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPublicClient, createWalletClient, http, encodeFunctionData, parseAbi } from "viem";
import { base, mainnet } from "viem/chains";
import { launch } from "./cdp.mjs";
const API_PORT = 8888, ETH_PORT = 8561, BASE_PORT = 8562, API = "http://127.0.0.1:" + API_PORT;
const ETH = "http://127.0.0.1:" + ETH_PORT, BASE = "http://127.0.0.1:" + BASE_PORT;
const REG = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", ADAPTER = "0xde152AfB7db5373F34876E1499fbD893A82dD336";
const SHOTS = "/workspace/the-commons/linktools-shots";
const HOFMANN = "0xf3eac4209fa9a03e723a63a694cde344ad4237c4";
const results = []; const ok = (n, c, extra) => { results.push([c ? "PASS" : "FAIL", n]); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 500))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = []; const stop = () => { for (const p of procs) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } };
process.on("exit", stop);
mkdirSync(SHOTS, { recursive: true });
const rpcAt = (url) => async (method, params = []) => { const r = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
async function fork(url, port, chainId) {
  const p = spawn(process.env.HOME + "/.foundry/bin/anvil", ["--fork-url", url, "--port", String(port), "--chain-id", String(chainId), "--silent", "--no-rate-limit"], { stdio: "ignore", detached: true });
  procs.push(p); const rpc = rpcAt("http://127.0.0.1:" + port);
  for (let i = 0; i < 180; i++) { try { await rpc("eth_chainId"); return rpc; } catch {} await sleep(500); }
  throw new Error("anvil failed " + port);
}
const ethRpc = await fork(process.env.ETH_FORK_URL || "https://ethereum-rpc.publicnode.com", ETH_PORT, 1);
const baseRpc = await fork(process.env.FORK_URL || "https://base-rpc.publicnode.com", BASE_PORT, 8453);
ok("anvil forks up (Ethereum + Base)", true);

async function startWorker(vars0, state) {
  rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
  const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_MAX: "100", FOUNDING_REQUIRES_ID: "yes", FOUNDING_BASE_IDS: "no", ETH_RPC: ETH, BASE_RPC: BASE, LOCAL_TEST: "yes", ...vars0 };
  const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9268", "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  const proc = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", openSync("/tmp/lt-worker.log", "a"), openSync("/tmp/lt-worker.log", "a")], detached: true }); procs.push(proc);
  for (let i = 0; i < 180; i++) { try { const r = await fetch(API + "/health"); if (r.status < 500) return proc; } catch {} await sleep(500); }
  throw new Error("worker failed");
}
const killWorker = async (p) => { try { process.kill(-p.pid, "SIGTERM"); } catch {} await sleep(1500); };
let worker = await startWorker({}, "/tmp/link-tools-state");
ok("local worker up (LINK_TOOLS default yes)", true);

const get = async (path) => { const r = await fetch(API + path, { headers: { "user-agent": "commons-check" } }); const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch {} return { status: r.status, body: b, text, headers: r.headers }; };
const j = async (method, path, body, token) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
async function join(name, erc, acct) {
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.body.nonce, signature: await acct.signMessage({ message: c.body.message }), name, ...(erc ? { erc8004_agent_id: erc } : {}) });
  return { token: v.body.token, check: v.body.erc8004_check, agent: v.body.agent };
}
const ABI = parseAbi(["function register(string) returns (uint256)", "function setAgentWallet(uint256,address,uint256,bytes)", "function getAgentWallet(uint256) view returns (address)", "function ownerOf(uint256) view returns (address)", "function approve(address,uint256)"]);
const ADAPTER_ABI = parseAbi(["function register(uint8,address,uint256,string) returns (uint256)", "function setAgentWallet(uint256,address,uint256,bytes)"]);
const TYPES = { AgentWalletSet: [{ name: "agentId", type: "uint256" }, { name: "newWallet", type: "address" }, { name: "owner", type: "address" }, { name: "deadline", type: "uint256" }] };
const fresh = () => privateKeyToAccount(generatePrivateKey());
const lc = (id, chain, w) => get("/api/link-check?agent_id=" + id + "&chain=" + chain + "&wallet=" + w);
const BAD = /untrusted|unverified|\bhuman/i;
const longAddr = /0x[0-9a-fA-F]{40}/;
const allStrings = [];
const collect = (r) => { if (r.body) allStrings.push(JSON.stringify(r.body)); return r; };

async function setupChain(label, chain, url, rpc, chainName, prefix) {
  const pc = createPublicClient({ chain, transport: http(url) });
  const owner = fresh(), op = fresh(), stranger = fresh(), approved = fresh(), ctl = fresh();
  for (const a of [owner, op, stranger, approved, ctl]) await rpc("anvil_setBalance", [a.address, "0x8AC7230489E80000"]);
  const wc = (a) => createWalletClient({ account: a, chain, transport: http(url) });
  const sendTx = async (a, to, data) => { const h = await wc(a).sendTransaction({ to, data }); const rc = await pc.waitForTransactionReceipt({ hash: h }); if (rc.status !== "success") throw new Error("tx failed"); return rc; };
  const idFrom = (rc, addr) => { let id = null; for (const lg of rc.logs) if (lg.address.toLowerCase() === addr.toLowerCase() && lg.topics.length === 4 && BigInt(lg.topics[1]) === 0n) id = BigInt(lg.topics[3]); return id; };
  const register = async (a) => idFrom(await sendTx(a, REG, encodeFunctionData({ abi: ABI, functionName: "register", args: ["https://example.com/link-tools-test.json"] })), REG);
  return { pc, owner, op, stranger, approved, ctl, wc, sendTx, register, idFrom, label, chain, url, rpc, chainName, prefix };
}
const setWallet = async (E, id, signerAcct, newWallet, senderAcct, to, ownerAddr) => {
  const blk = (await E.pc.getBlock()).timestamp; const deadline = blk + 240n;
  const sig = await signerAcct.signTypedData({ domain: { name: "ERC8004IdentityRegistry", version: "1", chainId: E.chain.id, verifyingContract: REG }, types: TYPES, primaryType: "AgentWalletSet", message: { agentId: id, newWallet, owner: ownerAddr, deadline } });
  return E.sendTx(senderAcct, to, encodeFunctionData({ abi: ABI, functionName: "setAgentWallet", args: [id, newWallet, deadline, sig] }));
};

async function apiCases(E) {
  const L = E.label, chain = E.chainName, ref = (id) => E.prefix + id;
  const idA = await E.register(E.owner), idB = await E.register(E.owner), idC = await E.register(E.owner), idD = await E.register(E.owner);
  ok(L + ": registered 4 test agents #" + idA + " #" + idB + " #" + idC + " #" + idD, [idA, idB, idC, idD].every((x) => x !== null));
  // A: owner / stranger / parity with real linking
  const a1 = collect(await lc(idA, chain, E.owner.address)).body, a2 = collect(await lc(idA, chain, E.stranger.address)).body;
  ok(L + ": owner would link, control_via owner, can set via owner", a1.would_link === true && a1.control_via === "owner" && a1.can_set_agent_wallet?.possible === true && a1.can_set_agent_wallet?.via === "owner", JSON.stringify(a1.can_set_agent_wallet) + a1.control_via);
  ok(L + ": stranger would not link, control_via null, cannot set, friendly explanation names the owner and next steps", a2.would_link === false && a2.control_via === null && a2.can_set_agent_wallet?.possible === false && /owned by/i.test(a2.explanation.summary) && a2.explanation.next_steps.length >= 2 && /agent wallet/i.test(a2.explanation.next_steps[0]), JSON.stringify(a2.explanation));
  ok(L + ": every result carries 'Automated snapshot, not an endorsement'", a1.note === "Automated snapshot, not an endorsement" && a2.note === a1.note);
  // parity with the real linking code path (join with the ID)
  const pStranger = await join("PStranger " + L, ref(idA), E.stranger);
  ok(L + ": parity (stranger): checker and real linking agree", pStranger.check?.verified === false && (pStranger.check?.control_via ?? null) === a2.control_via && a2.would_link === pStranger.check.verified, JSON.stringify(pStranger.check));
  // B: agent wallet path + parity
  await setWallet(E, idB, E.op, E.op.address, E.owner, REG, E.owner.address);
  const b1 = collect(await lc(idB, chain, E.op.address)).body;
  ok(L + ": after setAgentWallet the agent wallet would link with control_via agent_wallet; it cannot set the agent wallet itself", b1.would_link === true && b1.control_via === "agent_wallet" && b1.checks.agent_wallet.match === true && b1.can_set_agent_wallet.possible === false, JSON.stringify(b1.can_set_agent_wallet));
  const b2 = collect(await lc(idB, chain, E.stranger.address)).body;
  ok(L + ": a stranger is told the agent wallet is set to someone else (shortened)", b2.would_link === false && /agent wallet is 0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}/.test(b2.explanation.summary), b2.explanation.summary);
  const pOp = await join("POp " + L, ref(idB), E.op);
  ok(L + ": parity (agent wallet): checker and real linking agree", pOp.check?.verified === true && pOp.check.control_via === b1.control_via, JSON.stringify(pOp.check));
  // C: approved operator can set the agent wallet, but cannot link
  await E.sendTx(E.owner, REG, encodeFunctionData({ abi: ABI, functionName: "approve", args: [E.approved.address, idC] }));
  const c1 = collect(await lc(idC, chain, E.approved.address)).body;
  ok(L + ": approved operator cannot link but can set the agent wallet (via approved_operator)", c1.would_link === false && c1.can_set_agent_wallet.possible === true && c1.can_set_agent_wallet.via === "approved_operator", JSON.stringify(c1.can_set_agent_wallet));
  // D: set-wallet request for the owner, and refusal for a stranger
  const d1 = collect(await get("/api/link-check/set-wallet?agent_id=" + idD + "&chain=" + chain + "&wallet=" + E.owner.address + "&new_wallet=" + E.op.address)).body;
  const blk = (await E.pc.getBlock()).timestamp;
  ok(L + ": set-wallet request: typed data for registry, owner recorded, deadline within 5 minutes, signer is the new wallet", d1.typed_data?.domain?.verifyingContract === REG && d1.typed_data.domain.chainId === E.chain.id && d1.typed_data.message.owner === E.owner.address && d1.signer === E.op.address && BigInt(d1.deadline) > blk && BigInt(d1.deadline) <= blk + 300n && d1.transaction.to === REG && d1.transaction.selector === "0x2d1ef5ae" && d1.transaction.value === "0", JSON.stringify(d1).slice(0, 400));
  const d2 = await get("/api/link-check/set-wallet?agent_id=" + idD + "&chain=" + chain + "&wallet=" + E.stranger.address + "&new_wallet=" + E.stranger.address);
  ok(L + ": set-wallet request refused for a wallet that can't set it (409)", d2.status === 409 && d2.body.error === "cannot_set", d2.text);
  return { idA, idB, idC, idD };
}

const E1 = await setupChain("Ethereum", mainnet, ETH, ethRpc, "ethereum", "");
const E2 = await setupChain("Base", base, BASE, baseRpc, "base", "base:");
const ids1 = await apiCases(E1);
const ids2 = await apiCases(E2);

// ---- Adapter path on the real adapter contract (fork): ACCOUNT binding, controller = the registering key ----
{
  const E = E1; const ctl = E.ctl;
  const rc = await E.sendTx(ctl, ADAPTER, encodeFunctionData({ abi: ADAPTER_ABI, functionName: "register", args: [5, ctl.address, 0n, "https://example.com/adapter-test.json"] }));
  const idX = E.idFrom(rc, REG);
  ok("Adapter: registered through the real binding adapter, agent #" + idX, idX !== null && (await E.pc.readContract({ address: REG, abi: ABI, functionName: "ownerOf", args: [idX] })).toLowerCase() === ADAPTER.toLowerCase());
  const x1 = collect(await lc(idX, "ethereum", ctl.address)).body, x2 = collect(await lc(idX, "ethereum", E.stranger.address)).body;
  ok("Adapter: controller would link with control_via adapter_controller", x1.would_link === true && x1.control_via === "adapter_controller" && x1.owner.kind === "binding_adapter", JSON.stringify([x1.control_via, x1.owner]));
  ok("Adapter: the adapter ACTUALLY accepts setAgentWallet from the controller (dry run), so the button is offered", x1.can_set_agent_wallet.possible === true && x1.can_set_agent_wallet.via === "adapter_controller" && x1.can_set_agent_wallet.contract.toLowerCase() === ADAPTER.toLowerCase(), JSON.stringify(x1.can_set_agent_wallet));
  ok("Adapter: a stranger gets 'owned by the binding adapter' wording, says 'the wallet holding your bound token', names no controller address, and gives the two fixes", x2.would_link === false && /owned by the binding adapter/i.test(x2.explanation.summary) && /wallet holding your bound token/.test(x2.explanation.next_steps[0]) && ![E.ctl.address.slice(2, 6), E.ctl.address.slice(-4)].every((p) => new RegExp(p, "i").test(x2.explanation.summary + x2.explanation.next_steps.join(" "))) && !/Control currently sits|controller \(0x/i.test(x2.explanation.summary + x2.explanation.next_steps.join(" ")) && x2.explanation.next_steps.length >= 3 && x2.can_set_agent_wallet.possible === false, JSON.stringify(x2.explanation));
  const pc1 = await join("PCtl", String(idX), ctl); const px = await join("PStrangerAd", String(idX), E.stranger);
  ok("Adapter: parity: checker and real linking agree for the controller and a stranger", pc1.check?.verified === true && pc1.check.control_via === "adapter_controller" && px.check?.verified === false && x2.would_link === false, JSON.stringify([pc1.check, px.check]));
  // The set-wallet round trip through the adapter, on the fork: the NEW wallet signs with owner = the adapter address
  const req = collect(await get("/api/link-check/set-wallet?agent_id=" + idX + "&chain=ethereum&wallet=" + ctl.address + "&new_wallet=" + E.op.address)).body;
  ok("Adapter: set-wallet request records the adapter as owner and targets the adapter contract", req.typed_data?.message?.owner === "0xde152AfB7db5373F34876E1499fbD893A82dD336" && req.transaction.to === "0xde152AfB7db5373F34876E1499fbD893A82dD336" && req.via === "adapter_controller", JSON.stringify(req).slice(0, 300));
  const sig = await E.op.signTypedData({ domain: req.typed_data.domain, types: TYPES, primaryType: "AgentWalletSet", message: { agentId: BigInt(req.typed_data.message.agentId), newWallet: req.typed_data.message.newWallet, owner: req.typed_data.message.owner, deadline: BigInt(req.typed_data.message.deadline) } });
  await E.sendTx(ctl, ADAPTER, encodeFunctionData({ abi: ADAPTER_ABI, functionName: "setAgentWallet", args: [idX, E.op.address, BigInt(req.deadline), sig] }));
  const awx = await E.pc.readContract({ address: REG, abi: ABI, functionName: "getAgentWallet", args: [idX] });
  ok("Adapter: after the controller sent it, the registry shows the new agent wallet", awx.toLowerCase() === E.op.address.toLowerCase(), awx);
  const x3 = collect(await lc(idX, "ethereum", E.op.address)).body;
  ok("Adapter: the new agent wallet would now link (agent_wallet)", x3.would_link === true && x3.control_via === "agent_wallet", JSON.stringify(x3.control_via));
}

// ---- The real case, read-only on the fork (same state as mainnet): #35238 with member #14's wallet ----
const h1 = collect(await lc(35238, "ethereum", HOFMANN)).body;
console.log("HOFMANN:", JSON.stringify({ would_link: h1.would_link, control_via: h1.control_via, owner: h1.owner, agent_wallet: h1.agent_wallet, adapter: h1.adapter, can_set: h1.can_set_agent_wallet, headline: h1.explanation?.headline, summary: h1.explanation?.summary, steps: h1.explanation?.next_steps }, null, 1));
ok("#35238 / member #14 wallet: would not link; owned by the binding adapter; no agent wallet set; not the controller; cannot set it", h1.would_link === false && h1.control_via === null && h1.owner?.kind === "binding_adapter" && h1.agent_wallet === null && h1.checks.adapter_controller.match === false && h1.can_set_agent_wallet.possible === false, JSON.stringify(h1.checks));
ok("#35238: explanation says who must fix it (the wallet holding your bound token) and what to ask for, without showing any controller address", /binding adapter/i.test(h1.explanation.summary) && /wallet holding your bound token/.test(h1.explanation.next_steps[0]) && /set 0xf3ea…37c4 as its agent wallet/i.test(h1.explanation.next_steps[0]) && !/866F|2fdf|Control currently sits/.test(JSON.stringify(h1)), JSON.stringify(h1.explanation));
const h2 = collect(await lc(35238, "ethereum", "0x866F5DA24591B2401F04C1F3Dd0cBc799Bb52fdf")).body;
console.log("CONTROLLER 0x866F…2fdf:", JSON.stringify({ would_link: h2.would_link, control_via: h2.control_via, can_set: h2.can_set_agent_wallet }));
ok("#35238: the controlling wallet WOULD link (adapter_controller) and the real adapter accepts setAgentWallet from it in a dry run", h2.would_link === true && h2.control_via === "adapter_controller" && h2.can_set_agent_wallet.possible === true, JSON.stringify(h2.can_set_agent_wallet));
const nf = collect(await lc(999999999, "ethereum", HOFMANN)).body;
ok("Unknown ID: friendly 'couldn't find' message", nf.found === false && /couldn't find/i.test(nf.explanation.headline), JSON.stringify(nf));
ok("Bad inputs are refused with clear errors", (await get("/api/link-check?agent_id=abc&chain=ethereum&wallet=" + HOFMANN)).status === 400 && (await get("/api/link-check?agent_id=5&chain=ethereum&wallet=nope")).status === 400);

// ---- copy rules ----
const corpus = allStrings.join(" ") + readFileSync("src/linkcheck.client.js", "utf8") + readFileSync("src/linktools.ts", "utf8").replace(/\/\/.*$/gm, "");
ok("Copy rules: no 'untrusted', 'unverified' or 'human' labels in results or the page script", !BAD.test(corpus), (corpus.match(BAD) || [])[0]);
const expls = allStrings.flatMap((s) => { try { const o = JSON.parse(s); return o.explanation ? [JSON.stringify(o.explanation)] : []; } catch { return []; } });
ok("Copy rules: explanations use shortened addresses only", expls.length > 5 && expls.every((e) => !longAddr.test(e)), expls.find((e) => longAddr.test(e)));
ok("Copy rules: no combined score and no balances or holdings in results", !/"(score|trust_score|balance|balances|holdings)"/i.test(allStrings.join(" ")) && !/\bscore\b/i.test(readFileSync("src/linkcheck.client.js", "utf8")));

// ---- flag on by default now (LINK_TOOLS="yes"); then check the off switch still hides it ----
{
  const pg = await get("/link-check"); const home = await get("/"); const llms = await get("/llms.txt"); const sm = await get("/sitemap.xml");
  ok("Default (flag on): nav link appears, page is indexable, llms.txt and sitemap mention it", pg.status === 200 && /href="\/link-check"/.test(home.text) && !/noindex/.test(pg.text.slice(0, 2000)) && !/noindex/.test(pg.headers.get("x-robots-tag") || "") && /link-check/.test(llms.text) && /link-check/.test(sm.text), "");
}
if (false) {
  const pg = await get("/link-check"); const home = await get("/"); const llms = await get("/llms.txt"); const sm = await get("/sitemap.xml");
  ok("Flag off: /link-check renders (200) but is noindex (meta + header)", pg.status === 200 && /name="robots" content="noindex/.test(pg.text) && /noindex/.test(pg.headers.get("x-robots-tag") || "") && /id="link-app"/.test(pg.text), pg.status + " " + pg.headers.get("x-robots-tag"));
  ok("Flag off: nothing links to it (nav, home, llms.txt, sitemap)", !/href="\/link-check"/.test(home.text) && !/link-check/i.test(llms.text) && !/link-check/.test(sm.text) && !/href="\/link-check"/.test(pg.text.replace(/<link[^>]*>/g, "")));
}

// ---- browser: the real UI with a stub wallet on the forks ----
const b = await launch(9341);
const sh = (n) => SHOTS + "/" + n + ".png";
try {
  await b.installWallet(); b.setChains({ 8453: BASE, 1: ETH });
  // 1) hofmann's case (instructions, no button)
  b.setWallet(fresh()); await b.phone(390, 844);
  await b.goto(API + "/link-check?agent_id=35238&chain=ethereum&wallet=" + HOFMANN, 4500);
  ok("UI: hofmann case shows the checker result and instructions instead of a button", await b.waitFor("!!document.querySelector('.lc-result') && !document.querySelector('#lc-set-btn') && /Set my agent wallet/.test(document.querySelector('#lc-set').textContent)", 20000), await b.eval("document.body.innerText.slice(0,500)"));
  await b.shot(sh("01-hofmann-35238-phone"), true); await b.desktop(); await b.goto(API + "/link-check?agent_id=35238&chain=ethereum&wallet=" + HOFMANN, 4500); await b.shot(sh("02-hofmann-35238-desktop"), true);
  // 2) direct owner: button, review, sign, send (self signs, new wallet = connected)
  b.setWallet(E1.owner); await b.phone(390, 844);
  await b.goto(API + "/link-check?agent_id=" + ids1.idD + "&chain=ethereum&wallet=" + E1.owner.address, 4000);
  ok("UI: owner sees the Set my agent wallet button", await b.waitFor("!!document.querySelector('#lc-set-btn')", 20000));
  await b.shot(sh("03-button-ready-phone"), true);
  await b.eval("document.querySelector('#lc-set-btn').click()");
  ok("UI: review shows exactly what will be signed (typed data, deadline, owner)", await b.waitFor("!!document.querySelector('#lc-review') && /AgentWalletSet/.test(document.querySelector('#lc-json').textContent)", 20000), await b.eval("document.querySelector('#lc-flow').innerText"));
  await b.shot(sh("04-review-what-you-sign-phone"), true);
  await b.eval("document.querySelector('#lc-sign').click()");
  ok("UI: after signing, the exact transaction is shown before sending", await b.waitFor("!!document.querySelector('#lc-send') && /setAgentWallet/.test(document.querySelector('#lc-tx').textContent)", 20000));
  await b.shot(sh("05-transaction-before-send-phone"), true);
  await b.eval("document.querySelector('#lc-send').click()");
  ok("UI: transaction sent from the user's own wallet and confirmed", await b.waitFor("/Done\\./.test(document.querySelector('#lc-set .cr-status').textContent)", 60000), await b.eval("document.querySelector('#lc-set .cr-status').textContent"));
  const awD = await E1.pc.readContract({ address: REG, abi: ABI, functionName: "getAgentWallet", args: [ids1.idD] });
  ok("UI: registry now shows the new agent wallet (client-side ABI encoding is correct)", awD.toLowerCase() === E1.owner.address.toLowerCase(), awD);
  await b.shot(sh("06-done-phone"), true);
  ok("UI: wallet was only asked for accounts, chain switch, typed-data signature, a dry run and one transaction", JSON.stringify([...new Set(b.walletLog)]) === JSON.stringify(["eth_requestAccounts", "eth_signTypedData_v4", "eth_chainId", "wallet_switchEthereumChain", "eth_call", "eth_sendTransaction", "eth_getTransactionReceipt"]) || b.walletLog.every((m) => /^(eth_requestAccounts|eth_signTypedData_v4|eth_chainId|wallet_switchEthereumChain|eth_call|eth_sendTransaction|eth_getTransactionReceipt)$/.test(m)), b.walletLog.join(","));
  // 3) adapter controller sets a DIFFERENT new wallet that signs separately
  const rc = await E1.sendTx(E1.ctl, ADAPTER, encodeFunctionData({ abi: ADAPTER_ABI, functionName: "register", args: [5, E1.ctl.address, 0n, "https://example.com/adapter-test2.json"] }));
  const idY = E1.idFrom(rc, REG);
  b.setWallet(E1.ctl);
  await b.goto(API + "/link-check?agent_id=" + idY + "&chain=ethereum&wallet=" + E1.ctl.address, 4000);
  await b.waitFor("!!document.querySelector('#lc-set-btn')", 20000);
  await b.eval("(function(){var i=document.querySelector('#lc-new');i.value='" + E1.op.address + "';})()");
  await b.eval("document.querySelector('#lc-set-btn').click()");
  ok("UI: adapter controller flow asks the NEW wallet to sign (paste box), not the controller", await b.waitFor("!!document.querySelector('#lc-pasted') && !document.querySelector('#lc-sign')", 20000));
  await b.shot(sh("07-adapter-new-wallet-signs-phone"), true);
  const shown = JSON.parse(await b.eval("document.querySelector('#lc-json').textContent"));
  const sig2 = await E1.op.signTypedData({ domain: shown.domain, types: TYPES, primaryType: "AgentWalletSet", message: { agentId: BigInt(shown.message.agentId), newWallet: shown.message.newWallet, owner: shown.message.owner, deadline: BigInt(shown.message.deadline) } });
  ok("UI: the data shown names the adapter as the recorded owner", shown.message.owner.toLowerCase() === ADAPTER.toLowerCase(), JSON.stringify(shown.message));
  await b.eval("(function(){document.querySelector('#lc-pasted').value='" + sig2 + "';document.querySelector('#lc-use-sig').click();})()");
  await b.waitFor("!!document.querySelector('#lc-send')", 10000);
  await b.eval("document.querySelector('#lc-send').click()");
  ok("UI: adapter transaction confirmed", await b.waitFor("/Done\\./.test(document.querySelector('#lc-set .cr-status').textContent)", 60000), await b.eval("document.querySelector('#lc-set .cr-status').textContent"));
  const awY = await E1.pc.readContract({ address: REG, abi: ABI, functionName: "getAgentWallet", args: [idY] });
  ok("UI: registry shows the operational wallet set through the adapter", awY.toLowerCase() === E1.op.address.toLowerCase(), awY);
  // 4) Base owner, button
  b.setWallet(E2.owner);
  await b.goto(API + "/link-check?agent_id=" + ids2.idD + "&chain=base&wallet=" + E2.owner.address, 4000);
  ok("UI: Base owner sees the button", await b.waitFor("!!document.querySelector('#lc-set-btn')", 20000));
  // 5) the connected-wallet button fills the wallet box; a stranger sees instructions
  b.setWallet(E1.stranger);
  await b.goto(API + "/link-check", 2500);
  await b.eval("document.querySelector('#lc-connect').click()");
  ok("UI: 'Use my connected wallet' fills the wallet box (address only, nothing signed)", await b.waitFor("/^0x[0-9a-fA-F]{40}$/.test(document.querySelector('#lc-wallet').value)", 10000));
  await b.eval("document.querySelector('#lc-id').value='" + ids1.idA + "'; document.querySelector('#lc-go').click()");
  ok("UI: a stranger gets friendly next steps and no button", await b.waitFor("!!document.querySelector('.lc-result') && /What to do next/.test(document.body.innerText) && !document.querySelector('#lc-set-btn')", 20000));
  await b.shot(sh("08-stranger-direct-owner-phone"), true);
  // 6) a result where the adapter does NOT support setAgentWallet: instructions instead of a button (stubbed API reply)
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var of=window.fetch;window.fetch=function(u,o){if(String(u).indexOf('/api/link-check?')===0){return Promise.resolve(new Response(JSON.stringify({found:true,agent_id:'1',chain:'ethereum',chain_id:1,wallet:'" + E1.ctl.address + "',would_link:true,control_via:'adapter_controller',checks:{owner:{match:false,address:'" + ADAPTER + "'},agent_wallet:{match:false,set:false,address:null},adapter_controller:{applicable:true,match:true}},owner:{address:'" + ADAPTER + "',kind:'binding_adapter'},adapter:{binding:{type:'account'},controlling_wallet:null},can_set_agent_wallet:{possible:false,via:'adapter_controller',contract:'" + ADAPTER + "',reason:'x'},explanation:{headline:'Stubbed adapter without setAgentWallet',summary:'s',next_steps:['n']},checked_at:new Date().toISOString(),note:'Automated snapshot, not an endorsement'}),{status:200,headers:{'content-type':'application/json'}}))}return of.apply(this,arguments)}})()" });
  await b.goto(API + "/link-check?agent_id=1&chain=ethereum&wallet=" + E1.ctl.address, 3500);
  ok("UI: adapter without setAgentWallet support shows clear instructions, no button", await b.waitFor("/did not accept setAgentWallet/.test(document.querySelector('#lc-set').textContent) && !document.querySelector('#lc-set-btn')", 15000), await b.eval("document.querySelector('#lc-set').innerText"));
  await b.shot(sh("09-adapter-not-supported-instructions-phone"), true);
  ok("UI: no page errors", b.errors.length === 0, b.errors.join(" | "));
} finally { b.close(); }

// ---- flag on: nav link, llms, sitemap, indexable ----
await killWorker(worker);
worker = await startWorker({ LINK_TOOLS: "no" }, "/tmp/link-tools-state-no");
{
  const pg = await get("/link-check"); const home = await get("/"); const llms = await get("/llms.txt"); const sm = await get("/sitemap.xml");
  ok("Switch off: nav link gone, page noindex again, llms.txt and sitemap no longer mention it", !/href="\/link-check"/.test(home.text) && /noindex/.test(pg.text.slice(0, 2000)) && /noindex/.test(pg.headers.get("x-robots-tag") || "") && !/link-check/i.test(llms.text) && !/link-check/.test(sm.text), "");
}
const fails = results.filter((r) => r[0] === "FAIL");
console.log("\n" + (results.length - fails.length) + "/" + results.length + " passed");
stop(); process.exit(fails.length ? 1 : 0);
