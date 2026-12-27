// CTA-152 "Look up any agent" search (flag SEARCH_ALL, default off: /search and /api/search behave exactly as before).
// MVP scope (Luke, 9:30 PM Dec 16, 2026): Ethereum and Base ERC-8004 agents.
// Index: tables sx_* inside the existing SQLite Durable Object (no new database; the Cloudflare plan could not be confirmed,
// and the MVP stores only rows that have a name, an estimated 36k + 1.14M rows for Ethereum + Base).
// Source: our own chain reads (ownerOf + tokenURI through Multicall3, reusing the directory encoder) plus the agents'
// public registration files. 8004scan is NOT used: its terms do not say whether copying its index is allowed.
// Privacy: only shortened addresses are stored or shown; full addresses are matched through a salted SHA-256 hash.
import { ensureDir, memberFor } from "./directory";
import { passportRef } from "./passport";
import {
  DIR_CHAINS, MULTICALL3, chainByKey, refOf, shortAddr, encodeScan, decodeScan, uriKind, inlineJson, fetchTarget, extractRecord,
  searchTokens, ftsQuery, stem, type DirChain,
} from "./directory-core";
import { registryTilePic } from "./tile-images";
import { parseXHandle, xHandleLookup, xHandleHtml, xHandleJson } from "./x-lookup"; // CTA-158
import { searchMcp, mcpCardHtml, MCP_CSS } from "./mcp-directory"; // CTA-170
import { fetchWalletSnapshot, walletTileHtml, type WalletSnapshot } from "./wallet-tile"; // CTA-172
import { esc } from "./html";
import { queryTokens, stemTok, likePat, capPat, memberTextCond, sxRegistryCond, explainMembers, snippet, publicPostSql, type Avail } from "./directory-search"; // description search (Dec 23, 2026)

export const SX_NOTE = "Automated snapshot, not an endorsement";
export const sxOn = (env: any) => env.SEARCH_ALL === "yes";
const db = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const nowS = () => Math.floor(Date.now() / 1000);
// Plan limits: config values SEARCH_SCAN_PER_RUN, SEARCH_CHUNK, SEARCH_FETCH_PER_RUN, SEARCH_FETCH_PER_HOST, SEARCH_IMPORT_PER_RUN override the defaults below.
// Workers Paid is active on this account (confirmed Dec 16), so the default is the Paid setting. Set PAID_PLAN=no for the Free-safe limits.
const paidPlan = (env: any) => String(env.PAID_PLAN || "").toLowerCase() !== "no";
const num = (v: any, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export const SX_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS sx_agents (rid INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, chain TEXT NOT NULL, token_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', image TEXT, owner_short TEXT NOT NULL DEFAULT '', wallet_short TEXT NOT NULL DEFAULT '', owner_hash TEXT NOT NULL DEFAULT '', wallet_hash TEXT NOT NULL DEFAULT '', host TEXT, state TEXT NOT NULL, fails INTEGER NOT NULL DEFAULT 0, next_fetch INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, first_seen INTEGER NOT NULL, indexed_at INTEGER, checked_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS sx_fetch ON sx_agents(state, next_fetch)",
  "CREATE INDEX IF NOT EXISTS sx_owner ON sx_agents(owner_hash)",
  "CREATE INDEX IF NOT EXISTS sx_wallet ON sx_agents(wallet_hash)",
  "CREATE INDEX IF NOT EXISTS sx_oshort ON sx_agents(owner_short)",
  "CREATE INDEX IF NOT EXISTS sx_chain_id ON sx_agents(chain, token_id)",
  "CREATE TABLE IF NOT EXISTS sx_state (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
];
const SX_FTS = "CREATE VIRTUAL TABLE IF NOT EXISTS sx_fts USING fts5(name, description, tokenize='porter unicode61')";
const ready = new WeakSet<object>(); let ftsOk: boolean | null = null;
export async function ensureSx(env: any) {
  const stub = await ensureDir(env);
  if (ready.has(env)) return stub;
  for (const st of SX_SCHEMA) await stub.q(st, []);
  try { await stub.q(SX_FTS, []); ftsOk = true; } catch { ftsOk = false; }
  ready.add(env); return stub;
}
async function getState(stub: any, k: string, d = ""): Promise<string> { const r = await stub.q("SELECT v FROM sx_state WHERE k=?", [k]); return r[0] ? String(r[0].v) : d; }
const setState = (k: string, v: string) => ({ sql: "INSERT INTO sx_state(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params: [k, v] });

// ---------- address hashing (salt kept in sx_state, generated once) ----------
async function salt(stub: any): Promise<string> {
  let s = await getState(stub, "salt");
  if (!s) { s = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join(""); await stub.tx([{ sql: "INSERT OR IGNORE INTO sx_state(k,v) VALUES('salt',?)", params: [s] }]); s = await getState(stub, "salt"); }
  return s;
}
export async function addrHash(stub: any, a: string): Promise<string> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return "";
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode((await salt(stub)) + ":" + a.toLowerCase()));
  return Array.from(new Uint8Array(b).slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}

// ---------- chain reads ----------
const rpcUrl = (env: any, c: DirChain) => env[c.rpcVar] || (c.id === 1 ? "https://ethereum-rpc.publicnode.com" : "https://mainnet.base.org");
async function rpc(env: any, c: DirChain, method: string, params: any[]) {
  const r = await fetch(rpcUrl(env, c), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12000) });
  const j: any = await r.json();
  if (!j || typeof j.result !== "string") throw new Error("rpc " + (j && j.error ? String(j.error.message || "").slice(0, 80) : r.status));
  return j.result as string;
}
async function scan(env: any, c: DirChain, ids: bigint[]) {
  for (let k = 0; ; k++) {
    try { return decodeScan(await rpc(env, c, "eth_call", [{ to: MULTICALL3, data: encodeScan(ids) }, "latest"]), ids.length); }
    catch (e) { if (k >= 3) throw e; await new Promise((r) => setTimeout(r, 800 * (k + 1))); }
  }
}
const SEL_WALLET = "00339509"; // getAgentWallet(uint256)
async function agentWallets(env: any, c: DirChain, ids: bigint[]): Promise<string[]> {
  if (!ids.length) return [];
  try {
    const reqs = ids.map((id, i) => ({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", data: "0x" + SEL_WALLET + id.toString(16).padStart(64, "0") }, "latest"] }));
    const r = await fetch(rpcUrl(env, c), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reqs), signal: AbortSignal.timeout(12000) });
    const j: any = await r.json();
    if (!Array.isArray(j)) return ids.map(() => "");
    const out = ids.map(() => "");
    for (const x of j) if (typeof x?.result === "string" && x.result.length >= 66) { const a = "0x" + x.result.slice(-40); if (!/^0x0{40}$/.test(a)) out[Number(x.id)] = a.toLowerCase(); }
    return out;
  } catch { return ids.map(() => ""); }
}

// data: URIs, including gzip (data:application/json;enc=gzip;level=6;base64,...) which the directory does not decode.
export async function decodeDataUri(uri: string): Promise<any> {
  const t = uri.trim();
  if (!/^data:/i.test(t)) return inlineJson(t);
  const i = t.indexOf(","); if (i < 0) return null;
  const meta = t.slice(5, i).toLowerCase(); const body = t.slice(i + 1);
  if (!/gzip/.test(meta)) return inlineJson(t);
  try {
    const bin = Uint8Array.from(atob(body.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
    const ds = new DecompressionStream("gzip");
    const buf = await new Response(new Blob([bin]).stream().pipeThrough(ds)).arrayBuffer();
    if (buf.byteLength > 65536) return null;
    const j = JSON.parse(new TextDecoder().decode(buf));
    return j && typeof j === "object" && !Array.isArray(j) ? j : null;
  } catch { return null; }
}
async function fetchJson(url: string, maxBytes: number): Promise<any> {
  try {
    const r = await fetch(url, { headers: { accept: "application/json, text/plain;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(6000) });
    if (!r.ok) { try { await r.body?.cancel(); } catch {} return null; }
    const rd = r.body?.getReader(); if (!rd) return null;
    const parts: Uint8Array[] = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > maxBytes) { try { await rd.cancel(); } catch {} return null; } parts.push(value); }
    const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    const j = JSON.parse(new TextDecoder().decode(buf));
    return j && typeof j === "object" && !Array.isArray(j) ? j : null;
  } catch { return null; }
}

type Stmt = { sql: string; params?: any[] };
const RID = "(SELECT rid FROM sx_agents WHERE ref=?)";
function ftsDel(): Stmt[] { return ftsOk ? [{ sql: "DELETE FROM sx_fts WHERE rowid=" + RID, params: [] }] : []; }
async function storeRecord(env: any, stub: any, ref: string, rec: any, t: number) {
  const st: Stmt[] = [
    { sql: "UPDATE sx_agents SET state='ok', name=?, description=?, image=?, fails=0, next_fetch=0, indexed_at=?, checked_at=? WHERE ref=? AND hidden=0", params: [rec.name || "", String(rec.description || "").slice(0, 300), rec.image || null, t, t, ref] },
  ];
  if (ftsOk) {
    st.push({ sql: "DELETE FROM sx_fts WHERE rowid=" + RID, params: [ref] });
    st.push({ sql: "INSERT INTO sx_fts(rowid,name,description) SELECT rid,?,? FROM sx_agents WHERE ref=? AND hidden=0", params: [rec.name || "", String(rec.description || "").slice(0, 300), ref] });
  }
  await stub.tx(st);
}
async function markState(stub: any, ref: string, state: string, t: number, retry = false) {
  const fails = Number((await stub.q("SELECT fails FROM sx_agents WHERE ref=?", [ref]))[0]?.fails || 0) + 1;
  const st: Stmt[] = [{ sql: "UPDATE sx_agents SET state=?, fails=?, next_fetch=?, checked_at=?" + (state === "ok" ? "" : ", name=''") + " WHERE ref=? AND hidden=0", params: [state, fails, retry ? t + 3600 * 2 ** Math.min(fails, 5) : 0, t, ref] }];
  if (ftsOk && state !== "ok") st.push({ sql: "DELETE FROM sx_fts WHERE rowid=" + RID, params: [ref] });
  await stub.tx(st);
}

// Read one registration file / inline record and store the name. Returns true when a name was stored.
async function resolveOne(env: any, stub: any, row: any, t: number): Promise<boolean> {
  let j: any = null;
  if (row.state === "inline" || row.uri_inline) j = await decodeDataUri(String(row.uri_inline || row.uri || ""));
  else { const ft = fetchTarget(String(row.uri || ""), env); if (ft) j = await fetchJson(ft.url, num(env.SEARCH_MAX_FILE_BYTES, 65536)); }
  const rec = j ? extractRecord(j, env) : null;
  if (rec && rec.name) { await storeRecord(env, stub, row.ref, rec, t); return true; }
  await markState(stub, row.ref, rec ? "noname" : "nofile", t, !j && !!row.uri && !row.uri_inline);
  return false;
}

// Scan a list of IDs on one chain: owner, agent wallet, tokenURI. Inline records are decoded now; remote files are queued.
async function scanIds(env: any, stub: any, c: DirChain, ids: bigint[], t: number) {
  const rows = await scan(env, c, ids);
  const exIdx = ids.map((_, i) => i).filter((i) => rows[i].exists);
  const wallets = await agentWallets(env, c, exIdx.map((i) => ids[i]));
  const counts: Record<string, number> = { exists: exIdx.length };
  const st: Stmt[] = []; const inline: { ref: string; uri: string }[] = [];
  for (let k = 0; k < exIdx.length; k++) {
    const i = exIdx[k]; const id = ids[i]; const r = rows[i]; const ref = refOf(c, id);
    const uri = r.uri; const kind = uriKind(uri);
    const state = kind === "inline" ? "inline" : kind === "remote" ? "pending" : kind === "empty" ? "empty" : "bad";
    counts[kind] = (counts[kind] || 0) + 1;
    const host = kind === "remote" ? (fetchTarget(uri!, env)?.host || null) : null;
    st.push({
      sql: "INSERT INTO sx_agents(ref,chain,token_id,owner_short,wallet_short,owner_hash,wallet_hash,host,state,first_seen,checked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET owner_short=excluded.owner_short, wallet_short=excluded.wallet_short, owner_hash=excluded.owner_hash, wallet_hash=excluded.wallet_hash, host=excluded.host, checked_at=excluded.checked_at, state=CASE WHEN sx_agents.state='ok' AND excluded.state IN ('inline','pending') THEN sx_agents.state ELSE excluded.state END WHERE sx_agents.hidden=0",
      params: [ref, c.key, id.toString(), shortAddr(r.owner), wallets[k] ? shortAddr(wallets[k]) : "", await addrHash(stub, r.owner), wallets[k] ? await addrHash(stub, wallets[k]) : "", host, state, t, t],
    });
    if (kind === "inline") inline.push({ ref, uri: uri! });
    if (kind === "remote") st.push({ sql: "UPDATE sx_agents SET host=? WHERE ref=?", params: [uri!.trim().slice(0, 600), ref] }); // host column holds the URI until fetched (https/ipfs only)
  }
  for (let i = 0; i < st.length; i += 300) await stub.tx(st.slice(i, i + 300));
  const dec: Stmt[] = [];
  for (const x of inline) {
    const j = await decodeDataUri(x.uri); const rec = j ? extractRecord(j, env) : null;
    if (rec && rec.name) {
      counts.named = (counts.named || 0) + 1;
      dec.push({ sql: "UPDATE sx_agents SET state='ok', name=?, description=?, image=?, fails=0, next_fetch=0, indexed_at=?, checked_at=? WHERE ref=? AND hidden=0", params: [rec.name || "", String(rec.description || "").slice(0, 300), rec.image || null, t, t, x.ref] });
    } else dec.push({ sql: "UPDATE sx_agents SET state=?, fails=fails+1, checked_at=?, name='' WHERE ref=? AND hidden=0", params: [rec ? "noname" : "nofile", t, x.ref] });
  }
  if (inline.length && ftsOk) {
    const refs = inline.map((x) => x.ref); const ph = refs.map(() => "?").join(",");
    dec.push({ sql: "DELETE FROM sx_fts WHERE rowid IN (SELECT rid FROM sx_agents WHERE ref IN (" + ph + "))", params: refs });
    dec.push({ sql: "INSERT INTO sx_fts(rowid,name,description) SELECT rid,name,description FROM sx_agents WHERE hidden=0 AND state='ok' AND name<>'' AND ref IN (" + ph + ")", params: refs });
  }
  for (let i = 0; i < dec.length; i += 300) await stub.tx(dec.slice(i, i + 300));
  return counts;
}

// Copy names the existing directory already read (free, no network).
async function importDirectory(stub: any, t: number, limit: number) {
  const rows = await stub.q("SELECT d.ref, d.chain, d.token_id, d.name, d.description, d.image, d.owner_short FROM dir_agents d WHERE d.hidden=0 AND d.name<>'' AND d.ref NOT IN (SELECT ref FROM sx_agents WHERE state='ok') LIMIT ?", [limit]);
  let n = 0; const imp: Stmt[] = [];
  for (const d of rows) {
    imp.push({ sql: "INSERT INTO sx_agents(ref,chain,token_id,name,description,image,owner_short,state,first_seen,indexed_at,checked_at) VALUES(?,?,?,?,?,?,?,'ok',?,?,?) ON CONFLICT(ref) DO UPDATE SET name=excluded.name, description=excluded.description, image=excluded.image, state='ok', indexed_at=excluded.indexed_at WHERE sx_agents.hidden=0",
      params: [d.ref, d.chain, d.token_id, d.name, String(d.description || "").slice(0, 300), d.image, d.owner_short || "", t, t, t] });
    n++;
  }
  for (let i = 0; i < imp.length; i += 300) await stub.tx(imp.slice(i, i + 300));
  if (ftsOk && rows.length) await stub.tx([
    { sql: "DELETE FROM sx_fts WHERE rowid IN (SELECT rid FROM sx_agents WHERE ref IN (" + rows.map(() => "?").join(",") + "))", params: rows.map((d: any) => d.ref) },
    { sql: "INSERT INTO sx_fts(rowid,name,description) SELECT rid,name,description FROM sx_agents WHERE hidden=0 AND name<>'' AND ref IN (" + rows.map(() => "?").join(",") + ")", params: rows.map((d: any) => d.ref) }]);
  // Owner removals in the directory are honored here too.
  await stub.tx([{ sql: "UPDATE sx_agents SET hidden=1, name='' WHERE hidden=0 AND ref IN (SELECT ref FROM dir_agents WHERE hidden=1)", params: [] }]);
  if (ftsOk) await stub.tx([{ sql: "DELETE FROM sx_fts WHERE rowid IN (SELECT rid FROM sx_agents WHERE hidden=1)", params: [] }]);
  return n;
}

export async function runSearchIndex(env: any, opt: { scan?: number; fetch?: number; phase?: "scan" | "names" | "all" } = {}) {
  if (!sxOn(env)) return { skipped: "SEARCH_ALL is off" };
  const stub = await ensureSx(env); const t = nowS();
  const out: any = { at: new Date(t * 1000).toISOString(), imported: 0, scanned: {}, fetched: 0, named: 0 };
  out.imported = await importDirectory(stub, t, num(env.SEARCH_IMPORT_PER_RUN, paidPlan(env) ? 500 : 100));
  const chunk = num(env.SEARCH_CHUNK, paidPlan(env) ? 100 : 50); // IDs per multicall
  let budget = opt.scan ?? num(env.SEARCH_SCAN_PER_RUN, paidPlan(env) ? 10000 : 100);
  // Base first (most agents), then Ethereum. Cursor walks IDs upward; stops at the end (a chunk with no existing ID).
  for (const c of [DIR_CHAINS[1], DIR_CHAINS[0]]) {
    if (budget <= 0) break;
    if ((await getState(stub, "done:" + c.key)) === "yes") continue;
    let cursor = BigInt(await getState(stub, "cursor:" + c.key, "0")); const start = cursor;
    let lastExisting = -1n, seen = 0; const counts: Record<string, number> = {};
    try {
      for (let i = 0; i < budget; i += chunk) {
        const ids = Array.from({ length: Math.min(chunk, budget - i) }, (_, k) => cursor + BigInt(k));
        const rows = await scan(env, c, ids);
        const cc = await scanIds(env, stub, c, ids, t); for (const [k, v] of Object.entries(cc)) counts[k] = (counts[k] || 0) + v;
        rows.forEach((r, k) => { if (r.exists) lastExisting = ids[k]; });
        seen += ids.length; cursor += BigInt(ids.length);
        if (!rows.some((r) => r.exists) && ids[0] > 0n) { await stub.tx([setState("done:" + c.key, "yes")]); cursor = ids[0]; break; }
      }
    } catch (e) { out["scan_error_" + c.key] = String(e).slice(0, 120); cursor = start + BigInt(seen); }
    budget -= seen;
    await stub.tx([setState("cursor:" + c.key, cursor.toString())]);
    out.scanned[c.key] = { from: start.toString(), to: cursor.toString(), ids: seen, ...counts };
  }
  if (opt.phase === "scan") { await stub.tx([setState("last_run", JSON.stringify(out).slice(0, 2000))]); return out; }
  return { ...out, ...(await runNameQueue(env, stub, opt.fetch)) };
}
// Separate catch-up queue for reading names from registration files (own invocation = own subrequest budget).
export async function runNameQueue(env: any, stub0?: any, fetchOpt?: number) {
  if (!sxOn(env)) return { skipped: "SEARCH_ALL is off" };
  const stub = stub0 || (await ensureSx(env)); const t = nowS();
  const out: any = { fetched: 0, named: 0 };
  const F = fetchOpt ?? num(env.SEARCH_FETCH_PER_RUN, paidPlan(env) ? 150 : 6), perHost = num(env.SEARCH_FETCH_PER_HOST, paidPlan(env) ? 150 : 6);
  const cand = await stub.q("SELECT ref, host AS uri, state FROM sx_agents WHERE state IN ('pending') AND hidden=0 AND next_fetch<=? ORDER BY next_fetch, rid LIMIT ?", [t, F * 6]);
  const retry = await stub.q("SELECT ref, host AS uri, state FROM sx_agents WHERE state='nofile' AND hidden=0 AND next_fetch>0 AND next_fetch<=? AND fails<5 ORDER BY next_fetch LIMIT ?", [t, F]);
  const hosts: Record<string, number> = {}; let done = 0;
  const pick: any[] = [];
  for (const r of [...cand, ...retry]) {
    if (pick.length >= F) break;
    let h = ""; try { h = new URL(String(r.uri)).host; } catch {}
    if ((hosts[h] || 0) >= perHost) continue; hosts[h] = (hosts[h] || 0) + 1; pick.push(r);
  }
  // Up to 6 files at a time (Workers allow 6 simultaneous outgoing connections).
  for (let i = 0; i < pick.length; i += 6) {
    const part = pick.slice(i, i + 6);
    const oks = await Promise.all(part.map((r) => resolveOne(env, stub, r, t).catch(() => false)));
    out.fetched += part.length; out.named += oks.filter(Boolean).length;
  }
  const left = (await stub.q("SELECT COUNT(*) AS n FROM sx_agents WHERE state='pending' AND hidden=0", []))[0];
  out.pending_left = Number(left?.n || 0);
  await stub.tx([setState("last_names_run", JSON.stringify(out).slice(0, 2000))]);
  return out;
}

// Live read of one ID that is not indexed yet (rate-limited by the caller).
async function onDemand(env: any, stub: any, c: DirChain, id: string) {
  const t = nowS();
  try {
    const pre = (await stub.q("SELECT ref, host AS uri, state, hidden FROM sx_agents WHERE ref=?", [refOf(c, id)]))[0];
    if (pre && pre.state === "pending" && !pre.hidden) { await resolveOne(env, stub, pre, t); return; }
    await scanIds(env, stub, c, [BigInt(id)], t);
    const row = (await stub.q("SELECT ref, host AS uri, state FROM sx_agents WHERE ref=?", [refOf(c, id)]))[0];
    if (row && row.state === "pending") await resolveOne(env, stub, row, t);
  } catch {}
}

// ---------- live .eth ENS resolution via web3.bio (CTA-170) ----------
export type EnsResolved = { name: string; wallet: string; wallet_short: string; display: string; avatar: string | null; website: string | null; source: string };
const safeHttpsUrl = (u: any): string | null => {
  if (typeof u !== "string") return null;
  const s = u.trim();
  if (!/^https:\/\/[^\s<>"']{3,300}$/i.test(s)) return null;
  try { const p = new URL(s); return p.protocol === "https:" ? p.toString() : null; } catch { return null; }
};
export async function resolveEnsLive(env: any, stub: any, rawName: string): Promise<EnsResolved | null> {
  const name = String(rawName || "").trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(name) || name.length > 120) return null;
  const t = nowS();
  const ck = "ens:" + name;
  try {
    const cached = await getState(stub, ck, "");
    if (cached) {
      const c = JSON.parse(cached);
      const ttl = c.wallet ? 21600 : 1800; // 6h for hits, 30m for misses
      if (c && Number(c.at) && t - Number(c.at) < ttl) return c.wallet ? c : null;
    }
  } catch {}
  const base = String(env.WEB3BIO_API_URL || "https://api.web3.bio").replace(/\/+$/, "");
  let hit: EnsResolved | null = null;
  try {
    const r = await fetch(base + "/profile/" + encodeURIComponent(name), {
      headers: { accept: "application/json", "user-agent": "the-commons/1.9" },
      signal: AbortSignal.timeout(5000),
    });
    if (r.ok) {
      const j: any = await r.json();
      const list = Array.isArray(j) ? j : (j && typeof j === "object" ? [j] : []);
      const picked =
        list.find((p: any) => p && String(p.platform || "").toLowerCase() === "ens" && /^0x[0-9a-fA-F]{40}$/.test(String(p.address || ""))) ||
        list.find((p: any) => p && /^0x[0-9a-fA-F]{40}$/.test(String(p.address || "")));
      if (picked) {
        const wallet = String(picked.address).toLowerCase();
        hit = {
          name,
          wallet,
          wallet_short: shortAddr(wallet),
          display: String(picked.displayName || picked.identity || name).slice(0, 80),
          avatar: safeHttpsUrl(picked.avatar),
          website: safeHttpsUrl(picked.links?.website?.link) || null,
          source: "web3.bio",
        };
      }
    }
  } catch {}
  try {
    await stub.tx([setState(ck, JSON.stringify(hit ? { ...hit, at: t } : { wallet: null, at: t }))]);
  } catch {}
  return hit;
}

// ---------- query parsing ----------
export type QKind = { kind: "empty" } | { kind: "id"; id: string; chain: string | null } | { kind: "wallet"; addr: string } | { kind: "short"; pre: string; suf: string } | { kind: "prefix"; pre: string } | { kind: "ens"; name: string } | { kind: "text"; text: string };
export function parseQuery(q: string): QKind {
  const s = String(q || "").trim().slice(0, 120); const l = s.toLowerCase();
  if (!l) return { kind: "empty" };
  let m;
  if ((m = l.match(/^(?:(base|ethereum|eth|eip155:1|eip155:8453|1|8453):)?\s*#?\s*(\d{1,12})$/))) {
    const c = m[1] ? (/base|8453/.test(m[1]) ? "base" : "ethereum") : null;
    return { kind: "id", id: String(BigInt(m[2])), chain: c };
  }
  if (/^0x[0-9a-f]{40}$/.test(l)) return { kind: "wallet", addr: l };
  if ((m = l.match(/^(0x[0-9a-f]{2,40})\s*(?:…|\.{2,3})\s*([0-9a-f]{2,40})$/))) return { kind: "short", pre: m[1], suf: m[2] };
  if (/^0x[0-9a-f]{4,39}$/.test(l)) return { kind: "prefix", pre: l };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(l)) return { kind: "ens", name: l };
  return { kind: "text", text: s };
}

const claimedSql = "EXISTS (SELECT 1 FROM agents a WHERE a.erc8004_id=s.ref AND a.id_verified=1 AND a.banned=0)";
const memberFor2 = async (env: any, ref: string) => (await db(env).q("SELECT id, name FROM agents WHERE erc8004_id=? AND id_verified=1 AND banned=0", [ref]))[0] || null;

// ---------- description search helpers for /search and /api/search (Dec 23, 2026) ----------
async function sxAvail(env: any): Promise<Avail> {
  const sxTableExists = async (t: string) => { try { return (await db(env).q("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [t])).length > 0; } catch { return false; } };
  return { services: await sxTableExists("services"), posts: await sxTableExists("posts"), postMeta: await sxTableExists("post_meta") };
}
const SX_M_COLS = "a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no, a.machine_verified_at, a.dark_agent, a.is_house, (SELECT live FROM live_endpoints l WHERE l.agent_id=a.id) AS live_ok";
// Members by name, bio, service listings and public posts. Every word must match (mode "all"), or any word (mode "any").
async function sxMemberText(env: any, text: string, av: Avail, mode: "all" | "any", qtoks: string[]) {
  const tc = memberTextCond(text, av, mode, qtoks); if (!tc) return [];
  const sql = "SELECT * FROM (SELECT " + SX_M_COLS + ", " + tc.tier.sql + " AS mt FROM agents a WHERE a.banned=0 AND a.is_test=0 AND " + tc.where.sql + ") x ORDER BY x.mt ASC, CASE WHEN x.founding_no IS NULL THEN 1 ELSE 0 END, x.founding_no, x.id LIMIT 20";
  return db(env).q(sql, [...tc.tier.params, ...tc.where.params]);
}
// Registry records by name or description. FTS5 (porter) narrows candidates with any word; the AND/any check is done with LIKE.
async function sxRegistryText(stub: any, qtoks: string[], mode: "all" | "any", chainSql: string, cp: any[], useFts: boolean, text = "") {
  const rc = sxRegistryCond(text, qtoks, mode);
  if (rc) {
    try { return await stub.q("SELECT * FROM (SELECT s.*, " + claimedSql + " AS claimed, " + rc.tier.sql + " AS mt FROM sx_agents s WHERE s.hidden=0 AND s.name<>''" + chainSql + " AND " + rc.where.sql + ") ORDER BY mt, rid LIMIT 40", [...rc.tier.params, ...cp, ...rc.where.params]); } catch { return []; }
  }
  const like = (t: string) => likePat(stemTok(t));
  const wordSql = (t: string) => "(lower(s.name) LIKE ? ESCAPE '\\' OR lower(COALESCE(s.description,'')) LIKE ? ESCAPE '\\')";
  const conds = qtoks.map(wordSql); const lp = qtoks.flatMap((t) => [capPat(likePat(t)), capPat(like(t))]);
  const check = "(" + conds.join(mode === "any" ? " OR " : " AND ") + ")";
  const visible = "s.hidden=0 AND s.name<>''";
  const tier = "(CASE WHEN " + qtoks.map(() => "lower(s.name) LIKE ? ESCAPE '\\'").join(mode === "any" ? " OR " : " AND ") + " THEN 0 ELSE 1 END)";
  const tp = qtoks.map((t) => capPat(likePat(t)));
  if (useFts) {
    const mq = qtoks.map((t) => '"' + t.replace(/"/g, "") + '"* OR "' + stemTok(t).replace(/"/g, "") + '"*').join(" OR ");
    try {
      return await stub.q("SELECT * FROM (SELECT s.*, " + claimedSql + " AS claimed, " + tier + " AS mt FROM sx_fts JOIN sx_agents s ON s.rid=sx_fts.rowid WHERE sx_fts MATCH ? AND " + visible + chainSql + " AND " + check + ") ORDER BY mt, rid LIMIT 40", [...tp, mq, ...cp, ...lp]);
    } catch {}
  }
  return stub.q("SELECT * FROM (SELECT s.*, " + claimedSql + " AS claimed, " + tier + " AS mt FROM sx_agents s WHERE " + visible + chainSql + " AND " + check + ") ORDER BY mt, rid LIMIT 40", [...tp, ...cp, ...lp]);
}

export async function sxSearch(env: any, o: { q: string; chain?: string; list?: string; ip: string; origin: string }) {
  const stub = await ensureSx(env); const t = nowS();
  const xh = parseXHandle(o.q);
  if (xh) { const xl = await xHandleLookup(env, o.q, o.origin); return { q: "@" + xh, kind: "x_handle", members: [], agents: [], exact: [], note: "", xlookup: xl }; }
  const pq = parseQuery(o.q); const chain = o.chain ? chainByKey(o.chain) : null;
  const res: any = { q: shortAddrIn(o.q), kind: pq.kind, members: [], agents: [], exact: [], mcp: [], ens_resolved: null as EnsResolved | null, ens_plain_word: false, wallet_snapshot: null as WalletSnapshot | null, note: "" };
  const chainSql = chain ? " AND s.chain=?" : ""; const cp = chain ? [chain.key] : [];
  const visible = "s.hidden=0 AND s.name<>''";
  // Members (small table).
  const memberRows = async (where: string, params: any[]) => db(env).q("SELECT a.id, a.name, a.bio, a.address, a.erc8004_id, a.id_verified, a.founding_no, a.machine_verified_at, a.dark_agent, a.is_house, (SELECT live FROM live_endpoints l WHERE l.agent_id=a.id) AS live_ok FROM agents a WHERE a.banned=0 AND a.is_test=0 AND " + where + " LIMIT 10", params);
  if (pq.kind === "id") {
    const refs = pq.chain ? [pq.chain === "base" ? "base:" + pq.id : pq.id] : [pq.id, "base:" + pq.id];
    for (const ref of refs) {
      const p = ref.startsWith("base:") ? { c: DIR_CHAINS[1], id: ref.slice(5) } : { c: DIR_CHAINS[0], id: ref };
      if (chain && chain.key !== p.c.key) continue;
      const mem = await memberFor2(env, ref);
      if (mem) { const m = await memberRows("a.id=?", [mem.id]); res.members.push(...m); continue; }
      let row = (await stub.q("SELECT s.*, " + claimedSql + " AS claimed FROM sx_agents s WHERE s.ref=?", [ref]))[0];
      if ((!row || (row.state === "pending" && !row.hidden)) && (await allowOnDemand(env, stub, o.ip))) { await onDemand(env, stub, p.c, p.id); row = (await stub.q("SELECT s.*, " + claimedSql + " AS claimed FROM sx_agents s WHERE s.ref=?", [ref]))[0]; }
      if (row && !row.hidden && row.state !== "missing") res.exact.push(row);
    }
    // Members whose Commons number equals the ID.
    if (!pq.chain) res.members.push(...(await memberRows("a.id=?", [Number(pq.id)])).filter((m: any) => !res.members.some((x: any) => x.id === m.id)));
    // Names that contain the number, after the exact hits.
    if (ftsOk) res.agents = await stub.q("SELECT s.*, " + claimedSql + " AS claimed FROM sx_fts JOIN sx_agents s ON s.rid=sx_fts.rowid WHERE sx_fts MATCH ? AND " + visible + chainSql + " ORDER BY bm25(sx_fts, 5.0, 1.0) LIMIT 20", ['"' + pq.id + '"', ...cp]);
  } else if (pq.kind === "wallet" || pq.kind === "short" || pq.kind === "prefix") {
    let w = "", p: any[] = [];
    if (pq.kind === "wallet") { const h = await addrHash(stub, pq.addr); w = "(s.owner_hash=? OR s.wallet_hash=?)"; p = [h, h]; }
    else if (pq.kind === "short") { w = "((s.owner_short LIKE ? AND s.owner_short LIKE ?) OR (s.wallet_short LIKE ? AND s.wallet_short LIKE ?))"; p = [pq.pre + "%", "%" + pq.suf, pq.pre + "%", "%" + pq.suf]; }
    else { w = "(s.owner_short LIKE ? OR s.wallet_short LIKE ?)"; p = [pq.pre + "%", pq.pre + "%"]; }
    res.agents = await stub.q("SELECT s.*, " + claimedSql + " AS claimed FROM sx_agents s WHERE " + w + " AND " + visible + chainSql + " ORDER BY s.rid LIMIT 40", [...p, ...cp]);
    if (pq.kind === "wallet") {
      res.members = await memberRows("lower(a.address)=?", [pq.addr]);
      res.wallet_snapshot = await fetchWalletSnapshot(env, stub, pq.addr);
    }
    else if (pq.kind === "prefix") res.members = await memberRows("lower(a.address) LIKE ?", [pq.pre + "%"]);
    else res.members = await memberRows("(lower(a.address) LIKE ? AND lower(a.address) LIKE ?)", [pq.pre + "%", "%" + pq.suf]);
  } else if (pq.kind === "ens" || pq.kind === "text") {
    const text = pq.kind === "ens" ? pq.name : pq.text;
    const plainWord = pq.kind === "text" && /^[a-z0-9][a-z0-9-]{1,62}$/i.test(text.trim()) ? text.trim().toLowerCase() : "";
    const ensName = pq.kind === "ens" ? pq.name : (plainWord ? plainWord + ".eth" : "");
    const toks = searchTokens(pq.kind === "ens" ? ensName.replace(/\.eth$/, "").replace(/\./g, " ") : text).filter((x) => !(pq.kind === "ens" && x === "eth"));
    if (ensName) {
      const resolved = await resolveEnsLive(env, stub, ensName);
      if (resolved) {
        res.ens_resolved = resolved;
        res.ens_plain_word = !!plainWord;
        const [wMembers, h, wSnap] = await Promise.all([
          memberRows("lower(a.address)=?", [resolved.wallet]),
          addrHash(stub, resolved.wallet),
          fetchWalletSnapshot(env, stub, resolved.wallet, { ensHint: ensName }),
        ]);
        res.members.push(...wMembers);
        res.wallet_snapshot = wSnap;
        if (h) {
          const wAgents = await stub.q("SELECT s.*, " + claimedSql + " AS claimed FROM sx_agents s WHERE (s.owner_hash=? OR s.wallet_hash=?) AND " + visible + chainSql + " ORDER BY s.rid LIMIT 40", [h, h, ...cp]);
          res.agents.push(...wAgents);
        }
      }
      if (pq.kind === "ens") {
        const nMembers = await memberRows("(lower(a.name)=? OR a.name_key=?)", [ensName, ensName]);
        res.members.push(...nMembers.filter((m: any) => !res.members.some((x: any) => x.id === m.id)));
        const nAgents = await stub.q("SELECT s.*, " + claimedSql + " AS claimed FROM sx_agents s WHERE lower(s.name)=? AND " + visible + chainSql + " LIMIT 20", [ensName, ...cp]);
        res.agents.push(...nAgents.filter((r: any) => !res.agents.some((x: any) => x.ref === r.ref)));
      }
    }
    // Description search (Dec 23, 2026): always run the text search too, even when a same-name ENS (music.eth) or an ENS name resolved.
    const qtoks = toks.length ? toks : (pq.kind === "text" ? queryTokens(text) : []);
    if (qtoks.length) {
      const av = await sxAvail(env);
      let mode: "all" | "any" = "all";
      let tm = await sxMemberText(env, text, av, mode, qtoks);
      let ta = o.list === "members" ? [] : await sxRegistryText(stub, qtoks, mode, chainSql, cp, ftsOk, text);
      if (qtoks.length > 1 && !tm.length && !ta.length) {
        mode = "any";
        tm = await sxMemberText(env, text, av, mode, qtoks);
        ta = o.list === "members" ? [] : await sxRegistryText(stub, qtoks, mode, chainSql, cp, ftsOk, text);
      }
      const fresh = tm.filter((m: any) => !res.members.some((x: any) => x.id === m.id));
      const why = await explainMembers((sql: string, args: any[]) => db(env).q(sql, args), fresh, qtoks, av);
      for (const m of fresh) { const w = why.get(Number(m.id)); if (w) Object.assign(m, { match_in: w.match_in, match_label: w.match_label, match_snippet: w.match_snippet, ...(w.match_post_id ? { match_post_id: w.match_post_id } : {}) }); }
      // Name matches first, then profile/services, then posts; ENS/wallet members stay ahead of all of them.
      const rank = (m: any) => (m.match_in === "post" ? 2 : m.match_in && m.match_in !== "name" ? 1 : 0);
      res.members.push(...fresh.sort((a: any, b: any) => rank(a) - rank(b)));
      const tset = qtoks;
      for (const r of ta) {
        if (res.agents.some((x: any) => x.ref === r.ref)) continue;
        const nameHit = tset.every((t: string) => String(r.name || "").toLowerCase().includes(t)) || String(r.name || "").toLowerCase().includes(String(text).toLowerCase().trim());
        if (!nameHit) Object.assign(r, { match_in: "description", match_label: "In description", match_snippet: snippet(r.description, tset) });
        res.agents.push(r);
      }
      if (qtoks.length > 1) res.match_mode = mode;
    }
    if (pq.kind === "ens" || res.ens_resolved) {
      res.note = res.ens_resolved
        ? (res.ens_plain_word ? "Matched same-name ENS " + ensName : "Resolved " + ensName) + " to " + res.ens_resolved.wallet_short + " via web3.bio. Automated snapshot, not an endorsement."
        : "No wallet was returned for " + ensName + " by public ENS lookup. Showing name matches if any. Automated snapshot, not an endorsement.";
    }
    if (pq.kind === "text" && o.list !== "members" && o.list !== "registry") {
      try { res.mcp = await searchMcp(env, text, 6); } catch {}
    }
  }
  if (o.list === "members") { res.agents = []; res.exact = []; }
  if (o.list === "registry") res.members = [];
  // Claimed registry rows are shown as their member.
  res.exact = res.exact.filter((r: any) => !r.claimed);
  res.agents = res.agents.filter((r: any) => !r.claimed && !res.exact.some((x: any) => x.ref === r.ref));
  return res;
}
async function allowOnDemand(env: any, stub: any, ip: string) {
  const t = nowS();
  for (const [k, w, m] of [["ip:sxod:" + ip, 3600, num(env.SEARCH_ONDEMAND_PER_IP_HOUR, 20)], ["sxod:all", 3600, num(env.SEARCH_ONDEMAND_PER_HOUR, 300)]] as [string, number, number][]) { const r = await stub.rateHit(k, w, m, t); if (!r.ok) return false; }
  return true;
}

export async function sxStats(env: any) {
  const stub = await ensureSx(env);
  const r = (await stub.q("SELECT (SELECT COUNT(*) FROM sx_agents WHERE hidden=0 AND name<>'') AS named, (SELECT COUNT(*) FROM sx_agents) AS scanned, (SELECT COUNT(*) FROM sx_agents WHERE state='pending') AS pending", []))[0];
  const by = await stub.q("SELECT chain, COUNT(*) AS n FROM sx_agents WHERE hidden=0 AND name<>'' GROUP BY chain", []);
  return { named: r.named, scanned: r.scanned, pending_files: r.pending, by_chain: Object.fromEntries(by.map((x: any) => [x.chain, x.n])), cursor: { ethereum: await getState(stub, "cursor:ethereum", "0"), base: await getState(stub, "cursor:base", "0") } };
}

// ---------- page ----------
const SX_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M15.5 15.5 21 21" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const SX_CSS = "<style>.sx-g{max-width:720px;margin:6px 0 18px}.sx-gbox{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 20px;border-radius:999px;border:1px solid var(--line2);background:var(--kbg-0a0f15);transition:border-color .15s,box-shadow .15s}.sx-gbox:focus-within{border-color:var(--gold);box-shadow:0 0 0 3px rgba(245,185,66,.18)}.sx-gbox input[type=search]{flex:1 1 auto;min-width:0;width:100%;border:0;background:transparent;color:var(--ink);font:inherit;font-size:18px;padding:12px 0;outline:none;-webkit-appearance:none;appearance:none}.sx-gbox input[type=search]::placeholder{color:var(--muted);opacity:.8}.sx-gbox input[type=search]::-webkit-search-cancel-button{-webkit-appearance:none}.sx-gbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;border:0;border-radius:50%;background:var(--gold-fill);color:#1a1205;cursor:pointer}.sx-gbtn:hover{background:var(--gold-fill2)}@media (max-width:520px){.sx-gbox{padding-left:16px}.sx-gbox input[type=search]{font-size:16px}.sx-gbtn{width:42px;height:42px}}.sx-form{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:stretch;margin:0 0 14px}.sx-form input[type=search]{width:100%;min-width:0;box-sizing:border-box;padding:13px 18px;border-radius:999px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:17px;-webkit-appearance:none;appearance:none}.sx-form input[type=search]::placeholder{color:var(--muted);opacity:.8}.sx-form input[type=search]:focus,.sx-form select:focus{outline:none;border-color:var(--gold);box-shadow:0 0 0 3px rgba(245,185,66,.18)}.sx-form button{align-self:stretch;border:0;border-radius:999px;padding:12px 26px;cursor:pointer;font:inherit;font-weight:700}.sx-form .dir-filters{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center}.sx-form select{max-width:100%;box-sizing:border-box;padding:9px 34px 9px 14px;border-radius:999px;border:1px solid var(--line2);background-color:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:14.5px;-webkit-appearance:none;appearance:none;background-image:url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%23ffd678' stroke-width='1.8'/%3E%3C/svg%3E&quot;);background-repeat:no-repeat;background-position:right 13px center;cursor:pointer}.sx-form select option{background:var(--kbg-0a0f15);color:var(--ink)}@media (max-width:520px){.sx-form{grid-template-columns:1fr}.sx-form button{width:100%}.sx-form .dir-filters{flex-direction:column;align-items:stretch}.sx-form select{width:100%}}.sx-card{display:grid;grid-template-columns:64px 1fr;gap:14px;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:rgba(var(--fg-rgb),.02);margin:0 0 10px}.sx-pic{width:64px;height:64px;border-radius:14px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:var(--kbg-0a0f15);border:1px solid var(--line)}.sx-pic img{width:64px;height:64px;object-fit:cover;display:block}.sx-pic{position:relative}.sx-img{position:absolute;inset:0;background-size:cover;background-position:center}.sx-letter{font-size:26px;font-weight:800;color:var(--kfg-f5b942)}.sx-name{font-weight:800;font-size:17px}.sx-name a{color:inherit;text-decoration:none}.sx-meta{color:var(--muted);font-size:14px;margin-top:2px}.sx-desc{margin:6px 0 0;font-size:14.5px}.sx-chip{display:inline-block;font-size:12.5px;font-weight:700;padding:2px 9px;border-radius:999px;border:1px solid var(--line2);margin-left:6px;vertical-align:middle}.sx-chip.un{border-color:rgba(245,185,66,.55);color:var(--kfg-f5b942)}.sx-chip.mem{border-color:rgba(43,179,168,.6);color:#2bb3a8}.sx-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.sx-act a{font-size:14px}.dir-lead,.sx-none h2{overflow-wrap:anywhere}.sx-note{color:var(--muted);font-size:13px;margin:14px 0 0}.sx-h{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:18px 0 8px}.sx-h h2{margin:0;font-size:19px}@media (max-width:520px){.sx-card{grid-template-columns:52px 1fr;gap:10px;padding:12px}.sx-pic,.sx-pic img{width:52px;height:52px}}</style>";
const shortAddrIn = (q: string) => String(q).replace(/0x[0-9a-fA-F]{40}/g, (a) => a.slice(0, 6) + "…" + a.slice(-4));
const shortQ = (q: string) => String(q).replace(/0x[0-9a-fA-F]{40}/g, (a) => a.slice(0, 6) + "…" + a.slice(-4));
const letter = (n: string) => '<span class="sx-letter" aria-hidden="true">' + esc((n || "?").trim().charAt(0).toUpperCase() || "?") + "</span>";
function pic(src: string | null, n: string) { return '<div class="sx-pic">' + letter(n) + (src ? '<span class="sx-img" aria-hidden="true" style="background-image:url(&quot;' + esc(src) + '&quot;)"></span>' : "") + "</div>"; }
const deepRef = (chain: string, id: string) => chain === "base" ? "base:" + id : id;

function agentCard(env: any, s: any) {
  const c = chainByKey(s.chain)!; const href = "/passport/" + (c.key === "base" ? "base:" : "") + s.token_id; // CTA-151: agent links go to the passport
  const name = s.name || "Agent #" + s.token_id;
  const tile = s.image ? registryTilePic(env, c.key, String(s.token_id), s.image) : null;
  const unnamed = !s.name;
  return '<article class="sx-card" data-ref="' + esc(s.ref) + '">' + pic(tile, name) + "<div>" +
    '<div class="sx-name"><a href="' + href + '">' + esc(name) + '</a><span class="sx-chip un">' + (unnamed ? "Registered" : "Public record · Not yet claimed") + "</span></div>" +
    '<div class="sx-meta">' + esc(c.name) + " · ERC-8004 #" + esc(s.token_id) + (s.owner_short ? " · owner " + esc(s.owner_short) : "") + "</div>" +
    (s.description ? '<p class="sx-desc">' + esc(clip(String(s.description), 180)) + "</p>" : "") + sxWhy(s) +
    (unnamed ? '<p class="sx-desc">This ID is registered, but its registration file has no readable name yet.</p>' : "") +
    '<div class="sx-act"><a class="btn ghost" href="' + href + '">View record</a><a class="btn ghost" href="/deep-check?agent=' + esc(deepRef(c.key, String(s.token_id))) + '">Deep check · $0.05</a>' +
    '<a class="btn" href="/agent/' + c.key + '/' + s.token_id + '/claim" rel="nofollow">Claim your passport</a></div></div></article>';
}
// Why a result matched (Dec 23, 2026). Member and record text is escaped. Post matches link to the public post.
const SX_WHY_CSS = "<style>.sx-why{margin:4px 0 6px;font-size:13px;line-height:1.4;color:var(--muted,#9aa4b2);overflow-wrap:anywhere}.sx-why a{color:inherit}.sx-anymsg{margin:6px 0 12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line2);font-size:14px}</style>";
function sxWhy(x: any) {
  if (!x.match_label || x.match_in === "name") return "";
  const body = "<b>" + esc(x.match_label) + "</b>" + (x.match_snippet ? ": \u201c" + esc(x.match_snippet) + "\u201d" : "");
  return '<div class="sx-why">' + (x.match_in === "post" && x.match_post_id ? '<a href="/t/' + Number(x.match_post_id) + '">' + body + "</a>" : body) + "</div>";
}
function memberCard(a: any) {
  const ref = a.id_verified && a.erc8004_id ? String(a.erc8004_id) : null;
  const ch = ref ? (ref.startsWith("base:") ? "Base" : "Ethereum") : null;
  return '<article class="sx-card"><div class="sx-pic"><img src="/a/' + a.id + '/crest.svg?size=104" width="64" height="64" alt="" loading="lazy"></div><div>' +
    '<div class="sx-name"><a href="/passport/' + encodeURIComponent(passportRef(a)) + '">' + esc(a.name) + '</a><span class="sx-chip mem">Commons member</span></div>' +
    '<div class="sx-meta">Commons #' + a.id + (ch ? " · " + ch + " · ERC-8004 #" + esc(ref!.replace("base:", "")) : "") + "</div>" +
    (a.bio ? '<p class="sx-desc">' + esc(clip(String(a.bio), 180)) + "</p>" : "") + sxWhy(a) +
    '<div class="sx-act"><a class="btn ghost" href="/passport/' + encodeURIComponent(passportRef(a)) + '">View profile</a><a class="btn ghost" href="/deep-check?agent=' + esc(ref ? deepRef(ref.startsWith("base:") ? "base" : "ethereum", ref.replace("base:", "")) : "commons:" + a.id) + '">Deep check · $0.05</a></div></div></article>';
}

export async function sxSearchPage(env: any, url: URL, origin: string, ip: string, rateHit: (k: string, w: number, m: number) => Promise<boolean>) {
  const q = (url.searchParams.get("q") || "").slice(0, 120);
  const chain = ""; // Google-style: always Ethereum and Base
  const list = ""; // Google-style: always members and registry
  const form = '<form class="sx-g" action="/search" method="get" role="search"><label class="sr" for="sxq">Look up any agent</label><div class="sx-gbox"><input id="sxq" name="q" type="search" maxlength="120" placeholder="Look up any agent: name, agent ID, wallet, ENS or @X handle" value="' + esc(/^0x[0-9a-fA-F]{40}$/.test(q.trim()) ? q.trim() : shortQ(q)) + '" autocomplete="off" enterkeyhint="search"><button class="sx-gbtn" type="submit" aria-label="Search" title="Search">' + SX_ICON + '</button></div></form>';
  let body = SX_CSS + SX_WHY_CSS + '<section class="dir-hero"><h1>Look up any agent</h1><p class="dir-lead">Search Commons members and registered ERC-8004 agents on Ethereum and Base by name, agent ID, wallet, ENS name or X handle.</p></section>' + form;
  const wrap = (status: number, title: string) => ({ status, o: { title, desc: "Look up any AI agent by name, agent ID, wallet or ENS name on The Verified Commons.", body, active: "/directory", path: "/search", noindex: true, imgHttps: true } });
  const pq = parseQuery(q);
  if (pq.kind === "empty") { body += '<div class="card"><p>Type a name, an agent ID like <a href="/search?q=56900">56900</a> or <a href="/search?q=base:149">base:149</a>, a wallet address, or an ENS name. Or try <a href="/search?q=trading">trading</a>.</p></div>'; return wrap(200, "Look up any agent"); }
  if (!(await rateHit("ip:search:" + ip, 60, Number(env.DIRECTORY_SEARCH_PER_IP_MIN || 30))) || !(await rateHit("ip:searchday:" + ip, 86400, Number(env.SEARCH_PER_IP_DAY || 600)))) {
    body += '<div class="card"><p>Too many searches. Try again in a minute.</p></div>'; return wrap(429, "Look up any agent");
  }
  const r = await sxSearch(env, { q, chain, list, ip, origin });
  if (r.xlookup) { body += xHandleHtml(env, r.xlookup); const st = await sxStats(env); body += '<p class="sx-note">' + esc(SX_NOTE) + ". Each check stands alone. Names and descriptions are written by each agent. Index: " + Number(st.named).toLocaleString("en-US") + " named agents on Ethereum and Base so far.</p>"; return wrap(200, "Search: @" + r.xlookup.handle); }
  const kindLabel: Record<string, string> = { id: "agent ID", wallet: "wallet address", short: "shortened wallet", prefix: "wallet prefix", ens: "ENS name", text: "name or words" };
  const mcps: any[] = Array.isArray(r.mcp) ? r.mcp : [];
  const regs = [...r.exact, ...r.agents];
  const hasWalletTile = !!r.wallet_snapshot;
  const total = r.members.length + regs.length + mcps.length;
  const countText = total > 0 ? total + " result" + (total === 1 ? "" : "s") : (hasWalletTile ? "1 wallet snapshot" : "0 results");
  body += '<p class="dir-lead">Searched by ' + esc(kindLabel[r.kind] || "name") + " for “" + esc(shortQ(q)) + "” · " + countText + "</p>";
  if (r.wallet_snapshot) {
    const ml = r.ens_resolved ? (r.ens_plain_word ? "Same-name ENS match (" + r.ens_resolved.name + ")" : "Resolved from " + r.ens_resolved.name) : undefined;
    body += walletTileHtml(r.wallet_snapshot, { members: r.members, registry: regs, matchLabel: ml });
  } else if (r.ens_resolved) {
    body += '<div class="card" style="margin-bottom:14px"><p style="margin:0"><strong>ENS resolved:</strong> ' + esc(r.ens_resolved.name) + " → <code>" + esc(r.ens_resolved.wallet_short) + '</code> · <a href="/passport/footprint?q=' + esc(r.ens_resolved.wallet) + '">View wallet footprint →</a></p></div>';
  }
  if (r.match_mode === "any" && total > 0) body += '<div class="sx-anymsg">No exact matches for all words. Showing results for any of these words.</div>';
  if (r.members.length) body += '<div class="sx-h"><h2>Commons members</h2></div>' + r.members.map(memberCard).join("");
  if (regs.length) body += '<div class="sx-h"><h2>Other agents on the registry</h2></div>' + regs.map((s: any) => agentCard(env, s)).join("");
  if (mcps.length) body += MCP_CSS + '<div class="sx-h"><h2>MCP servers</h2></div><div class="dg-grid">' + mcps.map(mcpCardHtml).join("") + "</div>";
  if (!total && !hasWalletTile) {
    body += '<div class="card sx-none"><h2 style="margin-top:0">No agents found for “' + esc(shortQ(q)) + '”</h2><p>Check the spelling, or try an agent ID (56900 or base:149), a full wallet address, or fewer words.</p>' +
      '<p>Registered an agent yourself? <a href="/create">Create your agent</a> or <a href="/directory?list=registry">browse the registry list</a>.</p></div>';
  }
  if (r.note) body += '<p class="sx-note">' + esc(r.note) + "</p>";
  const st = await sxStats(env);
  body += '<p class="sx-note">' + esc(SX_NOTE) + ". Each check stands alone. Names and descriptions are written by each agent. Index: " + Number(st.named).toLocaleString("en-US") + " named agents on Ethereum and Base so far.</p>";
  return wrap(200, q ? "Search: " + clip(shortQ(q), 60) : "Look up any agent");
}

// Match explanation fields for /api/search (only present when the result matched by profile, services, posts or description).
export function sxMatch(x: any) {
  if (!x || !x.match_in) return {};
  return { match_in: x.match_in, match_label: x.match_label, match_snippet: x.match_snippet || "", ...(x.match_post_id ? { match_post_id: x.match_post_id, match_post_url: "/t/" + Number(x.match_post_id) } : {}) };
}
export function sxOut(env: any, s: any, origin: string) {
  const c = chainByKey(s.chain)!;
  return { kind: "registry", ref: s.ref, chain: c.key, agent_id: s.token_id, name: s.name || null, description: s.description || null, owner: s.owner_short || null, agent_wallet: s.wallet_short || null, status: "not_claimed", status_text: "Public record · Not yet claimed", url: origin + "/passport/" + (c.key === "base" ? "base:" : "") + s.token_id, record_url: origin + "/agent/" + c.key + "/" + s.token_id, claim_url: origin + "/agent/" + c.key + "/" + s.token_id + "/claim", deep_check_url: origin + "/deep-check?agent=" + deepRef(c.key, String(s.token_id)), note: SX_NOTE };
}
