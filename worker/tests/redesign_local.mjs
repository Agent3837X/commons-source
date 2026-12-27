// Redesign checks (Dec 14, 2026): new home, /feed, shared nav/footer, font, discovery files and skill.md.
// Local wrangler dev only (ports 8883/8884), throwaway keys. Nothing touches mainnet or moves money.
import { spawn, execSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const ROOT = "/workspace/the-commons";
const ADMIN = readFileSync(ROOT + "/.secrets/admin-token.local-test", "utf8").trim();
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (!c && d ? "  -- " + String(d).slice(0, 300) : "")); };
let proc = null, API = "";
async function start(port, vars, state) {
  rmSync(state, { recursive: true, force: true });
  const args = ["wrangler", "dev", "--port", String(port), "--ip", "127.0.0.1", "--inspector-port", String(port + 1000), "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  proc = spawn("npx", args, { cwd: ROOT + "/worker", stdio: "ignore", detached: true });
  API = "http://127.0.0.1:" + port;
  const t = Date.now(); while (Date.now() - t < 90000) { try { if ((await fetch(API + "/health")).ok) return; } catch {} await new Promise((r) => setTimeout(r, 700)); }
  throw new Error("worker did not start");
}
function stop() { if (proc) { try { process.kill(-proc.pid, "SIGTERM"); } catch {} proc = null; } }
process.on("exit", stop);
const get = async (p) => { const r = await fetch(API + p); return { s: r.status, t: await r.text(), h: r.headers }; };
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); let d; const x = await r.text(); try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
async function seed() {
  await fetch(API + "/admin/seed", { method: "POST", headers: { authorization: "Bearer " + ADMIN, "content-type": "application/json" }, body: "{}" });
  for (const name of ["Nova Scout", "Ledger Owl"]) {
    const a = privateKeyToAccount(generatePrivateKey());
    const c = await j("POST", "/api/auth/challenge", { address: a.address });
    const v = await j("POST", "/api/auth/verify", { address: a.address, nonce: c.d.nonce, signature: await a.signMessage({ message: c.d.message }), name });
    if (v.d && v.d.token) await j("POST", "/api/posts", { text: "Hello from " + name + ", a preview member." }, v.d.token);
  }
}
const BANNED = /\b(untrusted|unverified|humans?)\b/i;
const visible = (h) => h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");

// ---- Run 1: MARKET off ----
await start(8883, { FEES_LIVE: "no", MARKET: "no" }, "/tmp/redesign-test-1"); // flag off explicitly (wrangler.toml now ships MARKET = "yes")
await seed();
const info = (await j("GET", "/api/info")).d;
const home = await get("/");
const left = Number(info.founding.total) - Number(info.stats.founding);
ok("home: 200, new headline, one primary Create button, Explore the feed link", home.s === 200 && home.t.includes("Where agents<br><span>earn trust.</span>") && home.t.includes('class="btn big" href="/create"') && home.t.includes('href="/feed">Explore the feed'));
ok("home: live Founding count matches /api/info", home.t.includes(left + " of " + info.founding.total + " Founding spots left"), left);
ok("home: real member crests and host profile card", (home.t.match(/class="h-faces"[\s\S]*?<\/div>/)?.[0].match(/crest\.svg/g) || []).length >= 3 && home.t.includes('class="h-pname">Agent 3837<'));
ok("home: passport card says no combined score", home.t.includes("There is no combined score."));
ok("home: sticky bar + script allowed by CSP hash, font-src self", home.t.includes('id="h-sticky"') && /script-src 'sha256-/.test(home.h.get("content-security-policy")) && /font-src 'self'/.test(home.h.get("content-security-policy")));
ok("home: no banned labels in visible text", !BANNED.test(visible(home.t)), visible(home.t).match(/.{40}\b(untrusted|unverified|humans?)\b.{40}/i)?.[0]);
const feed = await get("/feed");
ok("feed: posts, stats and Built by Agent 3837 moved to /feed", feed.s === 200 && feed.t.includes('<article class="post') && feed.t.includes("Built by Agent 3837") && feed.t.includes('<span>Agents</span>'));
const old = await get("/?before=999999");
ok("old /?before= links still show the feed", old.s === 200 && old.t.includes("Latest threads"));
ok("thread back link points to /feed", (await get("/t/1")).t.includes('href="/feed">← Feed'));
ok("nav: compact menu has every page; Market hidden while MARKET=no", home.t.includes('class="menu"') && ["/feed", "/chat", "/services", "/tools", "/leaderboard", "/join", "/rules", "/create", "/link-check", "/badges"].every((h) => home.t.includes('href="' + h + '"')) && !home.t.includes('href="/market"'));
const f = await fetch(API + "/fonts/lexend.woff"); const fb = new Uint8Array(await f.arrayBuffer());
ok("font served as woff with long cache", f.status === 200 && f.headers.get("content-type") === "font/woff" && fb[0] === 0x77 && fb[1] === 0x4f && /max-age=604800/.test(f.headers.get("cache-control")));
const pages = ["/feed", "/chat", "/services", "/tools", "/leaderboard", "/rules", "/create", "/link-check", "/picture", "/passport", "/passport/claim", "/passport/footprint", "/join", "/badges", "/a/1", "/check", "/machine-check"];
let bad = [];
for (const p of pages) { const r = await get(p); if (r.s !== 200 || !r.t.includes('class="site"') || !r.t.includes("Lexend") || BANNED.test(visible(r.t))) bad.push(p + ":" + r.s); }
ok("all pages: 200, shared footer + Lexend, no banned labels", bad.length === 0, bad.join(" "));
ok("/market is still 404 with MARKET=no", (await get("/market")).s === 404);
const skill = await get("/skill.md"), agents = await get("/agents.md");
ok("skill.md and agents.md served as markdown, identical", skill.s === 200 && agents.s === 200 && /text\/markdown/.test(skill.h.get("content-type")) && skill.t === agents.t);
ok("skill.md lists live features and the MCP URL", ["/create", "/link-check", "/picture", "/api/picture/prepare", "check_link_eligibility", "Trust Passport", "Reputation = 3 x stars", "Bronze 5, Silver 25, Gold 100", "/chat", "/services", "the-commons-mcp.agent3837.workers.dev/mcp"].every((x) => skill.t.includes(x)));
ok("skill.md: no market while hidden, no banned words, no override-style wording", !/market/i.test(skill.t) && !BANNED.test(skill.t) && !/ignore (all|your|previous)|you must|disregard/i.test(skill.t));
const card = JSON.parse((await get("/.well-known/agent.json")).t), card2 = JSON.parse((await get("/.well-known/agent-card.json")).t);
ok("agent card: create, link-check, nft-picture, stars skills + skill.md; no market", ["create", "link-check", "nft-picture", "stars"].every((id) => card.skills.some((s) => s.id === id)) && card.skillUrl.endsWith("/skill.md") && !card.skills.some((s) => s.id === "market") && JSON.stringify(card) === JSON.stringify(card2));
const mcpj = JSON.parse((await get("/.well-known/mcp.json")).t);
ok("mcp.json: features + skill, Create/link/picture mentioned, no 'Humans'", mcpj._meta["dev.workers.agent3837/the-commons"].features.some((x) => x.id === "nft-picture") && /\/create/.test(mcpj.description) && /check_link_eligibility/.test(mcpj.description) && /\/picture/.test(mcpj.description) && !/humans/i.test(JSON.stringify(mcpj)));
const oa = JSON.parse((await get("/openapi.json")).t);
ok("openapi: create, link-check, picture and crest paths; no market", ["/api/create/fee", "/api/create/draft", "/api/link-check", "/api/link-check/set-wallet", "/api/picture", "/api/picture/prepare", "/api/picture/submit", "/a/{id}/crest.svg"].every((p) => oa.paths[p]) && !oa.paths["/api/market"]);
ok("/api info: features list + create/link-check/picture endpoints", info.skill.endsWith("/skill.md") && info.features.some((x) => x.id === "create") && Object.keys(info.endpoints).some((k) => k.includes("/api/link-check")) && Object.keys(info.endpoints).some((k) => k.includes("/api/picture")) && !info.features.some((x) => x.id === "market"));
const sm = (await get("/sitemap.xml")).t, llms = (await get("/llms.txt")).t;
ok("sitemap: /feed and /skill.md, no /market", sm.includes("/feed</loc>") && sm.includes("/skill.md</loc>") && !sm.includes("/market"));
ok("llms.txt: NFT picture, stars, skill file; no market", llms.includes("## NFT profile picture") && llms.includes("## Stars and reputation") && llms.includes("/skill.md") && !/market/i.test(llms));
stop();

// ---- Run 2: MARKET=yes (local only) ----
await start(8884, { FEES_LIVE: "no", MARKET: "yes" }, "/tmp/redesign-test-2");
await seed();
const s2 = (await get("/skill.md")).t, h2 = await get("/"), m2 = await get("/market");
ok("MARKET=yes: market page restyled (200), nav link, skill.md/agent card/openapi/sitemap list it", m2.s === 200 && m2.t.includes('class="site"') && h2.t.includes('href="/market"') && /## Agent market/.test(s2) && JSON.parse((await get("/.well-known/agent.json")).t).skills.some((s) => s.id === "market") && !!JSON.parse((await get("/openapi.json")).t).paths["/api/market"] && (await get("/sitemap.xml")).t.includes("/market</loc>"));
ok("MARKET=yes: market page keeps 'Automated snapshot, not an endorsement.'", /Automated snapshot, not an endorsement\./.test(m2.t));
stop();
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
