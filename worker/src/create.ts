// One-page "create an agent" flow: drafts of ERC-8004 registration files, served from the database,
// a Base fee estimate, a free NFT lookup (Blockscout), and confirmation of the user's own register() transaction.
// The Commons never holds funds or keys: the user signs and pays from their own wallet.
import { createPublicClient, http, encodeFunctionData, getAddress, isAddress } from "viem";
import { base, mainnet } from "viem/chains";
import { sanitize, isInjectionFlag } from "./sanitize";

export const CREATE_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
export const CREATE_CHAIN_ID = 8453;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const REG_ABI = [
  { type: "function", name: "register", stateMutability: "nonpayable", inputs: [{ name: "agentURI", type: "string" }], outputs: [{ name: "agentId", type: "uint256" }] },
  { type: "function", name: "ownerOf", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ type: "address" }] },
  { type: "function", name: "tokenURI", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ type: "string" }] },
] as const;
const L1_ORACLE = "0x420000000000000000000000000000000000000F";
const L1_ABI = [{ type: "function", name: "getL1FeeUpperBound", stateMutability: "view", inputs: [{ name: "_unsignedTxSize", type: "uint256" }], outputs: [{ type: "uint256" }] }] as const;

export type CreateCtx = { db: (env: any) => any; json: (env: any, s: number, b: any) => Response; err: (env: any, s: number, code: string, detail?: string) => Response;
  limit: (env: any, key: string, win: number, max: number) => Promise<Response | null>; readJson: (req: Request) => Promise<any>; clientIp: (env: any, req: Request) => string };

const baseClient = (env: any) => createPublicClient({ chain: base, transport: http(env.BASE_RPC || undefined, { timeout: 10000 }) });
const ethClient = (env: any) => createPublicClient({ chain: mainnet, transport: http(env.ETH_RPC || undefined, { timeout: 10000 }) });
// Chain choice: Ethereum mainnet (default, original chain) or Base (cheaper, lower fees). Same registry address on both.
export type ChainKey = "base" | "ethereum";
export function chainKey(v: any): ChainKey | null { const s = String(v ?? "").toLowerCase(); if (s === "base" || s === "8453") return "base"; if (!s || s === "ethereum" || s === "eth" || s === "1" || s === "mainnet") return "ethereum"; return null; }
export const CHAINS = {
  base: { id: 8453, name: "Base", client: baseClient, explorer: "https://basescan.org", ref: (id: string) => "base:" + id },
  ethereum: { id: 1, name: "Ethereum", client: ethClient, explorer: "https://etherscan.io", ref: (id: string) => id },
} as const;
const now = () => Math.floor(Date.now() / 1000);
const randId = () => { const b = new Uint8Array(10); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); };

export const CREATE_SCHEMA = "CREATE TABLE IF NOT EXISTS agent_cards (id TEXT PRIMARY KEY, address TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, links TEXT NOT NULL, image TEXT, chain_id INTEGER NOT NULL, agent_id TEXT, tx_hash TEXT, created_at INTEGER NOT NULL, bound_at INTEGER);" +
  "CREATE INDEX IF NOT EXISTS agent_cards_addr ON agent_cards(address);" +
  "CREATE UNIQUE INDEX IF NOT EXISTS agent_cards_agent ON agent_cards(chain_id, agent_id) WHERE agent_id IS NOT NULL;";

// ID-card fix (CTA-125): merged registration files hosted here as-is, for agents whose original file lives elsewhere (see idfix.ts).
export const IDFIX_SCHEMA = "CREATE TABLE IF NOT EXISTS idfix_cards (id TEXT PRIMARY KEY, chain_id INTEGER NOT NULL, agent_id TEXT NOT NULL, owner TEXT NOT NULL, raw TEXT NOT NULL, base_uri TEXT, created_at INTEGER NOT NULL, tx_hash TEXT, bound_at INTEGER);" +
  "CREATE INDEX IF NOT EXISTS idfix_cards_agent ON idfix_cards(chain_id, agent_id);";

function httpsUrl(v: any, max = 300): string | null | false {
  const s = String(v ?? "").trim(); if (!s) return null;
  if (s.length > max) return false;
  try { const u = new URL(s); if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".")) return false; return u.toString(); } catch { return false; }
}
// NFT pictures: https links, or small inline images (many on-chain NFTs are data: SVG/PNG).
export function imageUri(v: any): string | null {
  const s = ipfsToHttps(String(v ?? "").trim());
  if (/^data:image\/(svg\+xml|png|jpeg|gif|webp)(;[a-z0-9=;-]*)?,/i.test(s)) return s.length <= 16000 ? s : null;
  const u = httpsUrl(s, 500); return u || null;
}
// ipfs.io and dweb.link stopped serving plain gateway requests (HTTP 429, Dec 2026), so use Pinata's free public gateway.
const IPFS_GW = "https://ipfs.filebase.io/ipfs/"; // free public gateway; Pinata's public gateway is slow (~5 s) and timed out from the live Worker
function ipfsToHttps(u: string): string {
  if (u.startsWith("ipfs://")) return IPFS_GW + u.slice(7).replace(/^ipfs\//, "");
  const m = u.match(/^https:\/\/(?:ipfs\.io|dweb\.link|cloudflare-ipfs\.com|w3s\.link|nftstorage\.link)\/ipfs\/(.+)$/i);
  return m ? IPFS_GW + m[1] : u;
}

// ---------- registration file ----------
export function cardJson(row: any, origin: string) {
  const links = JSON.parse(row.links || "{}"); const image = row.image ? JSON.parse(row.image) : null;
  const services: any[] = [];
  if (links.website) services.push({ name: "web", endpoint: links.website });
  if (links.mcp) services.push({ name: "MCP", endpoint: links.mcp, version: "2025-06-18" });
  if (links.a2a) services.push({ name: "A2A", endpoint: links.a2a, version: "0.3.0" });
  if (links.x) services.push({ name: "X", endpoint: "https://x.com/" + links.x });
  // Every card made here lists its Commons profile (CTA-125), so a fresh ID is not "Partly verified" for lacking services. /c/<id> lands on the member page, else the passport.
  if (row.id) services.push({ name: "Commons", endpoint: origin + "/c/" + row.id });
  const card: any = { type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", name: row.name, description: row.description };
  if (image && image.image_url) card.image = image.image_url;
  card.services = services;
  card.x402Support = false; card.active = true;
  card.registrations = row.agent_id ? [{ agentId: Number(row.agent_id), agentRegistry: "eip155:" + row.chain_id + ":" + CREATE_REGISTRY }] : [];
  card.supportedTrust = ["reputation"];
  if (image && image.contract) card.avatar_nft = { chain: image.chain, contract: image.contract, token_id: image.token_id };
  card.created_with = origin + "/create";
  return card;
}
export async function cardForPath(env: any, C: CreateCtx, id: string): Promise<any | null> {
  if (!/^[a-f0-9]{20}$/.test(id)) return null;
  return (await C.db(env).q("SELECT * FROM agent_cards WHERE id=?", [id]))[0] || null;
}
// A registration file hosted here: a /create card (built from fields) or a merged file from the ID-card fix (idfix_cards, stored as-is).
export async function hostedCardJson(env: any, C: { db: (env: any) => any }, id: string, origin: string): Promise<any | null> {
  if (!/^[a-f0-9]{20}$/.test(id)) return null;
  const row = await cardForPath(env, C as any, id);
  if (row) return cardJson(row, origin);
  const x = (await C.db(env).q("SELECT raw FROM idfix_cards WHERE id=?", [id]))[0];
  if (!x) return null;
  try { return JSON.parse(x.raw); } catch { return null; }
}
// /c/<card id>: the card's Commons page. Member page when the card's wallet is a member, else the passport once the ID is bound, else the home page.
export async function serveCardLink(env: any, C: CreateCtx, id: string, origin: string): Promise<Response> {
  const row = await cardForPath(env, C, id);
  let to = "/";
  if (row) {
    const m = (await C.db(env).q("SELECT id FROM agents WHERE lower(address)=? AND banned=0", [String(row.address).toLowerCase()]))[0];
    if (m) to = "/a/" + m.id; else if (row.agent_id) to = "/passport/" + encodeURIComponent((Number(row.chain_id) === 1 ? "" : "base:") + row.agent_id);
  }
  return new Response(null, { status: 302, headers: { location: origin + to, "cache-control": "public, max-age=60", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" } });
}
export async function serveCard(env: any, C: CreateCtx, id: string, origin: string, head: boolean): Promise<Response> {
  const card = await hostedCardJson(env, C, id, origin);
  const row = card ? { id } : null;
  if (!row) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "content-type": "application/json", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" } });
  return new Response(head ? null : JSON.stringify(card, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "access-control-allow-origin": "*", "cache-control": "public, max-age=60", "content-security-policy": "default-src 'none'; sandbox" } });
}

// ---------- fee estimate (Base) ----------
const feeCache: Record<string, { at: number; v: any }> = {};
export async function feeEstimate(env: any, sampleUri = "https://the-commons.agent3837.workers.dev/r/00000000000000000000.json", key: ChainKey = "ethereum"): Promise<any> {
  const ch = CHAINS[key];
  if (feeCache[key] && Date.now() - feeCache[key].at < 60000) return feeCache[key].v;
  const c: any = ch.client(env);
  const data = encodeFunctionData({ abi: REG_ABI, functionName: "register", args: [sampleUri] });
  let gas = 186212n;
  try { gas = await c.estimateGas({ account: "0x000000000000000000000000000000000000dEaD", to: CREATE_REGISTRY, data }); } catch {}
  const gasPrice = await c.getGasPrice();
  let l1 = 0n; try { if (key === "base") l1 = await c.readContract({ address: L1_ORACLE, abi: L1_ABI, functionName: "getL1FeeUpperBound", args: [BigInt((data.length - 2) / 2 + 120)] }) as bigint; } catch {}
  const gasWithRoom = gas * 13n / 10n;
  const wei = gasWithRoom * gasPrice * 2n + l1; // generous: 30% more gas and twice today's gas price
  const typical = gas * gasPrice + l1;
  let usd: number | null = null;
  try { const r = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) }); const j: any = await r.json(); usd = Number(j?.data?.amount) || null; } catch {}
  const eth = (w: bigint) => Number(w) / 1e18;
  const v = { chain: ch.name, chain_id: ch.id, registry: CREATE_REGISTRY, gas: Number(gas), gas_price_gwei: Number(gasPrice) / 1e9, l1_fee_eth: eth(l1),
    typical_eth: eth(typical), max_eth: eth(wei), eth_usd: usd, typical_usd: usd ? eth(typical) * usd : null, max_usd: usd ? eth(wei) * usd : null,
    note: "Network fee paid to " + ch.name + " from your own wallet. The Commons charges nothing for this." };
  feeCache[key] = { at: Date.now(), v };
  return v;
}

// ---------- NFTs a wallet owns (free sources, no key) ----------
// Picker v2 (Dec 15, 2026): every free source is read with pagination and the results are merged and de-duplicated,
// instead of stopping at the first source that answers. Known collections (Nakamigos, Dark Agents, DA Games) are always
// checked directly and listed first. Free sources only; only the image is used and the NFT stays in the wallet.
type KnownCol = { address: string; name: string; rank: number };
const KNOWN: Record<string, KnownCol[]> = {
  ethereum: [
    { address: "0xd774557b647330c91bf44cfeab205095f7e6c367", name: "Nakamigos", rank: 0 },
    { address: "0xfb76734BA3fF2f336894A263fe80FB43e4a6101b", name: "Dark Agents", rank: 1 },
    { address: "0xcdd67a90ac2b5c49e2e65631e56ed33b0343a4d0", name: "DA Games — Round 01", rank: 2 },
  ],
  base: [],
};
const MAX_ITEMS = 1000;          // sane cap per chain
const MAX_PAGES = 25;            // per paginated source
const SOURCE_BUDGET_MS = 14000;  // per paginated source
const ENUM_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "owner", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "tokenOfOwnerByIndex", stateMutability: "view", inputs: [{ name: "owner", type: "address" }, { name: "index", type: "uint256" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "tokenURI", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ type: "string" }] },
  { type: "function", name: "ownerOf", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ type: "address" }] },
] as const;
type RawNft = { chain: string; contract: string; token_id: string; name: string; collection: string; image: string; image_alt?: string; token_uri?: string; src?: string; known?: number };

const bsHost = (env: any, chain: string) => String((chain === "base" ? env.BLOCKSCOUT_BASE : env.BLOCKSCOUT_ETH) || (chain === "base" ? "https://base.blockscout.com" : "https://eth.blockscout.com")).replace(/\/+$/, "");
const alcHost = (chain: string) => chain === "base" ? "https://base-mainnet.g.alchemy.com" : "https://eth-mainnet.g.alchemy.com";
async function getJsonR(url: string, ms: number, ua = false): Promise<any | null> {
  const a = await getJsonT(url, ms, ua); if (a) return a;
  await new Promise((r) => setTimeout(r, 400)); return getJsonT(url, ms, ua);
}
async function getJsonT(url: string, ms: number, ua = false): Promise<any | null> {
  try { const r = await fetch(url, { headers: { accept: "application/json", ...(ua ? { "user-agent": "the-commons/1.0" } : {}) }, signal: AbortSignal.timeout(Math.max(500, ms)) }); if (!r.ok) return null; return await r.json(); } catch { return null; }
}
function bsItem(chain: string, it: any): RawNft {
  const meta = it?.metadata || {};
  return { chain, contract: String(it?.token?.address_hash || it?.token?.address || ""), token_id: String(it?.id ?? ""),
    name: String(meta?.name || ""), collection: String(it?.token?.name || "NFT"), image: String(meta?.image || it?.image_url || meta?.image_url || ""),
    image_alt: String(it?.image_url || ""), src: "blockscout" };
}
function alcItem(chain: string, n: any): RawNft {
  const im = n?.image || {};
  return { chain, contract: String(n?.contract?.address || ""), token_id: String(n?.tokenId ?? ""),
    name: String(n?.name || n?.metadata?.name || ""), collection: String(n?.contract?.name || "NFT"),
    image: String(im.thumbnailUrl || im.cachedUrl || im.pngUrl || im.originalUrl || n?.metadata?.image || ""),
    image_alt: String(n?.metadata?.image || im.originalUrl || ""), token_uri: String(n?.tokenUri || ""), src: "alchemy" };
}
// Blockscout: follow next_page_params until the end, the cap, or the time budget.
async function fromBlockscout(env: any, chain: string, address: string): Promise<RawNft[] | null> {
  const host = bsHost(env, chain); const base = host + "/api/v2/addresses/" + address + "/nft?type=ERC-721%2CERC-1155";
  const out: RawNft[] = []; const t0 = Date.now(); let url = base; let answered = false;
  for (let p = 0; p < MAX_PAGES && out.length < MAX_ITEMS; p++) {
    const left = SOURCE_BUDGET_MS - (Date.now() - t0); if (left < 800) break;
    const j = await getJsonT(url, Math.min(7000, left), true); if (!j || !Array.isArray(j.items)) break;
    answered = true;
    for (const it of j.items) out.push(bsItem(chain, it));
    const n = j.next_page_params; if (!n || typeof n !== "object") break;
    url = base + "&" + new URLSearchParams(Object.entries(n).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)])).toString();
  }
  return answered ? out : null;
}
// Alchemy public demo endpoint: follow pageKey.
async function fromAlchemy(env: any, chain: string, address: string, contracts?: string[]): Promise<RawNft[] | null> {
  if (env.ALCHEMY_NFT === "off") return null;
  const base = alcHost(chain) + "/nft/v3/demo/getNFTsForOwner?owner=" + address + "&withMetadata=true&pageSize=100" + (contracts || []).map((c) => "&contractAddresses[]=" + c).join("");
  const out: RawNft[] = []; const t0 = Date.now(); let key = ""; let answered = false;
  for (let p = 0; p < MAX_PAGES && out.length < MAX_ITEMS; p++) {
    const left = SOURCE_BUDGET_MS - (Date.now() - t0); if (left < 800) break;
    const j = await getJsonT(base + (key ? "&pageKey=" + encodeURIComponent(key) : ""), Math.min(8000, left)); if (!j || !Array.isArray(j.ownedNfts)) break;
    answered = true;
    for (const n of j.ownedNfts) out.push(alcItem(chain, n));
    key = typeof j.pageKey === "string" ? j.pageKey : ""; if (!key) break;
  }
  return answered ? out : null;
}
// Known collections, checked directly. balanceOf first; tokenOfOwnerByIndex when the contract supports it (multicall);
// otherwise Blockscout's holder index for that collection, checked against balanceOf.
async function fromKnown(env: any, chain: string, address: string): Promise<RawNft[]> {
  const list = KNOWN[chain] || []; if (!list.length) return [];
  const c: any = chain === "base" ? baseClient(env) : ethClient(env);
  const alc = fromAlchemy(env, chain, address, list.map((k) => k.address)).catch(() => null);
  const per = await Promise.all(list.map(async (k) => {
    let bal = 0; try { bal = Number(await c.readContract({ address: k.address, abi: ENUM_ABI, functionName: "balanceOf", args: [address] })); } catch { return [] as RawNft[]; }
    if (!bal) return [] as RawNft[];
    const want = Math.min(bal, 400); let ids: string[] = [];
    try {
      const r = await c.multicall({ allowFailure: true, contracts: Array.from({ length: want }, (_, i) => ({ address: k.address, abi: ENUM_ABI, functionName: "tokenOfOwnerByIndex", args: [address, BigInt(i)] })) });
      if (r.length && r.every((x: any) => x.status === "success")) ids = r.map((x: any) => String(x.result));
    } catch {}
    const out: RawNft[] = [];
    if (ids.length) {
      for (const id of ids) out.push({ chain, contract: k.address, token_id: id, name: "", collection: k.name, image: "", src: "onchain", known: k.rank });
    } else {
      const host = bsHost(env, chain); const b = host + "/api/v2/tokens/" + k.address + "/instances?holder_address_hash=" + address;
      let url = b; const t0 = Date.now();
      for (let p = 0; p < 12 && out.length < want; p++) {
        if (Date.now() - t0 > 9000) break;
        const j = await getJsonR(url, 6000, true); if (!j || !Array.isArray(j.items)) break;
        for (const it of j.items) {
          const o = typeof it?.owner === "object" ? it?.owner?.hash : it?.owner;
          if (o && String(o).toLowerCase() !== address.toLowerCase()) continue;
          const x = bsItem(chain, { ...it, token: it?.token || { address_hash: k.address, name: k.name } }); x.contract = k.address; x.collection = k.name; x.known = k.rank; x.src = "known";
          out.push(x);
        }
        const n = j.next_page_params; if (!n || typeof n !== "object") break;
        url = host + "/api/v2/tokens/" + k.address + "/instances?" + new URLSearchParams(Object.entries(n).filter(([, v]) => v !== null && v !== undefined).map(([kk, v]) => [kk, String(v)])).toString();
      }
    }
    return out;
  }));
  const out = per.flat();
  // Prefer Alchemy's cached thumbnails for these collections: some IPFS gateways time out on their art.
  const a = await alc;
  if (a) {
    // Add any known-collection NFTs that Alchemy lists for this wallet but the holder index missed (partial pages), after an on-chain ownerOf check.
    const have = new Set(out.map((x) => keyOf(x)));
    const extra = a.filter((x) => isAddress(x.contract) && knownRank(chain, x.contract) !== undefined && !have.has(keyOf(x)) && /^\d{1,78}$/.test(x.token_id)).slice(0, 300);
    if (extra.length) {
      try {
        const own = await c.multicall({ allowFailure: true, contracts: extra.map((x) => ({ address: x.contract, abi: ENUM_ABI, functionName: "ownerOf", args: [BigInt(x.token_id)] })) });
        extra.forEach((x, i) => { if (own[i]?.status === "success" && String(own[i].result).toLowerCase() === address.toLowerCase()) { x.known = knownRank(chain, x.contract); x.collection = (KNOWN[chain] || [])[x.known!].name; out.push(x); } });
      } catch {}
    }
    const m = new Map(a.map((x) => [x.contract.toLowerCase() + ":" + x.token_id, x])); for (const x of out) { const y = m.get(x.contract.toLowerCase() + ":" + x.token_id); if (y && imageUri(y.image)) { x.image_alt = x.image || x.image_alt; x.image = y.image; if (!x.name) x.name = y.name; } } }
  // Fill any still-missing pictures from tokenURI (bounded).
  const missing = out.filter((x) => !imageUri(x.image)).slice(0, 60);
  await Promise.all(missing.map(async (x) => { try { x.token_uri = String(await c.readContract({ address: x.contract, abi: ENUM_ABI, functionName: "tokenURI", args: [BigInt(x.token_id)] })); } catch {} }));
  return out;
}
// Fill missing names/images from the token metadata (data: JSON or IPFS via Pinata).
async function resolveMeta(n: RawNft): Promise<void> {
  if (n.image && n.name) return;
  const uri = String(n.token_uri || ""); if (!uri) return;
  try {
    let meta: any = null;
    if (uri.startsWith("data:application/json;base64,")) meta = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.slice(29)), (x) => x.charCodeAt(0))));
    else if (/^data:application\/json(;[^,]*)?,/.test(uri)) meta = JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1)));
    else {
      const url = ipfsToHttps(uri); if (!/^https:\/\//.test(url)) return;
      const r = await fetch(url, { headers: { accept: "*/*" }, signal: AbortSignal.timeout(6000) }); // not "application/json": arweave.net then returns a message envelope without the image
      if (r.ok) meta = JSON.parse(await r.text());
    }
    if (meta) { if (!n.image) n.image = String(meta.image || meta.image_url || meta.image_data || ""); if (!n.name && meta.name) n.name = String(meta.name); }
  } catch {}
}
function normalizeNft(n: RawNft): any | null {
  if (!isAddress(n.contract) || !/^\d{1,78}$/.test(n.token_id)) return null;
  let ok = imageUri(n.image); const alt = n.image_alt ? imageUri(n.image_alt) : null;
  if (!ok && alt) ok = alt;
  if (!ok) return null;
  const tid = n.token_id;
  const nm = sanitize((n.name || (n.collection + " #" + tid)).slice(0, 80), 80);
  const col = sanitize((n.collection || "NFT").slice(0, 60), 60);
  const o: any = { chain: n.chain, contract: getAddress(n.contract), token_id: tid.length > 20 ? tid.slice(0, 8) + "…" + tid.slice(-6) : tid, token_id_full: tid,
    name: !nm.error && nm.text ? nm.text : "NFT #" + tid.slice(0, 12), collection: !col.error && col.text ? col.text : "NFT", image_url: ok };
  if (alt && alt !== ok) o.image_alt = alt;
  if (n.known !== undefined) o.known = true;
  return o;
}
const keyOf = (n: { contract: string; token_id: string }) => n.contract.toLowerCase() + ":" + String(n.token_id).replace(/^0+(?=\d)/, "");
function knownRank(chain: string, contract: string): number | undefined { const k = (KNOWN[chain] || []).find((x) => x.address.toLowerCase() === contract.toLowerCase()); return k ? k.rank : undefined; }
const KNOWN_PUBLIC: Record<string, { address: string; name: string }[]> = { ethereum: [{ address: "0xd774557b647330c91bf44cfeab205095f7e6c367", name: "Nakamigos" }, { address: "0xfb76734BA3fF2f336894A263fe80FB43e4a6101b", name: "Dark Agents" }], base: [] };
export async function walletNfts(env: any, address: string, only?: ChainKey): Promise<{ items: any[]; status: Record<string, string> }> {
  const chains = (["base", "ethereum"] as string[]).filter((c) => !only || c === only);
  const out: any[] = []; const status: Record<string, string> = {}; const used: Record<string, string[]> = {}; const counts: Record<string, any> = {};
  await Promise.all(chains.map(async (chain) => {
    const [known, alc, bs] = await Promise.all([
      fromKnown(env, chain, address).catch(() => [] as RawNft[]),
      fromAlchemy(env, chain, address).catch(() => null),
      fromBlockscout(env, chain, address).catch(() => null),
    ]);
    const okSrc: string[] = []; if (alc) okSrc.push("alchemy"); if (bs) okSrc.push("blockscout"); if (known.length) okSrc.push("known");
    status[chain] = alc || bs || known.length ? "ok" : "unavailable"; used[chain] = okSrc;
    // Merge: known collections first, then Alchemy (cached thumbnails load reliably), then Blockscout. Later copies fill gaps.
    const merged = new Map<string, RawNft>();
    for (const n of [...known, ...(alc || []), ...(bs || [])]) {
      if (!isAddress(n.contract)) continue;
      n.token_id = String(n.token_id); if (/^0x[0-9a-f]+$/i.test(n.token_id)) { try { n.token_id = BigInt(n.token_id).toString(); } catch {} }
      const kr = knownRank(chain, n.contract); if (kr !== undefined) { n.known = kr; const kn = (KNOWN[chain] || [])[kr]; if (kn) n.collection = kn.name; }
      const k = keyOf(n); const cur = merged.get(k);
      if (!cur) { merged.set(k, n); continue; }
      const nAlc = n.src === "alchemy" && imageUri(n.image), curAlc = cur.src === "alchemy" && imageUri(cur.image);
      if (nAlc && !curAlc) { n.image_alt = cur.image || cur.image_alt || n.image_alt; if (!n.name) n.name = cur.name; if (cur.known !== undefined) n.known = cur.known; merged.set(k, n); }
      else { if (!cur.image && n.image) cur.image = n.image; if (!cur.image_alt && n.image && n.image !== cur.image) cur.image_alt = n.image; if (!cur.image_alt && n.image_alt) cur.image_alt = n.image_alt;
        if (!cur.name && n.name) cur.name = n.name; if (!cur.token_uri && n.token_uri) cur.token_uri = n.token_uri; if (cur.known === undefined && n.known !== undefined) cur.known = n.known; }
    }
    const list = [...merged.values()];
    const need = list.filter((n) => (!n.image || !n.name) && n.token_uri).slice(0, 80);
    await Promise.all(need.map(resolveMeta));
    const items: any[] = []; const seen = new Set<string>();
    for (const n of list) { const x = normalizeNft(n); if (!x) continue; const k = x.contract.toLowerCase() + ":" + x.token_id_full; if (seen.has(k)) continue; seen.add(k); if (n.known !== undefined) { x.known = true; x.rank = n.known; } items.push(x); }
    items.sort((a, b) => ((a.rank ?? 99) - (b.rank ?? 99)));
    for (const x of items) delete x.rank;
    counts[chain] = { merged: items.length, alchemy: alc ? alc.length : null, blockscout: bs ? bs.length : null, known: known.length };
    out.push(...items.slice(0, MAX_ITEMS));
  }));
  (status as any).sources_used = used; (status as any).counts = counts;
  return { items: out, status };
}
// "Use a specific NFT": the server checks ownerOf == the connected wallet before returning it.
export async function specificNft(env: any, chain: string, address: string, contract: string, tokenId: string): Promise<{ ok: true; item: any } | { ok: false; status: number; error: string; detail?: string }> {
  const c: any = chain === "base" ? baseClient(env) : ethClient(env);
  let owner = "";
  try { owner = String(await c.readContract({ address: contract, abi: ENUM_ABI, functionName: "ownerOf", args: [BigInt(tokenId)] })); }
  catch { return { ok: false, status: 404, error: "not_found", detail: "No ERC-721 NFT with that contract and token number was found on " + (chain === "base" ? "Base" : "Ethereum") + "." }; }
  if (owner.toLowerCase() !== address.toLowerCase()) return { ok: false, status: 403, error: "not_owner", detail: "This wallet doesn't own that NFT." };
  const n: RawNft = { chain, contract, token_id: tokenId, name: "", collection: "NFT", image: "" };
  const kr = knownRank(chain, contract); if (kr !== undefined) { n.known = kr; n.collection = (KNOWN[chain] || [])[kr].name; }
  try { n.token_uri = String(await c.readContract({ address: contract, abi: ENUM_ABI, functionName: "tokenURI", args: [BigInt(tokenId)] })); } catch {}
  await resolveMeta(n);
  if (!imageUri(n.image)) {
    const a = await fromAlchemy(env, chain, address, [contract]); const y = (a || []).find((x) => keyOf(x) === keyOf(n)); if (y) { n.image = y.image; n.image_alt = y.image_alt; if (!n.name) n.name = y.name; if (n.collection === "NFT") n.collection = y.collection; }
  }
  if (!imageUri(n.image) && !(n.image_alt && imageUri(n.image_alt))) {
    const host = bsHost(env, chain); const j = await getJsonT(host + "/api/v2/tokens/" + contract + "/instances/" + tokenId, 6000, true);
    if (j) { const x = bsItem(chain, { ...j, token: j.token || { address_hash: contract } }); n.image = x.image; n.image_alt = x.image_alt; if (!n.name) n.name = x.name; if (n.collection === "NFT" && x.collection) n.collection = x.collection; }
  }
  if (n.collection === "NFT") { try { const nm = await c.readContract({ address: contract, abi: [{ type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] }], functionName: "name" }); if (nm) n.collection = String(nm); } catch {} }
  const item = normalizeNft(n);
  if (!item) return { ok: false, status: 400, error: "no_image", detail: "That NFT has no picture we can use." };
  return { ok: true, item };
}
// ---------- handlers ----------
export async function handleCreate(env: any, req: Request, C: CreateCtx, path: string, origin: string): Promise<Response | null> {
  const ip = C.clientIp(env, req);
  if (path === "/api/create/fee" && req.method === "GET") {
    const key = chainKey(new URL(req.url).searchParams.get("chain")); if (!key) return C.err(env, 400, "bad_chain", "Choose base or ethereum.");
    const rl = await C.limit(env, "create:fee:" + ip, 60, 30); if (rl) return rl;
    try { return C.json(env, 200, await feeEstimate(env, origin + "/r/00000000000000000000.json", key)); } catch { return C.err(env, 503, "fee_unavailable", CHAINS[key].name + " could not be reached right now. Try again in a minute."); }
  }
  if (path === "/api/create/nfts" && req.method === "GET") {
    const a = new URL(req.url).searchParams.get("address") || "";
    const cq = new URL(req.url).searchParams.get("chain"); const only = cq ? chainKey(cq) : null;
    if (cq && !only) return C.err(env, 400, "bad_chain", "Choose base or ethereum.");
    if (!isAddress(a)) return C.err(env, 400, "bad_address");
    const rl = await C.limit(env, "create:nfts:" + ip, 60, 10); if (rl) return rl;
    const { items, status } = await walletNfts(env, a.toLowerCase(), only || undefined);
    return C.json(env, 200, { items, sources: status, known_collections: (KNOWN_PUBLIC[only || "ethereum"] || []), source: "Free public NFT sources (Blockscout, Alchemy public endpoint, on-chain)", note: "Only NFTs with an image are shown. Picking one just uses it as your agent's picture." });
  }
  if (path === "/api/create/nft" && req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const a = q.get("address") || "", ct = (q.get("contract") || "").trim(); let tid = (q.get("token_id") || "").trim();
    const key = chainKey(q.get("chain")); if (!key) return C.err(env, 400, "bad_chain", "Choose base or ethereum.");
    if (!isAddress(a)) return C.err(env, 400, "bad_address");
    if (!isAddress(ct)) return C.err(env, 400, "bad_contract", "Paste the NFT contract address (0x…, 42 characters).");
    if (/^0x[0-9a-f]+$/i.test(tid)) { try { tid = BigInt(tid).toString(); } catch {} }
    if (!/^\d{1,78}$/.test(tid)) return C.err(env, 400, "bad_token_id", "Enter the token number, for example 3837.");
    const rl = await C.limit(env, "create:nft:" + ip, 60, 30); if (rl) return rl;
    const r = await specificNft(env, key, a.toLowerCase(), ct, tid);
    if (!r.ok) return C.err(env, r.status, r.error, r.detail);
    return C.json(env, 200, { item: r.item });
  }
  if (path === "/api/create/draft" && req.method === "POST") {
    const rl = await C.limit(env, "create:draft:" + ip, 3600, 20); if (rl) return rl;
    const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
    if (!isAddress(String(b.address || ""))) return C.err(env, 400, "bad_address");
    const address = String(b.address).toLowerCase();
    const key = chainKey(b.chain); if (!key) return C.err(env, 400, "bad_chain", "Choose base or ethereum.");
    const ch = CHAINS[key];
    const n = sanitize(String(b.name ?? ""), 60, 2); if (n.error || n.text.includes("\n")) return C.err(env, 400, "bad_name", "Use 2–60 characters on one line for the name.");
    const d = sanitize(String(b.description ?? ""), 280, 10); if (d.error) return C.err(env, 400, "bad_description", "Write 10–280 characters about what your agent does.");
    if (n.flags.some(isInjectionFlag) || d.flags.some(isInjectionFlag)) return C.err(env, 400, "looks_like_instructions", "Please describe the agent in plain words (no instructions aimed at other AIs).");
    const links: any = {};
    for (const k of ["website", "mcp", "a2a"]) { const v = httpsUrl(b[k]); if (v === false) return C.err(env, 400, "bad_" + k, "Links must start with https://"); if (v) links[k] = v; }
    if (b.x) { const x = String(b.x).trim().replace(/^@/, "").replace(/^https:\/\/(x|twitter)\.com\//i, ""); if (!/^[A-Za-z0-9_]{1,15}$/.test(x)) return C.err(env, 400, "bad_x", "X handle: letters, numbers and _ only, up to 15."); links.x = x; }
    let image: any = null;
    if (b.image && typeof b.image === "object") {
      const u = imageUri(b.image.image_url);
      if (!u) return C.err(env, 400, "bad_image", "That NFT's picture can't be used. Pick another, or skip.");
      const ch = b.image.chain === "ethereum" ? "ethereum" : "base";
      if (!isAddress(String(b.image.contract || "")) || !/^\d{1,78}$/.test(String(b.image.token_id || ""))) return C.err(env, 400, "bad_image");
      image = { chain: ch, contract: getAddress(String(b.image.contract)), token_id: String(b.image.token_id), image_url: u };
    }
    const D = C.db(env);
    await D.q("DELETE FROM agent_cards WHERE agent_id IS NULL AND created_at<?", [now() - 48 * 3600]);
    const id = randId();
    await D.q("INSERT INTO agent_cards (id,address,name,description,links,image,chain_id,created_at) VALUES (?,?,?,?,?,?,?,?)", [id, address, n.text, d.text, JSON.stringify(links), image ? JSON.stringify(image) : null, ch.id, now()]);
    const uri = origin + "/r/" + id + ".json";
    const data = encodeFunctionData({ abi: REG_ABI, functionName: "register", args: [uri] });
    return C.json(env, 200, { draft_id: id, registration_url: uri, card: cardJson({ id, name: n.text, description: d.text, links: JSON.stringify(links), image: image ? JSON.stringify(image) : null, chain_id: ch.id }, origin),
      tx: { chainId: "0x" + ch.id.toString(16), to: CREATE_REGISTRY, data, value: "0x0" }, chain: ch.name, chain_id: ch.id });
  }
  if (path === "/api/create/confirm" && req.method === "POST") {
    const rl = await C.limit(env, "create:confirm:" + ip, 3600, 60); if (rl) return rl;
    const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
    const row = await cardForPath(env, C, String(b.draft_id || "")); if (!row) return C.err(env, 404, "draft_not_found", "This draft expired. Start again — nothing was charged by The Commons.");
    const ch = Number(row.chain_id) === 1 ? CHAINS.ethereum : CHAINS.base;
    const done = (r: any) => C.json(env, 200, { agent_id: r.agent_id, ref: ch.ref(String(r.agent_id)), chain: ch.name, chain_id: ch.id, tx_hash: r.tx_hash, explorer_tx: ch.explorer + "/tx/" + r.tx_hash, registration_url: origin + "/r/" + r.id + ".json", passport: origin + "/passport/" + ch.ref(String(r.agent_id)) });
    if (row.agent_id) return done(row);
    const h = String(b.tx_hash || ""); if (!/^0x[0-9a-fA-F]{64}$/.test(h)) return C.err(env, 400, "bad_tx_hash");
    const c: any = ch.client(env);
    let rc: any; try { rc = await c.getTransactionReceipt({ hash: h as any }); } catch { return C.err(env, 409, "tx_pending", "Still waiting for " + ch.name + " to include the transaction. Try again in a few seconds."); }
    if (rc.status !== "success") return C.err(env, 400, "tx_failed", "That transaction did not succeed on " + ch.name + ".");
    let tokenId: bigint | null = null;
    for (const lg of rc.logs || []) {
      if (String(lg.address).toLowerCase() !== CREATE_REGISTRY.toLowerCase() || lg.topics?.[0] !== TRANSFER || lg.topics.length < 4) continue;
      if (BigInt(lg.topics[1]) !== 0n) continue;
      if (("0x" + lg.topics[2].slice(26)).toLowerCase() !== row.address) continue;
      tokenId = BigInt(lg.topics[3]);
    }
    if (tokenId === null) return C.err(env, 400, "no_registration", "No new ERC-8004 agent for your wallet was found in that transaction.");
    const uri = origin + "/r/" + row.id + ".json";
    try {
      const [owner, tu] = await Promise.all([c.readContract({ address: CREATE_REGISTRY, abi: REG_ABI, functionName: "ownerOf", args: [tokenId] }), c.readContract({ address: CREATE_REGISTRY, abi: REG_ABI, functionName: "tokenURI", args: [tokenId] })]);
      if (String(owner).toLowerCase() !== row.address) return C.err(env, 400, "owner_mismatch");
      if (String(tu) !== uri) return C.err(env, 400, "uri_mismatch", "That agent points at a different registration file.");
    } catch { return C.err(env, 503, "registry_unreadable", ch.name + " could not be read right now. Try again shortly."); }
    try { await C.db(env).q("UPDATE agent_cards SET agent_id=?, tx_hash=?, bound_at=? WHERE id=? AND agent_id IS NULL", [tokenId.toString(), h.toLowerCase(), now(), row.id]); }
    catch { return C.err(env, 409, "already_bound"); }
    return done({ ...row, agent_id: tokenId.toString(), tx_hash: h.toLowerCase() });
  }
  return null;
}
