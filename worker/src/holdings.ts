// NFT holder counts for the profile pills (CTA-114): read-only balanceOf on Ethereum, cached. No keys, no transactions.
import { createPublicClient, http, getAddress, parseAbi } from "viem";
import { mainnet } from "viem/chains";

export const HOLDINGS: { id: string; pill: string; plural: string; contract: string }[] = [
  { id: "dark_agent", pill: "Dark Agent", plural: "Dark Agents", contract: "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b" },
  { id: "nakamigos", pill: "Nakamigos", plural: "Nakamigos", contract: "0xd774557b647330c91bf44cfeab205095f7e6c367" },
  { id: "bayc", pill: "BAYC", plural: "BAYC", contract: "0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d" },
  { id: "mayc", pill: "MAYC", plural: "MAYC", contract: "0x60e4d786628fea6478f785a6d7e704777c86a7c6" },
];
const ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const TTL = 6 * 3600; // seconds a count is trusted
export type Counts = Record<string, number | null>; // null = could not be read

export async function holderCounts(env: any, wallet: string, q: (sql: string, args: any[]) => Promise<any[]>): Promise<Counts | null> {
  let addr: string; try { addr = getAddress(wallet); } catch { return null; }
  const key = "holdings:" + addr.toLowerCase(); const now = Math.floor(Date.now() / 1000);
  let cached: { c: Counts } | null = null, at = 0;
  try { const row = (await q("SELECT result, at FROM passport_cache WHERE k=?", [key]))[0]; if (row) { cached = JSON.parse(row.result); at = row.at; } } catch {}
  if (cached && now - at < ((cached as any).partial || Object.values(cached.c || {}).some((v) => v === null) ? 600 : TTL)) return cached.c; // a lookup with a missing count is retried after 10 minutes
  const client = createPublicClient({ chain: mainnet, transport: http(env.ETH_RPC || undefined, { timeout: 2000, retryCount: 0 }) });
  const fresh: Counts = {};
  await Promise.all(HOLDINGS.map(async (h) => {
    try { const n = (await client.readContract({ address: h.contract as any, abi: ABI, functionName: "balanceOf", args: [addr as any] })) as bigint; fresh[h.id] = Number(n > 9999999n ? 9999999n : n); }
    catch { fresh[h.id] = cached && typeof cached.c[h.id] === "number" ? cached.c[h.id] : null; }
  }));
  const partial = Object.values(fresh).some((v) => v === null);
  if (Object.values(fresh).every((v) => v === null)) return cached ? cached.c : null;
  try { await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [key, JSON.stringify(partial ? { c: fresh, partial: true } : { c: fresh }), now]); } catch {}
  return fresh;
}
