// CTA-119 focused tests: OpenSea outside listings on /market (mocked OpenSea), directory two lists, My Account, Link checker tile.
// Unit part bundles src/opensea-market.ts with esbuild and runs it against a stubbed fetch (no network).
// Local part boots wrangler dev with the mocks from profile_env.mjs. Nothing touches OpenSea or mainnet.
import { boot } from "./profile_env.mjs";
import { build } from "esbuild";
import { writeFileSync, readFileSync } from "node:fs";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const DIR = new URL("..", import.meta.url).pathname;
const DA = "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b", CO = "0xed346cef754407662144336fd2835d3600168d1f", NO = "0x9eb6e2025b64f340691e424b7fe7022ffde12438", NAKA0 = "0xd774557b647330c91bf44cfeab205095f7e6c367";
const wei = (eth) => (BigInt(Math.round(eth * 1e6)) * 10n ** 12n).toString();
const L = (contract, id, eth, extra = {}) => ({ order_hash: "0x" + "ab".repeat(32), chain: "ethereum", type: "basic", remaining_quantity: 1, price: { current: { currency: "ETH", decimals: 18, value: wei(eth) } }, asset: { contract, identifier: String(id) }, protocol_data: { parameters: { offer: [{ itemType: 2, token: contract, identifierOrCriteria: String(id) }] } }, ...extra });
const N = (contract, id, name, agent) => ({ identifier: String(id), contract, collection: "x", name, display_image_url: "https://agentnfts.io/api/img/mainnet/" + contract + "/" + id, opensea_url: "https://opensea.io/item/ethereum/" + contract + "/" + id, agent_binding: agent ? { agent_id: "56976", binding_contract: "0x1", agent: { chain: "ethereum", contract_address: "0x8004", token_id: "1" } } : null });
let LISTINGS = {
  darkagents: { listings: [L(DA, 3139, 0.0065), L(DA, 3139, 0.009), L(DA, 787, 0.0071), L(DA, 12, 0.0063, { price: { current: { currency: "WETH", decimals: 18, value: wei(0.001) } } }), L("0x0000000000000000000000000000000000000bad", 5, 0.0001), L(DA, 4470, 4.2)] },
  "compas-by-harto": { listings: [L(CO, 77, 0.0033)] },
  normies: { listings: [L(NO, 1, 0.1), L(NO, 5792, 0.389)] },
};
// AgentNFTs collection pages (registered agent ids + listed tokens). identity.md has none (unreadable) -> nothing from it.
const anHtml = (ids, listed) => '<script>self.__next_f.push([1,"{\\"agents\\":[' + ids.map((i) => '{\\"id\\":\\"' + i + '\\"}').join(",") + '],\\"listings\\":{' + listed + '},\\"capped\\":false}"])<\/script>';
const ls = (o) => Object.entries(o).map(([k, v]) => '\\"' + k + '\\":{\\"price\\":' + v + ',\\"symbol\\":\\"ETH\\"}').join(",");
const AN = {};
function setPages(o = {}) { AN[DA] = anHtml(["3139", "4470"], ls({ 3139: 0.0065, 787: 0.0071, 4470: 4.2 })); AN[NO] = anHtml(["5792", "258"], ls({ 5792: 0.389, 1: 0.1 }));
  AN[NAKA0] = o.naka ? anHtml(["18367", "2220"], o.naka) : anHtml(["18367", "2220"], ls({ 254: 0.1095 })); }
const TB = { ["darkagents:3139"]: L(DA, 3139, 0.0065), ["darkagents:4470"]: L(DA, 4470, 4.2), ["nakamigos:18367"]: { ...L(NAKA0, 18367, 0.5), chain: "ethereum" }, ["nakamigos:2220"]: L(NAKA0, 2220, 0.4) };
const NFTS = { ["ethereum:" + DA + ":3139"]: N(DA, 3139, "Snickerdoodle", true), ["ethereum:" + DA + ":787"]: N(DA, 787, "Dark Agent #787", false), ["ethereum:" + DA + ":4470"]: N(DA, 4470, "TrixMoji <script>alert(1)<\/script>", true), ["ethereum:" + CO + ":77"]: N(CO, 77, "Compas #77", false) };

// ---------- unit ----------
{
  const out = "/tmp/mw-osm-unit.mjs";
  await build({ entryPoints: [DIR + "src/opensea-market.ts"], bundle: true, format: "esm", platform: "neutral", outfile: out, logLevel: "silent" });
  const M = await import(out + "?t=" + Date.now());
  ok("unit: ETH formatting", M.ethFromWei(wei(0.0063)) === "0.0063" && M.ethFromWei("4200000000000000000") === "4.2" && M.ethFromWei("50000000000000") === "0.00005");
  const c = M.OS_COLLECTIONS.find((x) => x.slug === "darkagents");
  const p = M.pickListings(c, LISTINGS.darkagents);
  ok("unit: one listing per token, ETH only, right contract, cheapest first", JSON.stringify(p.map((x) => x.token_id)) === '["3139","787","4470"]' && p[0].price_wei === wei(0.0065), JSON.stringify(p));
  ok("unit: default collections are Ethereum/Base agent collections, Nakamigos included as agents-only", M.OS_COLLECTIONS.every((x) => x.chain === "ethereum" || x.chain === "base") && M.OS_COLLECTIONS.some((x) => x.slug === "nakamigos" && x.agentsOnly) && M.OS_COLLECTIONS.some((x) => x.slug === "darkagents"));
  const page = (listed) => '<script>self.__next_f.push([1,"{\\"agents\\":[{\\"id\\":\\"18367\\",\\"agentId\\":\\"56985\\"},{\\"id\\":\\"2220\\",\\"agentId\\":\\"56961\\"}],\\"listings\\":{' + listed + '},\\"capped\\":false}"])</script>';
  { const pg = M.parseAgentPage(page('\\"254\\":{\\"price\\":0.1095,\\"symbol\\":\\"ETH\\"}')); ok("unit: AgentNFTs page -> registered agent ids + listings map", pg && JSON.stringify(pg.ids) === '["18367","2220"]' && pg.listed && pg.listed["254"] && pg.listed["254"].price === 0.1095, JSON.stringify(pg)); }
  ok("unit: unreadable AgentNFTs page -> null", M.parseAgentPage("<html>nope</html>") === null);
  ok("unit: only https pictures", M.safeImage("https://i2c.seadn.io/a.png") && !M.safeImage("http://x.io/a.png") && !M.safeImage("javascript:alert(1)") && !M.safeImage('https://x.io/a" onerror="x'));
  // stubbed fetch + in-memory cache
  const mk = () => { const rows = new Map(); return { rows, q: async (sql, a) => { if (sql.startsWith("SELECT")) { const r = rows.get(a[0]); return r ? [r] : []; } if (sql.includes("DO UPDATE SET result=excluded.result")) rows.set(a[0], { result: a[1], at: a[2] }); else rows.set(a[0], { result: rows.get(a[0])?.result ?? a[1], at: a[2] }); return []; } }; };
  let calls = []; let mode = "ok"; let anCalls = 0; const osCalls = () => calls.filter((u) => !u.includes("agentnfts.test/")); const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, init) => { calls.push(String(u)); if (!String(u).includes("agentnfts.test/") && init?.headers?.["x-api-key"] !== "k") return new Response("{}", { status: 401 });
    if (mode === "429") return new Response("{}", { status: 429, headers: { "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 3600) } });
    if (String(u).includes("agentnfts.test/")) { anCalls++; const pg = AN[String(u).split("/").pop()]; return pg ? new Response(pg, { status: 200, headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 }); }
    const bt = /collection\/([a-z0-9-]+)\/nfts\/(\d+)\/best/.exec(String(u)); if (bt) { const l = (TB[bt[1] + ":" + bt[2]]); return l ? Response.json(l) : new Response("{}", { status: 404 }); }
    const m = /collection\/([a-z0-9-]+)\/best/.exec(String(u)); if (m) return Response.json(LISTINGS[m[1]] || { listings: [] });
    if (String(u).endsWith("/api/v2/nfts/batch")) { const b = JSON.parse(init.body); return Response.json({ nfts: b.identifiers.map((i) => NFTS[i.chain + ":" + i.contract_address + ":" + i.token_id]).filter(Boolean) }); }
    return new Response("{}", { status: 404 }); };
  const env = { OPENSEA_API_KEY: "k", AGENTNFTS_URL: "https://agentnfts.test" };
  const NAKA = "0xd774557b647330c91bf44cfeab205095f7e6c367";
  NFTS["ethereum:" + NAKA + ":18367"] = { ...N(NAKA, 18367, "Overseer", true) }; NFTS["ethereum:" + NAKA + ":2220"] = { ...N(NAKA, 2220, "Naka 2220", true) };
  NFTS["ethereum:" + NO + ":5792"] = N(NO, 5792, "Normie #5792", true);
  setPages(); const TOKEN_BEST = TB;
  { const s = mk(); const r = await M.outsideListings({}, s.q); ok("unit: no key -> no calls, nothing shown", r.items.length === 0 && osCalls().length === 0 && r.reason === "no_key"); }
  const s = mk(); const t0 = Date.UTC(2026, 11, 15, 20, 0, 0);
  TB["normies:5792"] = L(NO, 5792, 0.389);
  const r1 = await M.outsideListings(env, s.q, t0);
  const ids1 = r1.items.map((x) => x.slug + ":" + x.token_id).sort().join(",");
  ok("unit: only registered agent tokens shown (Dark Agents 3139/4470, Normies 5792, Compas 77); non-agents 787 and Normie #1 hidden; identity.md unreadable -> none", ids1 === "compas-by-harto:77,darkagents:3139,darkagents:4470,normies:5792", ids1);
  ok("unit: AgentNFTs list unreachable -> the 6 default collections, all in one tick", r1.collections.length === 6 && M.tickSize(6) === 6);
  ok("unit: first tick = 3 per-token (Dark Agents 2, Normies 1) + Compas + Loopers + 1 batch = 6 OpenSea calls; no call for Nakamigos (no agent listed)", (() => { const sg = osCalls().filter((u) => /\/api\/v2\/chain\/[^/]+\/contract\/0x[0-9a-f]+\/nfts\/\d+$/.test(u)).length; return sg <= 6 && osCalls().length - sg === 6 && r1.calls === osCalls().length; })() && osCalls().filter((u) => /\/nfts\/\d+\/best/.test(u)).length === 3 && !osCalls().some((u) => u.includes("nakamigos")), osCalls().join(" "));
  const sn = r1.items.find((x) => x.token_id === "3139"), co = r1.items.find((x) => x.slug === "compas-by-harto"), tx = r1.items.find((x) => x.token_id === "4470");
  ok("unit: every card has an AgentNFTs link", r1.items.every((x) => x.agent && x.agentnfts_url) && sn.agentnfts_url === "https://agentnfts.io/c/mainnet/" + DA + "/3139" && co.agentnfts_url === "https://agentnfts.io/c/mainnet/" + CO + "/77");
  ok("unit: OpenSea item URL + name cleaned", sn.opensea_url === "https://opensea.io/item/ethereum/" + DA + "/3139" && !/<script/i.test(tx.name), tx.name);
  calls = []; await M.outsideListings(env, s.q, t0 + 5 * 60e3); ok("unit: within 10 minutes -> served from cache, no calls", osCalls().length === 0);
  calls = []; await M.outsideListings(env, s.q, t0 + 11 * 60e3); ok("unit: next tick -> listings refreshed, pictures still cached (no batch call)", (() => { const sg = osCalls().filter((u) => /\/api\/v2\/chain\/[^/]+\/contract\/0x[0-9a-f]+\/nfts\/\d+$/.test(u)).length; return sg <= 6 && osCalls().length - sg === 5; })() && !osCalls().some((u) => u.includes("batch")), osCalls().join(" "));
  // Nakamigos agents 18367 + 2220 listed: per-token budget (4 per tick) already used by Dark Agents (2) + Normies (1) -> one filtered best-listings call instead
  setPages({ naka: '\\"254\\":{\\"price\\":0.1095,\\"symbol\\":\\"ETH\\"},\\"18367\\":{\\"price\\":0.5,\\"symbol\\":\\"ETH\\"},\\"2220\\":{\\"price\\":0.4,\\"symbol\\":\\"ETH\\"}' });
  LISTINGS.nakamigos = { listings: [L(NAKA, 254, 0.1095), L(NAKA, 2220, 0.4), L(NAKA, 18367, 0.5)] };
  calls = []; const nk = await M.outsideListings(env, s.q, t0 + 22 * 60e3);
  const nkItems = nk.items.filter((x) => x.slug === "nakamigos");
  ok("unit: Nakamigos shows only listed registered agent tokens (filtered best listings)", nkItems.length === 2 && nkItems.every((x) => ["18367", "2220"].includes(x.token_id)) && !nk.items.some((x) => x.token_id === "254"), JSON.stringify(nkItems.map((x) => x.token_id)));
  ok("unit: per-token calls capped per tick", osCalls().filter((u) => /\/nfts\/\d+\/best/.test(u)).length <= M.TICK_TOKENS && osCalls().some((u) => /collection\/nakamigos\/best\?limit=100/.test(u)), osCalls().join(" "));
  setPages();
  calls = []; const pz = await M.outsideListings(env, s.q, Date.UTC(2026, 11, 16, 16, 10)); ok("unit: mint pause 11:00-11:45 AM ET Dec 16 -> no OpenSea calls, cached list served", osCalls().length === 0 && pz.items.some((x) => x.slug === "nakamigos") && pz.reason === "paused");
  { const s2 = mk(); calls = []; const pz2 = await M.outsideListings(env, s2.q, Date.UTC(2026, 11, 16, 16, 44)); ok("unit: pause with no cache -> hidden, no calls", osCalls().length === 0 && pz2.items.length === 0); }
  calls = []; const after = await M.outsideListings(env, s.q, Date.UTC(2026, 11, 16, 16, 46)); ok("unit: pause ends at 11:45 AM ET", osCalls().length > 0 && after.items.length === 4, after.items.length);
  mode = "429"; calls = []; const rl = await M.outsideListings(env, s.q, Date.UTC(2026, 11, 16, 17, 0)); ok("unit: 429 -> keeps last list", rl.items.length === 4 && rl.reason === "rate_limited", rl.items.length + " " + rl.reason);
  calls = []; await M.outsideListings(env, s.q, Date.UTC(2026, 11, 16, 17, 5)); ok("unit: 429 -> backs off (no calls for at least 10 minutes)", osCalls().length === 0);
  mode = "ok";
  // All ERC-8217 collections from AgentNFTs (/api/data): Ethereum + Base with listings only, rotation keeps calls under budget
  const FX = JSON.parse(readFileSync(DIR + "tests/fixtures_agentnfts_snapshot.json", "utf8"));
  const cols = M.collectionsFromData(FX.data);
  ok("unit: collections from AgentNFTs: no Robinhood, no 'no listings', ETH/Base only", cols.length === 21 && cols.every((c) => c.chain === "ethereum" || c.chain === "base") && !cols.some((c) => /robinhood/i.test(c.chain)) && cols.some((c) => c.slug === "compas-by-harto" && c.allAgents) && cols.some((c) => c.slug === "normies" && !c.allAgents), cols.length);
  { globalThis.fetch = async (u, init) => { calls.push(String(u)); if (String(u).endsWith("/api/data")) return Response.json(FX.data); if (String(u).includes("agentnfts.test/")) return new Response("nope", { status: 404 }); if (String(u).includes("/nfts/batch")) return Response.json({ nfts: [] }); return Response.json({ listings: [] }); };
    const s3 = mk(); let total = 0, maxTick = 0; const seen = new Set();
    for (let k = 0; k < 6; k++) { calls = []; const r = await M.outsideListings(env, s3.q, Date.UTC(2026, 11, 17, 12, 0) + k * 10 * 60e3); const n = osCalls().filter((u) => !u.endsWith("/api/data")).length; total += n; maxTick = Math.max(maxTick, n); for (const u of osCalls()) { const m = /collection\/([a-z0-9-]+)\//.exec(u); if (m) seen.add(m[1]); } }
    ok("unit: 21 collections -> 6 per tick, one hour of ticks <= 150 OpenSea calls, every whole-agent collection reached", M.tickSize(21) === 6 && total <= 150 && maxTick <= 16 + 3 + 6 && seen.has("compas-by-harto") && seen.has("loopers-639312714"), "total " + total + " max " + maxTick);
    globalThis.fetch = realFetch; }
  mode = "ok"; globalThis.fetch = realFetch;
}

// ---------- local worker ----------
const env = await boot({ dir: DIR.replace(/\/$/, ""), port: 8900, insp: 9300, state: "/tmp/dir2-mw", mockPort: 8901, adapterPort: 8902, rpcPort: 8903, osPort: 8904 });
writeFileSync("/workspace/the-commons/market-work/serve.ready", JSON.stringify({ API: env.API, M: env.M.agent && env.M.agent.id, Mtoken: env.M.token, A: env.A.agent && env.A.agent.id }));
try {
  setPages(); Object.assign(env.os.st.listings, LISTINGS); Object.assign(env.os.st.nfts, NFTS); Object.assign(env.os.st.tokenBest, TB); Object.assign(env.os.st.anPages, AN);
  const get = async (p) => { const r = await fetch(env.API + p); return { s: r.status, t: await r.text(), h: r.headers }; };
  const before = env.os.st.calls;
  const mk = await get("/market");
  ok("market: grid with outside listing cards", mk.s === 200 && (mk.t.match(/data-item="os:/g) || []).length === 4 && mk.t.includes('class="ac-grid"'), mk.s);
  const dt = await get("/market/os/darkagents/3139");
  ok("market: Listed on OpenSea tag; card opens detail page; Buy opens OpenSea in a new tab", mk.t.includes(">On OpenSea<") && mk.t.includes('href="/agent/nft/darkagents/3139"') && dt.s === 200 && dt.t.includes('href="https://opensea.io/item/ethereum/' + DA + '/3139" target="_blank" rel="noopener noreferrer nofollow">Buy on OpenSea') && !dt.t.includes('href="https://agentnfts.io') && !mk.t.includes('href="https://agentnfts.io'));
  ok("market: only registered agents (no Dark Agent #787, no Normie #1)", !mk.t.includes("/agent/nft/darkagents/787") && !mk.t.includes('/agent/nft/normies/1"') && mk.t.includes("/agent/nft/normies/5792"));
  ok("market: Listed here / Listed on OpenSea filter", mk.t.includes('name="src" value="here"') && !(await get("/market?src=here")).t.includes('data-item="os:'));
  ok("market: token name escaped", !mk.t.includes("<script>alert(1)"));
  ok("market: CSP allows https pictures on this page", /img-src[^;]*https:/.test(mk.h.get("content-security-policy") || ""));
  const used = env.os.st.calls - before; const mk2 = await get("/market");
  ok("market: second visit uses the cache (no OpenSea calls)", env.os.st.calls - before === used && mk2.t.includes('data-item="os:'), used + " then " + (env.os.st.calls - before));
  const bs = await get("/market?chain=base"); ok("market: chain filter hides Ethereum outside listings", !bs.t.includes('data-item="os:darkagents'));
  ok("market: no forbidden labels", !/\b(untrusted|unverified|human)\b/i.test(mk.t.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<script[\s\S]*?<\/script>/g, "")));
  const d = await get("/directory");
  ok("directory: two lists, members on top, no Claimed only checkbox", d.s === 200 && d.t.indexOf(">Commons members<") > 0 && d.t.indexOf(">Commons members<") < d.t.indexOf(">Other agents on the registry<") && !d.t.includes("Claimed only") && d.t.includes('name="list"'));
  ok("directory: Your agent pin slot + script by CSP hash", d.t.includes('id="dir-you"') && /script-src 'sha256-/.test(d.h.get("content-security-policy") || ""));
  ok("directory: members listed (montanakind.eth)", d.t.includes("montanakind.eth"));
  const sm = await get("/search?q=test&list=members"); ok("search: list=members shows only members", sm.s === 200 && sm.t.includes(">Commons members<") && !sm.t.includes(">Other agents on the registry<"));
  const sr = await get("/search?q=test&list=registry"); ok("search: list=registry hides members", sr.s === 200 && !sr.t.includes(">Commons members<") && sr.t.includes(">Other agents on the registry<"));
  const sc = await get("/search?q=test&claimed=1"); ok("search: old claimed=1 links still work", sc.s === 200 && sc.t.includes('value="members" selected'));
  const a = await get("/account"); ok("account: page with sign-in prompt + member tiles", a.s === 200 && a.t.includes("Sign in with my wallet") && a.t.includes('data-acct="picture"') && a.t.includes('data-acct="posts"') && a.t.includes('data-acct="links"') && a.t.includes("/join"));
  ok("header menu: My Account link", (await get("/feed")).t.includes('href="/account" class="macct">My Account<'));
  const tl = await get("/tools"); ok("tools hub: Link checker tile with the new line", tl.t.includes('href="/link-check"') && tl.t.includes("See which wallet controls your agent ID, and fix it."));
  const lc = await get("/link-check"); ok("link checker: new wording", lc.t.includes("See which wallet controls your agent ID, and fix it.") && !lc.t.includes("See what links your agent ID"));
  ok("routes kept: /leaderboard and /builders", (await get("/leaderboard")).s === 200 && (await get("/builders")).s === 200);
  const me = await fetch(env.API + "/api/me", { headers: { authorization: "Bearer " + env.M.token } }); ok("signed-in member session works for the pin", me.status === 200);
} finally { if (!process.env.KEEP) await env.stop(); }
const fails = results.filter((x) => !x).length;
console.log("\n" + (results.length - fails) + " passed, " + fails + " failed");
if (process.env.KEEP) { console.log("KEEP: server left running"); setInterval(() => {}, 1 << 30); } else process.exit(fails ? 1 : 0);
