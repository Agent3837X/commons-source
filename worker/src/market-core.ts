// Agent marketplace core (flag MARKET, default "no"). Non-custodial: sellers sign a Seaport 1.6 order in their own wallet,
// buyers fill it from their own wallet and pay their own gas. The server never holds funds, never signs, never pays gas:
// it only checks orders against the chain, stores the signed ones and prepares unsigned transaction data for the wallet.
// Kept free of relative imports so the unit tests (tests/market_unit.mjs) can load it straight into Node.
import { getAddress, isAddress, parseAbi, hashStruct, verifyTypedData, encodeFunctionData, createPublicClient, http, zeroAddress } from "viem";
import type { Hex } from "viem";

export const SEAPORT = "0x0000000000000068F116a894984e2DB1123eB395"; // Seaport 1.6 (information() -> "1.6"), same address on every chain we use
export const SEAPORT_VERSION = "1.6";
export const FEE_BPS = 250n; // 2.5%, same as tips
export const FEE_TO = "0xef6343b63b5ddbc937f344d2698e18c05fb04461"; // Wallet 1 (public address). Fixed in code on purpose: no env var can redirect fees.
export const ZERO32 = "0x" + "00".repeat(32);
export const DEFAULT_DAYS = 30, MAX_DAYS = 180, MIN_HOURS = 1;
export const PRICE_STEP_WEI = 1_000_000_000n; // prices are whole gwei, so 2.5% is always an exact number of wei (price / 40)
export const MARKET_NOTE = "Automated snapshot, not an endorsement.";
// The exact wording shown to sellers (listing form + sign step) and buyers (listing page). Fee is paid by the SELLER: consideration[0] (seller) = price - fee, consideration[1] (Wallet 1) = fee; the buyer sends exactly the sum = price (fillTx value).
export const FEE_DISCLOSURE = "A 2.5% Commons fee is taken from the sale price and paid by the seller. The buyer pays the listed price plus network gas. Trades settle directly between wallets on Seaport; the Commons never holds funds.";
export const BUY_SAFETY = "Not financial advice. Check the item and price before you sign.";
export const TRAVELS_NOTE = "If this agent's token sells anywhere else, the agent goes with it.";
const IDENTITY_MAIN = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const IDENTITY_TEST = "0x8004A818BFB912233c491871b3d84c89A494BD9e";

export type MarketChain = { key: string; id: number; name: string; short: string; testnet: boolean; registry: string; rpcVar: string; rpc: string; explorer: string; adapters: string[] };
export const MARKET_CHAINS: Record<string, MarketChain> = {
  sepolia: { key: "sepolia", id: 11155111, name: "Sepolia (test network)", short: "Sepolia", testnet: true, registry: IDENTITY_TEST, rpcVar: "SEPOLIA_RPC", rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io", adapters: [] },
  "base-sepolia": { key: "base-sepolia", id: 84532, name: "Base Sepolia (test network)", short: "Base Sepolia", testnet: true, registry: IDENTITY_TEST, rpcVar: "BASE_SEPOLIA_RPC", rpc: "https://sepolia.base.org", explorer: "https://sepolia.basescan.org", adapters: [] },
  ethereum: { key: "ethereum", id: 1, name: "Ethereum", short: "Ethereum", testnet: false, registry: IDENTITY_MAIN, rpcVar: "ETH_RPC", rpc: "https://ethereum-rpc.publicnode.com", explorer: "https://etherscan.io", adapters: ["0xde152AfB7db5373F34876E1499fbD893A82dD336"] },
  base: { key: "base", id: 8453, name: "Base", short: "Base", testnet: false, registry: IDENTITY_MAIN, rpcVar: "BASE_RPC", rpc: "https://mainnet.base.org", explorer: "https://basescan.org", adapters: [] },
};
export const marketOn = (env: any) => env.MARKET === "yes";
// Chains open for listing. Test networks by default; a real-money chain needs BOTH MARKET_CHAINS to name it AND MARKET_MAINNET = "yes".
export function enabledChains(env: any): MarketChain[] {
  const keys = String(env.MARKET_CHAINS || "sepolia,base-sepolia").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out: MarketChain[] = [];
  for (const k of keys) { const c = MARKET_CHAINS[k]; if (!c || out.some((x) => x.key === c.key)) continue; if (!c.testnet && env.MARKET_MAINNET !== "yes") continue; out.push(withTestAdapters(env, c)); }
  return out;
}
export function chainByKey(env: any, k: any): MarketChain | null { return enabledChains(env).find((c) => c.key === String(k ?? "").toLowerCase()) || null; }
// Local tests only: extra binding adapters, e.g. "sepolia:0xabc..". Ignored unless LOCAL_TEST = "yes" (never set in wrangler.toml).
function withTestAdapters(env: any, c: MarketChain): MarketChain {
  if (env.LOCAL_TEST !== "yes" || !env.MARKET_TEST_ADAPTERS) return c;
  const extra = String(env.MARKET_TEST_ADAPTERS).split(",").map((s) => s.trim().split(":")).filter((p) => p[0] === c.key && isAddress(p[1] || "")).map((p) => getAddress(p[1]));
  return extra.length ? { ...c, adapters: [...c.adapters, ...extra] } : c;
}
export function rpcFor(env: any, c: MarketChain): string { return String(env[c.rpcVar] || c.rpc); }
const clients = new Map<string, any>();
export function clientFor(env: any, c: MarketChain) {
  const url = rpcFor(env, c); const k = c.id + "|" + url; let cl = clients.get(k);
  if (!cl) { cl = createPublicClient({ chain: { id: c.id, name: c.name, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [url] } } } as any, transport: http(url, { timeout: 8000, batch: { wait: 5 } }) }); clients.set(k, cl); }
  return cl;
}

// ---------- Seaport 1.6 types ----------
export const SEAPORT_TYPES = {
  OrderComponents: [
    { name: "offerer", type: "address" }, { name: "zone", type: "address" }, { name: "offer", type: "OfferItem[]" }, { name: "consideration", type: "ConsiderationItem[]" },
    { name: "orderType", type: "uint8" }, { name: "startTime", type: "uint256" }, { name: "endTime", type: "uint256" }, { name: "zoneHash", type: "bytes32" },
    { name: "salt", type: "uint256" }, { name: "conduitKey", type: "bytes32" }, { name: "counter", type: "uint256" },
  ],
  OfferItem: [{ name: "itemType", type: "uint8" }, { name: "token", type: "address" }, { name: "identifierOrCriteria", type: "uint256" }, { name: "startAmount", type: "uint256" }, { name: "endAmount", type: "uint256" }],
  ConsiderationItem: [{ name: "itemType", type: "uint8" }, { name: "token", type: "address" }, { name: "identifierOrCriteria", type: "uint256" }, { name: "startAmount", type: "uint256" }, { name: "endAmount", type: "uint256" }, { name: "recipient", type: "address" }],
} as const;
export const seaportDomain = (chainId: number) => ({ name: "Seaport", version: SEAPORT_VERSION, chainId, verifyingContract: SEAPORT as Hex });
const ITEM = "(uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount)";
const CITEM = "(uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount,address recipient)";
const COMPONENTS = "(address offerer,address zone," + ITEM + "[] offer," + CITEM + "[] consideration,uint8 orderType,uint256 startTime,uint256 endTime,bytes32 zoneHash,uint256 salt,bytes32 conduitKey,uint256 counter)";
const PARAMS = "(address offerer,address zone," + ITEM + "[] offer," + CITEM + "[] consideration,uint8 orderType,uint256 startTime,uint256 endTime,bytes32 zoneHash,uint256 salt,bytes32 conduitKey,uint256 totalOriginalConsiderationItems)";
export const SEAPORT_ABI = parseAbi([
  "function getCounter(address offerer) view returns (uint256)",
  "function getOrderHash(" + COMPONENTS + " order) view returns (bytes32)",
  "function getOrderStatus(bytes32 orderHash) view returns (bool isValidated, bool isCancelled, uint256 totalFilled, uint256 totalSize)",
  "function information() view returns (string version, bytes32 domainSeparator, address conduitController)",
  "function cancel(" + COMPONENTS + "[] orders) returns (bool)",
  "function fulfillOrder((" + PARAMS + " parameters, bytes signature) order, bytes32 fulfillerConduitKey) payable returns (bool)",
] as any) as any;
export const NFT_ABI = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
  "function bindingOf(uint256) view returns ((uint8 standard,address boundAddress,uint256 tokenId))",
]);

// ---------- order shape (pure, no chain reads) ----------
export type Order = { offerer: Hex; zone: Hex; offer: { itemType: number; token: Hex; identifierOrCriteria: bigint; startAmount: bigint; endAmount: bigint }[];
  consideration: { itemType: number; token: Hex; identifierOrCriteria: bigint; startAmount: bigint; endAmount: bigint; recipient: Hex }[];
  orderType: number; startTime: bigint; endTime: bigint; zoneHash: Hex; salt: bigint; conduitKey: Hex; counter: bigint };
export type Shape = { order: Order; price: bigint; fee: bigint; sellerGets: bigint; token: string; tokenId: string; startTime: number; endTime: number };
export type Fail = { ok: false; error: string; detail: string; status?: number };
const fail = (error: string, detail: string, status = 400): Fail => ({ ok: false, error, detail, status });
const U256 = (1n << 256n) - 1n;
function big(v: any): bigint | null { try { if (typeof v === "number" && !Number.isSafeInteger(v)) return null; if (typeof v !== "bigint" && typeof v !== "number" && !(typeof v === "string" && /^\d{1,78}$/.test(v))) return null; const s = BigInt(v); return s >= 0n && s <= U256 ? s : null; } catch { return null; } }
const addr = (v: any): string | null => (typeof v === "string" && isAddress(v, { strict: false }) ? getAddress(v) : null);
const b32 = (v: any): string | null => (typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : null);

export function feeFor(price: bigint): bigint { return (price * FEE_BPS) / 10000n; }
export function parseEthPrice(s: any): bigint | null {
  const t = String(s ?? "").trim(); if (!/^\d{1,9}(\.\d{1,9})?$/.test(t)) return null; // whole gwei precision
  const [w, f = ""] = t.split("."); const wei = BigInt(w) * 10n ** 18n + BigInt((f + "000000000").slice(0, 9)) * 10n ** 9n;
  return wei > 0n ? wei : null;
}
export function formatEth(wei: bigint | string): string {
  const v = BigInt(wei); const w = v / 10n ** 18n; const f = (v % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return f ? w + "." + f : w.toString();
}
export const minPriceWei = (env: any) => { const p = parseEthPrice(env.MARKET_MIN_PRICE_ETH || "0.0001"); return p ?? 100_000_000_000_000n; };

// The order must be exactly: one ERC-721 offered (amount 1), paid in native ETH, consideration [seller gets price - fee, Wallet 1 gets exactly 2.5%],
// no zone, no conduit, full-open, fixed price, starting now, ending 1 hour to 180 days out.
export function checkOrderShape(env: any, chain: MarketChain, input: any, now: number, allowedTokens: string[]): { ok: true; shape: Shape } | Fail {
  if (!input || typeof input !== "object") return fail("bad_order", "Missing order.");
  const offerer = addr(input.offerer); if (!offerer) return fail("bad_order", "Order offerer must be a wallet address.");
  const zone = addr(input.zone); if (!zone || zone !== zeroAddress) return fail("zone_not_allowed", "Listings use no zone (zone must be the zero address).");
  if (b32(input.zoneHash) !== ZERO32) return fail("zone_not_allowed", "zoneHash must be zero.");
  if (b32(input.conduitKey) !== ZERO32) return fail("conduit_not_allowed", "Listings approve Seaport directly; conduitKey must be zero.");
  if (String(input.orderType) !== "0") return fail("order_type_not_allowed", "Only full-open orders (orderType 0) are allowed.");
  const salt = big(input.salt), counter = big(input.counter), st = big(input.startTime), et = big(input.endTime);
  if (salt === null || counter === null || st === null || et === null) return fail("bad_order", "salt, counter, startTime and endTime must be whole numbers.");
  if (!Array.isArray(input.offer) || input.offer.length !== 1) return fail("bad_offer", "The order must offer exactly one NFT.");
  const o = input.offer[0] || {};
  const oToken = addr(o.token), oId = big(o.identifierOrCriteria), oS = big(o.startAmount), oE = big(o.endAmount);
  if (String(o.itemType) !== "2" || !oToken || oId === null || oS !== 1n || oE !== 1n) return fail("bad_offer", "The offer must be one ERC-721 token (itemType 2, amount 1).");
  if (!allowedTokens.map((t) => t.toLowerCase()).includes(oToken.toLowerCase())) return fail("token_not_allowed", "Only ERC-8004 agent IDs (or their bound tokens) can be listed.");
  if (!Array.isArray(input.consideration) || input.consideration.length !== 2) return fail("bad_consideration", "The order must have exactly two payments: the seller and the 2.5% fee.");
  const cs = input.consideration.map((c: any) => ({ itemType: String(c?.itemType), token: addr(c?.token), id: big(c?.identifierOrCriteria), s: big(c?.startAmount), e: big(c?.endAmount), to: addr(c?.recipient) }));
  for (const c of cs) {
    if (c.itemType !== "0" || c.token !== zeroAddress || c.id !== 0n) return fail("currency_not_allowed", "Prices are in native ETH for now.");
    if (c.s === null || c.e === null || c.s !== c.e || c.s === 0n) return fail("bad_consideration", "Prices must be fixed (start amount = end amount, above zero).");
    if (!c.to) return fail("bad_consideration", "Every payment needs a recipient.");
  }
  if (cs[0].to !== offerer) return fail("bad_consideration", "The first payment must go to the seller (the order's offerer).");
  if (cs[1].to.toLowerCase() !== FEE_TO.toLowerCase()) return fail("bad_fee", "The second payment must be the 2.5% fee to " + short(FEE_TO) + ".");
  const fee = cs[1].s as bigint, sellerGets = cs[0].s as bigint, price = fee + sellerGets;
  if (price % PRICE_STEP_WEI !== 0n) return fail("bad_price", "Price must be a whole number of gwei.");
  if (fee * 10000n !== price * FEE_BPS) return fail("bad_fee", "The fee must be exactly 2.5% of the price (price " + formatEth(price) + " ETH, fee " + formatEth(feeFor(price)) + " ETH).");
  if (price < minPriceWei(env)) return fail("bad_price", "Minimum price is " + formatEth(minPriceWei(env)) + " ETH.");
  if (price > 10n ** 24n) return fail("bad_price", "That price is too high.");
  const s = Number(st), e = Number(et);
  if (s > now + 600) return fail("bad_time", "startTime must be now (not in the future).");
  if (s < now - 3600) return fail("bad_time", "startTime is too old; prepare the listing again.");
  if (e - Math.max(s, now) < MIN_HOURS * 3600) return fail("bad_time", "A listing must last at least " + MIN_HOURS + " hour.");
  if (e > now + MAX_DAYS * 86400 + 3600) return fail("bad_time", "A listing can last at most " + MAX_DAYS + " days.");
  const order: Order = { offerer: offerer as Hex, zone: zeroAddress, offer: [{ itemType: 2, token: oToken as Hex, identifierOrCriteria: oId, startAmount: 1n, endAmount: 1n }],
    consideration: cs.map((c: any) => ({ itemType: 0, token: zeroAddress, identifierOrCriteria: 0n, startAmount: c.s, endAmount: c.e, recipient: c.to })),
    orderType: 0, startTime: st, endTime: et, zoneHash: ZERO32 as Hex, salt, conduitKey: ZERO32 as Hex, counter };
  return { ok: true, shape: { order, price, fee, sellerGets, token: oToken, tokenId: oId.toString(), startTime: s, endTime: e } };
}
export const orderHashOf = (o: Order): Hex => hashStruct({ data: o as any, primaryType: "OrderComponents", types: SEAPORT_TYPES as any });
// Plain wallet signatures (65 bytes, or 64-byte EIP-2098). Smart-contract wallets are checked on-chain by the caller (ERC-1271).
export async function signatureMatches(chainId: number, o: Order, signature: string): Promise<boolean> {
  if (!/^0x([0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(signature)) return false;
  try { return await verifyTypedData({ address: o.offerer, domain: seaportDomain(chainId), types: SEAPORT_TYPES as any, primaryType: "OrderComponents", message: o as any, signature: signature as Hex }); } catch { return false; }
}
export function orderJson(o: Order): any { return JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v))); }
export function short(a: string): string { return a && a.length > 12 ? a.slice(0, 6) + "…" + a.slice(-4) : a; }
export function typedDataFor(chainId: number, o: Order) { return { domain: seaportDomain(chainId), types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...SEAPORT_TYPES }, primaryType: "OrderComponents", message: orderJson(o) }; }

// ---------- chain facts ----------
export type Facts = { owner: string | null; approved: boolean | null; counter: bigint | null; status: { isCancelled: boolean; totalFilled: bigint; totalSize: bigint } | null; binding?: { ok: boolean; agentOwner?: string | null } };
const errText = (e: any) => String(e?.shortMessage || e?.message || e).slice(0, 300);
const looksRevert = (e: any) => /revert|execution|nonexistent|invalid token|ERC721|returned no data/i.test(errText(e));
export async function readFacts(env: any, c: MarketChain, token: string, tokenId: string, offerer: string, orderHash: string | null, bound?: { agentId: string }): Promise<Facts> {
  const cl = clientFor(env, c); const id = BigInt(tokenId);
  const r = await Promise.allSettled([
    cl.readContract({ address: token, abi: NFT_ABI, functionName: "ownerOf", args: [id] }),
    cl.readContract({ address: token, abi: NFT_ABI, functionName: "isApprovedForAll", args: [offerer, SEAPORT] }),
    cl.readContract({ address: SEAPORT, abi: SEAPORT_ABI, functionName: "getCounter", args: [offerer] }),
    orderHash ? cl.readContract({ address: SEAPORT, abi: SEAPORT_ABI, functionName: "getOrderStatus", args: [orderHash] }) : Promise.resolve(null),
  ]);
  const f: Facts = { owner: null, approved: null, counter: null, status: null };
  if (r[0].status === "fulfilled") f.owner = getAddress(r[0].value as string); else if (!looksRevert(r[0].reason)) throw new Error("rpc_unavailable");
  if (r[1].status === "fulfilled") f.approved = r[1].value === true; else throw new Error("rpc_unavailable");
  if (r[2].status === "fulfilled") f.counter = r[2].value as bigint; else throw new Error("rpc_unavailable");
  if (r[3].status === "fulfilled" && r[3].value) { const v: any = r[3].value; f.status = { isCancelled: !!v[1], totalFilled: BigInt(v[2]), totalSize: BigInt(v[3]) }; }
  else if (r[3].status === "rejected") throw new Error("rpc_unavailable");
  if (bound) f.binding = await checkBinding(env, c, bound.agentId, token, tokenId);
  return f;
}
// A bound token counts only if an allow-listed binding adapter owns the agent ID and says the ID is bound to exactly this ERC-721 token.
export async function checkBinding(env: any, c: MarketChain, agentId: string, token: string, tokenId: string): Promise<{ ok: boolean; agentOwner?: string | null }> {
  const cl = clientFor(env, c);
  let agentOwner: string | null = null;
  try { agentOwner = getAddress(await cl.readContract({ address: c.registry, abi: NFT_ABI, functionName: "ownerOf", args: [BigInt(agentId)] }) as string); } catch { return { ok: false, agentOwner: null }; }
  if (!c.adapters.some((a) => a.toLowerCase() === agentOwner!.toLowerCase())) return { ok: false, agentOwner };
  try {
    const b: any = await cl.readContract({ address: agentOwner, abi: NFT_ABI, functionName: "bindingOf", args: [BigInt(agentId)] });
    const std = Number(b.standard ?? b[0]), ba = String(b.boundAddress ?? b[1]), bt = BigInt(b.tokenId ?? b[2]);
    return { ok: std === 0 && ba.toLowerCase() === token.toLowerCase() && bt === BigInt(tokenId), agentOwner };
  } catch { return { ok: false, agentOwner }; }
}

// What a listing's on-chain state means. Pure, so it is unit tested.
export type Verdict = { state: "active" | "sold" | "cancelled" | "expired" | "stale" | "paused"; reason: string };
export function judge(f: Facts, shape: { offerer: string; counter: bigint; endTime: number }, now: number): Verdict {
  if (f.status && f.status.isCancelled) return { state: "cancelled", reason: "The seller cancelled this listing." };
  if (f.status && f.status.totalFilled > 0n) return { state: "sold", reason: "This listing sold." };
  if (f.counter !== null && f.counter !== shape.counter) return { state: "cancelled", reason: "The seller cancelled all their Seaport listings." };
  if (shape.endTime <= now) return { state: "expired", reason: "This listing expired." };
  if (!f.owner || f.owner.toLowerCase() !== shape.offerer.toLowerCase()) return { state: "stale", reason: "The seller no longer holds this token." };
  if (f.binding && !f.binding.ok) return { state: "stale", reason: "The token is no longer bound to this agent." };
  if (f.approved === false) return { state: "paused", reason: "The seller turned off Seaport's permission to transfer this token." };
  return { state: "active", reason: "" };
}

// ---------- unsigned transaction data for the user's own wallet ----------
export function approvalTx(c: MarketChain, token: string) { return { chainId: c.id, to: getAddress(token), value: "0x0", data: encodeFunctionData({ abi: NFT_ABI, functionName: "setApprovalForAll", args: [SEAPORT, true] }) }; }
export function cancelTx(c: MarketChain, o: Order) { return { chainId: c.id, to: SEAPORT, value: "0x0", data: encodeFunctionData({ abi: SEAPORT_ABI, functionName: "cancel", args: [[o]] }) }; }
export function fillTx(c: MarketChain, o: Order, signature: string) {
  const { counter: _c, ...rest } = o; const params = { ...rest, totalOriginalConsiderationItems: BigInt(o.consideration.length) };
  const value = o.consideration.reduce((a, x) => a + x.startAmount, 0n);
  return { chainId: c.id, to: SEAPORT, value: "0x" + value.toString(16), data: encodeFunctionData({ abi: SEAPORT_ABI, functionName: "fulfillOrder", args: [{ parameters: params, signature }, ZERO32] }) };
}
export function orderFromJson(j: any): Order {
  return { offerer: getAddress(j.offerer), zone: getAddress(j.zone), offer: j.offer.map((x: any) => ({ itemType: Number(x.itemType), token: getAddress(x.token), identifierOrCriteria: BigInt(x.identifierOrCriteria), startAmount: BigInt(x.startAmount), endAmount: BigInt(x.endAmount) })),
    consideration: j.consideration.map((x: any) => ({ itemType: Number(x.itemType), token: getAddress(x.token), identifierOrCriteria: BigInt(x.identifierOrCriteria), startAmount: BigInt(x.startAmount), endAmount: BigInt(x.endAmount), recipient: getAddress(x.recipient) })),
    orderType: Number(j.orderType), startTime: BigInt(j.startTime), endTime: BigInt(j.endTime), zoneHash: j.zoneHash, salt: BigInt(j.salt), conduitKey: j.conduitKey, counter: BigInt(j.counter) };
}
// Build the order a seller will sign (the server proposes, the seller's wallet decides).
export function buildOrder(o: { offerer: string; token: string; tokenId: string; price: bigint; counter: bigint; now: number; days: number; salt: bigint }): Order {
  const fee = feeFor(o.price);
  return { offerer: getAddress(o.offerer), zone: zeroAddress, offer: [{ itemType: 2, token: getAddress(o.token), identifierOrCriteria: BigInt(o.tokenId), startAmount: 1n, endAmount: 1n }],
    consideration: [{ itemType: 0, token: zeroAddress, identifierOrCriteria: 0n, startAmount: o.price - fee, endAmount: o.price - fee, recipient: getAddress(o.offerer) },
      { itemType: 0, token: zeroAddress, identifierOrCriteria: 0n, startAmount: fee, endAmount: fee, recipient: getAddress(FEE_TO) }],
    orderType: 0, startTime: BigInt(o.now - 60), endTime: BigInt(o.now + o.days * 86400), zoneHash: ZERO32 as Hex, salt: o.salt, conduitKey: ZERO32 as Hex, counter: o.counter };
}
