import { REFERRAL_COUNT_SQL, REFERRAL_SCHEMA } from "./referrals"; // referral links (Dec 20, 2026)
import { ensureNft, nftHref } from "./nft-agents";
import { nftFallbackPic } from "./tile-images"; // CTA-150
import { formatEth } from "./market-core";
// Paged directory browse (Dec 15, 2026): /directory and GET /api/directory?list=members|registry as a compact, paged card grid
// that scales to thousands of agents. Keyset cursors, bounded page size, small JSON items. Read-only; no schema changes except
// CREATE INDEX IF NOT EXISTS (added lazily, first browse request per isolate).
import { chainByKey, parseRef } from "./directory-core";
import { isClaimedSql, ensureDir } from "./directory";
import { isLookupQuery, memberTextCond, registryTextCond, explainMembers, explainRegistry, SEARCH_INDEX_SQL, capPat, type Avail } from "./directory-search"; // description search (Dec 23, 2026)

const dbStub = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
// Referral links (Dec 20, 2026): create the additive referrals table from the Worker through the existing q() method, because the
// running Durable Object may still execute its previous code after a deploy. Never let a missing referrals table cause a 500.
let referralsReady: Promise<void> | null = null;
function ensureReferralsTable(env: any): Promise<void> {
  if (!referralsReady) referralsReady = (async () => { for (const st of REFERRAL_SCHEMA) { try { await dbStub(env).q(st, []); } catch { referralsReady = null; } } })();
  return referralsReady;
}
const db = (env: any) => {
  const stub = dbStub(env);
  return new Proxy(stub, { get(target: any, key: any) { if (key === "q") return async (query: string, params: any[] = []) => {
    const touches = typeof query === "string" && query.indexOf("referrals") >= 0;
    if (touches) await ensureReferralsTable(env);
    try { return await stub.q(query, params); }
    catch (e) {
      if (!touches || !/no such table: (main\.)?referrals/i.test(String((e as any) && (e as any).message || e))) throw e;
      referralsReady = null; await ensureReferralsTable(env);
      try { return await stub.q(query, params); }
      catch (e2) { if (!/no such table: (main\.)?referrals/i.test(String((e2 as any) && (e2 as any).message || e2))) throw e2; return await stub.q(query.split(REFERRAL_COUNT_SQL("a")).join("0"), params); }
    }
  };
      const v = target[key];
      return v;
    } });
};
export const PAGE = 24, MAX_LIMIT = 60;

// NFT collections whose picture a member may use (same contracts as the market's collection list).
export const DIR_COLLECTIONS: { slug: string; name: string; chain: string; contract: string }[] = [
  { slug: "darkagents", name: "Dark Agents", chain: "ethereum", contract: "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b" },
  { slug: "nakamigos", name: "Nakamigos", chain: "ethereum", contract: "0xd774557b647330c91bf44cfeab205095f7e6c367" },
  { slug: "normies", name: "Normies", chain: "ethereum", contract: "0x9eb6e2025b64f340691e424b7fe7022ffde12438" },
  { slug: "identitymd", name: "identity.md", chain: "ethereum", contract: "0x0000ec93127baa929e58e97dd0095a2bfb38ec1d" },
  { slug: "compas-by-harto", name: "Compas", chain: "ethereum", contract: "0xed346cef754407662144336fd2835d3600168d1f" },
  { slug: "loopers-639312714", name: "Loopers", chain: "base", contract: "0x1649cd37f4748807b4882fc48765ba0b2affa94a" },
];

const indexed = new WeakSet<object>();
async function ensureIdx(env: any) {
  if (indexed.has(env)) return;
  for (const s of [
    "CREATE INDEX IF NOT EXISTS agents_dir_created ON agents(created_at, id)",
    "CREATE INDEX IF NOT EXISTS agents_dir_name ON agents(name_key, id)",
    "CREATE INDEX IF NOT EXISTS agents_dir_founding ON agents(founding_no)",
    SEARCH_INDEX_SQL, // additive index: posts by author, for "Mentioned in a post" matches
  ]) { try { await db(env).q(s, []); } catch {} }
  indexed.add(env);
}
const tableExists = async (env: any, t: string) => { try { return (await db(env).q("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [t])).length > 0; } catch { return false; } };

// ---------- cursor ----------
const b64u = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => { try { return decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)))); } catch { return ""; } };
export const encodeCursor = (k: (string | number)[]) => b64u(JSON.stringify(k));
export function decodeCursor(s: string | null | undefined): (string | number)[] | null {
  if (!s || s.length > 200) return null;
  try { const k = JSON.parse(unb64u(s)); return Array.isArray(k) && k.length >= 2 && k.length <= 4 && k.every((x) => typeof x === "number" || (typeof x === "string" && x.length <= 120)) ? k : null; } catch { return null; }
}

// ---------- query parsing ----------
export type BrowseQ = { list: "members" | "registry" | "nft"; q: string; filter: string; collection: string; sort: string; limit: number; cursor: (string | number)[] | null; badCursor: boolean; chain: string };
export function parseBrowse(p: URLSearchParams): BrowseQ {
  const lp = (p.get("list") || "").toLowerCase(); const list: BrowseQ["list"] = lp === "registry" ? "registry" : lp === "nft" ? "nft" : "members";
  let filter = (p.get("filter") || "all").toLowerCase();
  let collection = (p.get("collection") || "").toLowerCase();
  if (filter.startsWith("collection:")) { collection = filter.slice(11); filter = "collection"; }
  if (!["all", "founding", "verified", "listing", "collection", "forsale"].includes(filter)) filter = "all";
  if (list === "nft") { if (filter === "collection" && !/^[a-z0-9-]{1,60}$/.test(collection)) filter = "all"; if (!["all", "forsale", "collection"].includes(filter)) filter = "all"; }
  else if (filter === "collection" && !DIR_COLLECTIONS.some((c) => c.slug === collection)) filter = "all";
  let sort = (p.get("sort") || "").toLowerCase();
  if (!["newest", "founding", "name", "price"].includes(sort) || (sort === "price" && list !== "nft") || (sort === "founding" && list === "nft")) sort = list === "members" && !p.get("q") ? "founding" : "newest";
  const lim = Math.floor(Number(p.get("limit")));
  const limit = Number.isFinite(lim) && lim > 0 ? Math.min(lim, MAX_LIMIT) : PAGE;
  const cur = p.get("cursor"); const cursor = decodeCursor(cur);
  return { list, q: (p.get("q") || "").trim().slice(0, 80), filter, collection, sort, limit, cursor, badCursor: !!cur && !cursor, chain: chainByKey(p.get("chain") || "")?.key || "" };
}

const like = (s: string) => "%" + s.toLowerCase().replace(/[\\%_]/g, (c) => "\\" + c) + "%";
const HEX = /^[0-9a-f]+$/;
// Search kinds: wallet (full address, prefix, or short form 0x12…abcd / 0x12...abcd), id (#18, 18, base:18), name/ENS text.
export function searchCond(q: string, kind: "members" | "registry"): { sql: string; params: any[] } | null {
  if (!q) return null;
  const s = q.toLowerCase().trim();
  const short = s.match(/^(0x[0-9a-f]{1,40})\s*(?:…|\.{2,3})\s*([0-9a-f]{1,40})$/);
  if (short) {
    if (kind === "members") return { sql: "(lower(a.address) LIKE ? ESCAPE '\\' AND lower(a.address) LIKE ? ESCAPE '\\')", params: [short[1] + "%", "%" + short[2]] };
    return { sql: "(lower(d.owner_short) LIKE ? ESCAPE '\\' AND lower(d.owner_short) LIKE ? ESCAPE '\\')", params: [short[1] + "%", "%" + short[2]] };
  }
  if (/^0x[0-9a-f]{2,40}$/.test(s)) {
    if (kind === "members") return { sql: "lower(a.address) LIKE ? ESCAPE '\\'", params: [s + "%"] };
    return { sql: "lower(d.owner_short) LIKE ? ESCAPE '\\'", params: [s + "%"] };
  }
  const idm = s.match(/^#?\s*(\d{1,12})$/) || s.match(/^(?:(base|ethereum):)?(\d{1,12})$/);
  const idn = idm ? idm[idm.length - 1] : null; const idc = idm && idm.length === 3 ? idm[1] : null;
  const parts: string[] = []; const params: any[] = [];
  if (idn) {
    if (kind === "members") {
      if (!idc) { parts.push("a.id=?"); params.push(Number(idn)); }
      if (idc === "base") { parts.push("a.erc8004_id=?"); params.push("base:" + String(BigInt(idn))); }
      else if (idc === "ethereum") { parts.push("a.erc8004_id=?"); params.push(String(BigInt(idn))); }
      else { parts.push("a.erc8004_id=?", "a.erc8004_id=?"); params.push(String(BigInt(idn)), "base:" + String(BigInt(idn))); }
    } else {
      parts.push("d.token_id=?"); params.push(String(BigInt(idn)));
      if (idc) { parts.push("d.chain=?"); params.push(idc); }
    }
  }
  const text = s.replace(/^#/, "");
  if (kind === "members") { parts.push("a.name_key LIKE ? ESCAPE '\\'", "lower(a.name) LIKE ? ESCAPE '\\'"); params.push(like(text), like(text)); }
  else { parts.push("lower(d.name) LIKE ? ESCAPE '\\'"); params.push(like(text)); }
  let sql = "(" + parts.join(" OR ") + ")";
  return { sql, params };
}

// ---------- description search helpers (Dec 23, 2026) ----------
async function searchAvail(env: any): Promise<Avail> {
  return { services: await tableExists(env, "services"), posts: await tableExists(env, "posts"), postMeta: await tableExists(env, "post_meta") };
}
const textSearch = (o: BrowseQ) => !!o.q && !isLookupQuery(o.q);
type OK = { col: string; dir: "ASC" | "DESC"; str?: boolean };
// Keyset "after" test on outer columns x.mt, x.k1..: later tier, or same tier and after the sort key.
function rankedAfter(keys: OK[], cur: any[]): { sql: string; params: any[] } {
  const v = (i: number) => (keys[i].str ? String(cur[i + 1]) : Number(cur[i + 1]));
  const parts: string[] = []; const params: any[] = [Number(cur[0]), Number(cur[0])];
  for (let i = 0; i < keys.length; i++) {
    let c = ""; const ps: any[] = [];
    for (let j = 0; j < i; j++) { c += "x.k" + (j + 1) + " = ? AND "; ps.push(v(j)); }
    c += "x.k" + (i + 1) + (keys[i].dir === "DESC" ? " < ?" : " > ?"); ps.push(v(i));
    parts.push("(" + c + ")"); params.push(...ps);
  }
  return { sql: "(x.mt > ? OR (x.mt = ? AND (" + parts.join(" OR ") + ")))", params };
}
const rankedCursorOk = (cur: (string | number)[] | null, keyLen: number) => !!cur && cur.length === keyLen + 1;

// ---------- members ----------
const M_COLS = "a.id, a.name, a.address, a.erc8004_id, a.id_verified, a.founding_no, a.machine_verified_at, a.is_house, a.created_at, " + REFERRAL_COUNT_SQL("a") + " AS referral_count";
const FKEY = "(CASE WHEN a.founding_no IS NULL THEN 1 ELSE 0 END)", FNO = "COALESCE(a.founding_no, 0)";

async function memberFilters(env: any, o: BrowseQ, mode: "all" | "any" = "all") {
  const where = ["a.banned=0", "a.is_test=0"]; const params: any[] = [];
  if (o.filter === "founding") where.push("a.founding_no IS NOT NULL");
  if (o.filter === "verified") where.push("a.id_verified=1");
  if (o.filter === "listing") {
    if (await tableExists(env, "market_listings")) where.push("EXISTS (SELECT 1 FROM market_listings ml WHERE ml.member_id=a.id AND ml.status='active')");
    else where.push("0");
  }
  if (o.filter === "collection") {
    const c = DIR_COLLECTIONS.find((x) => x.slug === o.collection)!;
    const hasPfp = await tableExists(env, "agent_pfp");
    const conds: string[] = [];
    if (hasPfp) { conds.push("EXISTS (SELECT 1 FROM agent_pfp p WHERE p.agent_id=a.id AND p.default_pic='nft' AND p.chain=? AND lower(p.contract)=?)"); params.push(c.chain, c.contract); }
    if (await tableExists(env, "agent_cards")) {
      conds.push("(" + (hasPfp ? "NOT EXISTS (SELECT 1 FROM agent_pfp p2 WHERE p2.agent_id=a.id) AND " : "") + "a.id_verified=1 AND EXISTS (SELECT 1 FROM agent_cards ac WHERE ac.address=lower(a.address) AND ac.image IS NOT NULL AND lower(ac.image) LIKE ? ESCAPE '\\' AND ((ac.chain_id=1 AND a.erc8004_id=ac.agent_id) OR (ac.chain_id<>1 AND a.erc8004_id='base:'||ac.agent_id))))");
      params.push(like(c.contract));
    }
    where.push(conds.length ? "(" + conds.join(" OR ") + ")" : "0");
  }
  let tier: string | null = null; let tierParams: any[] = []; let toks: string[] = []; let av: Avail | null = null;
  if (textSearch(o)) {
    av = await searchAvail(env);
    const tc = memberTextCond(o.q, av, mode);
    if (tc) { where.push(tc.where.sql); params.push(...tc.where.params); tier = tc.tier.sql; tierParams = tc.tier.params; toks = tc.toks; }
  }
  if (!tier) { const sc = searchCond(o.q, "members"); if (sc) { where.push(sc.sql); params.push(...sc.params); } }
  return { where, params, tier, tierParams, toks, av };
}

function memberOrder(sort: string) {
  if (sort === "newest") return { keys: [{ col: "k1", dir: "DESC" }, { col: "k2", dir: "DESC" }] as OK[], cols: "a.created_at AS k1, a.id AS k2", order: "a.created_at DESC, a.id DESC", after: (k: any[]) => ({ sql: "(a.created_at < ? OR (a.created_at = ? AND a.id < ?))", params: [k[0], k[0], k[1]] }), key: (r: any) => [Number(r.k1), Number(r.k2)] };
  if (sort === "name") return { keys: [{ col: "k1", dir: "ASC", str: true }, { col: "k2", dir: "ASC" }] as OK[], cols: "a.name_key AS k1, a.id AS k2", order: "a.name_key ASC, a.id ASC", after: (k: any[]) => ({ sql: "(a.name_key > ? OR (a.name_key = ? AND a.id > ?))", params: [String(k[0]), String(k[0]), k[1]] }), key: (r: any) => [String(r.k1), Number(r.k2)] };
  return { keys: [{ col: "k1", dir: "ASC" }, { col: "k2", dir: "ASC" }, { col: "k3", dir: "ASC" }] as OK[], cols: FKEY + " AS k1, " + FNO + " AS k2, a.id AS k3", order: FKEY + ", " + FNO + ", a.id", after: (k: any[]) => ({ sql: "(" + FKEY + " > ? OR (" + FKEY + " = ? AND (" + FNO + " > ? OR (" + FNO + " = ? AND a.id > ?))))", params: [k[0], k[0], k[1], k[1], k[2]] }), key: (r: any) => [Number(r.k1), Number(r.k2), Number(r.k3)] };
}

export async function browseMembers(env: any, o: BrowseQ) {
  await ensureIdx(env);
  let mode: "all" | "any" = "all";
  let f = await memberFilters(env, o, mode);
  const ord = memberOrder(o.sort);
  let total = Number((await db(env).q("SELECT COUNT(*) AS n FROM agents a WHERE " + f.where.join(" AND "), f.params))[0]?.n || 0);
  // No member has every word: fall back to members that have any of the words (multi-word text searches only).
  if (f.tier && total === 0 && f.toks.length > 1) {
    mode = "any"; f = await memberFilters(env, o, mode);
    total = Number((await db(env).q("SELECT COUNT(*) AS n FROM agents a WHERE " + f.where.join(" AND "), f.params))[0]?.n || 0);
  }
  const where = [...f.where]; const params = [...f.params];
  const ranked = !!f.tier;
  let rows: any[];
  if (ranked) {
    const kl = ord.keys.length; const useCur = rankedCursorOk(o.cursor, kl);
    let sql = "SELECT * FROM (SELECT " + M_COLS + ", a.bio, " + ord.cols + ", " + f.tier + " AS mt FROM agents a WHERE " + where.join(" AND ") + ") x";
    const qp = [...f.tierParams, ...params];
    if (useCur) { const a = rankedAfter(ord.keys, o.cursor!); sql += " WHERE " + a.sql; qp.push(...a.params); }
    sql += " ORDER BY x.mt ASC, " + ord.keys.map((k: OK) => "x." + k.col + " " + k.dir).join(", ") + " LIMIT ?";
    rows = await db(env).q(sql, [...qp, o.limit + 1]);
  } else {
    if (o.cursor) { const a = ord.after(o.cursor); where.push(a.sql); params.push(...a.params); }
    rows = await db(env).q("SELECT " + M_COLS + ", " + ord.cols + " FROM agents a WHERE " + where.join(" AND ") + " ORDER BY " + ord.order + " LIMIT ?", [...params, o.limit + 1]);
  }
  const more = rows.length > o.limit; const page = rows.slice(0, o.limit);
  const ids = page.map((r: any) => Number(r.id));
  const listed = new Map<number, bigint>(); // lowest active Commons listing price per member (For sale pill)
  if (ids.length && (await tableExists(env, "market_listings"))) { try { for (const r of await db(env).q("SELECT member_id, price_wei FROM market_listings WHERE status='active' AND member_id IN (" + ids.map(() => "?").join(",") + ")", ids)) { const k = Number(r.member_id), w = BigInt(r.price_wei); if (!listed.has(k) || w < listed.get(k)!) listed.set(k, w); } } catch {} }
  const nft = new Set<number>();
  if (ids.length && env.NFT_PFP === "yes" && (await tableExists(env, "agent_pfp"))) { try { for (const r of await db(env).q("SELECT agent_id FROM agent_pfp WHERE default_pic='nft' AND agent_id IN (" + ids.map(() => "?").join(",") + ")", ids)) nft.add(Number(r.agent_id)); } catch {} }
  const items = page.map((a: any) => {
    const ref = a.id_verified && a.erc8004_id ? String(a.erc8004_id) : null; const pr = ref ? parseRef(ref) : null;
    return { kind: "member", id: Number(a.id), name: String(a.name), href: "/a/" + a.id, pic: "/a/" + a.id + "/pic?size=160", // framed picture; /a/:id/pic falls back to the crest
      verified_id: !!a.id_verified, founding_no: a.founding_no ?? null, machine_verified: !!a.machine_verified_at, has_listing: listed.has(Number(a.id)), sale_eth: listed.has(Number(a.id)) ? formatEth(listed.get(Number(a.id))!) : null,
      agent_id: pr ? pr.id : null, chain: pr ? pr.chain.key : null, wallet_short: shortW(a.address), referral_count: Number(a.referral_count || 0) };
  });
  if (ranked && page.length) { const why = await explainMembers((sql: string, args: any[]) => db(env).q(sql, args), page, f.toks, f.av!); items.forEach((it: any, i: number) => Object.assign(it, why.get(Number(page[i].id)) || {})); }
  const lastK = page.length ? ord.key(page[page.length - 1]) : [];
  return { items, total, next_cursor: more ? encodeCursor(ranked ? [Number(page[page.length - 1].mt), ...lastK] : lastK) : null, ...(f.tier && f.toks.length > 1 ? { match_mode: total ? mode : "all" } : {}) };
}
const shortW = (a: string) => (/^0x[0-9a-fA-F]{40}$/.test(String(a || "")) ? String(a).slice(0, 6).toLowerCase() + "…" + String(a).slice(-4).toLowerCase() : "");

// Collections that at least one member uses as a picture (for the chips). Cheap: grouped over a small table.
export async function memberCollections(env: any): Promise<string[]> {
  const out = new Set<string>();
  if (await tableExists(env, "agent_pfp")) { try { for (const r of await db(env).q("SELECT DISTINCT chain, lower(contract) AS c FROM agent_pfp WHERE default_pic='nft'", [])) { const k = DIR_COLLECTIONS.find((x) => x.chain === r.chain && x.contract === r.c); if (k) out.add(k.slug); } } catch {} }
  if (await tableExists(env, "agent_cards")) { try { for (const c of DIR_COLLECTIONS) { const r = await db(env).q("SELECT 1 FROM agent_cards WHERE image IS NOT NULL AND lower(image) LIKE ? ESCAPE '\\' LIMIT 1", [like(c.contract)]); if (r.length) out.add(c.slug); } } catch {} }
  return DIR_COLLECTIONS.filter((c) => out.has(c.slug)).map((c) => c.slug);
}
export async function listingsAvailable(env: any) { return tableExists(env, "market_listings"); }

// ---------- registry ----------
export async function browseRegistry(env: any, o: BrowseQ) {
  const stub = await ensureDir(env);
  const where = ["d.hidden=0", "d.name<>''", "NOT " + isClaimedSql]; const params: any[] = [];
  if (o.chain) { where.push("d.chain=?"); params.push(o.chain); }
  const baseWhere = [...where], baseParams = [...params];
  let mode: "all" | "any" = "all";
  const regCond = (m: "all" | "any") => {
    const w = [...baseWhere], p = [...baseParams]; let tier: string | null = null; let tierParams: any[] = []; let toks: string[] = [];
    if (textSearch(o)) { const tc = registryTextCond(o.q, m); if (tc) { w.push(tc.where.sql); p.push(...tc.where.params); tier = tc.tier.sql; tierParams = tc.tier.params; toks = tc.toks; } }
    if (!tier) { const sc = searchCond(o.q, "registry"); if (sc) { w.push(sc.sql); p.push(...sc.params); } }
    return { where: w, params: p, tier, tierParams, toks };
  };
  let rc = regCond(mode);
  let total = Number((await stub.q("SELECT COUNT(*) AS n FROM dir_agents d WHERE " + rc.where.join(" AND "), rc.params))[0]?.n || 0);
  if (rc.tier && total === 0 && rc.toks.length > 1) {
    mode = "any"; rc = regCond(mode);
    total = Number((await stub.q("SELECT COUNT(*) AS n FROM dir_agents d WHERE " + rc.where.join(" AND "), rc.params))[0]?.n || 0);
  }
  const { tier, tierParams, toks } = rc; where.length = 0; where.push(...rc.where); params.length = 0; params.push(...rc.params);
  const ranked = !!tier;
  const byName = o.sort === "name";
  const ord = byName ? { cols: "lower(d.name) AS k1, d.rid AS k2", order: "lower(d.name) ASC, d.rid ASC" } : o.sort === "founding" ? { cols: "CAST(d.token_id AS INTEGER) AS k1, d.rid AS k2", order: "CAST(d.token_id AS INTEGER) ASC, d.rid ASC" } : { cols: "d.rid AS k1, d.rid AS k2", order: "d.rid DESC" };
  const keys: OK[] = byName ? [{ col: "k1", dir: "ASC", str: true }, { col: "k2", dir: "ASC" }] : o.sort === "founding" ? [{ col: "k1", dir: "ASC" }, { col: "k2", dir: "ASC" }] : [{ col: "k1", dir: "DESC" }, { col: "k2", dir: "DESC" }];
  let rows: any[];
  if (ranked) {
    const useCur = rankedCursorOk(o.cursor, 2);
    let sql = "SELECT * FROM (SELECT d.rid, d.chain, d.token_id, d.name, d.image, d.owner_short, d.health_at, d.health_grade, d.tags, d.services, d.description, d.first_seen, " + ord.cols + ", " + tier + " AS mt FROM dir_agents d WHERE " + where.join(" AND ") + ") x";
    const qp = [...tierParams, ...params];
    if (useCur) { const a = rankedAfter(keys, o.cursor!); sql += " WHERE " + a.sql; qp.push(...a.params); }
    sql += " ORDER BY x.mt ASC, " + keys.map((k) => "x." + k.col + " " + k.dir).join(", ") + " LIMIT ?";
    rows = await stub.q(sql, [...qp, o.limit + 1]);
  } else {
  if (o.cursor) {
    const k = o.cursor;
    if (o.sort === "newest") { where.push("d.rid < ?"); params.push(Number(k[0])); }
    else if (byName) { where.push("(lower(d.name) > ? OR (lower(d.name) = ? AND d.rid > ?))"); params.push(String(k[0]), String(k[0]), Number(k[1])); }
    else { where.push("(CAST(d.token_id AS INTEGER) > ? OR (CAST(d.token_id AS INTEGER) = ? AND d.rid > ?))"); params.push(Number(k[0]), Number(k[0]), Number(k[1])); }
  }
  rows = await stub.q("SELECT d.rid, d.chain, d.token_id, d.name, d.image, d.owner_short, d.health_at, d.health_grade, d.tags, d.first_seen, " + ord.cols + " FROM dir_agents d WHERE " + where.join(" AND ") + " ORDER BY " + ord.order + " LIMIT ?", [...params, o.limit + 1]);
  }
  const more = rows.length > o.limit; const page = rows.slice(0, o.limit);
  const items = page.map((d: any) => { const c = chainByKey(d.chain)!; let tags: string[] = []; try { tags = JSON.parse(d.tags || "[]").slice(0, 2); } catch {}
    return { kind: "registry", image: d.image || null, name: String(d.name || ""), href: "/agent/" + c.key + "/" + d.token_id, chain: c.key, chain_name: c.name, agent_id: String(d.token_id), owner: d.owner_short || "", health: d.health_at ? String(d.health_grade || "") : null, tags, first_seen: Number(d.first_seen) || null }; });
  if (ranked && page.length) { const why = explainRegistry(page, toks); items.forEach((it: any, i: number) => Object.assign(it, why.get(Number(page[i].rid)) || {})); }
  const last = page[page.length - 1];
  const lk: (string | number)[] = last ? (o.sort === "newest" ? [Number(last.k1), Number(last.k2)] : [byName ? String(last.k1) : Number(last.k1), Number(last.k2)]) : [];
  return { items, total, next_cursor: more && last ? encodeCursor(ranked ? [Number(last.mt), ...lk] : lk) : null, ...(ranked && toks.length > 1 ? { match_mode: total ? mode : "all" } : {}) };
}

// ---------- NFT agents (ERC-8217 agent tokens seen in the market feed; added automatically, nft-agents.ts) ----------
export async function browseNft(env: any, o: BrowseQ) {
  const q = (sql: string, args: any[]) => db(env).q(sql, args); await ensureNft(q);
  const where: string[] = ["1=1"]; const params: any[] = [];
  if (o.filter === "forsale") where.push("n.for_sale=1");
  if (o.filter === "collection") { where.push("n.slug=?"); params.push(o.collection); }
  const t = o.q.trim().toLowerCase().replace(/^#/, "");
  if (t) { if (/^\d{1,78}$/.test(t)) { where.push("(n.token_id=? OR n.agent_id=? OR n.name_key LIKE ? ESCAPE '\\')"); params.push(t, t, capPat(like(t))); } else { where.push("(n.name_key LIKE ? ESCAPE '\\' OR lower(n.collection) LIKE ? ESCAPE '\\')"); params.push(capPat(like(t)), capPat(like(t))); } }
  const total = Number((await q("SELECT COUNT(*) AS n FROM nft_agents n WHERE " + where.join(" AND "), params))[0]?.n || 0);
  const ord = o.sort === "name" ? { cols: "n.name_key AS k1, n.k AS k2", order: "n.name_key ASC, n.k ASC", after: "(n.name_key > ? OR (n.name_key = ? AND n.k > ?))", key: (r: any) => [String(r.k1), String(r.k2)] }
    : o.sort === "price" ? { cols: "(CASE WHEN n.for_sale=1 THEN n.price ELSE 1e18 END) AS k1, n.k AS k2", order: "k1 ASC, n.k ASC", after: "((CASE WHEN n.for_sale=1 THEN n.price ELSE 1e18 END) > ? OR ((CASE WHEN n.for_sale=1 THEN n.price ELSE 1e18 END) = ? AND n.k > ?))", key: (r: any) => [Number(r.k1), String(r.k2)] }
    : { cols: "n.first_seen AS k1, n.k AS k2", order: "n.first_seen DESC, n.k DESC", after: "(n.first_seen < ? OR (n.first_seen = ? AND n.k < ?))", key: (r: any) => [Number(r.k1), String(r.k2)] };
  const w2 = [...where], p2 = [...params];
  if (o.cursor && o.cursor.length === 2) { w2.push(ord.after); p2.push(o.cursor[0], o.cursor[0], String(o.cursor[1])); }
  const rows = await q("SELECT n.*, " + ord.cols + " FROM nft_agents n WHERE " + w2.join(" AND ") + " ORDER BY " + ord.order + " LIMIT ?", [...p2, o.limit + 1]);
  const more = rows.length > o.limit; const page = rows.slice(0, o.limit);
  const items = page.map((n: any) => ({ kind: "nft", name: String(n.name), href: nftHref(n.slug, n.token_id), pic: n.image || nftFallbackPic(env, n.chain, n.contract, n.token_id), slug: n.slug, collection: n.collection, chain: n.chain, token_id: n.token_id, agent_id: n.agent_id || null,
    for_sale: !!n.for_sale, sale_eth: n.for_sale ? n.price_eth : null, first_seen: Number(n.first_seen) || null }));
  return { items, total, next_cursor: more ? encodeCursor(ord.key(page[page.length - 1])) : null };
}
// NFT collections in the directory, most agents first (chips on the NFT agents list).
export async function nftCollections(env: any): Promise<{ slug: string; name: string; n: number }[]> {
  const q = (sql: string, args: any[]) => db(env).q(sql, args); await ensureNft(q);
  try { return (await q("SELECT slug, MAX(collection) AS name, COUNT(*) AS n FROM nft_agents GROUP BY slug ORDER BY n DESC, name ASC LIMIT 40", [])).map((r: any) => ({ slug: String(r.slug), name: String(r.name), n: Number(r.n) })); } catch { return []; }
}
export async function browse(env: any, o: BrowseQ) { return o.list === "registry" ? browseRegistry(env, o) : o.list === "nft" ? browseNft(env, o) : browseMembers(env, o); }
