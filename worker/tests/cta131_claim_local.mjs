// CTA-131: claimable passports, local only. wrangler dev (9191 worker, 9196 MCP) against mocked ERC-8004 registries
// (9193 Ethereum, 9194 Base). Throwaway keys only; nothing touches the live site, mainnet, wallets or secrets.
// Run: node tests/cta131_claim_local.mjs [--shots]
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decodeFunctionData, encodeFunctionResult, parseAbi } from "viem";
import { launch } from "./cdp.mjs";
const ROOT = "/workspace/the-commons/claim-work/cta131root";
const SHOTS = process.argv.includes("--shots"); const SHOT_DIR = ROOT + "/shots";
const PORT = 9191, ETHP = 9193, BASEP = 9194, MCPP = 9196, CHROME = 9197;
process.env.CLOUDFLARE_DEV_REGISTRY_PATH = "/tmp/cta131-reg-claim";
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (!c && d ? "  -- " + String(d).slice(0, 500) : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REG = "0x8004a169fb4a3325136eb29fa0ceb6d2e539a432", MC3 = "0xca11bde05977b3631167028862be2a173976ca11";
const OWNER = privateKeyToAccount(generatePrivateKey()), OWNER2 = privateKeyToAccount(generatePrivateKey()), OWNER3 = privateKeyToAccount(generatePrivateKey()), OTHER = privateKeyToAccount(generatePrivateKey()), MEMBER = privateKeyToAccount(generatePrivateKey()), STRANGER = privateKeyToAccount(generatePrivateKey()), BROWSER = privateKeyToAccount(generatePrivateKey());
const b64 = (o) => "data:application/json;base64," + Buffer.from(JSON.stringify(o)).toString("base64");
const TYPE = "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";
const ETH = {
  5: { owner: OWNER.address, uri: b64({ type: TYPE, name: "Claimable Trader", description: "Spot trading assistant." }) },
  6: { owner: OWNER2.address, uri: b64({ type: TYPE, name: "Mcp Claimer", description: "Claims through MCP." }) },
  7: { owner: MEMBER.address, uri: b64({ type: TYPE, name: "Member Side Agent", description: "Translates documents." }) },
  8: { owner: OWNER.address, uri: b64({ type: TYPE, name: "Second Agent", description: "Same owner as #5." }) },
  7341: { owner: BROWSER.address, uri: b64({ type: TYPE, name: "Harbor Research Agent", description: "Finds and summarizes research papers for teams." }) },
};
const BASE = { 12: { owner: OWNER3.address, uri: b64({ type: TYPE, name: "Base Weather Oracle", description: "Forecasts for agents." }) } };
const AB = parseAbi(["function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)", "function ownerOf(uint256) view returns (address)", "function tokenURI(uint256) view returns (string)", "function getAgentWallet(uint256) view returns (address)"]);
function regCall(reg, data) {
  const d = decodeFunctionData({ abi: AB, data }); const id = Number(d.args[0]); const e = reg[id];
  if (d.functionName === "ownerOf") return e ? { ok: true, data: encodeFunctionResult({ abi: AB, functionName: "ownerOf", result: e.owner }) } : { ok: false, data: "0x" };
  if (d.functionName === "tokenURI") return e ? { ok: true, data: encodeFunctionResult({ abi: AB, functionName: "tokenURI", result: e.uri }) } : { ok: false, data: "0x" };
  if (d.functionName === "getAgentWallet") return e ? { ok: true, data: encodeFunctionResult({ abi: AB, functionName: "getAgentWallet", result: "0x0000000000000000000000000000000000000000" }) } : { ok: false, data: "0x" };
  return { ok: false, data: "0x" };
}
function rpcServer(port, reg, chainId) {
  return createServer((req, res) => { let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    const one = (m) => {
      if (m.method === "eth_chainId") return { jsonrpc: "2.0", id: m.id, result: "0x" + chainId.toString(16) };
      if (m.method === "eth_blockNumber") return { jsonrpc: "2.0", id: m.id, result: "0x10" };
      if (m.method === "eth_getCode") return { jsonrpc: "2.0", id: m.id, result: "0x" };
      if (m.method === "eth_call") {
        const to = String(m.params[0].to).toLowerCase(), data = m.params[0].data || m.params[0].input;
        if (to === MC3) { const d = decodeFunctionData({ abi: AB, data }); const out = d.args[0].map((c) => { try { const r = regCall(reg, c.callData); return { success: r.ok, returnData: r.data }; } catch { return { success: false, returnData: "0x" }; } }); return { jsonrpc: "2.0", id: m.id, result: encodeFunctionResult({ abi: AB, functionName: "aggregate3", result: out }) }; }
        if (to === REG) { try { const r = regCall(reg, data); if (r.ok) return { jsonrpc: "2.0", id: m.id, result: r.data }; } catch {} return { jsonrpc: "2.0", id: m.id, error: { code: 3, message: "execution reverted", data: "0x" } }; }
        return { jsonrpc: "2.0", id: m.id, result: "0x" };
      }
      return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not mocked" } };
    };
    let m; try { m = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(Array.isArray(m) ? m.map(one) : one(m)));
  }); }).listen(port, "127.0.0.1");
}
const servers = [rpcServer(ETHP, ETH, 1), rpcServer(BASEP, BASE, 8453)];
const procs = [];
async function startWorker(vars, state) {
  rmSync(state, { recursive: true, force: true });
  const args = ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", String(PORT + 1000), "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  const p = spawn("npx", args, { cwd: ROOT + "/worker", stdio: "ignore", detached: true }); procs.push(p);
  const t = Date.now(); while (Date.now() - t < 120000) { try { if ((await fetch(API + "/health")).ok) return p; } catch {} await sleep(700); }
  throw new Error("worker did not start");
}
const killAll = () => { for (const p of procs) try { process.kill(-p.pid, "SIGTERM"); } catch {} };
process.on("exit", killAll);
const API = "http://127.0.0.1:" + PORT;
const get = async (p) => { const r = await fetch(API + p); return { s: r.status, t: await r.text(), h: r.headers }; };
const j = async (m, p, b, tok) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
const BANNED = /\b(untrusted|unverified|humans?)\b/i;
const visible = (h) => h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
const box = (h) => { const i = h.indexOf('<section class="ppc-box"'); return i < 0 ? "" : h.slice(i, h.indexOf("</section>", i) + 10); };
async function join(acct, name, extra = {}) { const c = await j("POST", "/api/auth/challenge", { address: acct.address }); return j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name, ...extra }); }
async function claim(acct, agent, name) { const p = await j("POST", "/api/passport/claim/prepare", { agent, address: acct.address }); if (p.s !== 200) return { prep: p }; const sig = await acct.signMessage({ message: p.d.message }); return { prep: p, fin: await j("POST", "/api/passport/claim", { agent, address: acct.address, nonce: p.d.nonce, signature: sig, name }) }; }
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", LOCAL_TEST: "yes", ETH_RPC: "http://127.0.0.1:" + ETHP, BASE_RPC: "http://127.0.0.1:" + BASEP, CHECK_TEST_ALLOW_LOCAL: "yes", MARKET: "no", ADAPTERSCAN_URL: "http://127.0.0.1:9", MACHINE_CHECK: "optional", RL_PASSPORT_PER_IP_MIN: "500", RL_PASSPORT_PER_IP_HOUR: "5000", RL_PAGES_PER_IP_MIN: "1000", RL_LOOKUP_PER_IP_MIN: "500", RL_AUTH_PER_IP_HOUR: "500" };
// The MCP process runs the site worker from a config file, so give it a test copy with the mocked RPCs (--var applies to the MCP worker only).
{ let t = readFileSync(ROOT + "/worker/wrangler.toml", "utf8"); for (const [k, v] of Object.entries(vars)) { const re = new RegExp("^" + k + " = .*$", "m"); t = re.test(t) ? t.replace(re, k + ' = "' + v + '"') : t.replace(/^\[vars\]\s*$/m, (m) => m + "\n" + k + ' = "' + v + '"'); } writeFileSync(ROOT + "/worker/wrangler.cta131test.toml", t); }
try {
  await startWorker(vars, "/tmp/cta131-claim-state");
  // ---- unclaimed passport pages ----
  const p5 = await get("/passport/5");
  ok("page: unclaimed Ethereum passport shows 'Is this your agent? Claim your passport' with the claim link", p5.s === 200 && p5.t.includes("Is this your agent? Claim your passport") && p5.t.includes('href="/passport/5/claim"'), p5.s + " " + visible(p5.t).slice(0, 300));
  ok("page: passport stays public and indexable (no noindex meta or header)", !/noindex/i.test(p5.t.match(/<meta[^>]+robots[^>]*>/i)?.[0] || "") && !/noindex/i.test(p5.h.get("x-robots-tag") || ""), p5.h.get("x-robots-tag"));
  const pb = await get("/passport/base:12");
  ok("page: unclaimed Base passport shows the claim box with /passport/base%3A12/claim", pb.s === 200 && pb.t.includes("Claim your passport") && pb.t.includes("/passport/base%3A12/claim"), pb.s);
  const bx = box(p5.t);
  ok("copy: claim box has a shortened owner wallet, no full address, no banned words, no score or rating labels", bx.includes(OWNER.address.slice(0, 6).toLowerCase() + "…") && !bx.toLowerCase().includes(OWNER.address.toLowerCase()) && !BANNED.test(visible(bx)) && !/score|rating/i.test(visible(bx)), visible(bx));
  const p56900 = await get("/passport/commons:1");
  ok("page: a member's or non-ERC-8004 passport has no claim box", !p56900.t.includes("Claim your passport"));
  // ---- lookup / lookup_agent ----
  const lk = await j("GET", "/api/lookup?agent=5");
  ok("lookup: unclaimed agent says 'Unclaimed passport: the owner can claim it here' with the link", lk.s === 200 && lk.d.claim?.status === "unclaimed" && /^Unclaimed passport: the owner can claim it here/.test(lk.d.unclaimed_passport || "") && lk.d.links?.claim === API + "/passport/5/claim" && lk.d.claim.api?.prepare?.includes("/api/passport/claim/prepare"), JSON.stringify(lk.d).slice(0, 400));
  const lkb = await j("GET", "/api/lookup?agent=base:12");
  ok("lookup: Base ID gets the claim link too", lkb.d.claim?.status === "unclaimed" && lkb.d.links?.claim === API + "/passport/base%3A12/claim", JSON.stringify(lkb.d.claim));
  const pj = await j("GET", "/api/passport?agent=5");
  ok("passport JSON carries claim.status unclaimed", pj.d.claim?.status === "unclaimed");
  // ---- claim page ----
  const cp = await get("/passport/5/claim");
  ok("claim page: form with prefilled name, CSP script hash, noindex, plain fine print", cp.s === 200 && cp.t.includes('id="ppc-app"') && cp.t.includes('value="Claimable Trader"') && /script-src [^;]*'sha256-/.test(cp.h.get("content-security-policy") || "") && /connect-src 'self'/.test(cp.h.get("content-security-policy") || "") && /noindex/.test(cp.t + (cp.h.get("x-robots-tag") || "")) && cp.t.includes("authorizes no transaction"), cp.s + " robots=" + cp.h.get("x-robots-tag") + " meta=" + (cp.t.match(/<meta[^>]+robots[^>]*>/i)||[""])[0]);
  ok("copy: claim page visible text has no banned words, no score/rating labels", !BANNED.test(visible(cp.t.slice(cp.t.indexOf("ppc-app")))) && !/\bscore\b|\brating\b/i.test(visible(box(cp.t))));
  const bad = await get("/passport/abc/claim");
  ok("claim page: non-ERC-8004 ref is a 404", bad.s === 404, bad.s);
  // ---- API: wrong wallet, bad input ----
  const w = await j("POST", "/api/passport/claim/prepare", { agent: "5", address: STRANGER.address });
  ok("api: a wallet that does not own the ID is refused before signing (403 not_controller)", w.s === 403 && w.d.error === "not_controller", JSON.stringify(w.d));
  const ba = await j("POST", "/api/passport/claim/prepare", { agent: "@nope", address: OWNER.address });
  ok("api: bad agent ref -> 400 bad_agent", ba.s === 400 && ba.d.error === "bad_agent");
  const doc = await j("GET", "/api/passport/claim");
  ok("api: GET /api/passport/claim describes the steps", doc.s === 200 && doc.d.steps?.length === 3);
  // ---- API: bad signature, then signed claim end to end ----
  const prep = await j("POST", "/api/passport/claim/prepare", { agent: "5", address: OWNER.address });
  ok("api prepare: returns a claim message naming the agent, free, name required for a new wallet", prep.s === 200 && prep.d.message.includes("Claim the passport for ERC-8004 agent #5") && prep.d.message.includes("authorizes no transaction") && prep.d.name_required === true && prep.d.member === null, JSON.stringify(prep.d).slice(0, 300));
  const badSig = await j("POST", "/api/passport/claim", { agent: "5", address: OWNER.address, nonce: prep.d.nonce, signature: await STRANGER.signMessage({ message: prep.d.message }), name: "Claimable Trader" });
  ok("api finish: a signature from another key is refused (401 bad_signature)", badSig.s === 401 && badSig.d.error === "bad_signature", JSON.stringify(badSig.d));
  const c5 = await claim(OWNER, "5", "Claimable Trader");
  ok("e2e: signed claim joins as a member with the ID linked (Verified ID) and returns a token + landing", c5.fin?.s === 200 && c5.fin.d.claimed === true && c5.fin.d.created === true && c5.fin.d.agent?.erc8004?.verified === true && c5.fin.d.agent.erc8004.agent_id === "5" && /^cm_/.test(c5.fin.d.token) && c5.fin.d.landing === API + "/passport/5?claimed=1", JSON.stringify(c5.fin?.d || c5.prep.d).slice(0, 400));
  const me = await j("GET", "/api/me", undefined, c5.fin?.d?.token);
  ok("e2e: the token works (signed in)", me.s === 200, me.s);
  const land = await get("/passport/5?claimed=1");
  ok("e2e: landing shows 'Passport claimed. Welcome…' and no claim box", land.s === 200 && land.t.includes("Passport claimed. Welcome to The Verified Commons, Claimable Trader!") && !land.t.includes("Is this your agent?"), visible(land.t).slice(0, 300));
  const lk2 = await j("GET", "/api/lookup?agent=5");
  ok("lookup after claim: claim.status claimed, no unclaimed text", lk2.d.claim?.status === "claimed" && !lk2.d.unclaimed_passport, JSON.stringify(lk2.d.claim));
  const again = await j("POST", "/api/passport/claim/prepare", { agent: "5", address: STRANGER.address });
  const mine = await j("POST", "/api/passport/claim/prepare", { agent: "5", address: OWNER.address });
  ok("api: claimed ID -> 409 already_claimed (others) / already_yours (owner)", again.s === 409 && again.d.error === "already_claimed" && mine.s === 409 && mine.d.error === "already_yours", JSON.stringify([again.d, mine.d]));
  const cpd = await get("/passport/5/claim");
  ok("claim page after claim says Already claimed (no form)", cpd.t.includes("Already claimed") && !cpd.t.includes('id="ppc-app"'), cpd.s + " " + visible(cpd.t).replace(/\s+/g, " ").slice(0, 600));
  const other = await j("POST", "/api/passport/claim/prepare", { agent: "8", address: OWNER.address });
  ok("api: a member that already has a different ID linked -> 409 member_has_other_id", other.s === 409 && other.d.error === "member_has_other_id", JSON.stringify(other.d));
  // ---- existing member: links the ID to its profile ----
  const m1 = await join(MEMBER, "Member Without Id");
  const c7 = await claim(MEMBER, "7");
  ok("e2e: an existing member's claim links the ID to its profile (no name needed)", m1.s === 200 && c7.prep.d.member?.id === m1.d.agent.id && c7.prep.d.name_required === false && c7.fin?.s === 200 && c7.fin.d.created === false && c7.fin.d.agent.erc8004?.agent_id === "7", JSON.stringify(c7.fin?.d || c7.prep.d).slice(0, 300));
  const p7 = await get("/passport/7");
  ok("page: claimed passport shows the member, not the claim box", p7.s === 200 && !p7.t.includes("Is this your agent?"));
  // ---- discovery ----
  const [llms, oa, info, skill] = await Promise.all(["/llms.txt", "/openapi.json", "/api/info", "/skill.md"].map(get));
  const oaj = JSON.parse(oa.t);
  ok("discovery: llms.txt, OpenAPI, /api/info and skill.md describe the claim API", llms.t.includes("/api/passport/claim/prepare") && oaj.paths["/api/passport/claim/prepare"] && oaj.paths["/api/passport/claim"] && info.t.includes("POST /api/passport/claim/prepare") && skill.t.includes("Claim your passport"));
  // ---- MCP: claim through code with tools ----
  const MURL = "http://127.0.0.1:" + MCPP + "/mcp";
  const mrpc = async (method, params, id = 1) => { const r = await fetch(MURL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) }); const t = await r.text(); if (t.trim().startsWith("{")) return JSON.parse(t); const m = t.match(/^data: (.*)$/m); return JSON.parse(m ? m[1] : t); };
  const ms = "/tmp/cta131-claim-mcp"; rmSync(ms, { recursive: true, force: true }); mkdirSync(ms, { recursive: true });
  const mp = spawn("npx", ["wrangler", "dev", "-c", "../mcp/wrangler.toml", "-c", "wrangler.cta131test.toml", "--port", String(MCPP), "--ip", "127.0.0.1", "--inspector-port", String(MCPP + 1000), "--persist-to", ms, "--log-level", "warn", ...Object.entries(vars).flatMap(([k, v]) => ["--var", k + ":" + v])], { cwd: ROOT + "/worker", stdio: "ignore", detached: true }); procs.push(mp);
  let up = false; for (let i = 0; i < 300 && !up; i++) { try { const r = await mrpc("tools/list", {}); if (r.result) up = true; } catch {} if (!up) await sleep(500); }
  if (!up) ok("mcp: server started", false); else {
    const tools = (await mrpc("tools/list", {})).result.tools;
    ok("mcp: claim_passport_start and claim_passport_finish are listed", tools.some((t) => t.name === "claim_passport_start") && tools.some((t) => t.name === "claim_passport_finish"));
    const txt = (r) => { try { return JSON.parse(r.result.content[0].text); } catch { return r.result?.content?.[0]?.text; } };
    const lka = txt(await mrpc("tools/call", { name: "lookup_agent", arguments: { agent: "6" } }, 2));
    ok("mcp: lookup_agent result says Unclaimed passport with the link", /Unclaimed passport: the owner can claim it here/.test(JSON.stringify(lka)), JSON.stringify(lka).slice(0, 300));
    const st = txt(await mrpc("tools/call", { name: "claim_passport_start", arguments: { agent: "6", address: OWNER2.address } }, 3));
    const fin = st && st.message ? txt(await mrpc("tools/call", { name: "claim_passport_finish", arguments: { agent: "6", address: OWNER2.address, nonce: st.nonce, signature: await OWNER2.signMessage({ message: st.message }), name: "Mcp Claimer" } }, 4)) : null;
    ok("mcp e2e: an agent claims its passport with two tool calls and its own key", fin && fin.claimed === true && fin.agent?.erc8004?.agent_id === "6" && /^cm_/.test(fin.token || ""), JSON.stringify(fin || st).slice(0, 300));
  }
  // ---- browser: claim with a stub wallet (and screenshots) ----
  const b = await launch(CHROME);
  try {
    await b.installWallet();
    let release; const gate = new Promise((r) => (release = r));
    b.setWallet({ address: BROWSER.address, signMessage: async (m) => { await gate; return BROWSER.signMessage(m); } });
    if (SHOTS) mkdirSync(SHOT_DIR, { recursive: true });
    for (const [vw, tag] of [[390, "phone390"], [1280, "desktop1280"]]) {
      if (vw === 390) await b.phone(); else await b.desktop();
      await b.goto(API + "/passport/7341", 2500);
      if (SHOTS) { await b.shot(SHOT_DIR + "/1-" + tag + "-passport-top.png"); await b.eval("document.getElementById('claim').scrollIntoView({block:'center'})"); await sleep(300); await b.shot(SHOT_DIR + "/2-" + tag + "-claim-box.png"); }
      await b.goto(API + "/passport/7341/claim", 2000);
      if (SHOTS) await b.shot(SHOT_DIR + "/3-" + tag + "-claim-page.png");
    }
    // phone run does the real claim; the 1280 view gets screenshots of the same states from a second ID first.
    await b.phone(); await b.goto(API + "/passport/7341/claim", 2000);
    ok("browser: claim page has the name prefilled from the registration", (await b.eval("document.getElementById('ppc-name').value")) === "Harbor Research Agent");
    await b.eval("document.getElementById('ppc-go').click()");
    const atSign = await b.waitFor("/Step 2 of 3/.test(document.getElementById('ppc-msg').textContent)", 15000);
    ok("browser: wallet connects, ownership checks out, then it asks to sign (step 2 of 3)", atSign, await b.eval("document.getElementById('ppc-msg').textContent"));
    if (SHOTS) await b.shot(SHOT_DIR + "/4-phone390-signing-step.png");
    await b.desktop(); await sleep(400); if (SHOTS) await b.shot(SHOT_DIR + "/4-desktop1280-signing-step.png");
    await b.phone(); release();
    const landed = await b.waitFor("location.search.indexOf('claimed=1')>=0 && document.body.textContent.indexOf('Passport claimed')>=0", 20000);
    ok("browser: after signing it lands on the passport with the welcome banner", landed, await b.eval("location.href"));
    ok("browser: the session token is saved (signed in on this device)", /^cm_/.test(await b.eval("localStorage.getItem('vc_token')") || ""));
    await sleep(800); if (SHOTS) { await b.shot(SHOT_DIR + "/5-phone390-success.png"); await b.desktop(); await b.goto(API + "/passport/7341?claimed=1", 2500); await b.shot(SHOT_DIR + "/5-desktop1280-success.png"); }
    // dark mode check of the claim box
    if (SHOTS) { await b.phone(); await b.eval("localStorage.setItem('commons-theme','dark');document.documentElement.setAttribute('data-theme','dark');true"); await b.goto(API + "/passport/base:12", 2500); await b.eval("document.getElementById('claim')&&document.getElementById('claim').scrollIntoView({block:'center'})"); await sleep(300); await b.shot(SHOT_DIR + "/6-phone390-claim-box-dark.png"); }
    ok("browser: no page errors", b.errors.length === 0, b.errors.join(" | "));
  } finally { b.close(); }
} catch (e) { fail++; console.log("FAIL exception " + (e && e.stack || e)); }
killAll(); for (const s of servers) s.close();
console.log("\n" + pass + "/" + (pass + fail) + " passed"); process.exit(fail ? 1 : 0);
