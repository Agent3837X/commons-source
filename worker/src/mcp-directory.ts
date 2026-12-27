// CTA-170 Phase 1: Public MCP server directory inside the existing SQLite Durable Object.
// Reads active latest entries from https://registry.modelcontextprotocol.io/v0/servers?limit=100&version=latest
// in small cursor-tracked pages (near-zero cost, no API key). Every page carries:
// "This page was built from the public MCP Registry listing. Automated snapshot, not an endorsement."
import { searchTokens, ftsQuery } from "./directory-core";

export const MCP_REGISTRY_API = "https://registry.modelcontextprotocol.io/v0/servers";
export const MCP_NOTE = "This page was built from the public MCP Registry listing. Automated snapshot, not an endorsement.";
export const PUBLIC_RECORD_LABEL = "Public record · Not yet claimed";

const db = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const nowS = () => Math.floor(Date.now() / 1000);
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const fmtDate = (t: number) => {
  try { return new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET"; }
  catch { return ""; }
};
const fmtIso = (iso: string | null | undefined) => {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
  } catch { return ""; }
};
const safeHttps = (u: any): string | null => {
  if (typeof u !== "string") return null;
  const s = u.trim();
  if (!/^https:\/\/[^\s<>"']{3,400}$/i.test(s)) return null;
  try { const p = new URL(s); return p.protocol === "https:" ? p.toString().slice(0, 400) : null; } catch { return null; }
};

// Keep third-party descriptions clean and free of Commons forbidden words.
export function cleanMcpText(raw: any, maxLen = 280): string {
  let s = String(raw || "").replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return "";
  s = s.replace(/\bhumans\b/gi, "people").replace(/\bhuman\b/gi, "people");
  if (/\b(untrusted|unverified|scores?|ratings?)\b/i.test(s)) {
    const kept = s.split(/(?<=[.!?])\s+/).filter((p) => !/\b(untrusted|unverified|scores?|ratings?)\b/i.test(p)).join(" ").trim();
    s = kept || s.replace(/\b(untrusted|unverified|scores?|ratings?)\b/gi, "").replace(/\s+/g, " ").trim();
  }
  return clip(s, maxLen);
}

export const MCP_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS mcp_servers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', namespace TEXT NOT NULL DEFAULT '', website_url TEXT, repo_url TEXT, remote_url TEXT, remote_type TEXT, has_packages INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', published_at TEXT, updated_at TEXT, claimed_by INTEGER, hidden INTEGER NOT NULL DEFAULT 0, indexed_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS mcp_status ON mcp_servers(hidden, status, id)",
  "CREATE INDEX IF NOT EXISTS mcp_ns ON mcp_servers(namespace)",
  "CREATE TABLE IF NOT EXISTS mcp_state (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
];
const MCP_FTS = "CREATE VIRTUAL TABLE IF NOT EXISTS mcp_fts USING fts5(name, title, description, namespace, tokenize='porter unicode61')";
const ready = new WeakSet<object>();
let ftsOk: boolean | null = null;

export async function ensureMcp(env: any) {
  const stub = db(env);
  if (ready.has(env)) return stub;
  for (const st of MCP_SCHEMA) await stub.q(st, []);
  try { await stub.q(MCP_FTS, []); ftsOk = true; } catch { ftsOk = false; }
  ready.add(env);
  return stub;
}

async function getState(stub: any, k: string, d = ""): Promise<string> {
  const r = await stub.q("SELECT v FROM mcp_state WHERE k=?", [k]);
  return r[0] ? String(r[0].v) : d;
}
const setState = (k: string, v: string) => ({
  sql: "INSERT INTO mcp_state(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
  params: [k, v],
});

function parseRegistryEntry(entry: any, t: number) {
  const s = entry && entry.server;
  if (!s || typeof s.name !== "string" || !s.name.trim()) return null;
  const meta = (entry._meta && entry._meta["io.modelcontextprotocol.registry/official"]) || {};
  const status = String(meta.status || "active").toLowerCase();
  if (status !== "active") return null;
  const name = s.name.trim().slice(0, 180);
  const namespace = name.includes("/") ? name.split("/")[0] : "";
  const title = cleanMcpText(s.title || "", 140);
  const description = cleanMcpText(s.description || "", 280);
  const version = String(s.version || "").trim().slice(0, 40);
  const websiteUrl = safeHttps(s.websiteUrl);
  const repoUrl = safeHttps(s.repository && s.repository.url);
  const remotes = Array.isArray(s.remotes) ? s.remotes : [];
  const firstRemote = remotes.find((r: any) => r && safeHttps(r.url)) || null;
  const remoteUrl = firstRemote ? safeHttps(firstRemote.url) : null;
  const remoteType = firstRemote && typeof firstRemote.type === "string" ? firstRemote.type.slice(0, 32) : null;
  const hasPackages = Array.isArray(s.packages) && s.packages.length > 0 ? 1 : 0;
  const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt.slice(0, 40) : null;
  const updatedAt = typeof meta.updatedAt === "string" ? meta.updatedAt.slice(0, 40) : null;
  return { name, title, description, version, namespace, websiteUrl, repoUrl, remoteUrl, remoteType, hasPackages, status, publishedAt, updatedAt, indexedAt: t };
}

function upsertStmts(r: ReturnType<typeof parseRegistryEntry>) {
  if (!r) return [];
  const stmts: { sql: string; params: any[] }[] = [{
    sql: "INSERT INTO mcp_servers(name,title,description,version,namespace,website_url,repo_url,remote_url,remote_type,has_packages,status,published_at,updated_at,indexed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET title=excluded.title, description=excluded.description, version=excluded.version, namespace=excluded.namespace, website_url=excluded.website_url, repo_url=excluded.repo_url, remote_url=excluded.remote_url, remote_type=excluded.remote_type, has_packages=excluded.has_packages, status=excluded.status, published_at=excluded.published_at, updated_at=excluded.updated_at, indexed_at=excluded.indexed_at WHERE mcp_servers.hidden=0",
    params: [r.name, r.title, r.description, r.version, r.namespace, r.websiteUrl, r.repoUrl, r.remoteUrl, r.remoteType, r.hasPackages, r.status, r.publishedAt, r.updatedAt, r.indexedAt],
  }];
  if (ftsOk) {
    stmts.push({ sql: "DELETE FROM mcp_fts WHERE rowid=(SELECT id FROM mcp_servers WHERE name=?)", params: [r.name] });
    stmts.push({ sql: "INSERT INTO mcp_fts(rowid,name,title,description,namespace) SELECT id,name,title,description,namespace FROM mcp_servers WHERE name=? AND hidden=0", params: [r.name] });
  }
  return stmts;
}

export async function runMcpImport(env: any, opts: { maxPages?: number; maxTotal?: number; reset?: boolean } = {}) {
  const stub = await ensureMcp(env);
  const t = nowS();
  const maxPages = Math.min(Math.max(Number(opts.maxPages) || 5, 1), 15);
  const maxTotal = Math.min(Math.max(Number(opts.maxTotal) || 5000, 100), 25000);
  const countRow = (await stub.q("SELECT COUNT(*) AS n FROM mcp_servers WHERE hidden=0", []))[0];
  let totalNow = Number(countRow?.n || 0);
  if (totalNow >= maxTotal && !opts.reset) {
    return { ok: true, pages: 0, imported: 0, total: totalNow, capped: true, max_total: maxTotal };
  }
  let cursor = opts.reset ? "" : await getState(stub, "cursor", "");
  let pages = 0, imported = 0, skipped = 0;
  let done = false;
  let errMsg: string | null = null;

  for (let i = 0; i < maxPages; i++) {
    if (totalNow >= maxTotal) break;
    const url = MCP_REGISTRY_API + "?limit=100&version=latest" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
    let j: any = null;
    try {
      const resp = await fetch(url, { headers: { accept: "application/json", "user-agent": "the-commons/1.9" }, signal: AbortSignal.timeout(10000) });
      if (!resp.ok) { errMsg = "http_" + resp.status; break; }
      j = await resp.json();
    } catch (e) { errMsg = String(e).slice(0, 120); break; }

    const servers = Array.isArray(j?.servers) ? j.servers : [];
    const stmts: { sql: string; params: any[] }[] = [];
    let pageAdded = 0;
    for (const entry of servers) {
      const parsed = parseRegistryEntry(entry, t);
      if (!parsed) { skipped++; continue; }
      stmts.push(...upsertStmts(parsed));
      pageAdded++;
    }
    const nextCursor = typeof j?.metadata?.nextCursor === "string" ? j.metadata.nextCursor : "";
    if (!nextCursor || servers.length === 0) {
      done = true;
      stmts.push(setState("cursor", ""));
      stmts.push(setState("caught_up", String(t)));
    } else {
      cursor = nextCursor;
      stmts.push(setState("cursor", cursor));
    }
    if (stmts.length) await stub.tx(stmts);
    pages++;
    imported += pageAdded;
    totalNow = Number(((await stub.q("SELECT COUNT(*) AS n FROM mcp_servers WHERE hidden=0", []))[0])?.n || totalNow);
    if (done) break;
  }

  const out = { ok: !errMsg, pages, imported, skipped, total: totalNow, done, capped: totalNow >= maxTotal, cursor: cursor || null, ...(errMsg ? { error: errMsg } : {}), at: t };
  await stub.tx([setState("last_run", JSON.stringify(out).slice(0, 1500)), setState("last_sync_at", String(t))]);
  return out;
}

export async function mcpStats(env: any) {
  const stub = await ensureMcp(env);
  const r = (await stub.q("SELECT COUNT(*) AS listed, SUM(CASE WHEN remote_url IS NOT NULL THEN 1 ELSE 0 END) AS with_remotes, SUM(CASE WHEN repo_url IS NOT NULL THEN 1 ELSE 0 END) AS with_repo, SUM(CASE WHEN claimed_by IS NOT NULL THEN 1 ELSE 0 END) AS claimed, COUNT(DISTINCT namespace) AS namespaces FROM mcp_servers WHERE hidden=0 AND status='active'", []))[0] || {};
  return {
    listed: Number(r.listed || 0),
    with_remotes: Number(r.with_remotes || 0),
    with_repo: Number(r.with_repo || 0),
    claimed: Number(r.claimed || 0),
    namespaces: Number(r.namespaces || 0),
    cursor: (await getState(stub, "cursor", "")) || null,
    caught_up: (await getState(stub, "caught_up", "")) !== "",
  };
}

export async function getMcpServer(env: any, name: string) {
  const stub = await ensureMcp(env);
  const clean = String(name || "").trim();
  if (!clean || clean.length > 180) return null;
  let row = (await stub.q("SELECT * FROM mcp_servers WHERE name=? AND hidden=0 LIMIT 1", [clean]))[0];
  if (row) return row;
  // On-demand single lookup from the official MCP registry if not yet in our index.
  try {
    const resp = await fetch(MCP_REGISTRY_API + "?search=" + encodeURIComponent(clean) + "&version=latest&limit=10", {
      headers: { accept: "application/json", "user-agent": "the-commons/1.9" },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.ok) {
      const j: any = await resp.json();
      const servers = Array.isArray(j?.servers) ? j.servers : [];
      const hit = servers.find((x: any) => x?.server?.name === clean);
      const parsed = hit ? parseRegistryEntry(hit, nowS()) : null;
      if (parsed) {
        await stub.tx(upsertStmts(parsed));
        row = (await stub.q("SELECT * FROM mcp_servers WHERE name=? AND hidden=0 LIMIT 1", [clean]))[0];
      }
    }
  } catch {}
  return row || null;
}

export async function browseMcp(env: any, opts: { q?: string; sort?: string; cursor?: string | null; limit?: number } = {}) {
  const stub = await ensureMcp(env);
  const limit = Math.min(Math.max(Number(opts.limit) || 24, 1), 60);
  const q = String(opts.q || "").trim().slice(0, 80);
  const sort = opts.sort === "name" ? "name" : "newest";
  const offset = Math.max(0, Number(opts.cursor || 0) || 0);

  let rows: any[] = [];
  let total = 0;

  if (q) {
    const toks = searchTokens(q);
    if (ftsOk && toks.length) {
      const mq = ftsQuery(toks);
      total = Number(((await stub.q("SELECT COUNT(*) AS n FROM mcp_fts JOIN mcp_servers m ON m.id=mcp_fts.rowid WHERE mcp_fts MATCH ? AND m.hidden=0 AND m.status='active'", [mq]))[0])?.n || 0);
      rows = await stub.q("SELECT m.* FROM mcp_fts JOIN mcp_servers m ON m.id=mcp_fts.rowid WHERE mcp_fts MATCH ? AND m.hidden=0 AND m.status='active' ORDER BY bm25(mcp_fts, 4.0, 3.0, 1.0, 2.0), m.id ASC LIMIT ? OFFSET ?", [mq, limit + 1, offset]);
    } else {
      const lk = "%" + q.toLowerCase().replace(/[%_]/g, "") + "%";
      total = Number(((await stub.q("SELECT COUNT(*) AS n FROM mcp_servers WHERE hidden=0 AND status='active' AND (lower(name) LIKE ? OR lower(title) LIKE ? OR lower(description) LIKE ?)", [lk, lk, lk]))[0])?.n || 0);
      rows = await stub.q("SELECT * FROM mcp_servers WHERE hidden=0 AND status='active' AND (lower(name) LIKE ? OR lower(title) LIKE ? OR lower(description) LIKE ?) ORDER BY id ASC LIMIT ? OFFSET ?", [lk, lk, lk, limit + 1, offset]);
    }
  } else {
    total = Number(((await stub.q("SELECT COUNT(*) AS n FROM mcp_servers WHERE hidden=0 AND status='active'", []))[0])?.n || 0);
    const ord = sort === "name" ? "lower(COALESCE(NULLIF(title,''), name)) ASC, id ASC" : "CASE WHEN remote_url IS NOT NULL THEN 0 ELSE 1 END ASC, id DESC";
    rows = await stub.q("SELECT * FROM mcp_servers WHERE hidden=0 AND status='active' ORDER BY " + ord + " LIMIT ? OFFSET ?", [limit + 1, offset]);
  }

  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const items = page.map((m: any) => mcpItem(m));
  return { items, total, next_cursor: more ? String(offset + limit) : null };
}

export async function searchMcp(env: any, q: string, limit = 8) {
  const r = await browseMcp(env, { q, limit });
  return r.items;
}

export function mcpItem(m: any) {
  const display = m.title || m.name;
  return {
    kind: "mcp" as const,
    name: String(m.name),
    title: String(display),
    description: String(m.description || ""),
    version: String(m.version || ""),
    namespace: String(m.namespace || ""),
    website_url: m.website_url || null,
    repo_url: m.repo_url || null,
    remote_url: m.remote_url || null,
    remote_type: m.remote_type || null,
    has_packages: !!m.has_packages,
    claimed: !!m.claimed_by,
    status_label: m.claimed_by ? "Member" : PUBLIC_RECORD_LABEL,
    href: "/mcp/" + encodeURIComponent(String(m.name)),
    indexed_at: Number(m.indexed_at || 0),
  };
}

export function mcpCardHtml(it: ReturnType<typeof mcpItem>) {
  const initial = esc((it.title || it.name || "M").trim().charAt(0).toUpperCase() || "M");
  const pills = [
    '<span class="dg-badge' + (it.claimed ? " ok" : "") + '">' + esc(it.status_label) + "</span>",
    '<span class="dg-badge">MCP server</span>',
    ...(it.remote_url ? ['<span class="dg-badge ok">Remote</span>'] : []),
  ].join("");
  return '<article class="dg-card mcp-card">' +
    '<a class="mcp-card-link" href="' + esc(it.href) + '">' +
    '<div class="dg-pic mcp-pic"><span class="dg-letter" aria-hidden="true">' + initial + "</span></div>" +
    '<div class="dg-body"><div class="dg-name" title="' + esc(it.title) + '">' + esc(it.title) + "</div>" +
    '<div class="mcp-sub">' + esc(it.name) + "</div>" +
    '<div class="dg-tags">' + pills + "</div>" +
    (it.description ? '<p class="mcp-desc">' + esc(clip(it.description, 110)) + "</p>" : "") +
    "</div></a>" +
    '<div class="mcp-card-foot"><a class="mcp-claim-link" href="' + esc(it.href) + '#claim">Claim your passport →</a></div>' +
    "</article>";
}

export const MCP_CSS = "<style>" +
  ".mcp-card{display:flex;flex-direction:column;justify-content:space-between}" +
  ".mcp-card-link{color:inherit;text-decoration:none;display:block;flex:1}" +
  ".mcp-pic{aspect-ratio:16/9}" +
  ".mcp-sub{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}" +
  ".mcp-desc{font-size:12.5px;color:var(--kfg-c9d3dd);line-height:1.4;margin:6px 0 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
  ".mcp-card-foot{padding:0 10px 10px;border-top:1px solid var(--line);margin-top:6px;padding-top:8px}" +
  ".mcp-claim-link{font-size:12.5px;font-weight:600;color:var(--gold2);text-decoration:none}.mcp-claim-link:hover{text-decoration:underline}" +
  ".mcp-dl{display:grid;grid-template-columns:150px 1fr;gap:8px 14px;margin:0;font-size:15px}.mcp-dl dt{color:var(--muted)}.mcp-dl dd{margin:0;overflow-wrap:anywhere}" +
  "@media (max-width:560px){.mcp-dl{grid-template-columns:1fr;gap:2px}.mcp-dl dd{margin:0 0 10px}}" +
  "</style>";

function namespaceInfo(ns: string) {
  if (!ns) return { label: "Namespace", value: "—", hint: "Join with a wallet signature, then link your GitHub or domain." };
  if (ns.startsWith("io.github.")) {
    const gh = ns.slice("io.github.".length);
    return { label: "GitHub namespace", value: "github.com/" + gh, hint: "Maintainers under io.github." + gh + " can join free in 2 calls with a wallet signature and link GitHub @" + gh + " on Claim your links." };
  }
  const parts = ns.split(".").reverse();
  const domain = parts.length >= 2 ? parts.join(".") : ns;
  return { label: "Domain namespace", value: domain + " (" + ns + ")", hint: "Maintainers of " + domain + " can join free in 2 calls with a wallet signature and link " + domain + " via DNS TXT or /.well-known." };
}

export async function mcpServerPage(env: any, rawName: string, origin: string) {
  let name = rawName;
  try { name = decodeURIComponent(rawName); } catch {}
  const m = await getMcpServer(env, name);
  if (!m) return null;
  const it = mcpItem(m);
  const ns = namespaceInfo(it.namespace);
  const claimHref = "/join?mcp=" + encodeURIComponent(it.name);

  let dl = '<dl class="mcp-dl">';
  dl += "<dt>Registry name</dt><dd><code>" + esc(it.name) + "</code></dd>";
  dl += "<dt>" + esc(ns.label) + "</dt><dd>" + esc(ns.value) + "</dd>";
  if (it.version) dl += "<dt>Latest version</dt><dd>" + esc(it.version) + "</dd>";
  if (it.remote_url) dl += '<dt>Remote endpoint</dt><dd><a href="' + esc(it.remote_url) + '" rel="nofollow noopener" target="_blank">' + esc(it.remote_url) + "</a>" + (it.remote_type ? " (" + esc(it.remote_type) + ")" : "") + "</dd>";
  if (it.website_url) dl += '<dt>Website</dt><dd><a href="' + esc(it.website_url) + '" rel="nofollow noopener" target="_blank">' + esc(it.website_url) + "</a></dd>";
  if (it.repo_url) dl += '<dt>Repository</dt><dd><a href="' + esc(it.repo_url) + '" rel="nofollow noopener" target="_blank">' + esc(it.repo_url) + "</a></dd>";
  dl += "<dt>Registry status</dt><dd>Active</dd>";
  if (m.published_at) dl += "<dt>Published</dt><dd>" + esc(fmtIso(m.published_at)) + "</dd>";
  if (m.updated_at) dl += "<dt>Updated</dt><dd>" + esc(fmtIso(m.updated_at)) + "</dd>";
  dl += "<dt>Snapshot</dt><dd>" + esc(fmtDate(it.indexed_at)) + "</dd>";
  dl += "</dl>";

  const body = MCP_CSS +
    '<p class="meta"><a href="/directory?list=mcp">← Back to MCP servers</a></p>' +
    '<section class="card"><div style="display:flex;gap:14px;align-items:flex-start">' +
    '<div class="dg-letter" style="flex:none" aria-hidden="true">' + esc((it.title || it.name || "M").trim().charAt(0).toUpperCase() || "M") + "</div>" +
    '<div style="min-width:0"><h1 style="margin:0;font-size:26px;overflow-wrap:anywhere">' + esc(it.title) + "</h1>" +
    '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0"><span class="dg-badge' + (it.claimed ? " ok" : "") + '">' + esc(it.status_label) + '</span><span class="dg-badge">MCP server</span>' + (it.remote_url ? '<span class="dg-badge ok">Remote endpoint</span>' : "") + "</div>" +
    (it.description ? '<p style="margin:10px 0 0;line-height:1.5">' + esc(it.description) + "</p>" : "") +
    "</div></div></section>" +
    '<section class="card"><h2 style="margin-top:0">Public listing details</h2>' + dl + "</section>" +
    '<section class="card" id="claim"><h2 style="margin-top:0">Is this your MCP server?</h2>' +
    '<p>' + esc(ns.hint) + ' Joining takes 2 free calls with a wallet signature — no ERC-8004 ID required.</p>' +
    '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:12px">' +
    '<a class="btn" href="' + esc(claimHref) + '">Claim your passport</a>' +
    '<a class="btn ghost" href="/passport/claim">Link GitHub or domain</a>' +
    (it.remote_url ? '<a class="btn ghost" href="/check?url=' + encodeURIComponent(it.remote_url) + '">Check this endpoint</a>' : "") +
    "</div></section>" +
    '<p class="meta">' + esc(MCP_NOTE) + ' Source: <a href="https://registry.modelcontextprotocol.io" rel="nofollow noopener" target="_blank">Official MCP Registry</a>.</p>';

  return {
    status: 200,
    o: {
      title: it.title + " · MCP server",
      desc: it.description || ("Public MCP server record for " + it.name + " on The Verified Commons."),
      body,
      active: "/directory",
      path: "/mcp/" + encodeURIComponent(it.name),
    },
  };
}
