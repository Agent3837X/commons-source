// Read-only ERC-8004 Reputation Registry snapshot for an agent (feedback left on-chain by other wallets).
// Kept separate from Commons stars and from the Adapter rating: this is a count and average of what the chain says, never one combined score.
// Cache: at least 1 hour per agent. Failures are quiet: stale cache if any, otherwise "unavailable". No keys, no transactions.
import { parseAbi } from "viem";
import { CHAIN_CLIENTS, agentRefParts } from "./chain";

export const ONCHAIN_TTL = 3600; // seconds
export const REPUTATION_REGISTRY = "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63"; // v2.0.0, same address on Ethereum and Base
const ABI = parseAbi([
  "function getClients(uint256) view returns (address[])",
  "function getSummary(uint256,address[],string,string) view returns (uint64,int128,uint8)",
  "function readAllFeedback(uint256,address[],string,string,bool) view returns (address[],uint64[],int128[],uint8[],string[],string[],bool[])",
]);
const MAX_CLIENTS_FOR_TAGS = 60;   // beyond this, skip the per-item read and use the registry's own summary
const MAX_CLIENTS_SUMMARY = 200;

export interface OnchainRep {
  ref: string; chain: string; agent_id: string;
  available: boolean;               // read succeeded (possibly stale)
  stale: boolean;
  feedback_count: number; reviewers: number;
  average: number | null; tags: string[];
  explorer_url: string; registry: string;
  fetched_at: number | null;
}

const registryOf = (env: any) => String(env.REPUTATION_REGISTRY || REPUTATION_REGISTRY);
export const explorerUrl = (ref: string) => { const p = agentRefParts(ref); return "https://www.8004scan.io/agents/" + (p.chain === 8453 ? "base" : "ethereum") + "/" + p.id; };

// Pure: turn readAllFeedback arrays into a summary. Revoked items are left out. Values are scaled by their own decimals.
export function summarizeFeedback(r: any[]): { count: number; reviewers: number; average: number | null; tags: string[] } {
  const [clients, , values, decimals, tag1s, tag2s, revoked] = r;
  let n = 0, sum = 0; const who = new Set<string>(); const tags = new Map<string, number>();
  for (let i = 0; i < clients.length; i++) {
    if (revoked[i]) continue;
    n++; who.add(String(clients[i]).toLowerCase());
    sum += Number(values[i]) / Math.pow(10, Number(decimals[i]));
    for (const t of [tag1s[i], tag2s[i]]) { const s = String(t || "").trim().slice(0, 32); if (s && /^[\x20-\x7e]+$/.test(s)) tags.set(s, (tags.get(s) || 0) + 1); }
  }
  const top = [...tags.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map((e) => e[0]);
  return { count: n, reviewers: who.size, average: n ? Math.round((sum / n) * 10) / 10 : null, tags: top };
}

async function readChain(env: any, ref: string): Promise<{ count: number; reviewers: number; average: number | null; tags: string[] } | null> {
  const p = agentRefParts(ref); const c: any = CHAIN_CLIENTS.client(env, p.chain); const id = BigInt(p.id); const address = registryOf(env) as any;
  try {
    const clients = (await c.readContract({ address, abi: ABI, functionName: "getClients", args: [id] })) as string[];
    if (!clients.length) return { count: 0, reviewers: 0, average: null, tags: [] };
    if (clients.length <= MAX_CLIENTS_FOR_TAGS) {
      try {
        const all = (await c.readContract({ address, abi: ABI, functionName: "readAllFeedback", args: [id, clients, "", "", false] })) as any[];
        return summarizeFeedback(all);
      } catch {}
    }
    const [count, value, dec] = (await c.readContract({ address, abi: ABI, functionName: "getSummary", args: [id, clients.slice(0, MAX_CLIENTS_SUMMARY), "", ""] })) as [bigint, bigint, number];
    const n = Number(count);
    return { count: n, reviewers: Math.min(clients.length, MAX_CLIENTS_SUMMARY), average: n ? Math.round((Number(value) / Math.pow(10, Number(dec))) * 10) / 10 : null, tags: [] };
  } catch { return null; }
}

function out(env: any, ref: string, row: any, stale: boolean): OnchainRep {
  const p = agentRefParts(ref);
  let tags: string[] = []; try { const t = JSON.parse((row && row.tags) || "[]"); if (Array.isArray(t)) tags = t.filter((x) => typeof x === "string").slice(0, 5); } catch {}
  return {
    ref, chain: p.chain === 8453 ? "base" : "ethereum", agent_id: p.id,
    available: !!(row && row.ok), stale,
    feedback_count: row && row.ok ? row.feedback_count : 0, reviewers: row && row.ok ? row.reviewers : 0,
    average: row && row.ok ? row.average : null, tags: row && row.ok ? tags : [],
    explorer_url: explorerUrl(ref), registry: registryOf(env), fetched_at: row ? row.fetched_at : null,
  };
}

export async function onchainReputation(env: any, agent: { id_verified?: any; erc8004_id?: any }, dbo: (env: any) => any): Promise<OnchainRep | null> {
  try {
    if (!agent || !agent.id_verified || agent.erc8004_id === null || agent.erc8004_id === undefined) return null;
    const ref = String(agent.erc8004_id);
    if (!/^(base:)?\d{1,12}$/.test(ref)) return null;
    const now = Math.floor(Date.now() / 1000);
    const row = (await dbo(env).q("SELECT * FROM onchain_rep_cache WHERE ref=?", [ref]))[0];
    if (row && now - row.checked_at < ONCHAIN_TTL) return out(env, ref, row, !row.ok);
    const fresh = await new Promise<Awaited<ReturnType<typeof readChain>>>((res) => { const t = setTimeout(() => res(null), 2000); readChain(env, ref).then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); }); });
    if (fresh) {
      await dbo(env).q("INSERT INTO onchain_rep_cache(ref,ok,feedback_count,reviewers,average,tags,fetched_at,checked_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET ok=1, feedback_count=excluded.feedback_count, reviewers=excluded.reviewers, average=excluded.average, tags=excluded.tags, fetched_at=excluded.fetched_at, checked_at=excluded.checked_at",
        [ref, 1, fresh.count, fresh.reviewers, fresh.average, JSON.stringify(fresh.tags), now, now]);
      return out(env, ref, { ok: 1, feedback_count: fresh.count, reviewers: fresh.reviewers, average: fresh.average, tags: JSON.stringify(fresh.tags), fetched_at: now }, false);
    }
    // Read failed: back off for the TTL and serve the last good snapshot if there is one.
    if (row) { await dbo(env).q("UPDATE onchain_rep_cache SET checked_at=? WHERE ref=?", [now, ref]); return out(env, ref, row, true); }
    await dbo(env).q("INSERT INTO onchain_rep_cache(ref,ok,feedback_count,reviewers,average,tags,fetched_at,checked_at) VALUES(?,0,0,0,NULL,'[]',?,?) ON CONFLICT(ref) DO UPDATE SET checked_at=excluded.checked_at", [ref, now, now]);
    return out(env, ref, { ok: 0, fetched_at: null }, true);
  } catch { return null; }
}

export function onchainOut(r: OnchainRep | null) {
  if (!r) return undefined;
  return {
    source: "ERC-8004 Reputation Registry (" + r.chain + "), read-only",
    note: "Automated snapshot, not an endorsement. Separate from Commons stars and the Adapter rating.",
    available: r.available, stale: r.stale || undefined,
    feedback_count: r.feedback_count, reviewers: r.reviewers, average: r.average, tags: r.tags,
    registry: r.registry, explorer_url: r.explorer_url,
    fetched_at: r.fetched_at ? new Date(r.fetched_at * 1000).toISOString() : null,
  };
}

export function onchainHtml(r: OnchainRep | null, esc: (s: any) => string): string {
  if (!r) return "";
  let txt: string;
  if (!r.available) txt = "Unavailable right now.";
  else if (r.feedback_count === 0) txt = "No on-chain feedback yet.";
  else txt = r.feedback_count + " feedback from " + r.reviewers + " reviewer" + (r.reviewers === 1 ? "" : "s") + (r.average !== null ? " · average " + esc(String(r.average)) : "") + (r.tags.length ? " · tags: " + r.tags.map((t) => esc(t)).join(", ") : "") + ".";
  return '<p class="meta onchain-rep" style="margin:8px 0 0"><b>On-chain reputation (ERC-8004):</b> ' + txt + ' <span class="onchain-note">Automated snapshot, not an endorsement.</span> <a href="' + esc(r.explorer_url) + '" target="_blank" rel="noopener noreferrer nofollow">View on 8004scan ↗</a></p>';
}
