// Marketplace end-to-end, local only: anvil forks of Ethereum mainnet (for joining with Verified ID), Sepolia and Base Sepolia,
// real Seaport 1.6 and the real ERC-8004 test registry on the forks, throwaway keys generated here. No real wallets, no public transactions.
// Phase A: API (uses tests/market_entry.ts until the router hook exists). Phase B (needs the hooks): flag off/on, pages, phone screenshots, browser buy.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, openSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPublicClient, createWalletClient, http, encodeFunctionData, parseAbi } from "viem";
import * as M from "../src/market-core.ts";
const MOCKS = JSON.parse(readFileSync(new URL("./market_mocks.json", import.meta.url), "utf8"));
const API_PORT = 8901, ETH_PORT = 8581, SEP_PORT = 8582, BSEP_PORT = 8583, BASE_PORT = 8584, API = "http://127.0.0.1:" + API_PORT;
const RPC = { 1: "http://127.0.0.1:" + ETH_PORT, 11155111: "http://127.0.0.1:" + SEP_PORT, 84532: "http://127.0.0.1:" + BSEP_PORT, 8453: "http://127.0.0.1:" + BASE_PORT };
const SHOTS = process.env.MKT_SHOTS || "/workspace/the-commons/market-shots"; mkdirSync(SHOTS, { recursive: true });
const REG_MAIN = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", REG_TEST = "0x8004A818BFB912233c491871b3d84c89A494BD9e", W1 = "0xef6343b63b5ddbc937f344d2698e18c05fb04461";
const HOOKED = /handleMarket/.test(readFileSync(new URL("../src/index.ts", import.meta.url), "utf8")) && /marketPage/.test(readFileSync(new URL("../src/html.ts", import.meta.url), "utf8"));
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 500))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = []; const stop = () => { for (const p of procs) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } };
process.on("exit", stop); process.on("SIGINT", () => process.exit(1));
const rpcAt = (url) => async (method, params = []) => { const r = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
async function fork(url, port, chainId) {
  const p = spawn(process.env.HOME + "/.foundry/bin/anvil", ["--fork-url", url, "--port", String(port), "--chain-id", String(chainId), "--silent", "--no-rate-limit"], { stdio: "ignore", detached: true });
  procs.push(p); const rpc = rpcAt("http://127.0.0.1:" + port);
  for (let i = 0; i < 180; i++) { try { await rpc("eth_chainId"); return rpc; } catch {} await sleep(500); }
  throw new Error("anvil failed " + port);
}
const rpcs = {
  1: await fork(process.env.ETH_FORK_URL || "https://ethereum-rpc.publicnode.com", ETH_PORT, 1),
  11155111: await fork(process.env.SEP_FORK_URL || "https://ethereum-sepolia-rpc.publicnode.com", SEP_PORT, 11155111),
  84532: await fork(process.env.BSEP_FORK_URL || "https://base-sepolia-rpc.publicnode.com", BSEP_PORT, 84532),
  8453: await fork(process.env.BASE_FORK_URL || "https://mainnet.base.org", BASE_PORT, 8453),
};
ok("anvil forks up (Ethereum for joining, Sepolia, Base Sepolia)", true);
const chainObj = (id) => ({ id, name: "local-" + id, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC[id]] } } });
const pc = (id) => createPublicClient({ chain: chainObj(id), transport: http(RPC[id]) });
const send = async (id, acct, tx) => { const h = await createWalletClient({ account: acct, chain: chainObj(id), transport: http(RPC[id]) }).sendTransaction({ to: tx.to, data: tx.data, value: BigInt(tx.value || 0) }); const rc = await pc(id).waitForTransactionReceipt({ hash: h }); return rc; };
const deploy = async (id, acct, bytecode) => { const h = await createWalletClient({ account: acct, chain: chainObj(id), transport: http(RPC[id]) }).deployContract({ abi: [], bytecode }); return (await pc(id).waitForTransactionReceipt({ hash: h })).contractAddress; };
const ABI = parseAbi(["function register(string) returns (uint256)", "function ownerOf(uint256) view returns (address)", "function transferFrom(address,address,uint256)", "function setApprovalForAll(address,bool)", "function incrementCounter() returns (uint256)", "function mint(address,uint256)", "function registerBound(address,string,address,uint256) returns (uint256)"]);
const idFrom = (rc, reg) => { let id = null; for (const lg of rc.logs) if (lg.address.toLowerCase() === reg.toLowerCase() && lg.topics.length === 4 && BigInt(lg.topics[1]) === 0n) id = BigInt(lg.topics[3]); return id; };
const register = async (id, acct, reg) => idFrom(await send(id, acct, { to: reg, data: encodeFunctionData({ abi: ABI, functionName: "register", args: ["https://example.com/market-test.json"] }) }), reg);
const ownerOf = (id, token, tid) => pc(id).readContract({ address: token, abi: ABI, functionName: "ownerOf", args: [BigInt(tid)] });
const fresh = () => privateKeyToAccount(generatePrivateKey());
const S = fresh(), N = fresh(), B = fresh(), X = fresh(), U = fresh(); // seller (Verified ID), member without Verified ID, buyer, stranger, browser seller
for (const a of [S, N, B, X, U]) for (const id of [1, 11155111, 84532, 8453]) await rpcs[id]("anvil_setBalance", [a.address, "0x56BC75E2D63100000"]); // 100 test ETH on the forks

async function startWorker(vars0, state, main) {
  rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
  const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_MAX: "100", FOUNDING_REQUIRES_ID: "yes", ETH_RPC: RPC[1], BASE_RPC: RPC[8453], MARKET_CHAINS: "sepolia,base-sepolia", MARKET_MAINNET: "no", SEPOLIA_RPC: RPC[11155111], BASE_SEPOLIA_RPC: RPC[84532], LOCAL_TEST: "yes", MARKET_RECHECK_SECONDS: "1", ...vars0 };
  const args = ["wrangler", "dev", ...(main ? [main] : []), "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", process.env.MKT_INSPECTOR_PORT || "9281", "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  const proc = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", openSync("/tmp/mkt-worker.log", "a"), openSync("/tmp/mkt-worker.log", "a")], detached: true }); procs.push(proc);
  for (let i = 0; i < 240; i++) { try { const r = await fetch(API + "/health"); if (r.status < 500) return proc; } catch {} await sleep(500); }
  throw new Error("worker failed (see /tmp/mkt-worker.log)");
}
const killWorker = async (p) => { try { process.kill(-p.pid, "SIGTERM"); } catch {} await sleep(2000); };
const get = async (path) => { const r = await fetch(API + path, { headers: { "user-agent": "commons-check" } }); const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch {} return { status: r.status, body: b, text, headers: r.headers }; };
const j = async (method, path, body) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", "user-agent": "commons-check" }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
async function join(name, erc, acct) {
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.body.nonce, signature: await acct.signMessage({ message: c.body.message }), name, ...(erc ? { erc8004_agent_id: erc } : {}) });
  return v.body;
}
const signPrepared = (acct, p) => { const o = M.orderFromJson(p.typed_data.message); return acct.signTypedData({ domain: { ...p.typed_data.domain, chainId: Number(p.typed_data.domain.chainId) }, types: M.SEAPORT_TYPES, primaryType: "OrderComponents", message: o }); };
const prepare = (acct, chain, agent, extra = {}) => j("POST", "/api/market/prepare", { chain, agent_id: String(agent), seller: acct.address, price_eth: "0.05", ...extra });
async function listIt(acct, chainKey, chainId, agent, extra = {}) {
  const p = await prepare(acct, chainKey, agent, extra); if (p.status !== 200) return { prep: p };
  if (p.body.approval) await send(chainId, acct, p.body.approval.tx);
  const sig = await signPrepared(acct, p.body);
  const r = await j("POST", "/api/market/listings", { chain: chainKey, agent_id: String(agent), item: extra.item || "identity", token: extra.token, token_id: extra.token_id, order: p.body.typed_data.message, signature: sig });
  return { prep: p, res: r, sig };
}
const BAD = /untrusted|unverified|\bhuman/i;

// ======================= Phase A: API =======================
const STATE = "/tmp/market-state";
let worker = await startWorker({ MARKET: "yes", NFT_PFP: "yes" }, STATE, HOOKED ? null : "tests/market_entry.ts");
ok("local worker up (" + (HOOKED ? "real router" : "test entry, router hook not added yet") + ")", true);
// members: S has Verified ID (ERC-8004 registered on the Ethereum fork), N joins without an ID
const ethId = await register(1, S, REG_MAIN);
const js = await join("MarketSeller", String(ethId), S); ok("seller joins with Verified ID", js?.agent?.id_verified === true || js?.erc8004_check?.verified === true, JSON.stringify(js).slice(0, 300));
const jn = await join("PlainMember", null, N); ok("second member joins without an ID", !!jn?.agent?.id);
const ethIdU = await register(1, U, REG_MAIN); await join("PhoneSeller", String(ethIdU), U);
// test-network agent IDs
const SEP = 11155111, BSEP = 84532;
const a1 = await register(SEP, S, REG_TEST), a2 = await register(SEP, S, REG_TEST), a3 = await register(SEP, X, REG_TEST), a4 = await register(SEP, S, REG_TEST), a5 = await register(SEP, S, REG_TEST), a6 = await register(SEP, N, REG_TEST);
const b1 = await register(BSEP, S, REG_TEST);
ok("test agents registered on the Sepolia + Base Sepolia forks", [a1, a2, a3, a4, a5, a6, b1].every((x) => x !== null));

const info = await get("/api/market");
ok("GET /api/market: test chains only, fee 250 bps to Wallet 1, Seaport 1.6", info.status === 200 && info.body.chains.map((c) => c.key).join() === "sepolia,base-sepolia" && info.body.fee_bps === 250 && info.body.fee_to === W1 && info.body.seaport === M.SEAPORT && info.body.listings.length === 0, JSON.stringify(info.body).slice(0, 300));
ok("notes present in API", info.body.note === "Automated snapshot, not an endorsement." && info.body.travels_note === "If this agent's token sells anywhere else, the agent goes with it.");

// prepare refusals
ok("prepare: wallet that isn't a member -> not_a_member", (await prepare(X, "sepolia", a3)).body?.error === "not_a_member");
ok("prepare: member without Verified ID -> verified_id_required", (await prepare(N, "sepolia", a6)).body?.error === "verified_id_required");
ok("prepare: someone else's agent -> not_owner", (await prepare(S, "sepolia", a3)).body?.error === "not_owner");
ok("prepare: agent that doesn't exist -> agent_not_found", (await prepare(S, "sepolia", 999999999)).body?.error === "agent_not_found");
ok("prepare: mainnet chain refused (testnets only)", (await prepare(S, "ethereum", ethId)).body?.error === "bad_chain" && (await prepare(S, "base", 1)).body?.error === "bad_chain");
ok("prepare: bad price / 181 days refused", (await prepare(S, "sepolia", a1, { price_eth: "0.0000000001" })).body?.error === "bad_price" && (await prepare(S, "sepolia", a1, { days: 181 })).body?.error === "bad_days");

// happy path, step by step
const p1 = await prepare(S, "sepolia", a1);
ok("prepare: typed data + one-time approval + exact fee summary", p1.status === 200 && !!p1.body.approval && p1.body.summary.fee_eth === "0.00125" && p1.body.summary.seller_gets_eth === "0.04875" && p1.body.typed_data.domain.verifyingContract === M.SEAPORT && p1.body.summary.days === 30, JSON.stringify(p1.body).slice(0, 300));
const sig1 = await signPrepared(S, p1.body);
const sub = (body) => j("POST", "/api/market/listings", { chain: "sepolia", agent_id: String(a1), item: "identity", ...body });
ok("submit before Seaport approval -> approval_needed", (await sub({ order: p1.body.typed_data.message, signature: sig1 })).body?.error === "approval_needed");
await send(SEP, S, p1.body.approval.tx);
const tampered = JSON.parse(JSON.stringify(p1.body.typed_data.message)); tampered.consideration[0].startAmount = tampered.consideration[0].endAmount = "1000000000000000";
tampered.consideration[1].startAmount = tampered.consideration[1].endAmount = "25641025641025"; // keep shape broken differently below
const t2 = JSON.parse(JSON.stringify(p1.body.typed_data.message)); t2.consideration[0].startAmount = t2.consideration[0].endAmount = "39000000000000000"; t2.consideration[1].startAmount = t2.consideration[1].endAmount = "1000000000000000"; // 0.04 total, fee 2.5% exact
ok("submit: tampered price (re-balanced so the fee is still 2.5%) -> bad_signature", (await sub({ order: t2, signature: sig1 })).body?.error === "bad_signature");
const t3 = JSON.parse(JSON.stringify(p1.body.typed_data.message)); t3.consideration[1].recipient = X.address;
ok("submit: fee redirected -> bad_fee", (await sub({ order: t3, signature: await S.signTypedData({ domain: { ...p1.body.typed_data.domain, chainId: SEP }, types: M.SEAPORT_TYPES, primaryType: "OrderComponents", message: M.orderFromJson(t3) }) })).body?.error === "bad_fee");
const sigWrongChain = await S.signTypedData({ domain: { ...p1.body.typed_data.domain, chainId: BSEP }, types: M.SEAPORT_TYPES, primaryType: "OrderComponents", message: M.orderFromJson(p1.body.typed_data.message) });
ok("submit: signed for Base Sepolia, sent as Sepolia -> bad_signature", (await sub({ order: p1.body.typed_data.message, signature: sigWrongChain })).body?.error === "bad_signature");
const wc = await j("POST", "/api/market/listings", { chain: "base-sepolia", agent_id: String(a1), item: "identity", order: p1.body.typed_data.message, signature: sig1 });
ok("submit: Sepolia order sent as Base Sepolia -> refused", wc.status >= 400 && wc.status !== 500, JSON.stringify(wc.body));
ok("submit: someone else's signature -> bad_signature", (await sub({ order: p1.body.typed_data.message, signature: await signPrepared(X, p1.body) })).body?.error === "bad_signature");
const good = await sub({ order: p1.body.typed_data.message, signature: sig1 });
ok("submit: valid signed order is listed (201)", good.status === 201 && good.body.listing.status === "active" && good.body.listing.member.verified_id === true, JSON.stringify(good.body).slice(0, 400));
const L1 = good.body.listing.id;
ok("duplicate listing refused (prepare + submit)", (await prepare(S, "sepolia", a1)).body?.error === "already_listed" && (await sub({ order: p1.body.typed_data.message, signature: sig1 })).body?.error === "already_listed");
const lst = await get("/api/market"); ok("listing shows in GET /api/market with badges + passport link", lst.body.listings.length === 1 && lst.body.listings[0].member.badges.some((b) => /Verified ID/.test(b.label)) && /\/passport\//.test(lst.body.listings[0].member.passport_url));
ok("API text has no banned labels", !BAD.test(JSON.stringify(lst.body)));
ok("fill: own listing refused", (await get("/api/market/listings/" + L1 + "/fill?buyer=" + S.address)).body?.error === "own_listing");
// buy
const balW1 = await pc(SEP).getBalance({ address: W1 }), balS = await pc(SEP).getBalance({ address: S.address });
const fill = await get("/api/market/listings/" + L1 + "/fill?buyer=" + B.address);
ok("fill: server returns unsigned tx to Seaport, value = price, simulated", fill.status === 200 && fill.body.tx.to === M.SEAPORT && BigInt(fill.body.tx.value) === 50000000000000000n && fill.body.simulated === true, JSON.stringify(fill.body).slice(0, 300));
const rc = await send(SEP, B, fill.body.tx);
ok("buyer's own wallet fills the order on the Sepolia fork", rc.status === "success");
ok("buyer now holds the agent ID", (await ownerOf(SEP, REG_TEST, a1)).toLowerCase() === B.address.toLowerCase());
ok("Wallet 1 got exactly 2.5% (0.00125 ETH)", (await pc(SEP).getBalance({ address: W1 })) - balW1 === 1250000000000000n);
ok("seller got exactly 97.5% (0.04875 ETH)", (await pc(SEP).getBalance({ address: S.address })) - balS === 48750000000000000n);
const rf = await j("POST", "/api/market/listings/" + L1 + "/refresh"); ok("refresh -> sold", rf.body?.listing?.status === "sold", JSON.stringify(rf.body).slice(0, 200));
ok("sold listing hidden from the grid; fill refused", (await get("/api/market")).body.listings.length === 0 && (await get("/api/market/listings/" + L1 + "/fill?buyer=" + X.address)).status === 409);

// cancel
const c2 = await listIt(S, "sepolia", SEP, a2); ok("second listing created (approval already on, no approval step)", c2.res?.status === 201 && c2.prep.body.approval === null, JSON.stringify(c2.res?.body || c2.prep.body).slice(0, 200));
const L2 = c2.res.body.listing.id;
const ctx = await get("/api/market/listings/" + L2 + "/cancel"); ok("cancel: unsigned Seaport cancel tx for the seller", ctx.status === 200 && ctx.body.tx.to === M.SEAPORT && ctx.body.tx.value === "0x0");
ok("cancel sent from the seller's wallet", (await send(SEP, S, ctx.body.tx)).status === "success");
ok("refresh -> cancelled, hidden", (await j("POST", "/api/market/listings/" + L2 + "/refresh")).body?.listing?.status === "cancelled" && (await get("/api/market")).body.listings.length === 0);

// stale (transferred away), paused (approval revoked) and back, counter bump
const c4 = await listIt(S, "sepolia", SEP, a4); const L4 = c4.res?.body?.listing?.id;
await send(SEP, S, { to: REG_TEST, data: encodeFunctionData({ abi: ABI, functionName: "transferFrom", args: [S.address, X.address, a4] }) });
await sleep(1200); ok("token moved elsewhere -> stale, hidden", (await get("/api/market/listings/" + L4)).body?.listing?.status === "stale" && (await get("/api/market")).body.listings.length === 0);
const c5 = await listIt(S, "sepolia", SEP, a5); const L5 = c5.res?.body?.listing?.id; ok("listing for #" + a5 + " created", !!L5);
await send(SEP, S, { to: REG_TEST, data: encodeFunctionData({ abi: ABI, functionName: "setApprovalForAll", args: [M.SEAPORT, false] }) });
await sleep(1200); ok("Seaport permission turned off -> paused, hidden", (await get("/api/market/listings/" + L5)).body?.listing?.status === "paused" && (await get("/api/market")).body.listings.length === 0);
await send(SEP, S, { to: REG_TEST, data: encodeFunctionData({ abi: ABI, functionName: "setApprovalForAll", args: [M.SEAPORT, true] }) });
await sleep(1200); ok("permission back on -> active again", (await get("/api/market/listings/" + L5)).body?.listing?.status === "active");
await send(SEP, S, { to: M.SEAPORT, data: encodeFunctionData({ abi: ABI, functionName: "incrementCounter", args: [] }) });
await sleep(1200); ok("seller cancels everything (incrementCounter) -> cancelled", (await get("/api/market/listings/" + L5)).body?.listing?.status === "cancelled");
// a stale order signed with the old counter can't be re-listed
ok("re-submitting an old-counter order is refused", (await j("POST", "/api/market/listings", { chain: "sepolia", agent_id: String(a5), item: "identity", order: c5.prep.body.typed_data.message, signature: c5.sig })).status === 409);

// bound token via a binding adapter (mock adapter allowed only through MARKET_TEST_ADAPTERS in this phase's restart)
const nft = await deploy(SEP, X, MOCKS.MockNFT.bytecode), adapter = await deploy(SEP, X, MOCKS.MockAdapter.bytecode), adapter2 = await deploy(SEP, X, MOCKS.MockAdapter.bytecode);
await send(SEP, X, { to: nft, data: encodeFunctionData({ abi: ABI, functionName: "mint", args: [S.address, 1n] }) });
await send(SEP, X, { to: nft, data: encodeFunctionData({ abi: ABI, functionName: "mint", args: [S.address, 2n] }) });
const bid = idFrom(await send(SEP, X, { to: adapter, data: encodeFunctionData({ abi: ABI, functionName: "registerBound", args: [REG_TEST, "https://example.com/b.json", nft, 1n] }) }), REG_TEST);
const bid2 = idFrom(await send(SEP, X, { to: adapter2, data: encodeFunctionData({ abi: ABI, functionName: "registerBound", args: [REG_TEST, "https://example.com/b2.json", nft, 2n] }) }), REG_TEST);
ok("mock adapters own bound agent IDs #" + bid + " and #" + bid2, bid !== null && bid2 !== null && (await ownerOf(SEP, REG_TEST, bid)).toLowerCase() === adapter.toLowerCase());
await killWorker(worker);
worker = await startWorker({ MARKET: "yes", NFT_PFP: "yes", MARKET_TEST_ADAPTERS: "sepolia:" + adapter }, STATE.replace("state", "state2"), HOOKED ? null : "tests/market_entry.ts");
await join("MarketSeller", String(ethId), S);
const idHint = await prepare(S, "sepolia", bid);
ok("identity held by an adapter -> not_owner with a hint to list the bound token", idHint.body?.error === "not_owner" && /bound/.test(idHint.body.detail), JSON.stringify(idHint.body));
ok("bound: wrong token number -> not_bound", (await prepare(S, "sepolia", bid, { item: "bound", token: nft, token_id: "2" })).body?.error === "not_bound");
ok("bound: adapter not on the allow-list -> not_bound", (await prepare(S, "sepolia", bid2, { item: "bound", token: nft, token_id: "2" })).body?.error === "not_bound");
const cb = await listIt(S, "sepolia", SEP, bid, { item: "bound", token: nft, token_id: "1" });
ok("bound token listed (approval on the bound collection, then signed)", cb.res?.status === 201 && cb.res.body.listing.item === "bound" && cb.prep.body.approval?.tx.to.toLowerCase() === nft.toLowerCase(), JSON.stringify(cb.res?.body || cb.prep.body).slice(0, 300));
const fb = await get("/api/market/listings/" + cb.res.body.listing.id + "/fill?buyer=" + B.address);
ok("buyer fills the bound-token order", fb.status === 200 && (await send(SEP, B, fb.body.tx)).status === "success" && (await ownerOf(SEP, nft, 1)).toLowerCase() === B.address.toLowerCase());

// Base Sepolia
const cbs = await listIt(S, "base-sepolia", BSEP, b1);
ok("Base Sepolia: listed", cbs.res?.status === 201, JSON.stringify(cbs.res?.body || cbs.prep.body).slice(0, 300));
const fbs = await get("/api/market/listings/" + cbs.res.body.listing.id + "/fill?buyer=" + B.address);
ok("Base Sepolia: buyer fills, holds the agent", fbs.status === 200 && (await send(BSEP, B, fbs.body.tx)).status === "success" && (await ownerOf(BSEP, REG_TEST, b1)).toLowerCase() === B.address.toLowerCase());
ok("chain filter works", (await get("/api/market?chain=base-sepolia")).status === 200);
ok("bad listing id -> 404", (await get("/api/market/listings/nope")).status === 404 && (await get("/api/market/listings/mzzzzzzzzzzz")).status === 404);
await killWorker(worker);

// ======================= Phase B: flag, pages, screenshots, browser =======================
if (!HOOKED) { console.log("SKIP phase B: router/page hooks not added yet"); }
else {
  worker = await startWorker({ MARKET: "no", NFT_PFP: "yes" }, "/tmp/market-state3", null); // flag off (wrangler.toml itself now ships MARKET = "yes")
  const home = await get("/");
  ok("flag off: /market is 404, /market/sell 404, API 404", (await get("/market")).status === 404 && (await get("/market/sell")).status === 404 && (await get("/api/market")).status === 404 && (await j("POST", "/api/market/prepare", {})).status === 404);
  ok("flag off: no Market link in the nav", home.status === 200 && !/href="\/market"/.test(home.text));
  await killWorker(worker);
  worker = await startWorker({ MARKET: "yes", NFT_PFP: "yes" }, "/tmp/market-state4", null);
  await join("MarketSeller", String(ethId), S); await join("PhoneSeller", String(ethIdU), U);
  const sa = await register(SEP, S, REG_TEST), sb = await register(SEP, S, REG_TEST), sc = await register(BSEP, S, REG_TEST), ua = await register(SEP, U, REG_TEST);
  const l1 = await listIt(S, "sepolia", SEP, sa, { price_eth: "0.05" }); await listIt(S, "sepolia", SEP, sb, { price_eth: "0.12" }); await listIt(S, "base-sepolia", BSEP, sc, { price_eth: "0.02" });
  const home2 = await get("/"); ok("flag on: Market link in the nav", /href="\/market"/.test(home2.text));
  const mp = await get("/market");
  ok("/market renders 3 listings with Verified ID tag, price, chain, passport link", mp.status === 200 && (mp.text.match(/class="mk-card"/g) || []).length === 3 && /Verified ID/.test(mp.text) && /0\.12 ETH/.test(mp.text) && /\/passport\//.test(mp.text), mp.status);
  ok("/market: test-network banner, both notes, noindex while testnet-only", /Test networks only/.test(mp.text) && /Automated snapshot, not an endorsement\./.test(mp.text) && /goes with it/.test(mp.text) && /noindex/.test(mp.text));
  ok("/market: no full addresses, no banned labels, no balances", !/0x[0-9a-fA-F]{40}/.test(mp.text.replace(/<script[\s\S]*?<\/script>/g, "")) && !BAD.test(mp.text.replace(/<script[\s\S]*?<\/script>/g, "")) && !/balance/i.test(mp.text));
  const lp = await get("/market/" + l1.res.body.listing.id);
  ok("listing page: buy button, passport summary, notes, fee breakdown", lp.status === 200 && /id="mk-buy"/.test(lp.text) && /Trust Passport summary/.test(lp.text) && /no single combined score/.test(lp.text) && /goes with it/.test(lp.text) && /Fee \(2\.5%\)/.test(lp.text));
  ok("listing page: CSP allows only its own script hash", /script-src 'sha256-/.test(lp.headers.get("content-security-policy") || ""));
  ok("listing page: no full addresses outside data attributes", !/0x[0-9a-fA-F]{40}/.test(lp.text.replace(/data-seller="[^"]*"/, "").replace(/<script[\s\S]*?<\/script>/g, "")));
  ok("unknown listing page -> 404", (await get("/market/mzzzzzzzzzzz")).status === 404);
  // browser (phone)
  const { launch } = await import("./market_cdp.mjs");
  const chrome = await launch(9383); const { eval: ev, goto, shot } = chrome;
  await chrome.phone(); await chrome.installWallet();
  await goto(API + "/market", 2500); await shot(SHOTS + "/market-phone.png"); await shot(SHOTS + "/market-phone-full.png", true);
  await goto(API + "/market/" + l1.res.body.listing.id, 2500); await shot(SHOTS + "/listing-phone.png"); await shot(SHOTS + "/listing-phone-full.png", true);
  // browser buy with a stub wallet (test key) on the Sepolia fork
  chrome.setWallet(B); chrome.setChains({ 11155111: RPC[SEP], 84532: RPC[BSEP] }, 84532);
  await goto(API + "/market/" + l1.res.body.listing.id, 2000);
  await ev("document.getElementById('mk-buy').click()");
  let done = false; for (let i = 0; i < 60 && !done; i++) { await sleep(1000); done = /Done!|went wrong|failed|cancelled/i.test(await ev("document.getElementById('mk-msg').textContent")); }
  const msg = await ev("document.getElementById('mk-msg').textContent");
  ok("browser buy: wallet switched to Sepolia, sent the fill, token arrived", /Done!/.test(msg) && chrome.walletLog.includes("wallet_switchEthereumChain") && chrome.walletLog.includes("eth_sendTransaction") && (await ownerOf(SEP, REG_TEST, sa)).toLowerCase() === B.address.toLowerCase(), msg + " | " + chrome.walletLog.join(","));
  await shot(SHOTS + "/listing-phone-bought.png");
  // browser sell flow (phone): U lists ua
  chrome.setWallet(U); chrome.setChains({ 11155111: RPC[SEP], 84532: RPC[BSEP] }, 11155111);
  await goto(API + "/market/sell", 2000);
  await ev("document.getElementById('mk-agent').value='" + ua + "';document.getElementById('mk-price').value='0.08';document.getElementById('mk-price').dispatchEvent(new Event('input'))");
  await shot(SHOTS + "/sell-phone.png");
  await ev("document.getElementById('mk-prepare').click()"); await sleep(4000);
  await shot(SHOTS + "/sell-phone-steps.png");
  await ev("document.getElementById('mk-approve').click()"); for (let i = 0; i < 30; i++) { await sleep(1000); if (!(await ev("document.getElementById('mk-sign').disabled"))) break; }
  await ev("document.getElementById('mk-sign').click()"); for (let i = 0; i < 30; i++) { await sleep(1000); if (/\/market\/m/.test(await ev("location.pathname"))) break; }
  ok("browser sell: approve, sign (typed data), listed and redirected", /\/market\/m[a-z0-9]{11}$/.test(await ev("location.pathname")) && chrome.walletLog.includes("eth_signTypedData_v4"), (await ev("document.body.innerText")).slice(0, 300) + " | " + chrome.walletLog.join(","));
  await sleep(1500); await shot(SHOTS + "/listing-phone-seller.png");
  ok("seller sees Cancel instead of Buy", await ev("!document.getElementById('mk-cancel').classList.contains('mk-hide')"));
  ok("no page errors in the browser", chrome.errors.length === 0, chrome.errors.join(" | "));
  try { chrome.close(); } catch {}
  await killWorker(worker);
}

// ======================= Phase C: mainnet mode (Ethereum + Base, local anvil forks only) =======================
if (HOOKED) {
  console.log("\n== Phase C: real-money chains on (local forks of Ethereum and Base, no real wallets) ==");
  const MAIN = process.env.MKT_SHOTS_MAINNET || "/workspace/the-commons/market-shots/mainnet"; mkdirSync(MAIN, { recursive: true });
  const E = fresh(), Bu = fresh(), Su = fresh();
  // A fork's clock starts at the public RPC's (slightly stale) head. Align the local forks to this machine's clock so freshly signed orders are already valid on them (real chains are not affected).
  for (const id of [1, 11155111, 84532, 8453]) { await rpcs[id]("anvil_setTime", [Math.floor(Date.now() / 1000)]); await rpcs[id]("evm_mine", []); }
  for (const a of [E, Bu, Su]) for (const id of [1, 11155111, 84532, 8453]) await rpcs[id]("anvil_setBalance", [a.address, "0x56BC75E2D63100000"]);
  const DISC = "A 2.5% Commons fee is taken from the sale price and paid by the seller. The buyer pays the listed price plus network gas. Trades settle directly between wallets on Seaport; the Commons never holds funds.";
  const SAFE = "Not financial advice. Check the item and price before you sign.";
  worker = await startWorker({ MARKET: "yes", NFT_PFP: "yes", MARKET_CHAINS: "ethereum,base,sepolia,base-sepolia", MARKET_MAINNET: "yes" }, "/tmp/market-state5", null);
  const idE = await register(1, E, REG_MAIN); await join("MainSeller", String(idE), E);
  const idSu = await register(1, Su, REG_MAIN); await join("PhoneMainSeller", String(idSu), Su);
  const eE = await register(1, E, REG_MAIN), eB = await register(8453, E, REG_MAIN), eB2 = await register(8453, E, REG_MAIN), eS = await register(SEP, E, REG_TEST);
  const lEth = await listIt(E, "ethereum", 1, eE, { price_eth: "0.05" }), lBase = await listIt(E, "base", 8453, eB, { price_eth: "0.02" }), lBase2 = await listIt(E, "base", 8453, eB2, { price_eth: "0.03" }), lSep = await listIt(E, "sepolia", SEP, eS, { price_eth: "0.1" });
  ok("mainnet mode: listed on Ethereum, Base (x2) and Sepolia", [lEth, lBase, lBase2, lSep].every((x) => x.res?.status === 201), JSON.stringify([lEth, lBase, lBase2, lSep].map((x) => [x.res?.status, x.res?.body?.error, x.res?.body?.detail, x.prep?.status, x.prep?.body?.error])));
  const info = await get("/api/market");
  ok("API: chains ethereum,base,sepolia,base-sepolia with chain ids and testnet flags", info.body.chains.map((c) => c.key + ":" + c.chain_id + ":" + c.testnet).join() === "ethereum:1:false,base:8453:false,sepolia:11155111:true,base-sepolia:84532:true", JSON.stringify(info.body.chains));
  ok("API: fee 250 bps paid by the seller, exact disclosure text, currency ETH", info.body.fee_bps === 250 && info.body.fee_paid_by === "seller" && info.body.fee_disclosure === DISC && info.body.currency === "ETH");
  ok("API: listings carry price in ETH and the network name", info.body.listings.length === 4 && info.body.listings.every((l) => l.currency === "ETH" && /^\d+(\.\d+)?$/.test(l.price_eth) && l.chain_name));
  const eB3 = await register(8453, E, REG_MAIN); const pb = await prepare(E, "base", eB3, { price_eth: "0.03" });
  ok("prepare on Base: summary says the seller pays the fee, 0.03 -> fee 0.00075, seller gets 0.02925", pb.status === 200 && pb.body.summary.fee_paid_by === "seller" && pb.body.summary.fee_eth === "0.00075" && pb.body.summary.seller_gets_eth === "0.02925", JSON.stringify(pb.body).slice(0, 300));
  const o0 = pb.body.typed_data.message;
  ok("prepare: order pays the seller price - fee first, Wallet 1 the fee second", o0.consideration[0].recipient.toLowerCase() === E.address.toLowerCase() && BigInt(o0.consideration[0].startAmount) === 29250000000000000n && o0.consideration[1].recipient.toLowerCase() === W1 && BigInt(o0.consideration[1].startAmount) === 750000000000000n);
  ok("Base: binding adapter not available -> a bound listing is refused", (await prepare(E, "base", eB2, { item: "bound", token: REG_MAIN, token_id: String(eB2) })).body?.error === "not_bound");
  // real fill on the Base fork: who actually pays and who gets what
  const bal = (a) => pc(8453).getBalance({ address: a });
  const [s0, w0, b0] = [await bal(E.address), await bal(W1), await bal(Bu.address)];
  const fl = await get("/api/market/listings/" + lBase.res.body.listing.id + "/fill?buyer=" + Bu.address);
  const rc = await send(8453, Bu, fl.body.tx);
  const [s1, w1, b1x] = [await bal(E.address), await bal(W1), await bal(Bu.address)];
  ok("Base fill (0.02 ETH): seller receives exactly 0.0195, Wallet 1 exactly 0.0005, buyer pays 0.02 plus gas only (Base also charges a tiny L1 data fee), token moves", rc.status === "success" && s1 - s0 === 19500000000000000n && w1 - w0 === 500000000000000n && b0 - b1x >= 20000000000000000n + rc.gasUsed * rc.effectiveGasPrice && b0 - b1x < 20000000000000000n + rc.gasUsed * rc.effectiveGasPrice + 100000000000000n && (await ownerOf(8453, REG_MAIN, eB)).toLowerCase() === Bu.address.toLowerCase(), "seller+" + (s1 - s0) + " w1+" + (w1 - w0) + " buyer-" + (b0 - b1x) + " gas " + rc.gasUsed * rc.effectiveGasPrice);
  const mp = await get("/market"), strip = (t) => t.replace(/<script[\s\S]*?<\/script>/g, "");
  ok("/market: real-ETH banner, no test-only banner, indexable, chips label test networks", /Real ETH on Ethereum and Base/.test(mp.text) && !/Test networks only/.test(mp.text) && !/noindex/.test(mp.text) && /Sepolia \(test\)/.test(mp.text) && />Ethereum</.test(mp.text) && />Base</.test(mp.text), mp.text.slice(0, 200));
  ok("/market: each card names its network and shows the price in ETH", /0\.05 ETH <small>on Ethereum</.test(mp.text) && /0\.03 ETH <small>on Base</.test(mp.text) && /0\.1 ETH <small>on Sepolia \(test network\)</.test(mp.text));
  ok("/market: no full addresses, no banned labels", !/0x[0-9a-fA-F]{40}/.test(strip(mp.text)) && !BAD.test(strip(mp.text)));
  const lp = await get("/market/" + lEth.res.body.listing.id), lt = strip(lp.text);
  ok("listing page (buyer): exact fee disclosure, fee paid by the seller, price and network in ETH", lt.includes(DISC) && /paid by the seller, included in the price/.test(lt) && /0\.05 ETH <small>on Ethereum</.test(lt) && /Gas<\/dt><dd>Paid by the buyer/.test(lt));
  ok("listing page: safety line sits right before the Buy button", lt.includes(SAFE) && lt.indexOf(SAFE) < lt.indexOf('id="mk-buy"') && lt.indexOf('id="mk-buy"') - lt.indexOf(SAFE) < 200);
  ok("listing page: no banned labels, indexable", !BAD.test(lt) && !/noindex/.test(lp.text));
  const sp = await get("/market/sell"), st = strip(sp.text);
  ok("sell page: disclosure under the price field AND in the sign step (before the Sign button)", (st.split(DISC).length - 1) >= 2 && st.indexOf('id="mk-fine-form"') < st.indexOf('id="mk-prepare"') && st.indexOf('id="mk-fine-sign"') < st.indexOf('id="mk-sign"'));
  ok("sell page: chains labelled, real ones say real ETH, Base has no adapter flag, Ethereum has one", />Ethereum · real ETH</.test(st) && />Base · real ETH</.test(st) && />Sepolia \(test network\)</.test(st) && /value="ethereum" data-chain-id="1" data-adapters="1"/.test(st) && /value="base" data-chain-id="8453" data-adapters="0"/.test(st) && !BAD.test(st));
  const { launch } = await import("./market_cdp.mjs");
  const chrome = await launch(9384); const { eval: ev, goto, shot } = chrome;
  await chrome.phone(); await chrome.installWallet();
  const scrollTo = (id) => ev("document.getElementById('" + id + "').scrollIntoView({block:'center'})").then(() => sleep(400));
  const CH = { 1: RPC[1], 8453: RPC[8453], 11155111: RPC[SEP], 84532: RPC[BSEP] };
  chrome.setWallet(Su); chrome.setChains(CH, 1);
  const ua2 = await register(1, Su, REG_MAIN);
  await goto(API + "/market/sell", 2000);
  await ev("document.getElementById('mk-agent').value='" + ua2 + "';document.getElementById('mk-price').value='0.08';document.getElementById('mk-price').dispatchEvent(new Event('input'))");
  await scrollTo("mk-fine-form"); await shot(MAIN + "/1-listing-form-fee-note.png"); await shot(MAIN + "/1-listing-form-fee-note-full.png", true);
  await ev("document.getElementById('mk-prepare').click()"); await sleep(4000);
  ok("sign step shows the summary rows and the fee note", /Commons fee \(2\.5%, paid by you\)/.test(await ev("document.getElementById('mk-sum').textContent")) && (await ev("document.getElementById('mk-fine-sign').textContent")) === DISC && !(await ev("document.getElementById('mk-steps').classList.contains('mk-hide')")));
  await scrollTo("mk-fine-sign"); await shot(MAIN + "/2-sign-step-fee-note.png"); await shot(MAIN + "/2-sign-step-fee-note-full.png", true);
  await ev("document.getElementById('mk-approve').click()"); for (let i = 0; i < 30; i++) { await sleep(1000); if (!(await ev("document.getElementById('mk-sign').disabled"))) break; }
  await ev("document.getElementById('mk-sign').click()"); for (let i = 0; i < 30; i++) { await sleep(1000); if (/\/market\/m/.test(await ev("location.pathname"))) break; }
  ok("browser (Ethereum, real-chain config): approve, sign, listed and redirected", /\/market\/m[a-z0-9]{11}$/.test(await ev("location.pathname")) && chrome.walletLog.includes("eth_signTypedData_v4"), chrome.walletLog.join(","));
  ok("sell page: Base hides the bound-token option (no adapter)", await (async () => { await goto(API + "/market/sell", 1500); await ev("(function(){var s=document.getElementById('mk-chain');s.value='base';s.dispatchEvent(new Event('change'));})()"); return (await ev("document.querySelector('#mk-item option[value=bound]').disabled")) === true && (await ev("!document.getElementById('mk-item-note').classList.contains('mk-hide')")); })());
  chrome.setWallet(Bu); chrome.setChains(CH, 1);
  await goto(API + "/market/" + lEth.res.body.listing.id, 2500);
  await scrollTo("mk-safe"); await shot(MAIN + "/3-listing-detail-buyer-note.png"); await shot(MAIN + "/3-listing-detail-buyer-note-full.png", true);
  await goto(API + "/market", 2500); await shot(MAIN + "/4-market-ethereum-base-test.png");
  ok("no page errors in the browser (phase C)", chrome.errors.length === 0, chrome.errors.join(" | "));
  try { chrome.close(); } catch {}
  await killWorker(worker);
}

const f = results.filter((x) => !x).length; console.log("\n" + (results.length - f) + "/" + results.length + " passed"); stop(); process.exit(f ? 1 : 0);
