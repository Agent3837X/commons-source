// "Buy here" for outside OpenSea listings (CTA-121, approved by Luke Dec 15 5:05 PM): NO Commons fee.
// The buyer's own wallet fills the OpenSea Seaport 1.6 listing. We only ask OpenSea for the fulfillment transaction (on a Buy click,
// at most FULFILL_PER_MIN per minute for the whole site), check it, and hand it back unsigned. We never sign, send or hold anything.
import { encodeFunctionData, parseAbi, getAddress, isAddress } from "viem";
import { SEAPORT, formatEth } from "./market-core";
import { osFetch } from "./opensea-market";
import { openSeaPaused } from "./ospause";
import { getNft } from "./nft-agents";

export const FULFILL_PER_MIN = 4; // OpenSea free key allows 5 fulfillment calls a minute; we stop at 4 to keep headroom
export const CHAIN_IDS: Record<string, number> = { ethereum: 1, base: 8453 };
const ZERO = "0x0000000000000000000000000000000000000000";

export const FULFILL_ABI = parseAbi([
  "struct AdditionalRecipient { uint256 amount; address recipient; }",
  "struct BasicOrderParameters { address considerationToken; uint256 considerationIdentifier; uint256 considerationAmount; address offerer; address zone; address offerToken; uint256 offerIdentifier; uint256 offerAmount; uint8 basicOrderType; uint256 startTime; uint256 endTime; bytes32 zoneHash; uint256 salt; bytes32 offererConduitKey; bytes32 fulfillerConduitKey; uint256 totalOriginalAdditionalRecipients; AdditionalRecipient[] additionalRecipients; bytes signature; }",
  "struct OfferItem { uint8 itemType; address token; uint256 identifierOrCriteria; uint256 startAmount; uint256 endAmount; }",
  "struct ConsiderationItem { uint8 itemType; address token; uint256 identifierOrCriteria; uint256 startAmount; uint256 endAmount; address recipient; }",
  "struct OrderParameters { address offerer; address zone; OfferItem[] offer; ConsiderationItem[] consideration; uint8 orderType; uint256 startTime; uint256 endTime; bytes32 zoneHash; uint256 salt; bytes32 conduitKey; uint256 totalOriginalConsiderationItems; }",
  "struct Order { OrderParameters parameters; bytes signature; }",
  "struct AdvancedOrder { OrderParameters parameters; uint120 numerator; uint120 denominator; bytes signature; bytes extraData; }",
  "struct CriteriaResolver { uint256 orderIndex; uint8 side; uint256 index; uint256 identifier; bytes32[] criteriaProof; }",
  "function fulfillBasicOrder(BasicOrderParameters parameters) payable returns (bool fulfilled)",
  "function fulfillBasicOrder_efficient_6GL6yc(BasicOrderParameters parameters) payable returns (bool fulfilled)",
  "function fulfillOrder(Order order, bytes32 fulfillerConduitKey) payable returns (bool fulfilled)",
  "function fulfillAdvancedOrder(AdvancedOrder advancedOrder, CriteriaResolver[] criteriaResolvers, bytes32 fulfillerConduitKey, address recipient) payable returns (bool fulfilled)",
]) as any;
const ABI = FULFILL_ABI;

// ---- coerce OpenSea's JSON (numbers as strings) into what viem wants, driven by the ABI types ----
function coerce(v: any, p: { type: string; components?: any[] }): any {
  const t = p.type;
  if (t.endsWith("[]")) { if (!Array.isArray(v)) throw new Error("expected array"); return v.map((x) => coerce(x, { type: t.slice(0, -2), components: p.components })); }
  if (t === "tuple") { const o: any = {}; for (const c of p.components || []) { if (v == null || !(c.name in v)) throw new Error("missing " + c.name); o[c.name] = coerce(v[c.name], c); } return o; }
  if (t.startsWith("uint") || t.startsWith("int")) { if (typeof v === "number" && !Number.isSafeInteger(v)) throw new Error("bad number"); const n = BigInt(v); return n; }
  if (t === "address") { if (!isAddress(String(v))) throw new Error("bad address"); return String(v); }
  return String(v);
}
const big = (v: any) => { try { return BigInt(v); } catch { return 0n; } };

export type Check = { ok: true; fn: string; args: any[]; offerer: string; total: bigint } | { ok: false; why: string };
// Decode + check what OpenSea sent. We only accept a plain native-ETH purchase of exactly this NFT, paid for with exactly tx.value, with the
// token going to the buyer. Anything else is refused and the page keeps the "Buy on OpenSea" link.
export function checkFulfillment(tx: any, want: { contract: string; token_id: string; chainId: number; buyer: string; maxWei: bigint }): Check {
  try {
    if (!tx || typeof tx !== "object") return { ok: false, why: "no_transaction" };
    if (String(tx.to || "").toLowerCase() !== SEAPORT.toLowerCase()) return { ok: false, why: "not_seaport" };
    const cid = typeof tx.chain === "number" ? tx.chain : CHAIN_IDS[String(tx.chain || "").toLowerCase()] ?? Number(tx.chain);
    if (cid !== want.chainId) return { ok: false, why: "wrong_chain" };
    const value = big(tx.value); if (value <= 0n) return { ok: false, why: "not_native_eth" };
    if (value > want.maxWei) return { ok: false, why: "price_changed" };
    const name = String(tx.function || "").split("(")[0];
    const abiFn = FULFILL_ABI.find((x: any) => x.type === "function" && x.name === name);
    if (!abiFn) return { ok: false, why: "unsupported_function" };
    const inp = tx.input_data && typeof tx.input_data === "object" ? tx.input_data : null; if (!inp) return { ok: false, why: "no_input" };
    const args = abiFn.inputs.map((p: any, i: number) => { const v = p.name in inp ? inp[p.name] : Object.values(inp)[i]; return coerce(v, p); });
    const want0 = want.contract.toLowerCase(), id = BigInt(want.token_id), buyer = want.buyer.toLowerCase();
    if (name === "fulfillBasicOrder" || name === "fulfillBasicOrder_efficient_6GL6yc") {
      const b = args[0]; if (b.offerToken.toLowerCase() !== want0 || b.offerIdentifier !== id || b.offerAmount !== 1n) return { ok: false, why: "wrong_item" };
      if (b.considerationToken !== ZERO) return { ok: false, why: "not_native_eth" };
      let total = b.considerationAmount; for (const r of b.additionalRecipients) total += r.amount;
      if (total !== value) return { ok: false, why: "amount_mismatch" };
      return { ok: true, fn: name, args, offerer: b.offerer, total };
    }
    const params = name === "fulfillOrder" ? args[0].parameters : args[0].parameters; // Order and AdvancedOrder both carry .parameters
    if (name === "fulfillAdvancedOrder") { const rc = String(args[3]).toLowerCase(); if (rc !== ZERO && rc !== buyer) return { ok: false, why: "wrong_recipient" }; if (args[1].length) return { ok: false, why: "criteria_not_supported" }; if (args[0].numerator !== args[0].denominator) return { ok: false, why: "partial_fill" }; }
    if (params.offer.length !== 1) return { ok: false, why: "wrong_item" };
    const o = params.offer[0]; if ((Number(o.itemType) !== 2 && Number(o.itemType) !== 3) || o.token.toLowerCase() !== want0 || o.identifierOrCriteria !== id || o.startAmount !== 1n) return { ok: false, why: "wrong_item" };
    let total = 0n; for (const c of params.consideration) { if (Number(c.itemType) !== 0 || c.token.toLowerCase() !== ZERO) return { ok: false, why: "not_native_eth" }; if (c.startAmount !== c.endAmount) return { ok: false, why: "price_not_fixed" }; total += c.startAmount; }
    if (total !== value) return { ok: false, why: "amount_mismatch" };
    return { ok: true, fn: name, args, offerer: params.offerer, total };
  } catch (e: any) { return { ok: false, why: "bad_data" }; }
}

// Global per-minute counter for fulfillment calls (passport_cache as a tiny key/value table). Returns false when the minute is used up.
export async function takeFulfillSlot(q: (sql: string, args: any[]) => Promise<any[]>, nowS: number, max = FULFILL_PER_MIN): Promise<boolean> {
  const k = "osful:" + Math.floor(nowS / 60);
  await q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=CAST(CAST(result AS INTEGER)+1 AS TEXT), at=excluded.at", [k, "1", nowS]);
  const n = Number((await q("SELECT result FROM passport_cache WHERE k=?", [k]))[0]?.result) || 0;
  try { await q("DELETE FROM passport_cache WHERE k LIKE 'osful:%' AND at < ?", [nowS - 3600]); } catch {}
  return n <= max;
}

export type FulfillOut = { status: number; body: any };
// slug + token_id identify the NFT agent in our directory table; buyer is the connected wallet; expected_price_wei is what the page showed.
export async function osFulfillment(env: any, q: (sql: string, args: any[]) => Promise<any[]>, inp: { slug?: any; token_id?: any; buyer?: any; expected_price_wei?: any }, nowS = Math.floor(Date.now() / 1000)): Promise<FulfillOut> {
  const err = (status: number, error: string, detail: string, extra: any = {}) => ({ status, body: { error, detail, ...extra, fallback: "Use Buy on OpenSea on the agent page instead." } });
  const slug = String(inp.slug || ""), tokenId = String(inp.token_id || ""), buyer = String(inp.buyer || "");
  if (!/^[a-z0-9-]{1,60}$/.test(slug) || !/^\d{1,78}$/.test(tokenId)) return err(400, "bad_item", "Send slug and token_id of an NFT agent from the directory.");
  if (!isAddress(buyer)) return err(400, "bad_address", "buyer must be your wallet address (0x…).");
  if (!String(env.OPENSEA_API_KEY || "") || String(env.MARKET_OPENSEA || "yes") === "no" || String(env.BUY_HERE || "yes") === "no") return err(503, "buy_here_off", "On-site buying is off right now.");
  if (openSeaPaused(nowS * 1000)) return err(503, "paused", "On-site buying is paused for a short time.");
  const r = await getNft(q, slug, tokenId);
  if (!r || !r.for_sale || !(r.chain in CHAIN_IDS)) return err(404, "not_for_sale", "That NFT agent isn't listed for sale in our snapshot.");
  if (r.seller && String(r.seller).toLowerCase() === buyer.toLowerCase()) return err(400, "own_listing", "That's your own listing.");
  let maxWei = big(r.price_wei); const exp = inp.expected_price_wei != null && inp.expected_price_wei !== "" ? big(inp.expected_price_wei) : 0n; if (exp > 0n && exp < maxWei) maxWei = exp;
  if (maxWei <= 0n) return err(409, "no_price", "No price on file.");
  if (!(await takeFulfillSlot(q, nowS, Math.min(Number(env.OSFUL_PER_MIN) || FULFILL_PER_MIN, 100)))) return err(429, "busy", "Lots of people are buying right now. Try again in a minute, or use Buy on OpenSea.", { retry_after: 60 });
  // 1) the current best listing for this token (a read call), so we use a live order hash
  const bl = await osFetch(env, "/api/v2/listings/collection/" + encodeURIComponent(slug) + "/nfts/" + encodeURIComponent(tokenId) + "/best");
  if (bl.status === 429) return err(429, "busy", "OpenSea is busy. Try again in a minute.", { retry_after: 60 });
  const lst = bl.ok && bl.j ? (Array.isArray(bl.j.listings) ? bl.j.listings[0] : bl.j) : null;
  const cur = lst?.price?.current;
  if (!lst || !/^0x[0-9a-fA-F]{64}$/.test(String(lst.order_hash || ""))) return err(409, "not_available", "This listing isn't available any more. The page will update shortly.");
  if (!cur || String(cur.currency).toUpperCase() !== "ETH" || Number(cur.decimals) !== 18 || !/^\d{1,30}$/.test(String(cur.value))) return err(409, "not_eth", "This listing isn't priced in ETH, so it can't be bought here.");
  const proto = String(lst.protocol_address || SEAPORT); if (proto.toLowerCase() !== SEAPORT.toLowerCase()) return err(409, "not_seaport_1_6", "This listing uses a different Seaport version.");
  const livePrice = big(cur.value); if (livePrice > maxWei) return err(409, "price_changed", "The price changed to " + formatEth(livePrice) + " ETH. Reload the page to see it.", { price_eth: formatEth(livePrice) });
  // 2) the fulfillment transaction for this buyer (the rate-limited call)
  const f = await osFetch(env, "/api/v2/listings/fulfillment_data", { method: "POST", body: JSON.stringify({ listing: { hash: lst.order_hash, chain: r.chain, protocol_address: SEAPORT }, fulfiller: { address: getAddress(buyer) } }) });
  if (f.status === 429) return err(429, "busy", "OpenSea is busy. Try again in a minute.", { retry_after: 60 });
  if (!f.ok) return err(502, "opensea_error", "OpenSea couldn't prepare this purchase (" + (f.status || "no answer") + "). Use Buy on OpenSea instead.");
  const tx = f.j?.fulfillment_data?.transaction;
  const chk = checkFulfillment(tx, { contract: r.contract, token_id: tokenId, chainId: CHAIN_IDS[r.chain], buyer, maxWei });
  if (!chk.ok) return err(502, "unsafe_or_unsupported", "We couldn't verify this purchase (" + chk.why + "), so we didn't offer it. Use Buy on OpenSea instead.", { why: chk.why });
  const data = encodeFunctionData({ abi: FULFILL_ABI, functionName: chk.fn as any, args: chk.args as any });
  return { status: 200, body: {
    tx: { chainId: CHAIN_IDS[r.chain], to: SEAPORT, value: "0x" + chk.total.toString(16), data },
    price_eth: formatEth(chk.total), chain: r.chain, contract: r.contract, token_id: tokenId, name: r.name, seller: chk.offerer, buyer: getAddress(buyer), order_hash: lst.order_hash,
    fee: "none: the Commons adds no fee. You pay the listed price plus network gas; OpenSea's own marketplace and creator fees are already inside the price.",
    note: "Send this from your own wallet on " + (r.chain === "base" ? "Base" : "Ethereum") + ". Nothing is sent until you confirm in your wallet. Seaport sends the token to you and pays the seller in one step. Listings can sell or be cancelled at any moment; if so the transaction fails and you only pay gas.",
  } };
}
