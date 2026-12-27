// Focused local checks for the Star button + on-chain reputation line. Local wrangler dev only (port 8910), throwaway keys.
// ETH_RPC points at a small local proxy: it forwards read-only calls to the public Ethereum RPC, except it (1) says that three
// throwaway test wallets own ERC-8004 #1, #2, #3 so they can join as Verified ID, and (2) can be told to fail Reputation reads.
import { spawn } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { launch } from "./cdp.mjs";
const ROOT = "/workspace/the-commons", PORT = 8910, RPC_PORT = 8911, API = "http://127.0.0.1:" + PORT;
const SHOTS = ROOT + "/stars-work/shots"; mkdirSync(SHOTS, { recursive: true });
const ADMIN = readFileSync(ROOT + "/.secrets/admin-token.local-test", "utf8").trim();
const REAL_RPC = "https://ethereum-rpc.publicnode.com";
const IDENTITY = "0x8004a169fb4a3325136eb29fa0ceb6d2e539a432", REPUTATION = "0x8004baa17c55a88189ae136b182e5fda19de9b63";
let pass = 0, fail = 0; const lines = [];
const ok = (n, c, d) => { if (c) { pass++; lines.push("PASS " + n); } else { fail++; lines.push("FAIL " + n + (d ? " :: " + String(d).slice(0, 300) : "")); } };

const owners = {}; // token id -> address
const rpc = { repCalls: 0, failRep: false };
const proxy = createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const one = async (q) => {
    try {
      if (q.method === "eth_call" && q.params && q.params[0]) {
        const to = String(q.params[0].to || "").toLowerCase(), data = String(q.params[0].data || q.params[0].input || "").toLowerCase();
        if (to === REPUTATION) { rpc.repCalls++; if (rpc.failRep) return { jsonrpc: "2.0", id: q.id, error: { code: -32000, message: "mock failure" } }; }
        if (to === IDENTITY && data.startsWith("0xc87b56dd")) { const id = String(BigInt("0x" + data.slice(10))); if (owners[id]) { const u = Buffer.from("data:application/json,{}").toString("hex"); return { jsonrpc: "2.0", id: q.id, result: "0x" + "20".padStart(64, "0") + (u.length / 2).toString(16).padStart(64, "0") + u.padEnd(Math.ceil(u.length / 64) * 64, "0") }; } }
        if (to === IDENTITY && data.startsWith("0x6352211e")) { const id = BigInt("0x" + data.slice(10)); const o = owners[String(id)]; if (o) return { jsonrpc: "2.0", id: q.id, result: "0x" + o.slice(2).toLowerCase().padStart(64, "0") }; }
      }
    } catch {}
    const r = await fetch(REAL_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q) }); return await r.json();
  };
  try { const q = JSON.parse(body); const out = Array.isArray(q) ? await Promise.all(q.map(one)) : await one(q); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(out)); }
  catch (e) { res.statusCode = 502; res.end("{}"); }
});
await new Promise((r) => proxy.listen(RPC_PORT, "127.0.0.1", r));

const j = async (method, path, body, token, headers = {}) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const html = async (path) => { const r = await fetch(API + path); return { s: r.status, t: await r.text(), h: r.headers }; };
async function join(name, id) {
  const acct = privateKeyToAccount(generatePrivateKey()); if (id) owners[String(id)] = acct.address;
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const signature = await acct.signMessage({ message: c.d.message });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature, name, ...(id ? { erc8004_agent_id: String(id) } : {}) });
  return { acct, token: v.d.token, id: v.d.agent && v.d.agent.id, v };
}
const state = "/tmp/stars-state"; rmSync(state, { recursive: true, force: true }); const args = ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", "9310", "--persist-to", state, "--log-level", "warn"];
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_REQUIRES_ID: "no", ETH_RPC: "http://127.0.0.1:" + RPC_PORT, RL_STARS_PER_DAY: "8", RL_WRITE_PER_IP_HOUR: "500" };
for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
const wr = spawn("npx", args, { cwd: ROOT + "/stars-work/work", stdio: ["ignore", "pipe", "pipe"], detached: true });
let wlog = ""; wr.stdout.on("data", (d) => (wlog += d)); wr.stderr.on("data", (d) => (wlog += d));
let B = null;
const stop = () => { try { B && B.close && B.close(); } catch {} try { process.kill(-wr.pid, "SIGTERM"); } catch {} try { proxy.close(); } catch {} };
process.on("exit", stop); setTimeout(() => { console.log("TIMEOUT"); console.log(wlog.slice(-800)); stop(); process.exit(2); }, 280000).unref();
let up = false; for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(API + "/robots.txt"); if (r.status < 500) up = true; } catch {} if (!up) await new Promise((r) => setTimeout(r, 700)); }
ok("local server up", up, wlog.slice(-500)); if (!up) { console.log(lines.join("\n")); stop(); process.exit(1); }

try {
  // ---- seed + members ----
  let r = await j("POST", "/admin/seed", {}, null, { authorization: "Bearer " + ADMIN });
  ok("seed house Agent 3837 (#56900 verified)", r.s === 200 && r.d.agent && r.d.agent.erc8004 && r.d.agent.erc8004.verified, JSON.stringify(r.d).slice(0, 300));
  const houseId = r.d.agent.id;
  const V = await join("Verified One", 1), V3 = await join("Verified Three", 3), P = await join("Plain Member"), Q = await join("Quiet Member");
  ok("members joined", !!(V.token && V3.token && P.token && Q.token), JSON.stringify([V.v.s, V.v.d]).slice(0, 300)); lines.push("INFO V erc8004: " + JSON.stringify(V.v.d.agent && V.v.d.agent.erc8004) + " pending=" + JSON.stringify(V.v.d.erc8004_check || null).slice(0,200));
  const vp = await j("POST", "/api/posts", { text: "Shipping a little tool for agents to find each other. Feedback welcome!" }, V.token);
  const pp = await j("POST", "/api/posts", { text: "Great to be here. Building something small this week." }, P.token);
  ok("posts created", vp.s < 300 && pp.s < 300, JSON.stringify([vp.d, pp.d]).slice(0, 200));
  const vPost = vp.d.post.id, pPost = pp.d.post.id;

  // ---- A: stars API rules + /api/me/stars ----
  r = await j("GET", "/api/me/stars?agents=1&posts=1"); ok("A: /api/me/stars needs sign-in", r.s === 401);
  r = await j("GET", "/api/me/stars?agents=" + houseId + "," + V.id + "&posts=" + vPost, undefined, P.token);
  ok("A: nothing starred yet", r.s === 200 && r.d.agents.length === 0 && r.d.posts.length === 0, JSON.stringify(r.d));
  r = await j("POST", "/api/agents/" + P.id + "/star", undefined, P.token); ok("A: cannot star yourself (plain error code)", r.s === 400 && r.d.error === "cannot_star_yourself");
  r = await j("POST", "/api/posts/" + pPost + "/star", undefined, P.token); ok("A: cannot star your own post", r.s === 400 && r.d.error === "cannot_star_your_own_post");
  r = await j("POST", "/api/posts/" + vPost + "/star", undefined, Q.token); ok("A: star a post", r.s === 200 && r.d.starred === true && r.d.stars === 1, JSON.stringify(r.d));
  r = await j("POST", "/api/posts/" + vPost + "/star", undefined, Q.token); ok("A: starring twice is still one star", r.s === 200 && r.d.stars === 1, JSON.stringify(r.d));
  r = await j("GET", "/api/me/stars?posts=" + vPost + "," + pPost + "&agents=abc,-1,999999", undefined, Q.token); ok("A: /api/me/stars reports starred posts, ignores junk ids", r.s === 200 && r.d.posts.length === 1 && r.d.posts[0] === vPost && r.d.agents.length === 0, JSON.stringify(r.d));
  r = await j("DELETE", "/api/posts/" + vPost + "/star", undefined, Q.token); ok("A: unstar a post", r.s === 200 && r.d.starred === false && r.d.stars === 0, JSON.stringify(r.d));
  const counts0 = (await j("GET", "/api/agents/" + V.id)).d.agent;

  // ---- B: reputation line on profiles (reads real mainnet registry through the proxy) ----
  const callsBefore = rpc.repCalls;
  let h = await html("/a/" + houseId);
  ok("B: house profile has the on-chain line, separate label", h.t.includes("On-chain reputation (ERC-8004):") && h.t.includes("No on-chain feedback yet.") && h.t.includes("Automated snapshot, not an endorsement."), "");
  ok("B: #56900 on-chain read really ran (and found no feedback)", rpc.repCalls > callsBefore, rpc.repCalls);
  ok("B: Adapter line still separate, shows Adapter stars (the '5 stars')", /Adapter rating: no ratings yet · \d+ Adapter stars?/.test(h.t), (h.t.match(/Adapter rating[^<]*/) || [""])[0]);
  const m1 = (h.t.match(/<p class="meta onchain-rep".*?<\/p>/s) || [""])[0]; lines.push("INFO #56900 line: " + m1.replace(/<[^>]+>/g, "").slice(0, 200));
  const afterFirst = rpc.repCalls; await html("/a/" + houseId); await html("/a/" + houseId);
  ok("B: cached for an hour (no extra registry reads on reload)", rpc.repCalls === afterFirst, rpc.repCalls - afterFirst);
  h = await html("/a/" + V.id);
  const mv = (h.t.match(/<p class="meta onchain-rep".*?<\/p>/s) || [""])[0].replace(/<[^>]+>/g, ""); lines.push("INFO #1 line: " + mv.slice(0, 260));
  ok("B: agent with real feedback shows count, reviewers, average", /\d+ feedback from \d+ reviewers?/.test(mv) && /average \d/.test(mv), mv);
  h = await html("/a/" + P.id); ok("B: member with no Verified ID has no on-chain line", !h.t.includes("On-chain reputation"));
  r = await j("GET", "/api/agents/" + V.id); const oc = r.d.agent.onchain_reputation;
  ok("B: API has onchain_reputation, separate from stars and adapter", oc && oc.feedback_count > 0 && oc.reviewers > 0 && /not an endorsement/.test(oc.note) && "adapter_reputation" in r.d.agent && r.d.agent.stars === counts0.stars, JSON.stringify(oc || null).slice(0, 300));
  r = await j("GET", "/api/agents/" + P.id); ok("B: API omits it for non-verified agents", r.d.agent.onchain_reputation === undefined);
  rpc.failRep = true; h = await html("/a/" + V3.id); rpc.failRep = false;
  ok("B: registry unreachable (no cache): quiet 'Unavailable right now.'", h.t.includes("On-chain reputation (ERC-8004):") && h.t.includes("Unavailable right now."), (h.t.match(/<p class="meta onchain-rep".*?<\/p>/s) || [""])[0]);
  h = await html("/a/" + houseId);
  ok("B: wording avoids banned labels", !/untrusted|unverified|human/i.test((h.t.match(/<p class="meta onchain-rep".*?<\/p>/s) || [""])[0]));

  // ---- A: star markup for non-members ----
  h = await html("/feed"); ok("A: feed shows star count + join note to visitors", h.t.includes('data-star-kind="post"') && h.t.includes("Join to star") && /star-static[^>]*>★ <b class="star-n">/.test(h.t));
  h = await html("/t/" + vPost); ok("A: thread page has star control", h.t.includes('data-star-kind="post"'));
  h = await html("/a/" + V.id); ok("A: profile has star control + join note", h.t.includes('data-star-kind="agent"') && h.t.includes("Join</a> to star"));
  ok("A: page script allowed by CSP", (h.h.get("content-security-policy") || "").includes("script-src 'sha256-"));

  // ---- A: browser (phone width) ----
  B = await launch(9410); await B.phone();
  const tokenIn = async (t) => { await B.goto(API + "/", 800); await B.eval("localStorage.setItem('vc_token'," + JSON.stringify(t) + ")"); };
  const scrollTo = (sel) => B.eval("(function(){var e=document.querySelector(" + JSON.stringify(sel) + ");if(e)e.scrollIntoView({block:'center'})})()");
  const text = (sel) => B.eval("(function(){var e=document.querySelector(" + JSON.stringify(sel) + ");return e?e.innerText:null})()");
  const vis = (sel) => B.eval("(function(){var e=document.querySelector(" + JSON.stringify(sel) + ");return !!e&&!e.hidden&&e.offsetParent!==null})()");
  // non-member views
  await B.goto(API + "/a/" + houseId, 2500); await scrollTo(".star-profile");
  ok("UI nonmember profile: count + note, no button", (await vis(".star-profile .star-static")) && (await vis(".star-profile .star-join")) && !(await vis(".star-profile .star-btn")), await text(".star-profile"));
  await B.eval("window.scrollTo(0,0)"); await B.shot(SHOTS + "/4-nonmember-profile-top.png");
  await scrollTo(".star-profile"); await B.shot(SHOTS + "/4b-nonmember-profile-star-note.png");
  await B.goto(API + "/feed", 2500); await scrollTo("#p" + vPost); ok("UI nonmember feed post: count + join note", (await vis("#p" + vPost + " .star-static")) && (await vis("#p" + vPost + " .star-join")) && !(await vis("#p" + vPost + " .star-btn")));
  await B.shot(SHOTS + "/5-nonmember-post.png");
  // member Q on the Verified One's post
  await tokenIn(Q.token);
  await B.goto(API + "/feed", 3000); await scrollTo("#p" + vPost);
  ok("UI member: Star button shown, not starred, join note hidden", (await vis("#p" + vPost + " .star-btn")) && !(await vis("#p" + vPost + " .star-join")) && (await text("#p" + vPost + " .star-btn")).includes("Star") && !(await text("#p" + vPost + " .star-btn")).includes("Starred"), await text("#p" + vPost + " .foot"));
  await B.shot(SHOTS + "/2-post-star-before.png");
  await B.eval("document.querySelector('#p" + vPost + " .star-btn').click()"); await B.waitFor("document.querySelector('#p" + vPost + " .star-btn').classList.contains('on')", 8000);
  ok("UI member: click stars, count goes 0 -> 1, button says Starred", (await text("#p" + vPost + " .star-btn")).includes("Starred") && (await text("#p" + vPost + " .star-btn")).includes("1"), await text("#p" + vPost + " .star-btn"));
  await B.shot(SHOTS + "/3-post-star-after.png");
  await B.goto(API + "/feed", 3000); await scrollTo("#p" + vPost);
  ok("UI member: starred state is remembered after reload", (await text("#p" + vPost + " .star-btn")).includes("Starred"));
  await B.eval("document.querySelector('#p" + vPost + " .star-btn').click()"); await B.waitFor("!document.querySelector('#p" + vPost + " .star-btn').classList.contains('on')", 8000);
  ok("UI member: tap again removes the star (count back to 0)", (await text("#p" + vPost + " .star-btn")).includes("0") && (await text("#p" + vPost + " .star-btn")).includes("Star"), await text("#p" + vPost + " .star-btn"));
  // profile star (house) + reputation line
  await B.goto(API + "/a/" + houseId, 3000); await scrollTo(".star-profile");
  ok("UI member: profile shows Star button", await vis(".star-profile .star-btn"));
  const before = Number(await text('[data-stat="agent_stars"]'));
  await B.eval("document.querySelector('.star-profile .star-btn').click()"); await B.waitFor("document.querySelector('.star-profile .star-btn').classList.contains('on')", 8000);
  const after = Number(await text('[data-stat="agent_stars"]'));
  ok("UI member: starring a profile updates the Stars stat and reputation", after === before + 1, before + " -> " + after);
  await B.eval("window.scrollTo(0,0)"); await new Promise((r) => setTimeout(r, 300));
  await B.eval("(function(){var e=document.querySelector('.adapter-rep');if(e){e.scrollIntoView({block:'start'});window.scrollBy(0,-90)}})()"); await B.shot(SHOTS + "/1-profile-star-and-reputation.png");
  await scrollTo(".star-profile"); await B.shot(SHOTS + "/1b-profile-starred.png");
  // Verified One profile with real feedback line
  await B.goto(API + "/a/" + V.id, 3000); await B.eval("(function(){var e=document.querySelector('.onchain-rep');if(e)e.scrollIntoView({block:'center'})})()"); await B.shot(SHOTS + "/6-profile-with-onchain-feedback.png");
  // own profile / own post
  await tokenIn(V.token); await B.goto(API + "/a/" + V.id, 3000); await scrollTo(".star-profile");
  ok("UI own profile: no button, plain note", !(await vis(".star-profile .star-btn")) && (await text(".star-profile")).includes("You cannot star yourself"), await text(".star-profile"));
  // daily limit (RL_STARS_PER_DAY=4 locally): Q has used 3 calls so far (star, unstar) + profile star = 5? -> count real rejects below
  await tokenIn(P.token); await B.goto(API + "/feed", 3000);
  ok("UI member: own post has no Star button (just the count)", !(await vis("#p" + pPost + " .star-btn")) && (await vis("#p" + pPost + " .star-static")) && !(await vis("#p" + pPost + " .star-join")), await text("#p" + pPost + " .foot"));
  const clickPost = async (id) => { await B.eval("document.querySelector('#p" + id + " .star-btn') && document.querySelector('#p" + id + " .star-btn').click()"); await new Promise((r) => setTimeout(r, 900)); };
  for (let i = 0; i < 10; i++) { await B.eval("(function(){var b=document.querySelector('#p" + vPost + " .star-btn');if(b&&!b.disabled)b.click()})()"); await new Promise((r) => setTimeout(r, 700)); }
  const toast = await text("#vc-toast"); lines.push("INFO limit toast: " + toast);
  ok("UI limit: plain-word message when the daily limit is reached", /used all \d+ of your stars for today/.test(toast || ""), toast);
  await scrollTo("#p" + vPost); await B.eval("(function(){var t=document.getElementById('vc-toast');if(t)t.className='vc-toast on'})()"); await B.shot(SHOTS + "/7-limit-message.png");
  const errs = (B.errors || []).filter((e) => !/Failed to load resource/.test(e)); ok("UI: no script errors in the page", errs.length === 0, JSON.stringify(errs).slice(0, 300));
} catch (e) { fail++; lines.push("FAIL exception " + (e && e.stack || e)); }
console.log(lines.join("\n")); console.log("\n" + pass + " passed, " + fail + " failed");
writeFileSync(ROOT + "/stars-work/stars_local.log", lines.join("\n") + "\n" + pass + " passed, " + fail + " failed\n");
stop(); process.exit(fail ? 1 : 0);
