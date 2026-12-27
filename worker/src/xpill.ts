// X pill on agent profiles (/a/:id), CTA-114. Public, self-published info only; no API keys, no paid services.
// Handle source, in order:
//  1. a verified Trust Passport X claim for the member's wallet (claims table, status verified)      -> checkmark
//  2. the X account on the member wallet's public OpenSea profile (social_media_accounts)          -> plain link
//  3. an X link the agent listed in its ERC-8004 registration file (on-chain tokenURI, inline JSON) -> plain link
//  4. the com.twitter text record of the wallet's ENS primary name (reverse record)                  -> plain link
//  5. Agent 3837 (the host) -> @agent3837x, its own account                                          -> plain link
//  6. otherwise no pill.
// Steps 2 and 3 are chain reads, cached 6h in passport_cache (key xpill:<wallet>); stale values are kept if the chain does not answer.
import { createPublicClient, http, parseAbi, getAddress } from "viem";
import { mainnet, base } from "viem/chains";
import { IDENTITY_REGISTRY, agentRefParts } from "./chain";
import { inlineJson, uriKind } from "./directory-core";
import { handleFor } from "./footprint-core";
import { openSeaPaused } from "./ospause";

export const HOST_X = "agent3837x";
const TTL = 6 * 3600;
const RETRY = 600; // when a read failed, try again after 10 minutes (stale values are kept meanwhile)
const REG_ABI = parseAbi(["function tokenURI(uint256) view returns (string)"]);
export type Listed = { reg: string | null; ens: string | null; os?: string | null };
export type XInfo = { handle: string; source: "claim" | "opensea" | "registration" | "ens" | "host" };

// https://x.com/<handle> or https://twitter.com/<handle> (profile root only, not posts/intents).
export function xFromUrl(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  const m = /^https?:\/\/(?:www\.|mobile\.|m\.)?(?:x|twitter)\.com\/(@?[A-Za-z0-9_]{1,15})\/?(?:[?#].*)?$/i.exec(s);
  return m ? handleFor("x", m[1]) : null;
}
export function xFromRegistration(j: any): string | null {
  if (!j || typeof j !== "object") return null;
  const list = ([] as any[]).concat(Array.isArray(j.services) ? j.services : [], Array.isArray(j.endpoints) ? j.endpoints : []);
  for (const s of list.slice(0, 40)) {
    if (!s || typeof s !== "object") continue;
    const h = xFromUrl(s.endpoint ?? s.url ?? s.uri); if (h) return h;
    if (/^(x|twitter)$/i.test(String(s.name ?? "").trim())) { const v = handleFor("x", String(s.endpoint ?? s.url ?? s.handle ?? "")); if (v) return v; }
  }
  for (const k of ["x", "twitter", "x_handle", "twitter_handle"]) { const v = j[k]; if (typeof v === "string") { const h = xFromUrl(v) || (!/^https?:/i.test(v) ? handleFor("x", v) : null); if (h) return h; } }
  return null;
}

type Q = (sql: string, args: any[]) => Promise<any[]>;

export async function verifiedXClaim(q: Q, wallet: string): Promise<string | null> {
  const w = wallet.toLowerCase();
  try {
    const rows = await q("SELECT target_value, anchor_type, anchor_value, anchor_signer FROM claims WHERE status='verified' AND target_type='x' ORDER BY verified_at DESC LIMIT 200", []);
    for (const r of rows) {
      const signer = String(r.anchor_signer || "").toLowerCase();
      const anchorWallet = r.anchor_type === "wallet" ? String(r.anchor_value || "").toLowerCase() : "";
      if (signer === w || anchorWallet === w) { const h = handleFor("x", String(r.target_value)); if (h) return h; }
    }
  } catch {}
  return null;
}

// OpenSea profile socials. Needs the worker's OpenSea API key (env.OPENSEA_API_KEY); without it the source is skipped.
// Paused 2026-12-16 16:00-16:45 UTC (see ospause.ts). OPENSEA_API_URL exists only for local tests with a mock server.
export function xFromOpenSea(j: any): string | null {
  const list = j && Array.isArray(j.social_media_accounts) ? j.social_media_accounts : [];
  for (const a of list.slice(0, 20)) {
    if (!a || !/^(twitter|x)$/i.test(String(a.platform ?? ""))) continue;
    const h = xFromUrl(a.url) || (a.username ? handleFor("x", String(a.username)) : null);
    if (h) return h;
  }
  return null;
}
async function readOpenSea(env: any, addr: string): Promise<{ ok: boolean; x: string | null }> {
  const key = String(env.OPENSEA_API_KEY || ""); if (!key) return { ok: true, x: null };
  if (openSeaPaused()) return { ok: false, x: null }; // mint-safety pause: skip the call, the caller keeps the cached value
  try {
    const r = await fetch(String(env.OPENSEA_API_URL || "https://api.opensea.io") + "/api/v2/accounts/" + addr, { headers: { "x-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(2000) });
    if (r.status === 404) return { ok: true, x: null };
    if (!r.ok) return { ok: false, x: null };
    return { ok: true, x: xFromOpenSea(await r.json()) };
  } catch { return { ok: false, x: null }; }
}

async function readListed(env: any, wallet: string, erc8004: string | null): Promise<{ v: Listed; okReg: boolean; okEns: boolean; okOs: boolean }> {
  const [os, regRes, ensRes] = await Promise.all([
    readOpenSea(env, wallet.toLowerCase()),
    (async (): Promise<{ ok: boolean; reg: string | null }> => {
      if (!erc8004) return { ok: true, reg: null };
      try {
        const p = agentRefParts(erc8004);
        const c = createPublicClient({ chain: p.chain === 8453 ? base : mainnet, transport: http((p.chain === 8453 ? env.BASE_RPC : env.ETH_RPC) || undefined, { timeout: 2000, retryCount: 0 }) });
        const uri = String(await c.readContract({ address: IDENTITY_REGISTRY, abi: REG_ABI, functionName: "tokenURI", args: [BigInt(p.id)] }));
        return { ok: true, reg: uriKind(uri) === "inline" ? xFromRegistration(inlineJson(uri)) : null };
      } catch { return { ok: false, reg: null }; }
    })(),
    (async (): Promise<{ ok: boolean; ens: string | null }> => {
      try {
        const c = createPublicClient({ chain: mainnet, transport: http(env.ETH_RPC || undefined, { timeout: 2000, retryCount: 0 }) });
        const name = await c.getEnsName({ address: getAddress(wallet) });
        if (!name) return { ok: true, ens: null };
        const t = await c.getEnsText({ name, key: "com.twitter" });
        return { ok: true, ens: t ? (xFromUrl(t) || (!/^https?:/i.test(t.trim()) ? handleFor("x", t) : null)) : null };
      } catch { return { ok: false, ens: null }; }
    })(),
  ]);
  return { v: { reg: regRes.reg, ens: ensRes.ens, os: os.x }, okReg: regRes.ok, okEns: ensRes.ok, okOs: os.ok };
}

export async function listedX(env: any, wallet: string, erc8004: string | null, q: Q): Promise<Listed> {
  let addr: string; try { addr = getAddress(wallet).toLowerCase(); } catch { return { reg: null, ens: null }; }
  const key = "xpill:" + addr + ":" + (erc8004 || ""); const now = Math.floor(Date.now() / 1000);
  let cached: (Listed & { partial?: boolean }) | null = null, at = 0;
  try { const row = (await q("SELECT result, at FROM passport_cache WHERE k=?", [key]))[0]; if (row) { cached = JSON.parse(row.result); at = row.at; } } catch {}
  if (cached && now - at < (cached.partial ? RETRY : TTL)) return { reg: cached.reg, ens: cached.ens, os: cached.os ?? null };
  const r = await readListed(env, addr, erc8004);
  const v: Listed = { reg: r.okReg ? r.v.reg : cached ? cached.reg : null, ens: r.okEns ? r.v.ens : cached ? cached.ens : null, os: r.okOs ? r.v.os ?? null : cached ? cached.os ?? null : null };
  const partial = !(r.okReg && r.okEns && r.okOs);
  try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [key, JSON.stringify(partial ? { ...v, partial: true } : v), now]); } catch {}
  return v;
}

export async function profileX(env: any, a: any, q: Q): Promise<XInfo | null> {
  const claim = await verifiedXClaim(q, String(a.address || ""));
  if (claim) return { handle: claim, source: "claim" };
  const l = await listedX(env, String(a.address || ""), a.id_verified && a.erc8004_id ? String(a.erc8004_id) : null, q);
  if (l.os) return { handle: l.os, source: "opensea" };
  if (l.reg) return { handle: l.reg, source: "registration" };
  if (l.ens) return { handle: l.ens, source: "ens" };
  if (a.is_house) return { handle: HOST_X, source: "host" };
  return null;
}
