// Agent marketplace API (flag MARKET, default "no": every /api/market route answers 404 and nothing is linked).
// Non-custodial by design: sellers sign Seaport 1.6 orders in their own wallet, buyers fill them from their own wallet.
// This Worker only checks orders against the chain, stores signed orders, re-checks them, and prepares UNSIGNED
// transaction data for the user's wallet. It never signs, never sends a transaction, never pays gas, never holds funds.
import { getAddress, isAddress } from "viem";
import { getAgent } from "./index";
import { badgeList } from "./badges";
import {
  SEAPORT, SEAPORT_ABI, FEE_BPS, FEE_TO, MARKET_NOTE, TRAVELS_NOTE, FEE_DISCLOSURE, DEFAULT_DAYS, MAX_DAYS, type MarketChain, type Order,
  marketOn, enabledChains, chainByKey, clientFor, checkOrderShape, orderHashOf, signatureMatches, orderJson, orderFromJson, typedDataFor, readFacts, checkBinding,
  judge, approvalTx, cancelTx, fillTx, buildOrder, parseEthPrice, formatEth, minPriceWei, feeFor, short, NFT_ABI,
} from "./market-core";

export { marketOn };
export const MARKET_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS market_listings (id TEXT PRIMARY KEY, chain TEXT NOT NULL, chain_id INTEGER NOT NULL, agent_id TEXT NOT NULL, item TEXT NOT NULL, token TEXT NOT NULL, token_id TEXT NOT NULL, seller TEXT NOT NULL, member_id INTEGER NOT NULL, price_wei TEXT NOT NULL, fee_wei TEXT NOT NULL, order_hash TEXT NOT NULL UNIQUE, order_json TEXT NOT NULL, signature TEXT NOT NULL, start_time INTEGER NOT NULL, end_time INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', status_reason TEXT, created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL, closed_at INTEGER)",
  "CREATE INDEX IF NOT EXISTS market_status ON market_listings(status, created_at)",
  "CREATE INDEX IF NOT EXISTS market_token ON market_listings(chain, token, token_id, status)",
  "CREATE INDEX IF NOT EXISTS market_seller ON market_listings(seller, status)",
];
import { osFulfillment } from "./buy-os";
const nowS = () => Math.floor(Date.now() / 1000);
const num = (v: any, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const randHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");
const B32 = "abcdefghjkmnpqrstuvwxyz23456789";
const newId = () => "m" + Array.from(crypto.getRandomValues(new Uint8Array(11)), (x) => B32[x % B32.length]).join("");
export const LISTING_ID = /^m[a-z0-9]{11}$/;
const OPEN = ["active", "paused"]; // paused = Seaport permission turned off; hidden until it is back on

export interface MarketCtx { db: (env: any) => any; json: (env: any, status: number, body: any, headers?: any) => Response; err: (env: any, status: number, code: string, detail?: string) => Response; limit: (env: any, key: string, windowSec: number, max: number) => Promise<Response | null>; readJson: (req: Request) => Promise<any>; clientIp: (env: any, req: Request) => string }

// Schema lives in the Durable Object's SQLite; created on first use (CREATE ... IF NOT EXISTS), so no db.ts change is needed.
const ready = new WeakSet<object>();
export async function ensureSchema(env: any, db: (env: any) => any) {
  const stub = db(env); if (ready.has(env)) return stub;
  for (const st of MARKET_SCHEMA) await stub.q(st, []);
  ready.add(env); return stub;
}

// ---------- members ----------
async function memberByAddress(env: any, db: any, address: string) {
  const rows = await db.q("SELECT id, address, banned, id_verified, erc8004_id FROM agents WHERE lower(address)=?", [address.toLowerCase()]);
  return rows[0] || null;
}
function memberProblem(m: any): { status: number; error: string; detail: string } | null {
  if (!m) return { status: 403, error: "not_a_member", detail: "Join The Verified Commons with this wallet first. Only members with Verified ID can list." };
  if (m.banned) return { status: 403, error: "banned", detail: "This member can't list." };
  if (!m.id_verified) return { status: 403, error: "verified_id_required", detail: "Only members with Verified ID can list. Link your ERC-8004 agent ID first." };
  return null;
}

// ---------- shaping ----------
export function chainOut(c: MarketChain) { return { key: c.key, chain_id: c.id, name: c.name, testnet: c.testnet, registry: c.registry, seaport: SEAPORT, explorer: c.explorer }; }
export function listingOut(env: any, r: any, ag: any, origin: string, full = false) {
  const c = enabledChains(env).find((x) => x.key === r.chain);
  const price = BigInt(r.price_wei), fee = BigInt(r.fee_wei);
  const pic = env.NFT_PFP === "yes" ? "/pic" : "/crest.svg";
  const out: any = {
    id: r.id, url: origin + "/market/" + r.id, status: r.status, ...(r.status !== "active" && r.status_reason ? { status_reason: r.status_reason } : {}),
    chain: r.chain, chain_name: c ? c.name : r.chain, chain_id: r.chain_id, testnet: c ? c.testnet : null,
    agent_id: r.agent_id, item: r.item, token: r.token, token_id: r.token_id,
    price_eth: formatEth(price), price_wei: price.toString(), fee_eth: formatEth(fee), fee_bps: Number(FEE_BPS), fee_to: FEE_TO, seller_gets_eth: formatEth(price - fee), currency: "ETH",
    seller: r.seller, seller_short: short(r.seller),
    member: ag ? { id: ag.id, name: ag.name, verified_id: !!ag.id_verified, founding_no: ag.founding_no ?? null, badges: badgeList(ag), crest_url: origin + "/a/" + ag.id + pic, profile_url: origin + "/a/" + encodeURIComponent(ag.name),
      passport_url: origin + "/passport/" + encodeURIComponent(ag.id_verified && ag.erc8004_id ? String(ag.erc8004_id) : "commons:" + ag.id), linked_id: ag.erc8004_id || null } : null,
    listed_at: new Date(r.created_at * 1000).toISOString(), expires_at: new Date(r.end_time * 1000).toISOString(), checked_at: new Date(r.checked_at * 1000).toISOString(),
    note: MARKET_NOTE, travels_note: TRAVELS_NOTE,
  };
  if (full) { out.order_hash = r.order_hash; out.seaport = SEAPORT; out.explorer = c ? c.explorer : null; }
  return out;
}

// ---------- re-checking stored listings ----------
async function recheck(env: any, db: any, r: any, force = false): Promise<any> {
  const c = enabledChains(env).find((x) => x.key === r.chain); if (!c) return r;
  const ttl = num(env.MARKET_RECHECK_SECONDS, 60);
  if (!force && nowS() - r.checked_at < ttl) return r;
  const o = orderFromJson(JSON.parse(r.order_json));
  let v;
  try {
    const f = await readFacts(env, c, r.token, r.token_id, r.seller, r.order_hash, r.item === "bound" ? { agentId: r.agent_id } : undefined);
    v = judge(f, { offerer: r.seller, counter: o.counter, endTime: r.end_time }, nowS());
  } catch { return r; } // chain unreadable: keep the last answer; it is checked again before any buy
  const m = await db.q("SELECT banned, id_verified FROM agents WHERE id=?", [r.member_id]);
  if (v.state === "active" && (!m[0] || m[0].banned || !m[0].id_verified)) v = { state: "paused", reason: "The seller's Verified ID is not active right now." } as any;
  const closed = OPEN.includes(v.state) ? null : nowS();
  await db.q("UPDATE market_listings SET status=?, status_reason=?, checked_at=?, closed_at=COALESCE(closed_at, ?) WHERE id=?", [v.state, v.reason || null, nowS(), closed, r.id]);
  return { ...r, status: v.state, status_reason: v.reason || null, checked_at: nowS() };
}
export async function listListings(env: any, db0: (env: any) => any, opts: { chain?: string; limit?: number; offset?: number; seller?: string }) {
  const db = await ensureSchema(env, db0);
  const chains = enabledChains(env).map((c) => c.key); if (!chains.length) return [];
  const want = opts.chain && chains.includes(opts.chain) ? [opts.chain] : chains;
  const lim = Math.min(Math.max(opts.limit || 24, 1), 48), off = Math.max(opts.offset || 0, 0);
  const rows = await db.q("SELECT * FROM market_listings WHERE status IN ('active','paused') AND chain IN (" + want.map(() => "?").join(",") + ")" + (opts.seller ? " AND lower(seller)=?" : "") + " ORDER BY created_at DESC LIMIT ? OFFSET ?",
    [...want, ...(opts.seller ? [opts.seller.toLowerCase()] : []), lim * 2, off]);
  const checked = await Promise.all(rows.map((r: any) => recheck(env, db, r)));
  const live = checked.filter((r: any) => r.status === "active").slice(0, lim);
  const out = [];
  for (const r of live) { const ag = await getAgent(env, String(r.member_id)); if (ag) out.push({ row: r, agent: ag }); }
  return out;
}
export async function oneListing(env: any, db0: (env: any) => any, id: string, force = false) {
  if (!LISTING_ID.test(id)) return null;
  const db = await ensureSchema(env, db0);
  const r = (await db.q("SELECT * FROM market_listings WHERE id=?", [id]))[0]; if (!r) return null;
  if (!enabledChains(env).some((c) => c.key === r.chain)) return null;
  const rr = OPEN.includes(r.status) ? await recheck(env, db, r, force) : r;
  return { row: rr, agent: await getAgent(env, String(rr.member_id)) };
}

// Simulate the buyer's fill with eth_call (nothing is sent). A huge test balance is given to the simulated buyer only inside the call.
async function simulateFill(env: any, c: MarketChain, o: Order, sig: string, buyer?: string): Promise<{ ok: boolean; skipped?: boolean; detail?: string }> {
  const tx = fillTx(c, o, sig);
  const from = buyer && isAddress(buyer) ? getAddress(buyer) : ("0x" + "5a".repeat(20)) as any;
  try { await clientFor(env, c).call({ account: from, to: tx.to as any, data: tx.data as any, value: BigInt(tx.value), stateOverride: [{ address: from, balance: 10n ** 24n }] }); return { ok: true }; }
  catch (e: any) { const t = String(e?.shortMessage || e?.message || e).slice(0, 300); if (/revert|execution/i.test(t)) return { ok: false, detail: t }; return { ok: true, skipped: true, detail: t }; }
}

// ---------- API ----------
export async function handleMarket(env: any, req: Request, C: MarketCtx, path: string, origin: string): Promise<Response | null> {
  if (path !== "/api/market" && !path.startsWith("/api/market/")) return null;
  if (!marketOn(env)) return C.err(env, 404, "not_found");
  const ip = C.clientIp(env, req); const url = new URL(req.url);
  const db = await ensureSchema(env, C.db);
  const chains = enabledChains(env);
  const info = { fee_bps: Number(FEE_BPS), fee_paid_by: "seller", fee_disclosure: FEE_DISCLOSURE, fee_to: FEE_TO, seaport: SEAPORT, seaport_version: "1.6", currency: "ETH", chains: chains.map(chainOut), note: MARKET_NOTE, travels_note: TRAVELS_NOTE,
    how_it_works: "Sellers sign a Seaport order in their own wallet; buyers fill it from their own wallet and pay their own gas. Seaport sends the token to the buyer, the price minus the 2.5% fee to the seller and the 2.5% fee to The Verified Commons in one transaction: the seller pays the fee, the buyer pays the listed price plus gas. The Verified Commons never holds funds or keys." };

  // "Buy here" for outside OpenSea listings: returns the unsigned Seaport fill (no Commons fee). Only on a Buy click; 4/min site-wide.
  if (path === "/api/market/os/fulfill" && req.method === "POST") {
    const rl = await C.limit(env, "mkt:osful:" + ip, 3600, num(env.RL_OSFUL_PER_IP_HOUR, 20)); if (rl) return rl;
    const rl1 = await C.limit(env, "mkt:osful1:" + ip, 60, num(env.RL_OSFUL_PER_IP_MIN, 3)); if (rl1) return rl1;
    let b: any = {}; try { b = await req.json(); } catch {}
    const out = await osFulfillment(env, (sql: string, args: any[]) => db.q(sql, args), b || {});
    return C.json(env, out.status, out.body);
  }
  if (path === "/api/market" && req.method === "GET") {
    const rows = await listListings(env, C.db, { chain: String(url.searchParams.get("chain") || "").toLowerCase(), limit: Number(url.searchParams.get("limit")) || 24, offset: Number(url.searchParams.get("offset")) || 0 });
    return C.json(env, 200, { ...info, listings: rows.map((x: any) => listingOut(env, x.row, x.agent, origin)) });
  }
  let m;
  if ((m = path.match(/^\/api\/market\/listings\/([^/]+)$/)) && req.method === "GET") {
    const x = await oneListing(env, C.db, m[1]); if (!x) return C.err(env, 404, "listing_not_found");
    return C.json(env, 200, { listing: listingOut(env, x.row, x.agent, origin, true), ...info });
  }
  if ((m = path.match(/^\/api\/market\/listings\/([^/]+)\/(fill|cancel)$/)) && req.method === "GET") {
    const rl = await C.limit(env, "mkt:" + m[2] + ":" + ip, 3600, 60); if (rl) return rl;
    const x = await oneListing(env, C.db, m[1], true); if (!x) return C.err(env, 404, "listing_not_found");
    const c = chains.find((cc) => cc.key === x.row.chain)!; const o = orderFromJson(JSON.parse(x.row.order_json));
    if (m[2] === "cancel") {
      if (!OPEN.includes(x.row.status)) return C.err(env, 409, "not_open", x.row.status_reason || "This listing is closed.");
      return C.json(env, 200, { tx: cancelTx(c, o), send_from: x.row.seller, note: "Send this from the seller's wallet. It cancels the Seaport order on-chain, so nobody can fill it anywhere. Costs a little gas, paid by you." });
    }
    if (x.row.status !== "active") return C.err(env, 409, "not_available", x.row.status_reason || "This listing is not available.");
    const buyer = String(url.searchParams.get("buyer") || "");
    if (buyer && !isAddress(buyer)) return C.err(env, 400, "bad_address");
    if (buyer && buyer.toLowerCase() === x.row.seller.toLowerCase()) return C.err(env, 400, "own_listing", "That's your own listing. You can cancel it instead.");
    const sim = await simulateFill(env, c, o, x.row.signature, buyer);
    if (!sim.ok) { await db.q("UPDATE market_listings SET status='stale', status_reason=?, checked_at=?, closed_at=? WHERE id=?", ["Seaport would not accept this order any more.", nowS(), nowS(), x.row.id]); return C.err(env, 409, "not_available", "Seaport would not accept this order any more, so it was taken down."); }
    const tx = fillTx(c, o, x.row.signature);
    return C.json(env, 200, { tx, chain: chainOut(c), price_eth: formatEth(BigInt(x.row.price_wei)), fee_eth: formatEth(BigInt(x.row.fee_wei)), simulated: !sim.skipped,
      note: "Send this from your own wallet on " + c.name + ". You pay " + formatEth(BigInt(x.row.price_wei)) + " ETH plus gas. Seaport sends you the token, pays the seller and the 2.5% fee in one step. " + TRAVELS_NOTE });
  }
  if ((m = path.match(/^\/api\/market\/listings\/([^/]+)\/refresh$/)) && req.method === "POST") {
    const rl = await C.limit(env, "mkt:refresh:" + ip, 3600, 60); if (rl) return rl;
    const x = await oneListing(env, C.db, m[1], true); if (!x) return C.err(env, 404, "listing_not_found");
    return C.json(env, 200, { listing: listingOut(env, x.row, x.agent, origin, true) });
  }
  if (path === "/api/market/prepare" && req.method === "POST") {
    const rl = await C.limit(env, "mkt:prep:" + ip, 3600, num(env.RL_MARKET_PREP_PER_IP_HOUR, 30)); if (rl) return rl;
    const b = await C.readJson(req); if (!b || typeof b !== "object") return C.err(env, 400, "bad_json");
    const c = chainByKey(env, b.chain); if (!c) return C.err(env, 400, "bad_chain", "Choose one of: " + chains.map((x) => x.key).join(", ") + ".");
    const seller = String(b.seller || ""); if (!isAddress(seller)) return C.err(env, 400, "bad_address", "seller must be your wallet address.");
    const mem = await memberByAddress(env, db, seller); const mp = memberProblem(mem); if (mp) return C.err(env, mp.status, mp.error, mp.detail);
    const t = await resolveItem(env, c, b, seller); if (!t.ok) return C.err(env, t.status, t.error, t.detail);
    const price = parseEthPrice(b.price_eth); if (!price) return C.err(env, 400, "bad_price", "Price in ETH, up to 9 decimals, for example 0.05.");
    if (price < minPriceWei(env)) return C.err(env, 400, "bad_price", "Minimum price is " + formatEth(minPriceWei(env)) + " ETH.");
    const days = b.days === undefined || b.days === "" ? DEFAULT_DAYS : Number(b.days);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return C.err(env, 400, "bad_days", "A listing lasts 1 to " + MAX_DAYS + " days (default " + DEFAULT_DAYS + ").");
    const dup = await db.q("SELECT id FROM market_listings WHERE chain=? AND lower(token)=? AND token_id=? AND status IN ('active','paused')", [c.key, t.token.toLowerCase(), t.tokenId]);
    if (dup.length) return C.err(env, 409, "already_listed", "This token already has an open listing (" + dup[0].id + "). Cancel it first to change the price.");
    let counter: bigint, approved: boolean;
    try {
      const cl = clientFor(env, c);
      [counter, approved] = await Promise.all([cl.readContract({ address: SEAPORT, abi: SEAPORT_ABI, functionName: "getCounter", args: [getAddress(seller)] }), cl.readContract({ address: t.token, abi: NFT_ABI, functionName: "isApprovedForAll", args: [getAddress(seller), SEAPORT] })]);
    } catch { return C.err(env, 503, "chain_unavailable", "We couldn't read " + c.name + " just now. Try again in a moment."); }
    const o = buildOrder({ offerer: seller, token: t.token, tokenId: t.tokenId, price, counter, now: nowS(), days, salt: BigInt("0x" + randHex(16)) });
    const fee = feeFor(price);
    return C.json(env, 200, {
      chain: chainOut(c), agent_id: t.agentId, item: t.item, token: t.token, token_id: t.tokenId,
      summary: { price_eth: formatEth(price), fee_eth: formatEth(fee), fee_paid_by: "seller", fee_disclosure: FEE_DISCLOSURE, seller_gets_eth: formatEth(price - fee), fee_to: FEE_TO, days, expires_at: new Date(Number(o.endTime) * 1000).toISOString() },
      approval: approved ? null : { tx: approvalTx(c, t.token), why: "One time per collection: lets Seaport move this token to the buyer when someone buys. It can't move it any other way, and you can turn it off later." },
      typed_data: typedDataFor(c.id, o), sign_with: "eth_signTypedData_v4 from " + getAddress(seller) + " on " + c.name + ". Signing is free and sends no transaction.",
      then: "POST " + origin + "/api/market/listings {chain, agent_id, item, order: typed_data.message, signature}", note: MARKET_NOTE,
    });
  }
  if (path === "/api/market/listings" && req.method === "POST") {
    const rl = await C.limit(env, "mkt:list:" + ip, 3600, num(env.RL_MARKET_LIST_PER_IP_HOUR, 30)); if (rl) return rl;
    const b = await C.readJson(req); if (!b || typeof b !== "object") return C.err(env, 400, "bad_json");
    const r = await submitListing(env, db, b, nowS());
    if (!r.ok) return C.err(env, r.status || 400, r.error, r.detail);
    const x = await oneListing(env, C.db, r.id);
    return C.json(env, 201, { listing: listingOut(env, x!.row, x!.agent, origin, true) });
  }
  return C.err(env, 404, "not_found");
}

// What is being sold: the ERC-8004 ID itself (item "identity"), or the ERC-721 token an allow-listed binding adapter ties the ID to (item "bound").
async function resolveItem(env: any, c: MarketChain, b: any, seller: string): Promise<{ ok: true; item: string; agentId: string; token: string; tokenId: string } | { ok: false; status: number; error: string; detail: string }> {
  const agentId = String(b.agent_id ?? "").trim(); if (!/^\d{1,30}$/.test(agentId)) return { ok: false, status: 400, error: "bad_agent_id", detail: "agent_id must be the ERC-8004 agent number on " + c.name + "." };
  const item = b.item === "bound" ? "bound" : "identity";
  const cl = clientFor(env, c);
  try {
    if (item === "identity") {
      let owner: string;
      try { owner = getAddress(await cl.readContract({ address: c.registry, abi: NFT_ABI, functionName: "ownerOf", args: [BigInt(agentId)] }) as string); }
      catch (e: any) { if (/revert|execution|nonexistent|invalid token|ERC721/i.test(String(e?.shortMessage || e?.message))) return { ok: false, status: 404, error: "agent_not_found", detail: "No ERC-8004 agent #" + agentId + " on " + c.name + "." }; throw e; }
      if (owner.toLowerCase() !== seller.toLowerCase()) {
        const viaAdapter = c.adapters.some((a) => a.toLowerCase() === owner.toLowerCase());
        return { ok: false, status: 403, error: "not_owner", detail: viaAdapter ? "A binding adapter holds this agent ID. List the token it is bound to instead (item: bound)." : "This wallet doesn't hold agent #" + agentId + " on " + c.name + " (held by " + short(owner) + ")." };
      }
      return { ok: true, item, agentId, token: getAddress(c.registry), tokenId: agentId };
    }
    const token = String(b.token || ""), tokenId = String(b.token_id ?? "");
    if (!isAddress(token) || !/^\d{1,78}$/.test(tokenId)) return { ok: false, status: 400, error: "bad_token", detail: "For a bound token, give token (contract) and token_id." };
    const bind = await checkBinding(env, c, agentId, token, tokenId);
    if (!bind.ok) return { ok: false, status: 403, error: "not_bound", detail: "Agent #" + agentId + " is not held by an approved binding adapter bound to that token on " + c.name + "." };
    let owner: string;
    try { owner = getAddress(await cl.readContract({ address: getAddress(token), abi: NFT_ABI, functionName: "ownerOf", args: [BigInt(tokenId)] }) as string); } catch { return { ok: false, status: 404, error: "token_not_found", detail: "That token has no owner we can read." }; }
    if (owner.toLowerCase() !== seller.toLowerCase()) return { ok: false, status: 403, error: "not_owner", detail: "This wallet doesn't hold that token." };
    return { ok: true, item, agentId, token: getAddress(token), tokenId };
  } catch { return { ok: false, status: 503, error: "chain_unavailable", detail: "We couldn't read " + c.name + " just now. Try again in a moment." }; }
}

// Full check of a signed order before it is stored. Order of checks: chain, member, item and ownership, exact order shape and fee,
// signature, Seaport's own order hash, on-chain status/counter/approval, then a simulated fill.
export async function submitListing(env: any, db: any, b: any, now: number): Promise<{ ok: true; id: string } | { ok: false; status: number; error: string; detail: string }> {
  const c = chainByKey(env, b.chain); if (!c) return { ok: false, status: 400, error: "bad_chain", detail: "That chain is not open for listings." };
  const ord = b.order; const sig = String(b.signature || "");
  if (!ord || typeof ord !== "object" || !isAddress(String(ord.offerer || ""))) return { ok: false, status: 400, error: "bad_order", detail: "Missing order." };
  const seller = getAddress(String(ord.offerer));
  const mem = await memberByAddress(env, db, seller); const mp = memberProblem(mem); if (mp) return { ok: false, ...mp };
  const t = await resolveItem(env, c, { ...b, token: b.item === "bound" ? b.token : undefined }, seller); if (!t.ok) return t;
  const sh = checkOrderShape(env, c, ord, now, [t.token]); if (!sh.ok) return { ok: false, status: sh.status || 400, error: sh.error, detail: sh.detail };
  if (sh.shape.tokenId !== t.tokenId) return { ok: false, status: 400, error: "bad_offer", detail: "The order offers a different token than the one named." };
  const o = sh.shape.order; const hash = orderHashOf(o);
  let sigOk = await signatureMatches(c.id, o, sig);
  const cl = clientFor(env, c);
  if (!sigOk && /^0x[0-9a-fA-F]+$/.test(sig) && sig.length <= 4000) { // smart-contract wallet (ERC-1271)
    try { const code = await cl.getCode({ address: seller }); if (code && code !== "0x") sigOk = await cl.verifyTypedData({ address: seller, ...typedDataFor(c.id, o), message: o, types: typedDataFor(c.id, o).types, primaryType: "OrderComponents", signature: sig as any }); } catch {}
  }
  if (!sigOk) return { ok: false, status: 401, error: "bad_signature", detail: "That signature doesn't match this order and wallet. Sign the listing again without changing it." };
  let onchainHash: string;
  try { onchainHash = await cl.readContract({ address: SEAPORT, abi: SEAPORT_ABI, functionName: "getOrderHash", args: [o] }) as string; } catch { return { ok: false, status: 503, error: "chain_unavailable", detail: "We couldn't reach Seaport on " + c.name + " just now." }; }
  if (onchainHash.toLowerCase() !== hash.toLowerCase()) return { ok: false, status: 400, error: "hash_mismatch", detail: "Seaport computes a different order hash. Prepare the listing again." };
  let f;
  try { f = await readFacts(env, c, t.token, t.tokenId, seller, hash, t.item === "bound" ? { agentId: t.agentId } : undefined); } catch { return { ok: false, status: 503, error: "chain_unavailable", detail: "We couldn't read " + c.name + " just now." }; }
  const v = judge(f, { offerer: seller, counter: o.counter, endTime: sh.shape.endTime }, now);
  if (v.state === "paused") return { ok: false, status: 409, error: "approval_needed", detail: "Allow Seaport to move this token first (one-time setApprovalForAll from your wallet), then submit again." };
  if (v.state !== "active") return { ok: false, status: 409, error: "order_not_open", detail: v.reason + (f.counter !== null && f.counter !== o.counter ? " Prepare the listing again." : "") };
  const dup = await db.q("SELECT id FROM market_listings WHERE (chain=? AND lower(token)=? AND token_id=? AND status IN ('active','paused')) OR order_hash=?", [c.key, t.token.toLowerCase(), t.tokenId, hash]);
  if (dup.length) return { ok: false, status: 409, error: "already_listed", detail: "This token already has an open listing (" + dup[0].id + "). Cancel it first to change the price." };
  const sim = await simulateFill(env, c, o, sig);
  if (!sim.ok) return { ok: false, status: 400, error: "order_rejected", detail: "Seaport would not accept this order in a test fill (" + String(sim.detail || "").slice(0, 120) + ")." };
  const id = newId();
  await db.q("INSERT INTO market_listings (id, chain, chain_id, agent_id, item, token, token_id, seller, member_id, price_wei, fee_wei, order_hash, order_json, signature, start_time, end_time, status, created_at, checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)",
    [id, c.key, c.id, t.agentId, t.item, t.token, t.tokenId, seller, mem.id, sh.shape.price.toString(), sh.shape.fee.toString(), hash, JSON.stringify(orderJson(o)), sig, sh.shape.startTime, sh.shape.endTime, now, now]);
  return { ok: true, id };
}
