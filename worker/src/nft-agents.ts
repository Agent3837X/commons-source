// NFT agents (ERC-8217 registered agent tokens) seen in the market feed (CTA-121). Every agent token we see listed is added here
// automatically, so it gets one agent page (/agent/nft/<slug>/<token>) and shows in the directory. for_sale follows the latest refresh
// of its collection. first_seen drives the "New" pill (7 days). Nothing here calls OpenSea.
import type { OsItem } from "./opensea-market";
import { KNOWN_AGENT_IDS } from "./nft-agent-ids";
type Q = (sql: string, args: any[]) => Promise<any[]>;
const DDL = [
  "CREATE TABLE IF NOT EXISTS nft_agents (k TEXT PRIMARY KEY, slug TEXT NOT NULL, collection TEXT NOT NULL, chain TEXT NOT NULL, contract TEXT NOT NULL, token_id TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, image TEXT, agent_id TEXT, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, for_sale INTEGER NOT NULL DEFAULT 0, price_wei TEXT, price_eth TEXT, price REAL, seller TEXT, listed_at INTEGER, opensea_url TEXT)",
  "CREATE INDEX IF NOT EXISTS nft_agents_seen ON nft_agents(first_seen, k)",
  "CREATE INDEX IF NOT EXISTS nft_agents_name ON nft_agents(name_key, k)",
  "CREATE INDEX IF NOT EXISTS nft_agents_sale ON nft_agents(for_sale, price)",
  "CREATE INDEX IF NOT EXISTS nft_agents_slug ON nft_agents(slug, for_sale)",
];
let ready = false;
export async function ensureNft(q: Q) {
  if (ready) return; for (const s of DDL) { try { await q(s, []); } catch {} }
  // Fill missing linked ERC-8004 IDs from the known list (only where empty). Runs once per isolate.
  try { const rows = Object.entries(KNOWN_AGENT_IDS).map(([k, id]) => ({ k, id })); await q("UPDATE nft_agents SET agent_id=(SELECT json_extract(value,'$.id') FROM json_each(?) WHERE json_extract(value,'$.k')=nft_agents.k) WHERE (agent_id IS NULL OR agent_id='') AND k IN (SELECT json_extract(value,'$.k') FROM json_each(?))", [JSON.stringify(rows), JSON.stringify(rows)]); } catch {}
  ready = true;
}
export const nftKey = (slug: string, id: string) => slug + ":" + id;
// After a refresh tick: the refreshed collections' listings are the truth for those collections (one upsert call + one update call).
export async function recordTick(q: Q, refreshed: string[], items: OsItem[], now: number) {
  if (!refreshed.length) return;
  await ensureNft(q);
  try { await q("UPDATE nft_agents SET for_sale=0 WHERE for_sale=1 AND slug IN (SELECT value FROM json_each(?))", [JSON.stringify(refreshed)]); } catch {}
  const rows = items.filter((x) => refreshed.includes(x.slug)).map((x) => ({ k: nftKey(x.slug, x.token_id), slug: x.slug, collection: x.collection, chain: x.chain, contract: x.contract, token_id: x.token_id, name: x.name, name_key: x.name.toLowerCase(),
    image: x.image, agent_id: x.agent_id || null, price_wei: x.price_wei, price_eth: x.price_eth, price: Number(x.price_eth) || 0, seller: x.seller || null, listed_at: x.listed_at || null, opensea_url: x.opensea_url }));
  if (!rows.length) return;
  const cols = ["k", "slug", "collection", "chain", "contract", "token_id", "name", "name_key", "image", "agent_id", "price_wei", "price_eth", "price", "seller", "listed_at", "opensea_url"];
  try {
    await q("INSERT INTO nft_agents (" + cols.join(",") + ",first_seen,last_seen,for_sale) SELECT " + cols.map((c) => "json_extract(value,'$." + c + "')").join(",") + ",?,?,1 FROM json_each(?) WHERE 1 " +
      "ON CONFLICT(k) DO UPDATE SET name=excluded.name, name_key=excluded.name_key, image=COALESCE(excluded.image, nft_agents.image), agent_id=COALESCE(excluded.agent_id, nft_agents.agent_id), last_seen=excluded.last_seen, for_sale=1, price_wei=excluded.price_wei, price_eth=excluded.price_eth, price=excluded.price, seller=excluded.seller, listed_at=excluded.listed_at, opensea_url=excluded.opensea_url",
      [now, now, JSON.stringify(rows)]);
  } catch {}
}
export async function getNft(q: Q, slug: string, id: string): Promise<any | null> {
  await ensureNft(q);
  try { return (await q("SELECT * FROM nft_agents WHERE k=?", [nftKey(slug, id)]))[0] || null; } catch { return null; }
}
export const nftHref = (slug: string, id: string) => "/agent/nft/" + encodeURIComponent(slug) + "/" + encodeURIComponent(id);
