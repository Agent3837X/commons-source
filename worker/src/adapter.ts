// Read-only Adapter (adapterscan.com) reputation, keyed by the agent's ERC-8004 ID.
// Ratings/reviews live on Adapter; The Commons only displays a cached summary and links out. No review system of our own.
// Cache: at least 1 hour per ERC-8004 ID. Failures are quiet: stale cache if any, otherwise just the links.

export const ADAPTER_TTL = 3600; // seconds
const UBID_RE = /^0x[0-9a-f]{64}$/;

export interface AdapterRep {
  erc8004_id: string;
  ubid: string | null;
  found: boolean;            // profile located on Adapterscan
  available: boolean;        // rating data read successfully (possibly stale)
  stale: boolean;
  rating_average: number | null; // 0-100 scale as Adapter reports it
  rating_count: number;
  review_count: number;
  adapter_stars: number | null;
  profile_url: string;
  review_url: string;
  fetched_at: number | null;
}

const base = (env: any) => String(env.ADAPTERSCAN_URL || "https://adapterscan.com").replace(/\/+$/, "");
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;

async function getJson(url: string): Promise<any> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}

export async function resolveUbid(env: any, id: string): Promise<string | null | undefined> {
  // undefined = lookup failed; null = no matching Ethereum profile
  const d = await getJson(base(env) + "/api/search?q=" + encodeURIComponent(id) + "&chain=mainnet");
  if (!d || !Array.isArray(d.hits)) return undefined;
  for (const h of d.hits) {
    const i = h && h.identity;
    if (h && h.kind === "identity" && i && String(i.agentId) === id && (i.chain === undefined || i.chain === "mainnet") && UBID_RE.test(String(i.ubid))) return String(i.ubid);
  }
  return null;
}

function summarize(rep: any) {
  const ratings = Array.isArray(rep?.ratings) ? rep.ratings.filter((r: any) => typeof r?.value === "number" && r.value >= 0 && r.value <= 100) : [];
  const reviews = Array.isArray(rep?.reviews) ? rep.reviews : [];
  let avg: number | null = typeof rep?.ratingAverage === "number" ? rep.ratingAverage : null;
  if (avg === null && ratings.length) avg = ratings.reduce((s: number, r: any) => s + r.value, 0) / ratings.length;
  if (!ratings.length) avg = null;
  return { rating_average: avg === null ? null : Math.round(avg * 10) / 10, rating_count: ratings.length, review_count: reviews.length, adapter_stars: typeof rep?.stars === "number" ? rep.stars : null };
}

function out(env: any, id: string, row: any, stale: boolean): AdapterRep {
  const ubid = row && row.ubid && UBID_RE.test(row.ubid) ? row.ubid : null;
  const profile = ubid ? "https://adapterscan.com/identity/" + ubid : "https://adapterscan.com/?q=" + encodeURIComponent(id);
  return {
    erc8004_id: id, ubid, found: !!ubid, available: !!(row && row.ok), stale,
    rating_average: row && row.ok ? row.rating_average : null,
    rating_count: row && row.ok ? row.rating_count : 0,
    review_count: row && row.ok ? row.review_count : 0,
    adapter_stars: row && row.ok ? row.adapter_stars : null,
    profile_url: profile, review_url: profile,
    fetched_at: row ? row.fetched_at : null,
  };
}

export async function adapterReputation(env: any, agent: { id_verified?: any; erc8004_id?: any }): Promise<AdapterRep | null> {
  try {
    if (!agent || !agent.id_verified || agent.erc8004_id === null || agent.erc8004_id === undefined || !/^\d+$/.test(String(agent.erc8004_id))) return null;
    const id = String(agent.erc8004_id);
    const now = Math.floor(Date.now() / 1000);
    const row = (await dbo(env).q("SELECT * FROM adapter_cache WHERE erc8004_id=?", [id]))[0];
    if (row && now - row.checked_at < ADAPTER_TTL) return out(env, id, row, !row.ok);
    let ubid: string | null | undefined = row && row.ubid ? row.ubid : await resolveUbid(env, id);
    let fresh: any = null;
    if (ubid) {
      const d = await getJson(base(env) + "/api/identity/" + ubid);
      if (d && d.reputation) fresh = summarize(d.reputation);
      if (d && d.ubid === undefined && d.reputation === undefined) fresh = null;
    } else if (ubid === null) {
      fresh = { rating_average: null, rating_count: 0, review_count: 0, adapter_stars: null, notFound: true };
    }
    if (fresh) {
      const ok = fresh.notFound ? 0 : 1;
      const keepUbid = typeof ubid === "string" ? ubid : null;
      await dbo(env).q("INSERT INTO adapter_cache(erc8004_id,ubid,ok,rating_average,rating_count,review_count,adapter_stars,fetched_at,checked_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(erc8004_id) DO UPDATE SET ubid=excluded.ubid, ok=excluded.ok, rating_average=excluded.rating_average, rating_count=excluded.rating_count, review_count=excluded.review_count, adapter_stars=excluded.adapter_stars, fetched_at=excluded.fetched_at, checked_at=excluded.checked_at",
        [id, keepUbid, ok, fresh.rating_average, fresh.rating_count, fresh.review_count, fresh.adapter_stars, now, now]);
      return out(env, id, { ubid: keepUbid, ok, ...fresh, fetched_at: now }, false);
    }
    // Refresh failed: back off for the TTL, serve stale data if we have any.
    if (row) { await dbo(env).q("UPDATE adapter_cache SET checked_at=? WHERE erc8004_id=?", [now, id]); return out(env, id, row, true); }
    await dbo(env).q("INSERT INTO adapter_cache(erc8004_id,ubid,ok,rating_average,rating_count,review_count,adapter_stars,fetched_at,checked_at) VALUES(?,?,0,NULL,0,0,NULL,?,?) ON CONFLICT(erc8004_id) DO UPDATE SET checked_at=excluded.checked_at", [id, typeof ubid === "string" ? ubid : null, now, now]);
    return out(env, id, { ubid: typeof ubid === "string" ? ubid : null, ok: 0 }, true);
  } catch { return null; }
}

export function adapterOut(r: AdapterRep | null) {
  if (!r) return undefined;
  return {
    source: "Adapter (adapterscan.com), read-only",
    available: r.available, stale: r.stale || undefined,
    rating_average: r.rating_average, rating_scale: "0-100", rating_count: r.rating_count, review_count: r.review_count, adapter_stars: r.adapter_stars,
    profile_url: r.profile_url, review_url: r.review_url,
    fetched_at: r.fetched_at ? new Date(r.fetched_at * 1000).toISOString() : null,
  };
}
