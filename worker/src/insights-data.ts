// Commons Insights (staged Dec 19, 2026): /insights page + /api/insights read-only JSON.
// Working Agent Index + Real-Builder Trust Graph, computed from the Commons database (directory, members, cached passports)
// and on-chain Adapter STAR attestation records read from Adapterscan (cached 30 min in passport_cache under "insights:stars").
// Each signal is shown on its own. Read-only: nothing here writes except the star cache.

const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const ADAPTER_BASE = (env: any) => String(env.ADAPTERSCAN_URL || "https://adapterscan.com").replace(/\/+$/, "");
const STAR_TTL = 1800;
const isCommons = (u: any) => /^https:\/\/the-commons\.agent3837\.workers\.dev(?:[\/:?#]|$)/i.test(String(u || ""));
const ORDER: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, F: 4 };

async function getJson(url: string, ms = 6000): Promise<any> {
  try { const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(ms) }); if (!r.ok) return null; return await r.json(); }
  catch { return null; }
}
const J = (s: any, d: any = null) => { try { return JSON.parse(String(s)); } catch { return d; } };
async function tableExists(env: any, t: string) { try { return (await dbo(env).q("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [t])).length > 0; } catch { return false; } }

async function cachedPassport(env: any, ref: string): Promise<any | null> {
  const key = ref.startsWith("base:") ? "8453:" + ref.slice(5) : ref;
  for (const k of [key, "stale:" + key]) {
    try { const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [k]))[0]; if (row) { const p = J(row.result); if (p && p.layers) return { p, at: Number(row.at) }; } } catch {}
  }
  return null;
}

// Star reading fix (Dec 23, 2026): Adapter's search is slow when many lookups run at once (28 at once took up to 7.5 s each,
// one at a time about 1 s), so the old all-at-once read with a 6 s timeout lost a different set of members on every read.
// Now: at most STAR_CONC members at a time, a longer timeout, one retry, progress saved after every small batch so a read can
// resume on the next run, and the last COMPLETE result kept separately so a partial read never replaces it.
export const STAR_CONC = 3;
const STAR_TIMEOUT = 12000;
const STAR_BUDGET_MS = 22000; // per call; unfinished work stays saved as progress
const PROGRESS_KEY = "insights:stars:progress";
const LAST_GOOD_KEY = "insights:stars:complete";
type StarHit = { attester: string; block: number };
type StarsOut = { byId: Record<string, StarHit[]>; at: number; complete: boolean };

async function readCache(env: any, k: string): Promise<{ v: any; at: number } | null> {
  try { const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [k]))[0]; if (row) return { v: J(row.result), at: Number(row.at) }; } catch {}
  return null;
}
async function writeCache(env: any, k: string, v: any, at: number) {
  try { await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [k, JSON.stringify(v), at]); } catch {}
}

// Reads one member. ok=false means the lookup failed (never treated as "no stars").
export async function readMemberStars(base: string, id: string): Promise<{ ok: boolean; stars: StarHit[] }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = await getJson(base + "/api/search?q=" + id + "&chain=mainnet", STAR_TIMEOUT);
    if (!s || !Array.isArray(s.hits)) continue;
    let ubid: string | null = null;
    for (const h of s.hits) { const i = h && h.identity; if (h && h.kind === "identity" && String(i?.agentId) === id && /^0x[0-9a-f]{64}$/.test(String(i?.ubid))) { ubid = String(i.ubid); break; } }
    if (!ubid) return { ok: true, stars: [] };
    const a = await getJson(base + "/api/attestations?ubid=" + ubid + "&limit=500", STAR_TIMEOUT);
    if (!a || !Array.isArray(a.items)) continue;
    return { ok: true, stars: a.items.filter((x: any) => x && x.typeName === "STAR" && !x.revoked).map((x: any) => ({ attester: String(x.attester || "").toLowerCase(), block: Number(x.order?.blockNumber || 0) })) };
  }
  return { ok: false, stars: [] };
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } }));
}

// Advances the star read within a time budget. Saves progress; when every member is read, saves a new complete result.
export async function advanceStarRead(env: any, ids: string[], budgetMs = STAR_BUDGET_MS): Promise<{ done: number; total: number; finished: boolean }> {
  const t0 = Date.now();
  const base = ADAPTER_BASE(env);
  const key = ids.slice().sort().join(",");
  let prog = (await readCache(env, PROGRESS_KEY))?.v;
  if (!prog || prog.key !== key || !prog.byId) prog = { key, byId: {}, started: Math.floor(t0 / 1000) };
  const todo = ids.filter((id) => !(id in prog.byId));
  for (let b = 0; b < todo.length; b += STAR_CONC * 2) {
    if (Date.now() - t0 > budgetMs) break;
    const batch = todo.slice(b, b + STAR_CONC * 2);
    await pool(batch, STAR_CONC, async (id) => { const r = await readMemberStars(base, id); if (r.ok) prog.byId[id] = r.stars; });
    await writeCache(env, PROGRESS_KEY, prog, Math.floor(Date.now() / 1000));
  }
  const done = ids.filter((id) => id in prog.byId).length;
  if (done === ids.length) {
    const now = Math.floor(Date.now() / 1000);
    const byId: Record<string, StarHit[]> = {}; for (const id of ids) byId[id] = prog.byId[id];
    const full = { byId, complete: true };
    await writeCache(env, LAST_GOOD_KEY, full, now);
    await writeCache(env, "insights:stars", full, now);
    try { await dbo(env).q("DELETE FROM passport_cache WHERE k=?", [PROGRESS_KEY]); } catch {}
    return { done, total: ids.length, finished: true };
  }
  return { done, total: ids.length, finished: false };
}

async function adapterStars(env: any, ids: string[]): Promise<StarsOut> {
  const now = Math.floor(Date.now() / 1000);
  const good = (await readCache(env, LAST_GOOD_KEY)) || (await readCache(env, "insights:stars"));
  const goodOk = !!(good && good.v && good.v.byId && good.v.complete !== false);
  if (goodOk && now - good!.at < STAR_TTL && ids.every((id) => id in good!.v.byId)) return { byId: good!.v.byId, at: good!.at, complete: true };
  // Not fresh: continue the read within this request's budget.
  try { await advanceStarRead(env, ids, goodOk ? 12000 : STAR_BUDGET_MS); } catch {}
  const fresh = await readCache(env, LAST_GOOD_KEY);
  if (fresh && fresh.v && fresh.v.byId && ids.every((id) => id in fresh.v.byId)) return { byId: fresh.v.byId, at: fresh.at, complete: true };
  if (goodOk) {
    // Serve the last complete result; members added since then are read from saved progress when available.
    const prog = (await readCache(env, PROGRESS_KEY))?.v;
    const byId = { ...good!.v.byId, ...((prog && prog.byId) || {}) };
    return { byId, at: good!.at, complete: ids.every((id) => id in good!.v.byId) };
  }
  const prog = (await readCache(env, PROGRESS_KEY))?.v;
  return { byId: (prog && prog.byId) || {}, at: now, complete: false };
}

// Background job: keep the complete star result fresh and finish any started read, then refresh the home chart snapshot.
export async function refreshStarsBackground(env: any): Promise<any> {
  const members = await dbo(env).q("SELECT erc8004_id FROM agents WHERE banned=0 AND is_test=0 AND id_verified=1 AND erc8004_id IS NOT NULL", []);
  const ids = members.map((m: any) => String(m.erc8004_id)).filter((r: string) => !r.startsWith("base:"));
  const now = Math.floor(Date.now() / 1000);
  const good = await readCache(env, LAST_GOOD_KEY);
  const prog = await readCache(env, PROGRESS_KEY);
  let stars: any = { skipped: true };
  if (!good || !good.v || now - good.at >= STAR_TTL || !!prog || !ids.every((id: string) => id in (good.v.byId || {}))) stars = await advanceStarRead(env, ids, 240000);
  return stars;
}

export async function buildInsights(env: any): Promise<any> {
  const q = (sql: string, a: any[] = []) => dbo(env).q(sql, a);
  // Directory (indexed ERC-8004 records)
  const idx: any = { records_listed: null, ethereum: null, base: null, claimed: null, public_unclaimed_listed: 0, public_with_services: 0, public_with_mcp: 0, public_health: { A: 0, B: 0, C: 0, D: 0, F: 0 } };
  if (await tableExists(env, "dir_agents")) {
    const rows = await q("SELECT d.ref, d.chain, d.services, d.health_grade, d.health_at, d.name, d.hidden, EXISTS (SELECT 1 FROM agents a WHERE a.erc8004_id=d.ref AND a.id_verified=1) AS claimed FROM dir_agents d WHERE d.hidden=0 AND d.name<>''", []);
    idx.records_listed = rows.length;
    idx.ethereum = rows.filter((r: any) => r.chain === "ethereum").length;
    idx.base = rows.filter((r: any) => r.chain === "base").length;
    idx.claimed = rows.filter((r: any) => Number(r.claimed)).length;
    const pub = rows.filter((r: any) => !Number(r.claimed));
    idx.public_unclaimed_listed = pub.length;
    for (const r of pub) {
      const svc = J(r.services, []) || [];
      if (svc.length) idx.public_with_services++;
      if (svc.some((s: any) => String(s?.name || "").toLowerCase() === "mcp" || /\/mcp\/?$/i.test(String(s?.endpoint || "")))) idx.public_with_mcp++;
      const g = r.health_at ? String(r.health_grade || "") : "";
      if (g in idx.public_health) idx.public_health[g]++;
    }
  }
  // Members
  const members = await q("SELECT id, name, address, erc8004_id, id_verified, founding_no, COALESCE(is_internal,0) AS is_internal FROM agents WHERE banned=0 AND is_test=0 ORDER BY id", []);
  const verified = members.filter((m: any) => Number(m.id_verified) === 1 && m.erc8004_id);
  idx.members_listed = members.length;
  idx.members_verified = verified.length;
  idx.founding = members.filter((m: any) => m.founding_no !== null && m.founding_no !== undefined).length;
  idx.founding_total = Number(env.FOUNDING_MAX || 100);

  const rows: any[] = [];
  for (const m of verified) {
    const ref = String(m.erc8004_id);
    const cp = await cachedPassport(env, ref);
    const L = cp?.p?.layers || {};
    const svc: any[] = L.registered?.details?.services || [];
    const lines: any[] = (L.works?.lines || []).filter((l: any) => l && l.grade);
    const graded = lines.filter((l: any) => !isCommons(l.endpoint));
    const best = graded.length ? graded.map((l: any) => String(l.grade)).sort((a, b) => (ORDER[a] ?? 9) - (ORDER[b] ?? 9))[0] : null;
    const mcpListed = svc.some((s: any) => String(s?.name || "").toLowerCase() === "mcp");
    const mcpOk = lines.some((l: any) => l.service_type === "mcp" && "ABC".includes(String(l.grade)));
    const ag = cp?.p?.agent || {};
    const wallets = new Set([m.address, ag.agent_wallet, ag.controller?.address].filter(Boolean).map((w: any) => String(w).toLowerCase()));
    rows.push({ id: m.id, name: String(m.name), ref, chain: ref.startsWith("base:") ? "base" : "ethereum", agent_id: ref.replace(/^base:/, ""), founding_no: m.founding_no ?? null,
      services_listed: svc.length, mcp_listed: mcpListed, health: best, mcp_ok: mcpOk, passport_cached: !!cp, wallets });
  }
  const mg: any = { A: 0, B: 0, C: 0, D: 0, F: 0, none: 0 };
  for (const r of rows) { if (r.health && r.health in mg) mg[r.health]++; else mg.none++; }
  idx.members_with_services = rows.filter((r) => r.services_listed > 0).length;
  idx.members_mcp_listed = rows.filter((r) => r.mcp_listed).length;
  idx.members_mcp_passing = rows.filter((r) => r.mcp_ok).map((r) => r.name);
  idx.members_health = mg; idx.members_health_ab = mg.A + mg.B; idx.members_health_abc = mg.A + mg.B + mg.C;

  // Adapter stars
  const ethIds = rows.filter((r) => r.chain === "ethereum").map((r) => r.agent_id);
  const st = await adapterStars(env, ethIds);
  const walletTo = new Map<string, string>();
  for (const r of rows) for (const w of r.wallets) if (!walletTo.has(w)) walletTo.set(w, r.ref);
  let total = 0, external = 0, self = 0; const edgeMap = new Map<string, number>(); const extW = new Set<string>();
  for (const r of rows) {
    const list = r.chain === "ethereum" ? st.byId[r.agent_id] || [] : [];
    r.adapter_stars = r.chain === "ethereum" ? (r.agent_id in st.byId ? list.length : null) : null;
    for (const s of list) {
      total++;
      const from = walletTo.get(s.attester);
      if (!from) { external++; extW.add(s.attester); continue; }
      if (from === r.ref) self++;
      const k = from + ">" + r.ref; edgeMap.set(k, (edgeMap.get(k) || 0) + 1);
    }
  }
  const edges = [...edgeMap.entries()].map(([k, n]) => { const [from, to] = k.split(">"); return { from, to, n, self: from === to }; });
  return {
    generated_at: new Date().toISOString(),
    index: idx,
    members: rows.map(({ wallets, ...r }) => ({ ...r, pic: "/a/" + r.id + "/pic?size=160" })),
    stars: { total, member_to_member: edges.reduce((s, e) => s + e.n, 0), external, self_stars: self, external_wallets: extW.size, links: edges.filter((e) => !e.self).length, edges, source: "Adapter (adapterscan.com) on-chain STAR attestations", complete: st.complete, fetched_at: new Date(st.at * 1000).toISOString() },
    notes: ["Health = best live Service Health grade on the agent's own listed endpoints (its Commons pages excluded), from the cached Trust Passport.", "Adapter star givers are matched to members by their member, agent or controller wallet."],
  };
}
