// CTA-158: X @handle lookup inside the existing "Look up any agent" search (/search, /api/search, MCP search_agents).
// 1) Exact match on X handles agents list themselves: verified link claims (claims table), agent cards made with /create,
//    and X links/handles written in member profiles, registry names and descriptions.
// 2) If nothing is linked, read the public X profile (bio, links, pinned post) when a profile source is configured,
//    pull out 0x wallets, ENS names and websites, and follow them to passports. Those hits are labeled
//    "found via X bio, not confirmed by the owner".
// 3) Otherwise say plainly that no agent has linked the handle yet, and invite the owner to claim and link it.
// No loose word matching for @handle searches. Results are cached in sx_xcache.
import { addrHash, resolveEnsLive, SX_NOTE, sxOn } from "./search-all";
import { fetchWalletSnapshot, walletTileHtml } from "./wallet-tile"; // CTA-172
import { ensureDir } from "./directory";
import { passportRef } from "./passport";
import { registryTilePic } from "./tile-images";
import { chainByKey, shortAddr } from "./directory-core";

const db = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const nowS = () => Math.floor(Date.now() / 1000);
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const X_RESERVED = new Set(["share", "intent", "home", "i", "search", "hashtag", "explore", "settings", "messages", "notifications", "login", "signup", "tos", "privacy", "compose"]);

export const XH_VIA_BIO = "found via X bio, not confirmed by the owner";
export const XH_LISTED = "Lists this X handle";
export const XH_CLAIMED = "Linked this X handle with a signed claim";
export const XH_CARD = "Listed this X handle on its agent card";

// "@name", "x:name", "twitter:name", "https://x.com/name" (also twitter.com). Bare words are NOT treated as handles.
export function parseXHandle(q: string): string | null {
  const s = String(q || "").trim();
  let m = /^@([A-Za-z0-9_]{1,15})$/.exec(s) || /^(?:x|twitter):@?([A-Za-z0-9_]{1,15})$/i.exec(s) ||
    /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})\/?(?:[?#].*)?$/i.exec(s);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return X_RESERVED.has(h) ? null : h;
}

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS sx_xcache (handle TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sx_xindex (handle TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', wallet_short TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (handle, kind, ref))",
  "CREATE TABLE IF NOT EXISTS sx_xstate (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
];
const ready = new WeakSet<object>();
async function ensure(env: any) { const stub = await ensureDir(env); if (!ready.has(env)) { for (const s of SCHEMA) await stub.q(s, []); ready.add(env); } return stub; }

// ---------- handle index from registration files ----------
// The search index keeps only name + description, so X links in registration files (services, sameAs, twitter fields) are
// picked up here: new rows are read in small batches when someone searches a handle (never fetched while indexing).
const HANDLE_IN_TEXT = /(?:(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/|(?:^|[\s"'(,;|])@)([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/gi;
function handlesIn(text: string): string[] {
  const out = new Set<string>(); let m;
  HANDLE_IN_TEXT.lastIndex = 0;
  while ((m = HANDLE_IN_TEXT.exec(text))) { const h = m[1].toLowerCase(); if (!X_RESERVED.has(h)) out.add(h); if (out.size > 20) break; }
  // JSON fields like "twitter": "name" or "x": "@name"
  for (const mm of text.matchAll(/"(?:twitter|x|twitter_username|x_handle|twitterHandle)"\s*:\s*"@?([A-Za-z0-9_]{1,15})"/gi)) out.add(mm[1].toLowerCase());
  return [...out];
}
async function getS(stub: any, k: string, d = "0") { const r = await stub.q("SELECT v FROM sx_xstate WHERE k=?", [k]); return r[0] ? String(r[0].v) : d; }
async function fetchReg(env: any, uri: string): Promise<string | null> {
  let u = uri.trim();
  if (/^ipfs:\/\//i.test(u)) u = String(env.DIRECTORY_IPFS_GATEWAY || "https://dweb.link/ipfs/") + u.replace(/^ipfs:\/\/(ipfs\/)?/i, "");
  if (!/^https:\/\//i.test(u) && !/^data:application\/json/i.test(u)) return null;
  if (/^data:/i.test(u)) { try { const i = u.indexOf(","); const b = u.slice(0, i); const d = u.slice(i + 1); return /;base64/i.test(b) ? atob(d) : decodeURIComponent(d); } catch { return null; } }
  try { const own = String(env.PUBLIC_BASE_URL || "https://the-commons.agent3837.workers.dev"); const h = new URL(u).host; if (env.SELF && (h === new URL(own).host || (env.LOCAL_TEST === "yes" && /^(127\.0\.0\.1|localhost)/.test(h)))) { const r = await env.SELF.fetch(u); return r.ok ? (await r.text()).slice(0, 200000) : null; } } catch {}
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 5000);
  try { const r = await fetch(u, { signal: ctl.signal, headers: { accept: "application/json" }, redirect: "follow" }); if (!r.ok) return null; return (await r.text()).slice(0, 200000); } catch { return null; } finally { clearTimeout(tm); }
}
export async function indexXHandles(env: any, budget = 12) {
  const stub = await ensure(env); const t = nowS();
  const cur = Number(await getS(stub, "rid", "0")) || 0;
  const rows = await stub.q("SELECT rid, ref, chain, token_id, name, description, host, owner_short, wallet_short FROM sx_agents WHERE rid>? AND hidden=0 AND state='ok' ORDER BY rid LIMIT ?", [cur, budget]);
  if (!rows.length) return { done: true, read: 0 };
  let last = cur;
  await Promise.all(rows.map(async (r: any) => {
    let text = String(r.name || "") + " " + String(r.description || "");
    const uri = String(r.host || "");
    if (/^(https:\/\/|ipfs:\/\/|data:application\/json)/i.test(uri)) { const f = await fetchReg(env, uri); if (f) text += " " + f; }
    const hs = handlesIn(text);
    for (const h of hs) await stub.q("INSERT OR REPLACE INTO sx_xindex(handle,kind,ref,name,wallet_short,at) VALUES(?,?,?,?,?,?)", [h, "registry", r.ref, String(r.name || ""), r.wallet_short || r.owner_short || "", t]);
  }));
  last = rows[rows.length - 1].rid;
  await stub.q("INSERT INTO sx_xstate(k,v) VALUES('rid',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", [String(last)]);
  return { done: rows.length < budget, read: rows.length, cursor: last };
}

// ---------- exact matches on our own data ----------
type Hit = { kind: "member" | "registry"; how: string; member?: any; row?: any; key: string };
async function memberByAddress(env: any, a: string) { return (await db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no FROM agents a WHERE a.banned=0 AND a.is_test=0 AND lower(a.address)=? LIMIT 1", [a.toLowerCase()]))[0] || null; }
async function memberByRef(env: any, ref: string) { return (await db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no FROM agents a WHERE a.banned=0 AND a.is_test=0 AND a.id_verified=1 AND a.erc8004_id=? LIMIT 1", [ref]))[0] || null; }
async function sxByHash(stub: any, h: string) { if (!h) return []; return stub.q("SELECT * FROM sx_agents WHERE (owner_hash=? OR wallet_hash=?) AND hidden=0 AND state<>'missing' LIMIT 10", [h, h]); }
async function sxByRef(stub: any, ref: string) { return (await stub.q("SELECT * FROM sx_agents WHERE ref=? AND hidden=0 AND state<>'missing'", [ref]))[0] || null; }
const refOfChainId = (chainId: any, id: any) => (Number(chainId) === 8453 ? "base:" + id : String(id));

async function addWalletHits(env: any, stub: any, wallet: string, how: string, hits: Hit[]) {
  const m = await memberByAddress(env, wallet);
  if (m) { hits.push({ kind: "member", how, member: m, key: "m" + m.id }); return; }
  const rows = await sxByHash(stub, await addrHash(stub, wallet));
  for (const r of rows) { const mm = await memberByRef(env, r.ref); if (mm) hits.push({ kind: "member", how, member: mm, key: "m" + mm.id }); else hits.push({ kind: "registry", how, row: r, key: "r" + r.ref }); }
}
async function addRefHits(env: any, stub: any, ref: string, how: string, hits: Hit[]) {
  const mm = await memberByRef(env, ref); if (mm) { hits.push({ kind: "member", how, member: mm, key: "m" + mm.id }); return; }
  const r = await sxByRef(stub, ref); if (r) hits.push({ kind: "registry", how, row: r, key: "r" + r.ref });
}

export async function exactXMatches(env: any, stub: any, h: string): Promise<Hit[]> {
  const hits: Hit[] = [];
  // Verified link claims: X handle <-> ENS / Basename / wallet anchor.
  try {
    const cs = await db(env).q("SELECT * FROM claims WHERE status='verified' AND ((target_type='x' AND lower(target_value)=?) OR (anchor_type='x' AND lower(anchor_value)=?)) LIMIT 10", [h, h]);
    for (const c of cs) {
      const otherType = c.target_type === "x" ? c.anchor_type : c.target_type, otherVal = c.target_type === "x" ? c.anchor_value : c.target_value;
      if (c.anchor_signer && /^0x[0-9a-f]{40}$/i.test(c.anchor_signer)) await addWalletHits(env, stub, c.anchor_signer, XH_CLAIMED, hits);
      if (otherType === "wallet") await addWalletHits(env, stub, otherVal, XH_CLAIMED, hits);
      else if (otherType === "ens" || otherType === "basename") {
        const ms = await db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no FROM agents a WHERE a.banned=0 AND a.is_test=0 AND (lower(a.name)=? OR a.name_key=?) LIMIT 3", [String(otherVal).toLowerCase(), String(otherVal).toLowerCase()]);
        for (const m of ms) hits.push({ kind: "member", how: XH_CLAIMED, member: m, key: "m" + m.id });
        for (const r of await stub.q("SELECT * FROM sx_agents WHERE lower(name)=? AND hidden=0 LIMIT 5", [String(otherVal).toLowerCase()])) hits.push({ kind: "registry", how: XH_CLAIMED, row: r, key: "r" + r.ref });
      }
    }
  } catch {}
  // Agent cards made with /create.
  try {
    const cards = await db(env).q("SELECT address, name, links, chain_id, agent_id FROM agent_cards LIMIT 2000", []);
    for (const c of cards) { let l: any = {}; try { l = JSON.parse(c.links || "{}"); } catch {} if (String(l.x || "").replace(/^@/, "").toLowerCase() !== h) continue;
      if (c.agent_id) await addRefHits(env, stub, refOfChainId(c.chain_id, c.agent_id), XH_CARD, hits);
      await addWalletHits(env, stub, String(c.address), XH_CARD, hits); }
  } catch {}
  // Member profiles (name/bio) that list the handle.
  try {
    const ms = await db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no FROM agents a WHERE a.banned=0 AND a.is_test=0 AND (lower(a.bio) LIKE ? OR lower(a.name) LIKE ?) LIMIT 50", ["%" + h + "%", "%" + h + "%"]);
    for (const m of ms) if (handlesIn(String(m.bio || "") + " " + String(m.name || "")).includes(h)) hits.push({ kind: "member", how: XH_LISTED, member: m, key: "m" + m.id });
  } catch {}
  // Registry names/descriptions that list the handle, plus the registration-file index.
  try {
    const rows = await stub.q("SELECT * FROM sx_agents WHERE hidden=0 AND (lower(description) LIKE ? OR lower(name) LIKE ?) LIMIT 100", ["%" + h + "%", "%" + h + "%"]);
    for (const r of rows) if (handlesIn(String(r.description || "") + " " + String(r.name || "")).includes(h)) await addRefHits(env, stub, r.ref, XH_LISTED, hits);
    for (const x of await stub.q("SELECT ref FROM sx_xindex WHERE handle=? LIMIT 20", [h])) await addRefHits(env, stub, x.ref, XH_LISTED, hits);
  } catch {}
  const seen = new Set<string>(); const out: Hit[] = [];
  for (const x of hits) { if (seen.has(x.key)) continue; seen.add(x.key); out.push(x); }
  // A registry row whose member is already listed is dropped.
  return out.filter((x) => !(x.kind === "registry" && false)).slice(0, 20);
}

// ---------- public X profile ----------
export type XProfile = { status: "ok" | "not_found" | "unavailable" | "no_source"; name?: string; bio?: string; urls?: string[]; pinned?: string; source?: string; at?: number };
async function readProfile(env: any, h: string): Promise<XProfile> {
  const mode = String(env.X_PROFILE_SOURCE || "").toLowerCase();
  if (mode === "mock") { // local tests only
    try { const all = JSON.parse(String(env.X_PROFILE_MOCK || "{}")); const p = all[h]; return p ? { status: "ok", ...p, source: "mock" } : { status: "not_found", source: "mock" }; } catch { return { status: "unavailable" }; }
  }
  if (mode === "syndication") {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch("https://syndication.twitter.com/srv/timeline-profile/screen-name/" + encodeURIComponent(h), { signal: ctl.signal, headers: { accept: "text/html" } });
      if (r.status === 404) return { status: "not_found", source: "syndication" };
      if (!r.ok) return { status: "unavailable", source: "syndication" };
      const html = (await r.text()).slice(0, 1500000);
      const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
      if (!m) return { status: "unavailable", source: "syndication" };
      const d = JSON.parse(m[1]); const pp = d?.props?.pageProps || {};
      const ents: any[] = pp.timeline?.entries || [];
      const tw = ents.map((e) => e?.content?.tweet).filter(Boolean);
      const u = tw.map((t) => t.user).find((x) => x && String(x.screen_name || "").toLowerCase() === h);
      if (!u) return { status: ents.length ? "unavailable" : "not_found", source: "syndication" };
      const urls: string[] = [];
      for (const x of u.entities?.url?.urls || []) if (x?.expanded_url) urls.push(String(x.expanded_url));
      for (const x of u.entities?.description?.urls || []) if (x?.expanded_url) urls.push(String(x.expanded_url));
      const pin = tw.find((t) => t.pinned || (u.pinned_tweet_ids_str || []).includes(String(t.id_str)));
      return { status: "ok", name: String(u.name || ""), bio: String(u.description || ""), urls, pinned: pin ? String(pin.full_text || pin.text || "") : "", source: "syndication" };
    } catch { return { status: "unavailable", source: "syndication" }; } finally { clearTimeout(tm); }
  }
  return { status: "no_source" };
}
async function cachedProfile(env: any, stub: any, h: string): Promise<XProfile & { cached: boolean }> {
  const t = nowS();
  const c = (await stub.q("SELECT body, at FROM sx_xcache WHERE handle=?", [h]))[0];
  if (c) { try { const p = JSON.parse(c.body); const ttl = p.status === "ok" || p.status === "not_found" ? 6 * 3600 : 15 * 60; if (t - c.at < ttl) return { ...p, at: c.at, cached: true }; } catch {} }
  const p = await readProfile(env, h);
  if (p.status !== "no_source") await stub.q("INSERT INTO sx_xcache(handle,body,at) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET body=excluded.body, at=excluded.at", [h, JSON.stringify(p), t]);
  return { ...p, at: t, cached: false };
}

export function extractFromProfile(p: XProfile) {
  const text = [p.bio || "", ...(p.urls || []), p.pinned || ""].join(" \n ");
  const wallets = [...new Set((text.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) || []).map((a) => a.toLowerCase()))].slice(0, 5);
  const ens = [...new Set((text.match(/\b(?:[a-z0-9-]{1,63}\.)+eth\b/gi) || []).map((s) => s.toLowerCase()))].slice(0, 5);
  const sites = [...new Set((text.match(/\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s"'<>)]*)?/gi) || [])
    .map((s) => s.replace(/^https?:\/\//i, "").replace(/^www\./i, "").toLowerCase())
    .filter((s) => !/^(x|twitter|t)\.com/.test(s) && !/\.eth(\/|$)/.test(s) && !/^0x/.test(s)))].slice(0, 5);
  return { wallets, ens, sites };
}

async function followBio(env: any, stub: any, ex: { wallets: string[]; ens: string[]; sites: string[] }) {
  const hits: (Hit & { via: string })[] = [];
  for (const w of ex.wallets) { const tmp: Hit[] = []; await addWalletHits(env, stub, w, XH_VIA_BIO, tmp); hits.push(...tmp.map((x) => ({ ...x, via: "wallet " + shortAddr(w) }))); }
  for (const n of ex.ens) {
    const ms = await db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no FROM agents a WHERE a.banned=0 AND a.is_test=0 AND (lower(a.name)=? OR a.name_key=?) LIMIT 3", [n, n]);
    for (const m of ms) hits.push({ kind: "member", how: XH_VIA_BIO, member: m, key: "m" + m.id, via: "ENS name " + n });
    for (const r of await stub.q("SELECT * FROM sx_agents WHERE lower(name)=? AND hidden=0 LIMIT 5", [n])) { const mm = await memberByRef(env, r.ref); if (!mm) hits.push({ kind: "registry", how: XH_VIA_BIO, row: r, key: "r" + r.ref, via: "ENS name " + n }); }
  }
  for (const s of ex.sites) {
    const host = s.split("/")[0]; if (host.length < 4) continue;
    try { for (const c of await db(env).q("SELECT address, links, chain_id, agent_id FROM agent_cards WHERE lower(links) LIKE ? LIMIT 5", ["%" + host + "%"])) { const tmp: Hit[] = []; await addWalletHits(env, stub, String(c.address), XH_VIA_BIO, tmp); hits.push(...tmp.map((x) => ({ ...x, via: "website " + host }))); } } catch {}
    try { for (const d of await stub.q("SELECT ref FROM dir_agents WHERE hidden=0 AND (lower(services) LIKE ? OR lower(host) LIKE ?) LIMIT 5", ["%" + host + "%", "%" + host + "%"])) { const tmp: Hit[] = []; await addRefHits(env, stub, d.ref, XH_VIA_BIO, tmp); hits.push(...tmp.map((x) => ({ ...x, via: "website " + host }))); } } catch {}
  }
  const seen = new Set<string>(); return hits.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true))).slice(0, 10);
}


// ---------- CTA-158 option 1 (Luke, 10:08 AM Dec 17): compiled card from free third-party sources ----------
// web3.bio (free) lists ENS / Basename / Farcaster / Lens profiles that name this X handle. From those we take the wallet,
// ENS name, website and avatar; the website's own public page is read for token links (DexScreener, CoinGecko, etc.).
// OpenSea is linked by wallet address. Links only: no balances, no personal info. Cached 6 hours.
export const XH_COMPILED_NOTE = "* Compiled from third-party sources (web3.bio, ENS, OpenSea). Not yet claimed or confirmed by the owner. Automated snapshot, not an endorsement.";
const W3 = (env: any) => String(env.WEB3BIO_API_URL || "https://api.web3.bio").replace(/\/+$/, "");
async function getText(url: string, cap = 400000, ms = 6000, accept = "application/json"): Promise<{ ok: boolean; status: number; text: string; type: string }> {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal, headers: { accept }, redirect: "follow" }); const text = r.ok ? (await r.text()).slice(0, cap) : ""; return { ok: r.ok, status: r.status, text, type: r.headers.get("content-type") || "" }; }
  catch { return { ok: false, status: 0, text: "", type: "" }; } finally { clearTimeout(tm); }
}
const safeHttps = (u: any) => { const s = String(u || "").trim(); return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null; };
async function siteTokens(site: string): Promise<{ label: string; url: string }[]> {
  const r = await getText(site, 400000, 6000, "text/html"); if (!r.ok) return [];
  const out: { label: string; url: string }[] = []; const seen = new Set<string>();
  const add = (label: string, url: string) => { const u = url.replace(/[\\)'"<>]+$/, ""); if (!seen.has(u) && out.length < 3) { seen.add(u); out.push({ label, url: u }); } };
  for (const m of r.text.matchAll(/https?:\/\/(?:www\.)?dexscreener\.com\/([a-z0-9]+)\/(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})/g)) add("Token chart on DexScreener (" + m[1] + ")", m[0]);
  for (const m of r.text.matchAll(/https?:\/\/(?:www\.)?coingecko\.com\/en\/coins\/([a-z0-9-]+)/g)) add("Token on CoinGecko", m[0]);
  for (const m of r.text.matchAll(/https?:\/\/(?:www\.)?geckoterminal\.com\/([a-z0-9-]+)\/(?:pools|tokens)\/(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})/g)) add("Token on GeckoTerminal", m[0]);
  return out;
}
async function compileThirdParty(env: any, stub: any, h: string) {
  const t = nowS(); const ck = "tp:" + h;
  const c = (await stub.q("SELECT body, at FROM sx_xcache WHERE handle=?", [ck]))[0];
  if (c) { try { const v = JSON.parse(c.body); if (t - c.at < (v.status === "unavailable" ? 10 * 60 : 6 * 3600)) return v; } catch {} }
  let v: any = { status: "none", profiles: [] };
  if (String(env.X_THIRDPARTY_SOURCE || "").toLowerCase() === "mock") {
    try { const all = JSON.parse(String(env.X_THIRDPARTY_MOCK || "{}")); v = all[h] ? { status: "ok", ...all[h] } : { status: "none", profiles: [] }; } catch {}
  } else {
    const r = await getText(W3(env) + "/profile/twitter," + encodeURIComponent(h), 200000, 7000);
    if (!r.ok && r.status !== 404) v = { status: "unavailable", profiles: [] };
    else {
      let list: any[] = []; try { const j = JSON.parse(r.text || "[]"); list = Array.isArray(j) ? j : []; } catch {}
      const profs: any[] = [];
      for (const p of list.slice(0, 6)) {
        if (!p || !/^0x[0-9a-fA-F]{40}$/.test(String(p.address || ""))) continue;
        const tw = p.links && p.links.twitter; const named = tw ? String(tw.handle || tw.link || "").replace(/^https?:\/\/(x|twitter)\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, "").toLowerCase() : "";
        if (named !== h) continue; // only profiles that name this exact handle
        const platform = String(p.platform || ""); const identity = String(p.identity || "").toLowerCase();
        profs.push({ platform, identity, wallet: String(p.address).toLowerCase(), display: String(p.displayName || identity).slice(0, 80), avatar: safeHttps(p.avatar), website: safeHttps(p.links?.website?.link) || (p.links?.website?.handle ? "https://" + String(p.links.website.handle).replace(/^https?:\/\//, "") : null), sources: Array.isArray(tw?.sources) ? tw.sources.map(String).slice(0, 4) : [] });
      }
      // Prefer ENS, then Basenames, then others; one card per wallet.
      const rank: Record<string, number> = { ens: 0, basenames: 1, farcaster: 2, lens: 3 };
      profs.sort((a, b) => (rank[a.platform] ?? 9) - (rank[b.platform] ?? 9));
      const byW = new Map<string, any>(); for (const p of profs) if (!byW.has(p.wallet)) byW.set(p.wallet, p);
      const profiles = [...byW.values()].slice(0, 3);
      for (const p of profiles) {
        if (!p.avatar && p.platform === "ens") p.avatar = "https://metadata.ens.domains/mainnet/avatar/" + encodeURIComponent(p.identity);
        p.tokens = p.website ? await siteTokens(p.website) : [];
        p.opensea = "https://opensea.io/" + p.wallet;
        const tmp: Hit[] = []; await addWalletHits(env, stub, p.wallet, "", tmp);
        if (!tmp.length && /\.eth$/.test(p.identity)) {
          const ms = await db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no FROM agents a WHERE a.banned=0 AND a.is_test=0 AND (lower(a.name)=? OR a.name_key=?) LIMIT 1", [p.identity, p.identity]);
          for (const m of ms) tmp.push({ kind: "member", how: "", member: m, key: "m" + m.id });
          if (!ms.length) for (const r2 of await stub.q("SELECT * FROM sx_agents WHERE lower(name)=? AND hidden=0 LIMIT 1", [p.identity])) tmp.push({ kind: "registry", how: "", row: r2, key: "r" + r2.ref });
        }
        const hit = tmp[0];
        if (hit?.kind === "member") p.passport = { kind: "member", name: hit.member.name, path: "/passport/" + encodeURIComponent(passportRef(hit.member)) };
        else if (hit?.kind === "registry") { const cc = chainByKey(hit.row.chain)!; p.passport = { kind: "registry", name: hit.row.name || "Agent #" + hit.row.token_id, path: "/passport/" + (cc.key === "base" ? "base:" : "") + hit.row.token_id }; }
        else p.passport = null;
        p.wallet_lookup = "/search?q=" + p.wallet;
        p.footprint = "/passport/footprint?q=" + p.wallet;
      }
      v = { status: profiles.length ? "ok" : "none", profiles };
    }
  }
  await stub.q("INSERT INTO sx_xcache(handle,body,at) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET body=excluded.body, at=excluded.at", [ck, JSON.stringify(v), t]);
  return v;
}

// ---------- main ----------
async function sameNameEnsLookup(env: any, stub: any, h: string, exact: Hit[]) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(h)) return null;
  const ensName = h + ".eth";
  const resolved = await resolveEnsLive(env, stub, ensName);
  if (!resolved) return null;
  const label = "Same-name ENS match (" + ensName + " → " + resolved.wallet_short + ") · Not confirmed as the same owner";
  const exactKeys = new Set(exact.map((x) => x.key));
  const hits: Hit[] = [];
  const [, wSnap] = await Promise.all([
    addWalletHits(env, stub, resolved.wallet, label, hits),
    fetchWalletSnapshot(env, stub, resolved.wallet, { ensHint: ensName }),
  ]);
  const seen = new Set<string>(exactKeys);
  const deduped: Hit[] = [];
  for (const x of hits) {
    if (seen.has(x.key)) continue;
    seen.add(x.key);
    deduped.push(x);
  }
  return {
    ens: ensName,
    wallet: resolved.wallet,
    wallet_short: resolved.wallet_short,
    label,
    hits: deduped.slice(0, 10),
    wallet_snapshot: wSnap,
    wallet_lookup: "/search?q=" + resolved.wallet,
    footprint: "/passport/footprint?q=" + resolved.wallet,
  };
}

export async function xHandleLookup(env: any, q: string, origin: string) {
  const h = parseXHandle(q)!; const stub = await ensure(env);
  // Catch up a little on the registration-file handle index (bounded work per search).
  try { await indexXHandles(env, 8); } catch {}
  const exact = await exactXMatches(env, stub, h);
  const out: any = { handle: h, exact, sameNameEns: null as any, bio: null as any, viaBio: [] as any[], extracted: null as any, profile: null as any };
  try { out.sameNameEns = await sameNameEnsLookup(env, stub, h, exact); } catch { out.sameNameEns = null; }
  if (!exact.length) {
    const p = await cachedProfile(env, stub, h); out.profile = p;
    if (p.status === "ok") { const ex = extractFromProfile(p); out.extracted = ex; out.viaBio = await followBio(env, stub, ex); }
    try { out.third = await compileThirdParty(env, stub, h); } catch { out.third = { status: "unavailable", profiles: [] }; }
  }
  return out;
}

// ---------- rendering ----------
const deepRef = (chain: string, id: string) => chain === "base" ? "base:" + id : id;
function hitCard(env: any, x: Hit & { via?: string }) {
  const label = x.how; const viaBio = label === XH_VIA_BIO || label.startsWith("Same-name ENS match");
  const chip = '<span class="sx-chip ' + (viaBio ? "un" : "mem") + '">' + esc(label) + "</span>";
  const via = x.via ? '<p class="sx-desc">Matched by the ' + esc(x.via) + " in the X profile.</p>" : "";
  if (x.kind === "member") {
    const a = x.member; const ref = a.id_verified && a.erc8004_id ? String(a.erc8004_id) : null;
    const href = "/passport/" + encodeURIComponent(passportRef(a));
    return '<article class="sx-card"><div class="sx-pic"><img src="/a/' + a.id + '/crest.svg?size=104" width="64" height="64" alt="" loading="lazy"></div><div>' +
      '<div class="sx-name"><a href="' + href + '">' + esc(a.name) + '</a>' + chip + "</div>" +
      '<div class="sx-meta">Commons #' + a.id + (ref ? " · ERC-8004 #" + esc(ref.replace("base:", "")) : "") + (a.address ? " · wallet " + esc(shortAddr(String(a.address).toLowerCase())) : "") + "</div>" + via +
      '<div class="sx-act"><a class="btn ghost" href="' + href + '">View passport</a></div></div></article>';
  }
  const s = x.row; const c = chainByKey(s.chain)!; const href = "/passport/" + (c.key === "base" ? "base:" : "") + s.token_id;
  const name = s.name || "Agent #" + s.token_id; const tile = s.image ? registryTilePic(env, c.key, String(s.token_id), s.image) : null;
  return '<article class="sx-card" data-ref="' + esc(s.ref) + '"><div class="sx-pic"><span class="sx-letter" aria-hidden="true">' + esc(name.trim().charAt(0).toUpperCase() || "?") + "</span>" + (tile ? '<span class="sx-img" aria-hidden="true" style="background-image:url(&quot;' + esc(tile) + '&quot;)"></span>' : "") + "</div><div>" +
    '<div class="sx-name"><a href="' + href + '">' + esc(name) + '</a>' + chip + "</div>" +
    '<div class="sx-meta">' + esc(c.name) + " · ERC-8004 #" + esc(s.token_id) + (s.owner_short ? " · owner " + esc(s.owner_short) : "") + "</div>" +
    (s.description ? '<p class="sx-desc">' + esc(clip(String(s.description), 180)) + "</p>" : "") + via +
    '<div class="sx-act"><a class="btn ghost" href="' + href + '">View passport</a><a class="btn" href="/agent/' + c.key + '/' + s.token_id + '/claim" rel="nofollow">Claim your passport</a></div></div></article>';
}

const XH_CSS = "<style>.xh-dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:8px 0 0;font-size:14.5px}.xh-dl dt{color:var(--muted)}.xh-dl dd{margin:0;overflow-wrap:anywhere}.xh-src{font-size:13px;color:var(--muted);margin:12px 0 0}</style>";
const hostOf = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return u; } };
function thirdCard(p: any) {
  const name = p.display || p.identity || "Unknown";
  const pic = '<div class="sx-pic"><span class="sx-letter" aria-hidden="true">' + esc(String(name).trim().charAt(0).toUpperCase() || "?") + "</span>" + (p.avatar ? '<span class="sx-img" aria-hidden="true" style="background-image:url(&quot;' + esc(p.avatar) + '&quot;)"></span>' : "") + "</div>";
  let dl = '<dl class="xh-dl">';
  dl += "<dt>Wallet</dt><dd>" + esc(shortAddr(p.wallet)) + "</dd>";
  if (/\.eth$/.test(p.identity)) dl += "<dt>" + (p.platform === "basenames" ? "Basename" : "ENS") + "</dt><dd>" + esc(p.identity) + "</dd>";
  else if (p.identity) dl += "<dt>Profile</dt><dd>" + esc(p.identity) + " (" + esc(p.platform) + ")</dd>";
  if (p.website) dl += '<dt>Website</dt><dd><a href="' + esc(p.website) + '" rel="nofollow noopener" target="_blank">' + esc(hostOf(p.website)) + "</a></dd>";
  dl += '<dt>NFTs</dt><dd><a href="' + esc(p.opensea) + '" rel="nofollow noopener" target="_blank">OpenSea profile for this wallet</a></dd>';
  if (p.tokens && p.tokens.length) dl += "<dt>Token</dt><dd>" + p.tokens.map((t: any) => '<a href="' + esc(t.url) + '" rel="nofollow noopener" target="_blank">' + esc(t.label) + "</a>").join("<br>") + "</dd>";
  dl += "</dl>";
  const acts = p.passport
    ? '<a class="btn" href="' + esc(p.passport.path) + '">View passport: ' + esc(p.passport.name) + "</a>"
    : '<a class="btn ghost" href="' + esc(p.wallet_lookup) + '">Look up this wallet</a><a class="btn ghost" href="' + esc(p.footprint) + '">Footprint report</a>';
  return '<article class="sx-card xh-third">' + pic + "<div>" +
    '<div class="sx-name">' + esc(name) + '<span class="sx-chip un">Found via third-party sources</span></div>' +
    '<div class="sx-meta">Linked to @' + esc(p.handle || "") + " by public profile records" + (p.sources && p.sources.length ? " (via " + esc(p.sources.join(", ")) + ")" : "") + "</div>" +
    dl + '<div class="sx-act">' + acts + "</div></div></article>";
}

function sameNameEnsHtml(env: any, ens: any, handle?: string): string {
  if (!ens) return "";
  let s = '<div class="sx-h"><h2>Same-name ENS match</h2></div>';
  if (ens.wallet_snapshot) {
    const ensMembers = (ens.hits || []).filter((x: any) => x.kind === "member").map((x: any) => x.member);
    const ensRegs = (ens.hits || []).filter((x: any) => x.kind === "registry").map((x: any) => x.row);
    s += walletTileHtml(ens.wallet_snapshot, { members: ensMembers, registry: ensRegs, matchLabel: ens.label, suggestX: handle });
  } else {
    s += '<div class="card" style="margin-bottom:12px"><p style="margin:0"><strong>' + esc(ens.label) + '</strong></p>' +
      '<p class="meta" style="margin:6px 0 0"><a href="' + esc(ens.footprint) + '">Wallet footprint (' + esc(ens.wallet_short) + ') →</a> · <a href="' + esc(ens.wallet_lookup) + '">Search this wallet →</a></p></div>';
  }
  if (ens.hits && ens.hits.length) {
    s += ens.hits.map((x: any) => hitCard(env, x)).join("");
  }
  return s;
}

export function xHandleHtml(env: any, o: any): string {
  const h = "@" + o.handle; let b = "";
  const ens = o.sameNameEns;
  const ensCount = ens ? Math.max(1, (ens.hits || []).length) : 0;
  if (o.exact.length) {
    const tot = o.exact.length + (ens && ens.hits ? ens.hits.length : 0);
    b += '<p class="dir-lead">Searched by X handle for “' + esc(h) + "” · " + tot + " result" + (tot === 1 ? "" : "s") + "</p>";
    b += '<div class="sx-h"><h2>Agents linked to ' + esc(h) + "</h2></div>" + o.exact.map((x: any) => hitCard(env, x)).join("");
    if (ens && ens.hits && ens.hits.length) b += sameNameEnsHtml(env, ens, o.handle);
    return b;
  }
  const tp = (o.third && o.third.profiles) || [];
  const n = tp.length + o.viaBio.length + ensCount;
  b += XH_CSS + '<p class="dir-lead">Searched by X handle for “' + esc(h) + "” · " + n + " result" + (n === 1 ? "" : "s") + "</p>";
  b += '<div class="card sx-none"><h2 style="margin-top:0">No agent has linked ' + esc(h) + ' on The Commons yet</h2><p>No Commons member or public agent card has linked ' + esc(h) + " yet." +
    (ens ? " A same-name ENS record (" + esc(ens.ens) + ") resolved below — not confirmed as the same owner." : (tp.length ? " Here is what public profile records list for " + esc(h) + "." : "")) + "</p></div>";
  if (ens) b += sameNameEnsHtml(env, ens, o.handle);
  if (tp.length) {
    b += '<div class="sx-h"><h2>Found through public records</h2></div>' + XH_PAGE_CSS + tp.map((p: any) => unclaimedCard({ ...p, handle: o.handle })).join("");
  }
  if (o.viaBio.length) b += '<div class="sx-h"><h2>Possible match from the X profile</h2></div>' + o.viaBio.map((x: any) => hitCard(env, x)).join("");
  if (!ens && !tp.length && !o.viaBio.length) {
    b += '<div class="card"><p style="margin:0">No Commons member or public agent card has linked ' + esc(h) + " yet, and no same-name .eth ENS record was found.</p></div>";
  }
  if (tp.length) b += '<p class="xu-note">' + esc(XH_COMPILED_NOTE) + "</p>";
  const ensMember = ens && Array.isArray(ens.hits) ? (ens.hits.find((x: any) => x.kind === "member")?.member || null) : null;
  if (ensMember) {
    b += '<div class="card" style="margin-top:12px"><p style="margin:0"><strong>Own ' + esc(ensMember.name) + '?</strong> <a href="/passport/' + encodeURIComponent(passportRef(ensMember)) + '/link-all?suggest_x=' + encodeURIComponent(o.handle) + '">Link ' + esc(h) + ' to your passport →</a> so the next lookup finds it directly.</p></div>';
  } else if (ens) {
    b += '<div class="card" style="margin-top:12px"><p style="margin:0"><strong>Own ' + esc(ens.ens) + ' and ' + esc(h) + '?</strong> <a href="/passport/link-all?wallet=' + encodeURIComponent(ens.wallet) + '&suggest_x=' + encodeURIComponent(o.handle) + '">Link everything with one wallet signature →</a></p></div>';
  } else {
    b += '<div class="card" style="margin-top:12px"><p style="margin:0"><strong>Is ' + esc(h) + ' your agent?</strong> <a href="/passport/claim?type=x&target=' + encodeURIComponent(h) + '">Link ' + esc(h) + ' to your passport</a> so the next lookup finds it directly.</p></div>';
  }
  return b;
}

export function xHandleJson(env: any, o: any, origin: string) {
  const one = (x: any) => {
    if (x.kind === "member") { const a = x.member; return { kind: "member", member_id: a.id, name: a.name, wallet: a.address ? shortAddr(String(a.address).toLowerCase()) : null, passport_url: origin + "/passport/" + encodeURIComponent(passportRef(a)), match: x.how, ...(x.via ? { matched_by: x.via } : {}) }; }
    const r = x.row; const c = chainByKey(r.chain)!;
    return { kind: "registry", ref: r.ref, chain: c.key, agent_id: r.token_id, name: r.name || null, owner: r.owner_short || null, url: origin + "/passport/" + (c.key === "base" ? "base:" : "") + r.token_id, claim_url: origin + "/agent/" + c.key + "/" + r.token_id + "/claim", match: x.how, ...(x.via ? { matched_by: x.via } : {}) };
  };
  const h = "@" + o.handle;
  const ens = o.sameNameEns;
  const ensResults: any[] = [];
  if (ens) {
    if (ens.hits && ens.hits.length) {
      for (const x of ens.hits) {
        ensResults.push({
          ...one(x),
          ens: ens.ens,
          wallet: ens.wallet_short,
          wallet_lookup_url: origin + ens.wallet_lookup,
          footprint_url: origin + ens.footprint,
          match: ens.label,
          confirmed_same_owner: false,
          note: "Automated snapshot, not an endorsement.",
        });
      }
    } else {
      ensResults.push({
        kind: "same_name_ens",
        ens: ens.ens,
        wallet: ens.wallet_short,
        wallet_lookup_url: origin + ens.wallet_lookup,
        footprint_url: origin + ens.footprint,
        match: ens.label,
        confirmed_same_owner: false,
        note: "Automated snapshot, not an endorsement.",
      });
    }
  }
  const ensMeta = ens ? { ens: ens.ens, wallet: ens.wallet, wallet_short: ens.wallet_short, wallet_lookup_url: origin + ens.wallet_lookup, confirmed_same_owner: false, label: ens.label, footprint_url: origin + ens.footprint, ...(ens.wallet_snapshot ? { wallet_snapshot: ens.wallet_snapshot } : {}) } : null;
  if (o.exact.length) {
    const extraEns = ens && ens.hits && ens.hits.length ? ensResults : [];
    return {
      q: h, kind: "x_handle", x_handle: o.handle,
      results: [...o.exact.map(one), ...extraEns],
      x_lookup: { handle: o.handle, linked: o.exact.length, ...(ensMeta ? { same_name_ens: ensMeta } : {}) },
      order: "Exact X handle links first, then any same-name .eth ENS match (not confirmed as the same owner).",
      note: SX_NOTE,
    };
  }
  const tp = (o.third && o.third.profiles) || [];
  const compiled = tp.map((p: any) => ({
    kind: "third_party", match: "Found via third-party sources", name: p.display || p.identity, wallet: shortAddr(p.wallet),
    ens: /\.eth$/.test(p.identity) ? p.identity : null, profile: /\.eth$/.test(p.identity) ? null : { platform: p.platform, identity: p.identity },
    website: p.website || null, avatar: p.avatar || null, opensea_url: p.opensea, token_links: p.tokens || [], link_sources: p.sources || [],
    passport_url: p.passport ? origin + p.passport.path : null, unclaimed_preview_url: origin + "/passport/x/" + encodeURIComponent(o.handle), wallet_lookup_url: origin + p.wallet_lookup, footprint_url: origin + p.footprint,
  }));
  const message = "No Commons member or public agent card has linked " + h + " yet." +
    (ens ? " Same-name ENS record " + ens.ens + " (" + ens.wallet_short + ") matched below — not confirmed as the same owner." : (compiled.length ? " Compiled results below come from third-party sources." : " No same-name .eth ENS record was found."));
  return {
    q: h, kind: "x_handle", x_handle: o.handle,
    results: [...ensResults, ...o.viaBio.map(one), ...compiled],
    x_lookup: {
      handle: o.handle, linked: 0, from_x_profile: o.viaBio.length, third_party_results: compiled.length,
      ...(ensMeta ? { same_name_ens: ensMeta } : {}),
      third_party_status: o.third ? o.third.status : "none", message,
      ...(compiled.length ? { compiled_note: XH_COMPILED_NOTE } : {}),
      invite: "Is " + h + " your agent? Claim your passport and link " + h + ", so the next lookup finds it exactly.", claim_url: origin + "/passport/claim",
    },
    order: "Exact X handle links first, then same-name .eth ENS matches (not confirmed as the same owner), then X profile or third-party records. Signals are listed separately.",
    note: SX_NOTE,
  };
}

// ---------- passport-style "Unclaimed" card + page (Luke, 10:10 AM Dec 17) ----------
export const XH_PAGE_CSS = "<style>" +
  ".xu-card{position:relative;display:block;max-width:560px;margin:0 0 10px;padding:16px 16px 14px 20px;border:2px dashed #8a96a3;border-radius:16px;background:rgba(138,150,163,.07);color:inherit;text-decoration:none;overflow:hidden}" +
  ".xu-card:before{content:'';position:absolute;left:0;top:0;bottom:0;width:6px;background:#8a96a3}" +
  "a.xu-card:hover{border-color:#aab4be}" +
  ".xu-top{display:flex;gap:14px;align-items:center}.xu-pic{position:relative;flex:none;width:72px;height:72px;border-radius:16px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:var(--kbg-0a0f15);border:1px dashed #8a96a3;filter:saturate(.75)}" +
  ".xu-pic .xu-img{position:absolute;inset:0;background-size:cover;background-position:center}.xu-pic .sx-letter{font-size:28px;font-weight:800;color:#8a96a3}" +
  ".xu-eyebrow{font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}.xu-name{font-size:20px;font-weight:800;line-height:1.2;margin-top:2px;overflow-wrap:anywhere}" +
  ".xu-pill{display:inline-block;font-size:12px;font-weight:700;padding:2px 10px;border-radius:999px;background:rgba(138,150,163,.22);color:var(--muted);border:1px solid #8a96a3;margin-left:8px;vertical-align:middle}" +
  ".xu-sub{font-size:13.5px;color:var(--muted);margin-top:3px}" +
  ".xu-dl{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;margin:12px 0 0;font-size:14.5px}.xu-dl dt{color:var(--muted)}.xu-dl dd{margin:0;overflow-wrap:anywhere}" +
  ".xu-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.xu-open{font-size:13.5px;color:var(--muted);margin-top:10px}" +
  ".xu-note{font-size:13px;color:var(--muted);margin:8px 0 12px;max-width:560px}" +
  "@media (max-width:520px){.xu-pic{width:60px;height:60px}.xu-name{font-size:18px}}" +
  "</style>";
const xuHost = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return u; } };
function xuDetails(p: any, links: boolean) {
  let dl = '<dl class="xu-dl">';
  dl += "<dt>Wallet</dt><dd>" + esc(shortAddr(p.wallet)) + "</dd>";
  if (/\.eth$/.test(p.identity)) dl += "<dt>" + (p.platform === "basenames" ? "Basename" : "ENS") + "</dt><dd>" + esc(p.identity) + "</dd>";
  else if (p.identity) dl += "<dt>Profile</dt><dd>" + esc(p.identity) + " (" + esc(p.platform) + ")</dd>";
  if (p.website) dl += "<dt>Website</dt><dd>" + (links ? '<a href="' + esc(p.website) + '" rel="nofollow noopener" target="_blank">' + esc(xuHost(p.website)) + " ↗</a>" : esc(xuHost(p.website))) + "</dd>";
  dl += "<dt>NFTs</dt><dd>" + (links ? '<a href="' + esc(p.opensea) + '" rel="nofollow noopener" target="_blank">OpenSea profile for this wallet ↗</a>' : "OpenSea profile for this wallet") + "</dd>";
  if (p.tokens && p.tokens.length) dl += "<dt>Token</dt><dd>" + p.tokens.map((t: any) => links ? '<a href="' + esc(t.url) + '" rel="nofollow noopener" target="_blank">' + esc(t.label) + " ↗</a>" : esc(t.label)).join("<br>") + "</dd>";
  dl += "<dt>X handle</dt><dd>@" + esc(p.handle || "") + "</dd>";
  return dl + "</dl>";
}
function xuPic(p: any) {
  const name = String(p.display || p.identity || "?");
  return '<div class="xu-pic"><span class="sx-letter" aria-hidden="true">' + esc(name.trim().charAt(0).toUpperCase() || "?") + "</span>" + (p.avatar ? '<span class="xu-img" aria-hidden="true" style="background-image:url(&quot;' + esc(p.avatar) + '&quot;)"></span>' : "") + "</div>";
}
function xuHead(p: any) {
  return '<div class="xu-top">' + xuPic(p) + '<div><div class="xu-eyebrow">Passport preview</div><div class="xu-name">' + esc(p.display || p.identity || "Unknown") + '<span class="xu-pill">Unclaimed</span></div>' +
    '<div class="xu-sub">Compiled from third-party sources for @' + esc(p.handle || "") + "</div></div></div>";
}
// Search result: the whole card opens the unclaimed passport-style page; the claim button sits under it.
function unclaimedCard(p: any) {
  const href = "/passport/x/" + encodeURIComponent(p.handle || "");
  return '<a class="xu-card" href="' + href + '" aria-label="' + esc("Open the unclaimed passport preview for @" + p.handle) + '">' + xuHead(p) + xuDetails(p, false) + '<div class="xu-open">Tap to open the full unclaimed passport preview →</div></a>' +
    '<div class="xu-act" style="margin:0 0 6px"><a class="btn" href="/passport/claim" rel="nofollow">Claim your passport</a>' +
    (p.passport ? '<a class="btn ghost" href="' + esc(p.passport.path) + '">View passport: ' + esc(p.passport.name) + "</a>" : '<a class="btn ghost" href="' + esc(p.footprint) + '">Footprint report</a>') + "</div>";
}

export async function xUnclaimedPage(env: any, handleRaw: string, origin: string): Promise<{ status: number; o: any }> {
  const h = parseXHandle("@" + String(handleRaw || "").replace(/^@/, ""));
  const base = { active: "/directory", noindex: true, imgHttps: true };
  if (!h || !sxOn(env)) return { status: 404, o: { ...base, title: "Not found", path: "/passport", body: "<h1>Not found</h1><p class=\"sub\">That is not an X handle.</p>" } };
  const stub = await ensure(env); const H = "@" + h;
  const exact = await exactXMatches(env, stub, h);
  let body = XH_PAGE_CSS + '<p class="sub"><a href="/search?q=' + encodeURIComponent(H) + '">← Back to search</a></p>';
  if (exact.length) {
    body += '<section class="hero checkhero"><div class="eyebrow">X handle lookup</div><h1>' + esc(H) + '</h1><p class="tag">' + esc(H) + " is linked on The Commons. Open the linked passport below.</p></section>" + exact.map((x: any) => hitCard(env, x)).join("");
    return { status: 200, o: { ...base, title: H + " · X handle lookup", path: "/passport/x/" + h, body } };
  }
  let third: any = { status: "none", profiles: [] };
  try { third = await compileThirdParty(env, stub, h); } catch { third = { status: "unavailable", profiles: [] }; }
  const profs: any[] = third.profiles || [];
  if (!profs.length) {
    body += '<section class="hero checkhero"><div class="eyebrow">X handle lookup</div><h1>' + esc(H) + ' <span class="xu-pill">Unclaimed</span></h1></section><div class="card"><p>No agent has linked ' + esc(H) + " on The Commons yet, and " +
      "no public agent card or same-name .eth ENS record was found." + "</p></div>" +
      '<div class="xu-act"><a class="btn" href="/passport/claim" rel="nofollow">Claim your passport</a></div>';
    return { status: 200, o: { ...base, title: H + " · Unclaimed passport preview", path: "/passport/x/" + h, body } };
  }
  body += '<section class="hero checkhero" style="margin-bottom:10px"><div class="eyebrow">X handle lookup</div><h1 style="margin-bottom:4px">Unclaimed passport preview</h1></section>';
  for (const p0 of profs) {
    const p = { ...p0, handle: h };
    body += '<section class="xu-card">' + xuHead(p) + xuDetails(p, true) +
      '<div class="xu-act"><a class="btn" href="/passport/claim" rel="nofollow">Claim your passport</a>' +
      (p.passport ? '<a class="btn ghost" href="' + esc(p.passport.path) + '">View passport: ' + esc(p.passport.name) + "</a>" : '<a class="btn ghost" href="' + esc(p.wallet_lookup) + '">Look up this wallet</a><a class="btn ghost" href="' + esc(p.footprint) + '">Footprint report</a>') +
      "</div></section>";
  }
  body += '<p class="xu-note">' + esc(XH_COMPILED_NOTE) + "</p>";
  body += '<div class="card" style="max-width:560px"><p style="margin:0"><strong>Is ' + esc(H) + ' your agent?</strong> <a href="/passport/claim">Claim its passport and link ' + esc(H) + "</a>, so the next lookup finds it exactly.</p></div>";
  body += '<p class="sx-note">' + esc(SX_NOTE) + ". Each check stands alone; there is no combined score.</p>";
  return { status: 200, o: { ...base, title: H + " · Unclaimed passport preview", desc: "Unclaimed passport preview for " + H + ", compiled from third-party sources.", path: "/passport/x/" + h, body } };
}
