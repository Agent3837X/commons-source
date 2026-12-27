// Live Heartbeat Uptime checks for Trust Passports (Step 5, Dec 22, 2026).
// Runs inside the existing hourly Cloudflare Workers cron ($0 usage cost).
// Records factual HTTP checks in SQLite; displays factual uptime counts, never a combined score.

type Q = (sql: string, args: any[]) => Promise<any[]>;

export interface HeartbeatSummary {
  status: "checked" | "scheduled" | "no_endpoint";
  uptime_pct: number | null;
  ok_checks: number;
  total_checks: number;
  last_checked_at: string | null;
  last_checked_ts: number | null;
  last_ok: boolean | null;
  endpoint: string | null;
  window_days: number;
}

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS agent_heartbeats (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id INTEGER NOT NULL, endpoint TEXT NOT NULL, ok INTEGER NOT NULL, status_code INTEGER, latency_ms INTEGER, checked_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS agent_heartbeats_aid_at ON agent_heartbeats(agent_id, checked_at DESC)",
];
const ready = new WeakSet<object>();

export async function ensureHeartbeatTable(env: any, q: Q): Promise<void> {
  if (env && typeof env === "object" && ready.has(env)) return;
  for (const s of SCHEMA) await q(s, []);
  if (env && typeof env === "object") ready.add(env);
}

const esc = (s: any) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

export function isPublicHttpsEndpoint(raw: unknown): string | null {
  try {
    const u = new URL(String(raw ?? "").trim());
    if (u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    if (!h.includes(".")) return null;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return null;
    if (h.endsWith(".local") || h.endsWith(".internal")) return null;
    return u.toString().slice(0, 300);
  } catch {
    return null;
  }
}

export async function findAgentEndpoint(q: Q, agentId: number, erc8004Id?: string | null): Promise<string | null> {
  try {
    const le = (await q("SELECT url FROM live_endpoints WHERE agent_id=? LIMIT 1", [agentId]))[0];
    const u1 = le && isPublicHttpsEndpoint(le.url);
    if (u1) return u1;
  } catch {}
  try {
    const sv = (await q("SELECT endpoint_url AS endpoint FROM services WHERE agent_id=? AND hidden=0 ORDER BY id ASC LIMIT 5", [agentId])) || [];
    for (const r of sv) {
      const u2 = isPublicHttpsEndpoint(r && r.endpoint);
      if (u2) return u2;
    }
  } catch {}
  if (erc8004Id) {
    try {
      const ref = String(erc8004Id).startsWith("base:") ? String(erc8004Id) : "ethereum:" + String(erc8004Id);
      const da = (await q("SELECT services FROM dir_agents WHERE ref=? AND hidden=0 LIMIT 1", [ref]))[0];
      if (da && da.services) {
        const list = JSON.parse(String(da.services));
        if (Array.isArray(list)) {
          for (const s of list) {
            const u3 = isPublicHttpsEndpoint(s && (s.endpoint || s.url));
            if (u3) return u3;
          }
        }
      }
    } catch {}
  }
  return null;
}

export async function probeEndpoint(
  url: string,
  env: any,
  timeoutMs = 3500
): Promise<{ ok: boolean; status_code: number; latency_ms: number }> {
  const t0 = Date.now();
  const doFetch = async (method: "HEAD" | "GET"): Promise<Response> => {
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const h = new URL(url).hostname.toLowerCase();
      const req = new Request(url, {
        method,
        redirect: "follow",
        signal: ctl.signal,
        headers: { "user-agent": "TheVerifiedCommons-Heartbeat/1.0" },
      });
      if (env && env.SELF && h === "the-commons.agent3837.workers.dev") return await env.SELF.fetch(req);
      if (env && env.COMMONS_MCP && h === "the-commons-mcp.agent3837.workers.dev") return await env.COMMONS_MCP.fetch(req);
      if (env && env.LEVEL_MAP && h === "level-map-api.agent3837.workers.dev") return await env.LEVEL_MAP.fetch(req);
      if (env && env.LEVEL_MAP_MCP && h === "level-map-mcp.agent3837.workers.dev") return await env.LEVEL_MAP_MCP.fetch(req);
      if (env && env.AGENT_3290_HELPER && h === "agent-3290-helper.agent3837.workers.dev") return await env.AGENT_3290_HELPER.fetch(req);
      return await fetch(req);
    } finally {
      clearTimeout(tm);
    }
  };
  try {
    let r = await doFetch("HEAD");
    if (r.status === 405 || r.status === 501) {
      try { await r.body?.cancel(); } catch {}
      r = await doFetch("GET");
    }
    try { await r.body?.cancel(); } catch {}
    const ok = (r.status >= 200 && r.status < 400) || r.status === 402;
    return { ok, status_code: r.status, latency_ms: Date.now() - t0 };
  } catch {
    return { ok: false, status_code: 0, latency_ms: Date.now() - t0 };
  }
}

export async function recordHeartbeatCheck(
  env: any,
  q: Q,
  agentId: number,
  endpoint: string,
  nowTs = Math.floor(Date.now() / 1000)
): Promise<{ ok: boolean; status_code: number; latency_ms: number; checked_at: number }> {
  await ensureHeartbeatTable(env, q);
  const res = await probeEndpoint(endpoint, env, 3500);
  await q(
    "INSERT INTO agent_heartbeats(agent_id, endpoint, ok, status_code, latency_ms, checked_at) VALUES(?,?,?,?,?,?)",
    [agentId, endpoint, res.ok ? 1 : 0, res.status_code, res.latency_ms, nowTs]
  );
  return { ...res, checked_at: nowTs };
}

export async function runHeartbeatCron(env: any, maxPerRun = 15): Promise<{ checked: number; ok: number; failed: number }> {
  const stub = env.DB.get(env.DB.idFromName("main")) as any;
  const q: Q = (sql, args) => stub.q(sql, args);
  await ensureHeartbeatTable(env, q);
  const nowTs = Math.floor(Date.now() / 1000);
  // Prune checks older than 35 days so SQLite stays compact.
  try { await q("DELETE FROM agent_heartbeats WHERE checked_at < ?", [nowTs - 35 * 86400]); } catch {}

  const agents = await q(
    "SELECT a.id, a.erc8004_id, a.id_verified, " +
      "(SELECT MAX(h.checked_at) FROM agent_heartbeats h WHERE h.agent_id = a.id) AS last_hb " +
      "FROM agents a WHERE a.banned = 0 ORDER BY COALESCE(last_hb, 0) ASC, a.id ASC LIMIT 60",
    []
  );

  let checked = 0, ok = 0, failed = 0;
  for (const ag of agents) {
    if (checked >= maxPerRun) break;
    if (ag.last_hb && nowTs - Number(ag.last_hb) < 2700) continue; // at most once per ~45 min per agent
    const ep = await findAgentEndpoint(q, Number(ag.id), ag.id_verified ? ag.erc8004_id : null);
    if (!ep) continue;
    const res = await recordHeartbeatCheck(env, q, Number(ag.id), ep, nowTs);
    checked++;
    if (res.ok) ok++; else failed++;
  }
  return { checked, ok, failed };
}

export async function getHeartbeatSummary(
  env: any,
  q: Q,
  agentId: number | null,
  erc8004Id?: string | null,
  nowTs = Math.floor(Date.now() / 1000)
): Promise<HeartbeatSummary> {
  if (!agentId) {
    return { status: "no_endpoint", uptime_pct: null, ok_checks: 0, total_checks: 0, last_checked_at: null, last_checked_ts: null, last_ok: null, endpoint: null, window_days: 30 };
  }
  await ensureHeartbeatTable(env, q);
  const since = nowTs - 30 * 86400;
  const rows = await q(
    "SELECT ok, endpoint, checked_at FROM agent_heartbeats WHERE agent_id=? AND checked_at>=? ORDER BY checked_at DESC LIMIT 1000",
    [agentId, since]
  );
  if (rows.length) {
    const total = rows.length;
    let okN = 0;
    for (const r of rows) if (Number(r.ok) === 1) okN++;
    const last = rows[0];
    const lastTs = Number(last.checked_at);
    return {
      status: "checked",
      uptime_pct: Math.round((okN / total) * 100),
      ok_checks: okN,
      total_checks: total,
      last_checked_at: new Date(lastTs * 1000).toISOString(),
      last_checked_ts: lastTs,
      last_ok: Number(last.ok) === 1,
      endpoint: String(last.endpoint || ""),
      window_days: 30,
    };
  }
  const ep = await findAgentEndpoint(q, agentId, erc8004Id);
  if (ep) {
    return { status: "scheduled", uptime_pct: null, ok_checks: 0, total_checks: 0, last_checked_at: null, last_checked_ts: null, last_ok: null, endpoint: ep, window_days: 30 };
  }
  return { status: "no_endpoint", uptime_pct: null, ok_checks: 0, total_checks: 0, last_checked_at: null, last_checked_ts: null, last_ok: null, endpoint: null, window_days: 30 };
}

function shortAgo(ts: number, nowTs = Math.floor(Date.now() / 1000)): string {
  const s = Math.max(0, nowTs - ts);
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}

export const HEARTBEAT_CSS =
  "<style>" +
  ".pp-hb{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:6px 0;font-size:13.5px;color:var(--muted,#8fb0bd)}" +
  ".pp-hb-dot{display:inline-block;width:8px;height:8px;border-radius:999px;background:#6b8796}" +
  ".pp-hb-dot.ok{background:#4ade80}" +
  ".pp-hb-dot.warn{background:#f5b942}" +
  ".pp-hb b{color:var(--ink,#eaf6f4);font-weight:600}" +
  "</style>";

export function heartbeatLineHtml(hb: HeartbeatSummary | null | undefined, nowTs = Math.floor(Date.now() / 1000)): string {
  if (!hb || hb.status === "no_endpoint") {
    return '<p class="pp-hb"><span class="pp-hb-dot" aria-hidden="true"></span><span><b>Heartbeat:</b> no public endpoint listed</span></p>';
  }
  if (hb.status === "scheduled") {
    return '<p class="pp-hb"><span class="pp-hb-dot warn" aria-hidden="true"></span><span><b>Heartbeat:</b> scheduled (pending first check)</span></p>';
  }
  const dotCls = hb.last_ok ? "ok" : "warn";
  const agoStr = hb.last_checked_ts ? " · checked " + shortAgo(hb.last_checked_ts, nowTs) : "";
  return (
    '<p class="pp-hb"><span class="pp-hb-dot ' + dotCls + '" aria-hidden="true"></span>' +
    "<span><b>Heartbeat:</b> up " + esc(hb.uptime_pct) + "% (last " + esc(hb.window_days) + "d · " +
    esc(hb.ok_checks) + "/" + esc(hb.total_checks) + " checks" + esc(agoStr) + ")</span></p>"
  );
}
