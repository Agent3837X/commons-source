// Outside listings on /market (CTA-119): agent NFTs listed for sale on OpenSea, shown next to members' own Seaport listings.
// Read-only and non-custodial: we only show the listing; "Buy" opens the item on OpenSea in a new tab. We never hold money.
// Collections come from agentnfts.io (an index of NFTs registered as AI agents through ERC-8217, https://agentnfts.io/api/data),
// limited to Ethereum and Base. Uses the worker's OpenSea key (env.OPENSEA_API_KEY); without it this whole section is skipped.
// Calls per refresh: one "best listings" call per collection + one /nfts/batch call for pictures and names not cached yet.
// Rotation: see "all ERC-8217 agent collections" below (passport_cache key osmarket:v4, registry osreg:v1); NFT details cached 7 days (osnft:<chain>:<contract>:<id>).
// Mint-safety pause (ospause.ts): no OpenSea calls 2026-12-16 16:00-16:45 UTC; cached listings are served, or none.
// Text from token metadata (names) is cleaned and escaped; descriptions and traits are never shown.
import { openSeaPaused } from "./ospause";
import { cleanName } from "./sanitize";
import { recordTick } from "./nft-agents";

// Only registered agent tokens are shown (Luke, Dec 15 2026). allAgents = whole collection is agents (no filter).
// agentsOnly = per-token: read registered agent ids + listed tokens from the AgentNFTs page, then one OpenSea call per listed agent (shared cap).
// agentFilter = one "best listings" call (up to 100) kept only for registered agent ids from the AgentNFTs page.
export type OsCollection = { slug: string; name: string; chain: "ethereum" | "base"; contract: string; allAgents: boolean; agentsOnly?: boolean; agentFilter?: boolean };
// From agentnfts.io/api/data (Dec 15, 2026). allAgents = every token in the collection is a registered agent there.
export const OS_COLLECTIONS: OsCollection[] = [
  { slug: "darkagents", name: "Dark Agents", chain: "ethereum", contract: "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b", allAgents: false, agentsOnly: true },
  { slug: "normies", name: "Normies", chain: "ethereum", contract: "0x9eb6e2025b64f340691e424b7fe7022ffde12438", allAgents: false, agentFilter: true },
  { slug: "identitymd", name: "identity.md", chain: "ethereum", contract: "0x0000ec93127baa929e58e97dd0095a2bfb38ec1d", allAgents: false, agentFilter: true },
  { slug: "compas-by-harto", name: "Compas", chain: "ethereum", contract: "0xed346cef754407662144336fd2835d3600168d1f", allAgents: true },
  { slug: "loopers-639312714", name: "Loopers", chain: "base", contract: "0x1649cd37f4748807b4882fc48765ba0b2affa94a", allAgents: true },
  // Nakamigos (added Dec 15, 2026 at Luke's request): only tokens registered as agents (6 of 19,928 on Dec 15). agentsOnly = read the
  // registered agent token IDs from the AgentNFTs collection page (no OpenSea call), then ask OpenSea for the best listing of each.
  { slug: "nakamigos", name: "Nakamigos", chain: "ethereum", contract: "0xd774557b647330c91bf44cfeab205095f7e6c367", allAgents: false, agentsOnly: true },
];
const MAX_AGENT_TOKENS = 12; // cards per agents-only collection
export const MAX_TOKEN_CALLS = 3; // per-token OpenSea calls per refresh, across all agents-only collections (cheapest first)
const FILTER_LIMIT = 100; // best listings read for agentFilter collections
const FILTER_CARDS = 24; // cards kept per agentFilter collection

// Data embedded in the AgentNFTs collection page: "agents":[{"id":"18367",...}] (registered agent tokens)
// and "listings":{"254":{"price":0.1095,"symbol":"ETH"},...} (tokens currently listed, from OpenSea). Returns null if unreadable.
export type AgentPage = { ids: string[]; listed: Record<string, { price: number; symbol: string }> | null };
export function parseAgentPage(html: string): AgentPage | null {
  const b = String(html || "").replace(/\\"/g, '"');
  const k = b.indexOf('"agents":['); if (k < 0) return null;
  const e = b.indexOf("]", k); if (e < 0) return null;
  const ids = [...new Set([...b.slice(k, e).matchAll(/"id":"(\d{1,12})"/g)].map((m) => m[1]))];
  let listed: AgentPage["listed"] = null;
  const lk = b.indexOf('"listings":{');
  if (lk >= 0) { let d = 0, x = lk + 11; for (; x < b.length; x++) { if (b[x] === "{") d++; else if (b[x] === "}") { d--; if (d === 0) break; } }
    listed = {}; for (const m of b.slice(lk, x).matchAll(/"(\d{1,12})":\{"price":([0-9.eE+-]+),"symbol":"([A-Za-z0-9]+)"\}/g)) listed[m[1]] = { price: Number(m[2]), symbol: m[3] }; }
  if (/"capped":true/.test(b)) listed = null; // AgentNFTs only sampled the listings: don't trust the map
  return { ids, listed };
}
export const parseAgentIds = (html: string) => parseAgentPage(html)?.ids ?? null;
async function agentPage(env: any, c: OsCollection, q: Q, now: number): Promise<AgentPage | null> {
  const key = "anftsids:" + c.slug; let cached: AgentPage | null = null, at = 0;
  try { const row = (await q("SELECT result, at FROM passport_cache WHERE k=?", [key]))[0]; if (row) { cached = JSON.parse(row.result); at = Number(row.at) || 0; } } catch {}
  if (cached && now - at < OS_TTL) return cached; // same 10-minute rhythm as the listings
  try {
    const chain = c.chain === "base" ? "base" : "mainnet";
    const r = await fetch(String(env.AGENTNFTS_URL || "https://agentnfts.io") + "/c/" + chain + "/" + c.contract, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(6000) });
    const pg = r.ok ? parseAgentPage(await r.text()) : null;
    if (pg) { try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [key, JSON.stringify(pg), now]); } catch {} return pg; }
  } catch {}
  return cached;
}
// Best listing of one NFT -> same shape as a best-listings entry, or null when it is not listed.
async function bestForToken(env: any, c: OsCollection, id: string) {
  const r = await osGet(env, "/api/v2/listings/collection/" + encodeURIComponent(c.slug) + "/nfts/" + encodeURIComponent(id) + "/best");
  if (!r.ok || !r.j) return { ok: r.status === 404, status: r.status, j: { listings: [] } };
  const l = Array.isArray(r.j.listings) ? r.j.listings : [r.j];
  return { ok: true, status: r.status, j: { listings: l.map((x: any) => (x && !x.asset ? { ...x, asset: { contract: c.contract, identifier: id } } : x)) } };
}
export const OS_TTL = 600; // seconds between refreshes
const NFT_TTL = 7 * 86400;
const PIC_BATCHES = 3; // batch calls per tick for names/pictures (50 NFTs each): worst tick 12 + 3 + 3 = 18 -> <= 108/hour
const PIC_RETRY = 6 * 3600;
const PIC_SINGLE = 6; // single NFT reads per tick for items still without a picture: worst tick 12 + 3 listings/token + 3 batch + 6 single = 24 -> <= 144/hour
const PIC_SINGLE_ALWAYS = true; // also top up with single reads when the batch left items without pictures // retry an NFT that came back without a picture after 6 hours
const PER_COLL = 12; // cards per whole-agent collection (grid layout, CTA-121)
const AGENTNFTS_CHAIN: Record<string, string> = { ethereum: "mainnet", base: "base" };

export type OsItem = { slug: string; collection: string; chain: string; contract: string; token_id: string; price_wei: string; price_eth: string;
  name: string; image: string | null; opensea_url: string; agentnfts_url: string | null; agent: boolean;
  seller?: string | null; listed_at?: number | null; agent_id?: string | null }; // seller = Seaport offerer (lowercase); listed_at = order start (unix s)
export type OsStat = { listed: number; floor: number | null }; // listed registered agent tokens + lowest price (ETH), from the AgentNFTs page
type Q = (sql: string, args: any[]) => Promise<any[]>;

export function osCollections(env: any): OsCollection[] {
  const want = String(env.OPENSEA_MARKET_SLUGS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return want.length ? OS_COLLECTIONS.filter((c) => want.includes(c.slug)) : OS_COLLECTIONS;
}
export function ethFromWei(wei: string): string {
  let v: bigint; try { v = BigInt(wei); } catch { return "?"; }
  const whole = v / 10n ** 18n, frac = (v % 10n ** 18n).toString().padStart(18, "0");
  // up to 4 decimals, more only for prices under 0.0001 ETH
  let d = 4; while (d < 8 && whole === 0n && /^0+$/.test(frac.slice(0, d))) d++;
  const f = frac.slice(0, d).replace(/0+$/, "");
  return whole.toString() + (f ? "." + f : "");
}
export const openSeaItemUrl = (c: { chain: string; contract: string }, id: string) => "https://opensea.io/item/" + c.chain + "/" + c.contract + "/" + id;
export const agentNftsUrl = (c: { chain: string; contract: string }, id: string) => AGENTNFTS_CHAIN[c.chain] ? "https://agentnfts.io/c/" + AGENTNFTS_CHAIN[c.chain] + "/" + c.contract + "/" + id : null;
// Only https pictures; anything else falls back to a letter tile.
export function safeImage(u: unknown): string | null {
  const s = String(u ?? "").trim();
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s"'<>]*$/i.test(s) || s.length > 600) return null;
  return s;
}

// Best listings -> one cheapest listing per token, ETH only, the right contract and chain, fixed price.
export type Picked = { token_id: string; price_wei: string; seller?: string | null; listed_at?: number | null };
export function pickListings(c: OsCollection, j: any, n = PER_COLL, allow?: Set<string> | null): Picked[] {
  const out: Picked[] = []; const seen = new Set<string>();
  for (const l of Array.isArray(j?.listings) ? j.listings.slice(0, allow ? FILTER_LIMIT : 60) : []) {
    try {
      if (l.chain && String(l.chain).toLowerCase() !== c.chain) continue;
      const p = l.price?.current; if (!p || String(p.currency).toUpperCase() !== "ETH" || Number(p.decimals) !== 18 || !/^\d{1,30}$/.test(String(p.value))) continue;
      const offer = l.protocol_data?.parameters?.offer?.[0]; const assetC = String(l.asset?.contract || offer?.token || "").toLowerCase();
      const id = String(l.asset?.identifier ?? offer?.identifierOrCriteria ?? "");
      if (assetC !== c.contract || !/^\d{1,78}$/.test(id) || seen.has(id)) continue;
      if (allow && !allow.has(id)) continue; // not a registered agent token
      const qty = Number(l.remaining_quantity ?? 1); if (qty !== 1) continue;
      const pp = l.protocol_data?.parameters || {}; const off = String(pp.offerer || "").toLowerCase(); const st = Number(pp.startTime);
      seen.add(id); out.push({ token_id: id, price_wei: String(p.value), seller: /^0x[0-9a-f]{40}$/.test(off) ? off : null, listed_at: Number.isFinite(st) && st > 0 ? Math.floor(st) : null });
      if (out.length >= n) break;
    } catch {}
  }
  return out.sort((a, b) => (BigInt(a.price_wei) < BigInt(b.price_wei) ? -1 : BigInt(a.price_wei) > BigInt(b.price_wei) ? 1 : 0));
}

type Nft = { name: string | null; image: string | null; agent: boolean; os: string | null; agent_id?: string | null };
function nftFrom(x: any): Nft {
  const nm = cleanName(String(x?.name ?? "").slice(0, 80));
  const os = String(x?.opensea_url ?? ""); 
  return { name: nm.name || null, image: safeImage(x?.display_image_url) || safeImage(x?.image_url), agent: !!(x?.agent_binding && x.agent_binding.agent_id != null), os: /^https:\/\/opensea\.io\/(item|assets)\//.test(os) ? os : null,
    agent_id: x?.agent_binding && /^\d{1,12}$/.test(String(x.agent_binding.agent_id)) ? String(x.agent_binding.agent_id) : null };
}

export async function osFetch(env: any, path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; j: any; reset: number | null }> { return osGet(env, path, init); }
async function osGet(env: any, path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; j: any; reset: number | null }> {
  try {
    const r = await fetch(String(env.OPENSEA_API_URL || "https://api.opensea.io") + path, { ...(init || {}), headers: { "x-api-key": String(env.OPENSEA_API_KEY), accept: "application/json", ...(init && init.body ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(5000) });
    const reset = Number(r.headers.get("x-ratelimit-reset")) || null;
    if (!r.ok) return { ok: false, status: r.status, j: null, reset };
    return { ok: true, status: r.status, j: await r.json(), reset };
  } catch { return { ok: false, status: 0, j: null, reset: null }; }
}

// ---------- all ERC-8217 agent collections with listings, refreshed in a rotation (CTA-121, Luke 4:11 PM Dec 15) ----------
// Collections come from https://agentnfts.io/api/data (cached 6 hours): Ethereum + Base only (Robinhood chain skipped), only ones
// AgentNFTs shows with OpenSea listings (a floor; "no listings" skipped). Fallback: OS_COLLECTIONS above.
// Every 10 minutes (on a page view) one tick refreshes the collections refreshed longest ago: ceil(n/4) of them, 6..12 per tick,
// so each collection refreshes about every 30-50 minutes. Per collection: the AgentNFTs page (free, not OpenSea) tells which
// registered agent tokens are listed; then ONE OpenSea call (best listings, filtered to registered agents) or, when 1-4 agents are
// listed, one call per listed agent token (MAX_TOKEN_CALLS per tick). Collections with no listed agent need no OpenSea call.
// Whole-agent collections (every token is an agent) skip the AgentNFTs page and use one best-listings call.
// Plus at most one /nfts/batch call per tick for new names/pictures. Worst case per tick: 12 + 3 + 1 = 16 calls -> <= 96/hour
// (free key: 600 reads/hour). A 429 stops the tick and backs off at least 10 minutes. Mint pause (ospause.ts) = no calls at all.
export type OsCollMeta = OsCollection & { image?: string | null; floor?: number | null; sales7d?: number; agentCount?: number };
const REG_KEY = "osreg:v1", REG_TTL = 6 * 3600;
const CK = "osmarket:v4";
export const TICK_MIN = 6, TICK_MAX = 12, TICK_TOKENS = 4;
export const tickSize = (n: number) => Math.min(TICK_MAX, Math.max(TICK_MIN, Math.ceil(n / 4)));
const ALL_CARDS = 12; // cards per whole-agent collection
export function collectionsFromData(j: any): OsCollMeta[] {
  const out: OsCollMeta[] = []; const seen = new Set<string>();
  for (const r of Array.isArray(j?.rows) ? j.rows : []) {
    try {
      const chain = r.chain === "mainnet" ? "ethereum" : r.chain === "base" ? "base" : null; if (!chain) continue; // Robinhood chain and others skipped
      const m = r.market || {}; const slug = String(m.slug || "").toLowerCase(); const contract = String(r.address || "").toLowerCase();
      if (!/^[a-z0-9-]{1,60}$/.test(slug) || seen.has(slug) || !/^0x[0-9a-f]{40}$/.test(contract)) continue;
      if (m.floor == null || m.error === "no listings") continue;
      const agents = Number(r.agents) || 0, supply = Number(m.supply) || 0;
      seen.add(slug);
      out.push({ slug, name: cleanName(String(r.name || m.name || slug).slice(0, 60)).name || slug, chain, contract, allAgents: r.mode === "project" || (supply > 0 && agents >= supply),
        image: safeImage(m.image) || safeImage(r.image), floor: String(m.symbol || "").toUpperCase() === "ETH" && Number(m.floor) > 0 ? Number(m.floor) : null, sales7d: Number(m.sales7d) || 0, agentCount: agents });
    } catch {}
  }
  return out;
}
async function registry(env: any, q: Q, now: number): Promise<OsCollMeta[]> {
  if (String(env.OPENSEA_MARKET_SLUGS || "") || String(env.MARKET_ALL_COLLECTIONS || "yes") === "no") return osCollections(env); // fixed list (off switch / tests)
  let cached: OsCollMeta[] | null = null, at = 0;
  try { const row = (await q("SELECT result, at FROM passport_cache WHERE k=?", [REG_KEY]))[0]; if (row) { cached = JSON.parse(row.result); at = Number(row.at) || 0; } } catch {}
  if (cached && cached.length && now - at < REG_TTL) return cached;
  try {
    const r = await fetch(String(env.AGENTNFTS_URL || "https://agentnfts.io") + "/api/data", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    const list = r.ok ? collectionsFromData(await r.json()) : [];
    if (list.length) { try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [REG_KEY, JSON.stringify(list), now]); } catch {} return list; }
  } catch {}
  return cached && cached.length ? cached : OS_COLLECTIONS;
}

type CollState = { at: number; items: OsItem[]; stat?: OsStat | null };
type MarketState = { tick: number; backoff?: number; cols: Record<string, CollState> };
export type OsState = { items: OsItem[]; at: number; source: "fresh" | "cache" | "none"; reason?: string; stats?: Record<string, OsStat>; collections?: OsCollMeta[]; calls?: number };

function assemble(reg: OsCollMeta[], st: MarketState, source: OsState["source"], reason?: string, calls?: number, env?: any): OsState {
  const items: OsItem[] = [], stats: Record<string, OsStat> = {};
  for (const c of reg) { const s = st.cols[c.slug]; if (!s) continue; items.push(...(s.items || [])); if (s.stat) stats[c.slug] = s.stat; }
  // Picture fallback (Dec 15): items still without an OpenSea picture use the AgentNFTs image route, which redirects to the
  // picture (checked Dec 15: all 80 market cards without a picture had one there). No OpenSea call. Set MARKET_AN_PIC=no to turn off.
  if (String(env?.MARKET_AN_PIC || "yes") !== "no") for (let i = 0; i < items.length; i++) { const it = items[i]; if (it.image) continue;
    const ch = AGENTNFTS_CHAIN[it.chain]; if (!ch || !/^0x[0-9a-f]{40}$/.test(String(it.contract)) || !/^\d{1,78}$/.test(String(it.token_id))) continue;
    items[i] = { ...it, image: "https://agentnfts.io/api/img/" + ch + "/" + it.contract + "/" + it.token_id }; }
  return { items, at: st.tick || 0, source: items.length || source === "fresh" ? source : "none", reason, stats, collections: reg, calls };
}

// Returns outside listings for /market. Never throws. Never calls OpenSea without a key, during the pause, during a back-off,
// or more than once per 10 minutes (one tick).
export async function outsideListings(env: any, q: Q, nowMs: number = Date.now()): Promise<OsState> {
  if (!String(env.OPENSEA_API_KEY || "")) return { items: [], at: 0, source: "none", reason: "no_key" };
  if (String(env.MARKET_OPENSEA || "yes") === "no") return { items: [], at: 0, source: "none", reason: "off" };
  const now = Math.floor(nowMs / 1000);
  let st: MarketState = { tick: 0, cols: {} };
  try { const row = (await q("SELECT result, at FROM passport_cache WHERE k=?", [CK]))[0]; if (row) { st = { tick: 0, cols: {}, ...JSON.parse(row.result) }; st.tick = Number(row.at) || 0; } } catch {}
  if (openSeaPaused(nowMs)) { let reg = OS_COLLECTIONS as OsCollMeta[]; try { const row = (await q("SELECT result FROM passport_cache WHERE k=?", [REG_KEY]))[0]; if (row) reg = JSON.parse(row.result); } catch {} if (String(env.OPENSEA_MARKET_SLUGS || "")) reg = osCollections(env); return assemble(reg, st, "cache", "paused", env); }
  const reg = await registry(env, q, now);
  if (st.tick && now - st.tick < OS_TTL) return assemble(reg, st, "cache", "fresh_cache", env);
  if (st.backoff && now < st.backoff) return assemble(reg, st, "cache", "backoff", env);
  const save = async (s: MarketState, at: number) => { try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [CK, JSON.stringify({ cols: s.cols, ...(s.backoff ? { backoff: s.backoff } : {}) }), at]); } catch {} };
  await save(st, now); // claim the tick first so other visitors keep getting the cached list meanwhile
  const size = Math.min(30, Math.max(1, Number(env.OPENSEA_TICK) || tickSize(reg.length))); // OPENSEA_TICK: optional override (tests/tuning)
  const due = reg.slice().sort((a, b) => (st.cols[a.slug]?.at || 0) - (st.cols[b.slug]?.at || 0)).slice(0, size);
  let calls = 0, tokenLeft = TICK_TOKENS, limited: { reset: number | null } | null = null;
  const fresh: { c: OsCollMeta; picked: Picked[] }[] = []; const definitive: string[] = []; // collections whose listings we now know for sure
  for (const c of due) {
    const old = st.cols[c.slug];
    const pg = c.allAgents ? null : await agentPage(env, c, q, now); // whole-agent collections need no agent list: one best-listings call
    const listedAgents = pg && pg.listed ? pg.ids.filter((id) => pg.listed![id]) : null;
    const px = listedAgents ? listedAgents.map((id) => pg!.listed![id]).filter((l) => String(l.symbol).toUpperCase() === "ETH").map((l) => Number(l.price)).filter((p) => p > 0) : [];
    const stat: OsStat | null = listedAgents ? { listed: listedAgents.length, floor: px.length ? Math.min(...px) : null } : old?.stat ?? null;
    if (!c.allAgents && (!pg || !pg.ids.length)) { st.cols[c.slug] = { at: now, items: old?.items || [], stat }; continue; } // cannot tell which tokens are agents: keep what we had
    const allow = c.allAgents ? null : new Set(pg!.ids);
    if (listedAgents && listedAgents.length === 0) { st.cols[c.slug] = { at: now, items: [], stat }; definitive.push(c.slug); continue; } // no agent listed: no OpenSea call
    let res: { ok: boolean; status: number; j: any; reset: number | null };
    const ethListed = !c.allAgents && listedAgents ? listedAgents.filter((id) => String(pg!.listed![id].symbol).toUpperCase() === "ETH").sort((a, b) => pg!.listed![a].price - pg!.listed![b].price) : null;
    if (ethListed && ethListed.length === 0) { st.cols[c.slug] = { at: now, items: [], stat }; definitive.push(c.slug); continue; } // only non-ETH listings (we show ETH prices only)
    if (ethListed && ethListed.length <= tokenLeft) {
      const rs: any[] = []; for (const id of ethListed) { calls++; tokenLeft--; const r = await bestForToken(env, c, id); rs.push(r); if (r.status === 429) break; }
      const bad = rs.find((x) => !x.ok);
      res = { ok: !bad, status: bad ? bad.status : 200, j: { listings: rs.flatMap((x) => x.j.listings) }, reset: null };
    } else {
      calls++; res = await osGet(env, "/api/v2/listings/collection/" + encodeURIComponent(c.slug) + "/best?limit=" + (c.allAgents ? ALL_CARDS * 3 : FILTER_LIMIT));
    }
    if (res.status === 429) { limited = { reset: res.reset }; break; }
    if (!res.ok) { st.cols[c.slug] = { at: now, items: (old?.items || []).filter((x) => !allow || allow.has(x.token_id)), stat }; continue; }
    fresh.push({ c, picked: pickListings(c, res.j, c.allAgents ? ALL_CARDS : FILTER_CARDS, allow) }); definitive.push(c.slug);
    st.cols[c.slug] = { at: now, items: old?.items || [], stat }; // items filled in below
  }
  for (const f of fresh) st.cols[f.c.slug].items = f.picked.map((p) => (
    { slug: f.c.slug, collection: f.c.name, chain: f.c.chain, contract: f.c.contract, token_id: p.token_id, price_wei: p.price_wei, price_eth: ethFromWei(p.price_wei),
      name: f.c.name + " #" + p.token_id, image: null, opensea_url: openSeaItemUrl(f.c, p.token_id), agentnfts_url: agentNftsUrl(f.c, p.token_id), agent: true,
      seller: p.seller ?? null, listed_at: p.listed_at ?? null, agent_id: null }));
  // Names and pictures (picture fix, Dec 15): cached per NFT (7 days). Every stored item without a cached picture, from any
  // collection (not only the ones refreshed this tick), is backfilled: up to PIC_BATCHES batch calls of 50 per tick.
  const nfts = new Map<string, Nft>(); const key = (chain: string, contract: string, id: string) => "osnft:" + chain + ":" + contract + ":" + id;
  const missing: { chain: string; contract: string; token_id: string }[] = []; const seenK = new Set<string>();
  for (const c of reg) for (const it of (st.cols[c.slug]?.items || []) as OsItem[]) {
    const k = key(it.chain, it.contract, it.token_id); if (seenK.has(k)) continue; seenK.add(k);
    let cached: Nft | null = null, at = 0;
    try { const row = (await q("SELECT result, at FROM passport_cache WHERE k=?", [k]))[0]; if (row) { cached = JSON.parse(row.result); at = Number(row.at) || 0; } } catch {}
    if (cached && now - at < (cached.image ? NFT_TTL : PIC_RETRY)) { nfts.set(k, cached); continue; } // no picture last time: try again after PIC_RETRY
    missing.push({ chain: it.chain, contract: it.contract, token_id: it.token_id });
  }
  // Refreshed collections first, then the rest.
  const freshK = new Set(fresh.flatMap((f) => f.picked.map((p) => key(f.c.chain, f.c.contract, p.token_id))));
  missing.sort((x, y) => Number(freshK.has(key(y.chain, y.contract, y.token_id))) - Number(freshK.has(key(x.chain, x.contract, x.token_id))));
  let batchBroken = false;
  for (let bi = 0; bi < PIC_BATCHES && missing.length > bi * 50 && !limited; bi++) {
    const chunk = missing.slice(bi * 50, bi * 50 + 50); calls++;
    const b = await osGet(env, "/api/v2/nfts/batch", { method: "POST", body: JSON.stringify({ identifiers: chunk.map((p) => ({ chain: p.chain, contract_address: p.contract, token_id: p.token_id })) }) });
    if (b.status === 429) { limited = { reset: b.reset }; break; }
    if (!b.ok) { batchBroken = true; break; } // batch refused: fall back to single NFT reads below
    const got = new Set<string>();
    for (const x of Array.isArray(b.j?.nfts) ? b.j.nfts : []) {
      const xc = String(x?.contract || x?.contract_address || "").toLowerCase(); const id = String(x?.identifier ?? x?.token_id ?? "");
      const p = chunk.find((m) => m.contract === xc && m.token_id === id); if (!p) continue;
      const k = key(p.chain, p.contract, p.token_id); const n = nftFrom(x); nfts.set(k, n); got.add(k);
      try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [k, JSON.stringify(n), now]); } catch {}
    }
    // Asked but not returned (or returned without a picture): remember for PIC_RETRY so we don't ask again every tick.
    for (const p of chunk) { const k = key(p.chain, p.contract, p.token_id); const n = nfts.get(k); if (n && n.image) continue;
      const keep: Nft = n || { name: null, image: null, agent: false, os: null }; nfts.set(k, keep);
      try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [k, JSON.stringify(keep), now]); } catch {} }
  }
  // Fallback: single NFT reads (GET /chain/{chain}/contract/{contract}/nfts/{id}) for items still without a picture,
  // used when the batch call fails or returns nothing usable. Up to PIC_SINGLE per tick.
  const noPic = (p: { chain: string; contract: string; token_id: string }) => { const n = nfts.get(key(p.chain, p.contract, p.token_id)); return !n || !n.image; };
  // Candidates: every stored item still without a picture, including ones the batch marked "no picture" earlier
  // (those are left out of missing for PIC_RETRY, which is why the single reads must look at all items).
  const allNoPic: { chain: string; contract: string; token_id: string }[] = []; const seenP = new Set<string>();
  for (const c of reg) for (const it of (st.cols[c.slug]?.items || []) as OsItem[]) {
    const k = key(it.chain, it.contract, it.token_id); if (seenP.has(k) || it.image) continue; seenP.add(k);
    if (!/^0x[0-9a-f]{40}$/.test(String(it.contract)) || !/^(ethereum|base)$/.test(String(it.chain))) continue;
    let tried = 0; try { tried = Number((await q("SELECT at FROM passport_cache WHERE k=?", ["ospic1:" + it.chain + ":" + it.contract + ":" + it.token_id]))[0]?.at) || 0; } catch {}
    if (now - tried < PIC_RETRY) continue; // single read already tried recently
    allNoPic.push({ chain: it.chain, contract: it.contract, token_id: it.token_id });
  }
  const todo = allNoPic;
  if (todo.length && !limited && (batchBroken || PIC_SINGLE_ALWAYS)) {
    for (const p of todo.slice(0, PIC_SINGLE)) {
      calls++;
      const r = await osGet(env, "/api/v2/chain/" + encodeURIComponent(p.chain) + "/contract/" + p.contract + "/nfts/" + encodeURIComponent(p.token_id));
      if (r.status === 429) { limited = { reset: r.reset }; break; }
      const k = key(p.chain, p.contract, p.token_id);
      try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", ["ospic1:" + p.chain + ":" + p.contract + ":" + p.token_id, "1", now]); } catch {}
      const x = r.ok ? (r.j?.nft || r.j) : null;
      const n: Nft = x && (x.identifier != null || x.contract) ? nftFrom(x) : (nfts.get(k) || { name: null, image: null, agent: false, os: null });
      nfts.set(k, n);
      try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [k, JSON.stringify(n), now]); } catch {}
    }
  }
  const filled: OsItem[] = [];
  for (const c of reg) { const cs = st.cols[c.slug]; if (!cs) continue; let changed = false;
    cs.items = ((cs.items || []) as OsItem[]).map((it) => { const n = nfts.get(key(it.chain, it.contract, it.token_id)); if (!n) return it;
      const nx = { ...it, name: n.name || it.name, image: n.image || it.image, opensea_url: n.os || it.opensea_url, agent_id: n.agent_id || it.agent_id };
      if (nx.image !== it.image || nx.name !== it.name) changed = true; return nx; });
    if (changed && !fresh.some((f) => f.c.slug === c.slug)) filled.push(...(cs.items as OsItem[])); }
  for (const slug of Object.keys(st.cols)) if (!reg.some((c) => c.slug === slug)) delete st.cols[slug]; // collection left the registry
  if (limited) st.backoff = Math.max(now + OS_TTL, limited.reset && limited.reset > now ? limited.reset : 0); else delete st.backoff;
  await save(st, now);
  try { await recordTick(q, definitive, fresh.flatMap((f) => st.cols[f.c.slug].items), now); } catch {} // NFT agents for the directory + agent pages
  if (filled.length) { try { const { ensureNft } = await import("./nft-agents"); await ensureNft(q); for (const it of filled) await q("UPDATE nft_agents SET image=COALESCE(?, image), name=?, name_key=?, agent_id=COALESCE(?, agent_id) WHERE k=?", [it.image, it.name, String(it.name).toLowerCase(), it.agent_id || null, it.slug + ":" + it.token_id]); } catch {} }
  return assemble(reg, st, limited ? "cache" : "fresh", limited ? "rate_limited" : undefined, calls, env);
}
