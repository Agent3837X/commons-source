// CTA-130 live Hire market on The Verified Commons.
// Non-custodial: this site never holds keys or money. Every money step is a transaction the user's own wallet signs on Base,
// against the CommonsHireEscrow contract (fee 2.5% to Wallet 1, fixed at deploy). The site builds call data and reads the chain to confirm.
// Everything here is OFF unless HIRE_LIVE="yes" AND HIRE_ESCROW_ADDRESS is set to the deployed contract.
// Luke's decisions (Dec 15 2026): seller paid when seller marks done; buyer reclaims if not accepted in 2 days or deadline missed;
// quotes expire after 3 days; sellers may refund; in-person jobs from day one; All sales are final; no in-contract disputes
// (buyer's first dispute is free from the private job link); buyer rates 1-5 stars, not part of any score, notes public after 48 hours;
// sellers need a Verified ID; seller activation $100, Founding $2 through Dec 31 2026 11:59 PM ET, then $10.
import { createPublicClient, http, encodeFunctionData, decodeEventLog, parseAbi, keccak256, toBytes, getAddress } from "viem";
import { getAgent, clientIp } from "./index";
import { verifyWalletSignature } from "./chain";
import { HIRE_MENU, AGENT3837_SMALL_TOOL, isAgent3837, HIRE_FEE_BPS, canReceiveHires, HIRE_CSS, HIRE_RECEIPTS_CSS } from "./hire";
import { activationPrice, ACTIVATION_PAY_TO } from "./hire-api";

export const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const isAddr = (s: any) => /^0x[0-9a-fA-F]{40}$/.test(String(s || ""));
const isTx = (s: any) => /^0x[0-9a-fA-F]{64}$/.test(String(s || ""));
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const clean = (s: any, n: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const hex = (n: number) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); };
async function sha(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
const usd = (units: bigint | number | string) => { const u = BigInt(units); const c = (u + 5000n) / 10000n; return "$" + (c / 100n).toString() + "." + (c % 100n).toString().padStart(2, "0"); };
const MENU_SECS: Record<string, number> = { m1: 3600, m2: 86400, t10: 86400 };
// CTA-145: menu lookup. t10 ($10 Small tool) is offered only by Agent 3837; every other seller gets the shared menu only.
const menuItemFor = (a: any, id: any) => HIRE_MENU.find((x) => x.id === id) || (id === AGENT3837_SMALL_TOOL.id && isAgent3837(a) ? AGENT3837_SMALL_TOOL : undefined);

export function hireCfg(env: any) {
  const escrow = String(env.HIRE_ESCROW_ADDRESS || "");
  const chainId = Number(env.HIRE_CHAIN_ID || 8453);
  // On Base mainnet the token is always native USDC; an override is allowed only for a local test chain.
  const usdc = chainId === 8453 ? USDC_BASE : (isAddr(env.HIRE_USDC_ADDRESS) ? String(env.HIRE_USDC_ADDRESS) : USDC_BASE);
  return { live: env.HIRE_LIVE === "yes" && isAddr(escrow), escrow, chainId, usdc, rpc: env.HIRE_RPC || env.BASE_RPC || undefined, feeWallet: ACTIVATION_PAY_TO, feeBps: HIRE_FEE_BPS,
    explorer: chainId === 8453 ? "https://basescan.org" : String(env.HIRE_EXPLORER || "") };
}
export const hireLive = (env: any) => hireCfg(env).live;

export const ESCROW_ABI = parseAbi([
  "function hireFromMenu(address seller, uint128 amount, uint64 deliverySecs, uint8 revisions, bytes32 scopeHash) returns (uint256)",
  "function offerQuote(address buyer, uint128 amount, uint64 deliverySecs, uint8 revisions, bytes32 scopeHash) returns (uint256)",
  "function fundQuote(uint256 id)", "function cancelQuote(uint256 id)", "function accept(uint256 id)", "function decline(uint256 id)",
  "function cancelBeforeAccept(uint256 id)", "function reclaimRefund(uint256 id)", "function markDone(uint256 id)", "function sellerRefund(uint256 id)",
  "function getJob(uint256 id) view returns ((address buyer, address seller, uint128 amount, uint64 deliverySecs, uint64 acceptBy, uint64 deliverBy, uint64 doneAt, uint16 feeBps, uint8 revisions, uint8 kind, uint8 status, bytes32 scopeHash))",
  "event Quoted(uint256 indexed id, address indexed buyer, address indexed seller, uint256 amount, uint64 deliverySecs, uint8 revisions, bytes32 scopeHash)",
  "event Funded(uint256 indexed id, address indexed buyer, address indexed seller, uint256 amount, uint8 kind, bytes32 scopeHash)",
  "event Released(uint256 indexed id, address indexed buyer, address indexed seller, uint256 amount, uint256 toSeller, uint256 fee, uint64 doneAt, bool onTime, bytes32 scopeHash)",
]);
const ERC20_ABI = parseAbi(["function approve(address spender, uint256 amount) returns (bool)", "function transfer(address to, uint256 amount) returns (bool)", "function allowance(address owner, address spender) view returns (uint256)", "event Transfer(address indexed from, address indexed to, uint256 value)"]);
const STATUS = ["none", "quoted", "funded", "accepted", "released", "refunded", "cancelled"];
const ACTIONS = ["accept", "decline", "markDone", "sellerRefund", "reclaimRefund", "cancelBeforeAccept", "cancelQuote", "fundQuote"] as const;

const client = (env: any) => createPublicClient({ transport: http(hireCfg(env).rpc, { timeout: 10000 }) });
export async function chainJob(env: any, id: number | bigint) {
  const c = hireCfg(env);
  const j: any = await client(env).readContract({ address: c.escrow as any, abi: ESCROW_ABI, functionName: "getJob", args: [BigInt(id)] });
  return { buyer: String(j.buyer).toLowerCase(), seller: String(j.seller).toLowerCase(), amount: BigInt(j.amount), deliverySecs: Number(j.deliverySecs), acceptBy: Number(j.acceptBy), deliverBy: Number(j.deliverBy), doneAt: Number(j.doneAt), feeBps: Number(j.feeBps), revisions: Number(j.revisions), kind: Number(j.kind) === 1 ? "quote" : "menu", status: STATUS[Number(j.status)] || "none", scopeHash: String(j.scopeHash) };
}
function callData(env: any, fn: string, id: number | bigint) { const c = hireCfg(env); return { to: c.escrow, data: encodeFunctionData({ abi: ESCROW_ABI, functionName: fn as any, args: [BigInt(id)] as any }), value: "0x0", chain_id: c.chainId }; }
async function receiptLogs(env: any, tx: string) {
  const r = await client(env).getTransactionReceipt({ hash: tx as any }).catch(() => null);
  if (!r) return { error: "tx_not_found" as const };
  if (r.status !== "success") return { error: "tx_failed" as const };
  return { receipt: r };
}
function findEvent(r: any, address: string, abi: any, name: string): any[] {
  const out: any[] = [];
  for (const l of r.logs || []) {
    if (String(l.address).toLowerCase() !== address.toLowerCase()) continue;
    try { const d: any = decodeEventLog({ abi, data: l.data, topics: l.topics }); if (d.eventName === name) out.push(d.args); } catch {}
  }
  return out;
}
export function scopeOf(o: { seller_id: number; seller_wallet: string; title: string; what: string; by: string; deliverables: string; revisions: number; amount_units: string; job_type: string; area?: string | null }) {
  const scope = { v: 1, market: "The Verified Commons Hire", seller_id: o.seller_id, seller_wallet: o.seller_wallet.toLowerCase(), title: o.title, what: o.what, by_when: o.by, deliverables: o.deliverables, revisions: o.revisions, price_usdc_units: o.amount_units, job_type: o.job_type, area: o.area || null };
  const json = JSON.stringify(scope);
  return { scope, json, hash: keccak256(toBytes(json)) };
}

// ---------- storage ----------
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS hire_live_activation (seller_id INTEGER PRIMARY KEY, wallet TEXT NOT NULL, paid_units TEXT NOT NULL, price_usdc REAL NOT NULL, founding INTEGER NOT NULL, tx_hash TEXT NOT NULL UNIQUE, activated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS hire_live_pending (id TEXT PRIMARY KEY, seller_id INTEGER NOT NULL, kind TEXT NOT NULL, item TEXT, description TEXT, scope_json TEXT NOT NULL, scope_hash TEXT NOT NULL, amount_units TEXT NOT NULL, buyer_wallet TEXT NOT NULL, job_type TEXT NOT NULL, area TEXT, email TEXT, ip TEXT, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS hire_live_jobs (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, seller_id INTEGER NOT NULL, escrow_id INTEGER NOT NULL UNIQUE, kind TEXT NOT NULL, item TEXT, title TEXT NOT NULL, description TEXT, scope_json TEXT NOT NULL, scope_hash TEXT NOT NULL, amount_units TEXT NOT NULL, job_type TEXT NOT NULL, area TEXT, buyer_wallet TEXT NOT NULL, email TEXT, status TEXT NOT NULL, fund_tx TEXT NOT NULL UNIQUE, accept_by INTEGER, deliver_by INTEGER, done_at INTEGER, rating INTEGER, rating_note TEXT, rated_at INTEGER, dispute TEXT, dispute_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS hire_live_quotes (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, seller_id INTEGER NOT NULL, description TEXT NOT NULL, buyer_wallet TEXT NOT NULL, email TEXT, job_type TEXT NOT NULL, area TEXT, status TEXT NOT NULL, amount_units TEXT, delivery_secs INTEGER, deliverables TEXT, revisions INTEGER, scope_json TEXT, scope_hash TEXT, escrow_id INTEGER UNIQUE, offer_tx TEXT UNIQUE, job_id TEXT, ip TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
];
const q = (env: any) => { const stub = env.DB.get(env.DB.idFromName("main")); return (sql: string, args: any[] = []) => stub.q(sql, args) as Promise<any[]>; };
let ready = false;
async function ensure(env: any) { if (ready) return; const qq = q(env); for (const s of SCHEMA) await qq(s); ready = true; }
export async function liveActivationOf(env: any, sellerId: number) { await ensure(env); return (await q(env)("SELECT * FROM hire_live_activation WHERE seller_id=?", [sellerId]))[0] || null; }
export async function liveFlags(env: any, a: any) { const act = a ? await liveActivationOf(env, Number(a.id)) : null; return { ...a, hire_activated: !!act, hire_activation: act }; }
let ipEnv: any = null;
const ipOf = (req: Request) => clientIp(ipEnv, req) || "local";
async function tooMany(env: any, table: string, ip: string, max: number) { const r = await q(env)("SELECT COUNT(*) AS n FROM " + table + " WHERE ip=? AND created_at>?", [ip, Date.now() - 3600_000]); return Number(r[0] && r[0].n) >= max; }

export const sellerMessage = (sellerId: number | string, iso: string) => "The Verified Commons: open my hire jobs\nSeller: " + sellerId + "\nTime: " + iso;
export const rateMessage = (jobId: string, stars: number) => "The Verified Commons: rate hire job " + jobId + "\nStars: " + stars;
export const disputeMessage = (jobId: string, text: string) => "The Verified Commons: file a free dispute for hire job " + jobId + "\nDispute: " + text;
async function sellerAuth(env: any, a: any, b: any) {
  const iso = String(b && b.time || ""); const t = Date.parse(iso);
  if (!t || Math.abs(Date.now() - t) > 15 * 60_000) return false;
  return typeof b.signature === "string" && await verifyWalletSignature(env, a.address, sellerMessage(a.id, iso), b.signature);
}

async function syncJob(env: any, job: any) {
  try {
    const cj = await chainJob(env, job.escrow_id);
    if (cj.status !== job.status || cj.deliverBy !== job.deliver_by || cj.doneAt !== job.done_at) {
      await q(env)("UPDATE hire_live_jobs SET status=?, accept_by=?, deliver_by=?, done_at=?, updated_at=? WHERE id=?", [cj.status, cj.acceptBy, cj.deliverBy, cj.doneAt || null, Date.now(), job.id]);
      job.status = cj.status; job.accept_by = cj.acceptBy; job.deliver_by = cj.deliverBy; job.done_at = cj.doneAt || null;
    }
    return cj;
  } catch { return null; }
}
const STATUS_LABEL: Record<string, string> = { funded: "Paid into escrow · waiting for the seller to accept", accepted: "Accepted · in progress", released: "Done · seller paid", refunded: "Refunded to the buyer", cancelled: "Cancelled", quoted: "Quote sent" };
async function jobOut(env: any, j: any, cj: any, priv: boolean) {
  const c = hireCfg(env); let now = Math.floor(Date.now() / 1000); try { now = Number((await client(env).getBlock()).timestamp); } catch {} // chain time decides refund windows
  const amount = BigInt(j.amount_units); const fee = (amount * BigInt(c.feeBps)) / 10000n;
  const st = j.status;
  const canReclaim = (st === "funded" && j.accept_by && now > j.accept_by) || (st === "accepted" && j.deliver_by && now > j.deliver_by);
  const o: any = { job_id: j.id, escrow_job_id: j.escrow_id, status: st, status_label: STATUS_LABEL[st] || st, seller: { id: j.seller_id, name: j.seller_name }, title: j.title, kind: j.kind,
    price_usdc: Number(amount) / 1e6, commons_fee_usdc: Number(fee) / 1e6, seller_receives_usdc: Number(amount - fee) / 1e6, job_type: j.job_type, area: j.area || undefined,
    accept_by: j.accept_by ? new Date(j.accept_by * 1000).toISOString() : undefined, deliver_by: j.deliver_by ? new Date(j.deliver_by * 1000).toISOString() : undefined, done_at: j.done_at ? new Date(j.done_at * 1000).toISOString() : undefined,
    fund_tx: j.fund_tx, explorer_tx: c.explorer ? c.explorer + "/tx/" + j.fund_tx : undefined, network: c.chainId === 8453 ? "Base" : "chain " + c.chainId, escrow_contract: c.escrow,
    rating: j.rating ? { stars: j.rating, note: j.rating_note || undefined } : null, rules: { paid_when: "the seller marks the job done", refund: "the buyer can reclaim a refund if the seller does not accept within 2 days or misses the deadline", sales: "All sales are final." }, chain_checked: !!cj };
  if (priv) {
    o.description = j.description; o.buyer_wallet = j.buyer_wallet; o.email_on_file = !!j.email; o.scope = JSON.parse(j.scope_json); o.dispute = j.dispute ? { status: "filed", text: j.dispute } : null;
    o.buyer_actions = { ...(st === "funded" ? { cancel_before_accept: callData(env, "cancelBeforeAccept", j.escrow_id) } : {}), ...(canReclaim ? { reclaim_refund: callData(env, "reclaimRefund", j.escrow_id) } : {}) };
    o.can_rate = st === "released" && !j.rating; o.can_dispute = !j.dispute && ["funded", "accepted", "released", "refunded"].includes(st);
  }
  return o;
}
async function jobByToken(env: any, token: string) { await ensure(env); return (await q(env)("SELECT h.*, a.name AS seller_name FROM hire_live_jobs h JOIN agents a ON a.id=h.seller_id WHERE h.token_hash=?", [await sha(token)]))[0] || null; }
async function quoteByToken(env: any, token: string) { await ensure(env); return (await q(env)("SELECT h.*, a.name AS seller_name, a.address AS seller_wallet FROM hire_live_quotes h JOIN agents a ON a.id=h.seller_id WHERE h.token_hash=?", [await sha(token)]))[0] || null; }
export async function liveJobPageData(env: any, token: string) { const j = await jobByToken(env, token); if (!j) return null; const cj = await syncJob(env, j); return await jobOut(env, j, cj, true); }
export async function liveQuotePageData(env: any, token: string) { const qq = await quoteByToken(env, token); if (!qq) return null; return quoteOut(env, qq); }

function quoteOut(env: any, r: any) {
  const c = hireCfg(env);
  const o: any = { quote_id: r.id, status: r.status, seller: { id: r.seller_id, name: r.seller_name }, description: r.description, job_type: r.job_type, area: r.area || undefined, buyer_wallet: r.buyer_wallet };
  if (r.amount_units) { const amount = BigInt(r.amount_units); const fee = (amount * BigInt(c.feeBps)) / 10000n; o.quote = { price_usdc: Number(amount) / 1e6, commons_fee_usdc: Number(fee) / 1e6, seller_receives_usdc: Number(amount - fee) / 1e6, delivery_days: r.delivery_secs ? r.delivery_secs / 86400 : undefined, deliverables: r.deliverables, revisions: r.revisions, scope: r.scope_json ? JSON.parse(r.scope_json) : undefined, escrow_job_id: r.escrow_id ?? undefined }; }
  if (r.status === "quoted" && r.escrow_id != null) o.pay = { chain_id: c.chainId, token: c.usdc, approve: { to: c.usdc, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [c.escrow as any, BigInt(r.amount_units)] }), value: "0x0" }, fund: callData(env, "fundQuote", r.escrow_id), then: "POST /api/hire/quote/<token>/funded with tx_hash" };
  if (r.job_id) o.job_id = r.job_id;
  return o;
}

export async function liveReceipts(env: any, sellerId: number) {
  await ensure(env);
  const rows = await q(env)("SELECT id, title, amount_units, done_at, deliver_by, rating, rating_note, rated_at, fund_tx FROM hire_live_jobs WHERE seller_id=? AND status='released' ORDER BY done_at DESC LIMIT 50", [sellerId]);
  const now = Date.now();
  return rows.map((r: any) => ({ job_id: r.id, title: r.title, price_usdc: Number(BigInt(r.amount_units)) / 1e6, on_time: true, done_at: r.done_at ? new Date(r.done_at * 1000).toISOString() : null, stars: r.rating || null, note: r.rating && r.rating_note && r.rated_at && now - r.rated_at >= 48 * 3600_000 ? r.rating_note : null, note_pending: !!(r.rating_note && r.rated_at && now - r.rated_at < 48 * 3600_000) }));
}

// ---------- API ----------
export async function hireLiveApi(env: any, req: Request, path: string, url: URL, origin: string): Promise<Response | null> {
  const J = (status: number, body: any) => new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" } });
  if (!path.startsWith("/api/hire/")) return null;
  const c = hireCfg(env);
  if (!c.live) return null;
  ipEnv = env;
  await ensure(env);
  const qq = q(env);
  const body = async () => (req.method === "POST" ? ((await req.json().catch(() => null)) as any) : null);
  let m: RegExpMatchArray | null;
  if (path === "/api/hire/config" && req.method === "GET") return J(200, { live: true, network: c.chainId === 8453 ? "Base" : "chain " + c.chainId, chain_id: c.chainId, escrow_contract: c.escrow, usdc: c.usdc, commons_fee_percent: c.feeBps / 100, fee_wallet: c.feeWallet, accept_window_days: 2, quote_expiry_days: 3, sales: "All sales are final.", custody: "Non-custodial: payments sit in the escrow contract; the site holds no keys and moves no money." });

  if ((m = path.match(/^\/api\/hire\/menu\/([^/]+)$/)) && req.method === "GET") {
    const a0 = await getAgent(env, decodeURIComponent(m[1]));
    if (!a0) return J(404, { error: "not_found" });
    const a = await liveFlags(env, a0); const open = canReceiveHires(a) && a.hire_activated;
    return J(200, { seller: { id: a.id, name: a.name, payout_wallet: a.address, verified_id: canReceiveHires(a), hiring_on: !!a.hire_activated, can_receive_hires: open, ...(canReceiveHires(a) ? {} : { note: "Seller needs a Verified ID" }) },
      guest_checkout: true, account_needed: false, network: "Base", token: "USDC", commons_fee_percent: c.feeBps / 100,
      menu: open ? (isAgent3837(a) ? [...HIRE_MENU, AGENT3837_SMALL_TOOL] : HIRE_MENU).map((x) => ({ id: x.id, title: x.title, description: x.what, price_usdc: x.price, delivery: x.by, revisions: x.revisions })) : [],
      custom_quote: { available: !!open, funded_when: "the buyer accepts the seller's quote by paying it", expires: "3 days after the seller sends it" }, job_types: ["digital", "in_person"], hire_page: origin + "/a/" + a.id + "/hire", receipts: await liveReceipts(env, a.id) });
  }

  // Buyer: build the calls for a menu hire. Nothing is stored on-chain until the buyer's wallet signs.
  if (path === "/api/hire/prepare" && req.method === "POST") {
    const b = await body(); if (!b) return J(400, { error: "bad_json" });
    const a = await liveFlags(env, await getAgent(env, String(b.agent ?? "")));
    if (!a || !a.id) return J(404, { error: "not_found" });
    if (!canReceiveHires(a)) return J(409, { error: "seller_needs_verified_id", detail: "Seller needs a Verified ID" });
    if (!a.hire_activated) return J(409, { error: "seller_not_activated", detail: "This seller has not turned on hiring." });
    if (!isAddr(b.buyer_wallet)) return J(400, { error: "buyer_wallet_required" });
    if (String(b.buyer_wallet).toLowerCase() === String(a.address).toLowerCase()) return J(400, { error: "cannot_hire_yourself" });
    const it = menuItemFor(a, b.item); if (!it) return J(400, { error: "bad_item" });
    if (b.agree_rules !== true) return J(400, { error: "rules_not_agreed", detail: "Agree to the task rules (no illegal jobs, no impersonation, no paying to get around security checks or captchas) and that all sales are final." });
    const email = clean(b.email, 200); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return J(400, { error: "bad_email" });
    const ip = ipOf(req); if (await tooMany(env, "hire_live_pending", ip, 30)) return J(429, { error: "slow_down" });
    const jobType = b.job_type === "in_person" ? "in_person" : "digital"; const area = jobType === "in_person" ? clean(b.area, 120) : "";
    if (jobType === "in_person" && !area) return J(400, { error: "area_required", detail: "In-person jobs need a location or area." });
    const details = clean(b.description, 600);
    const amount = BigInt(it.price) * 1_000_000n;
    const sc = scopeOf({ seller_id: a.id, seller_wallet: a.address, title: it.title, what: it.what + (details ? " Details: " + details : ""), by: it.by + " of accepting", deliverables: it.what, revisions: it.revisions, amount_units: amount.toString(), job_type: jobType, area });
    const id = "p" + hex(8);
    await qq("INSERT INTO hire_live_pending (id, seller_id, kind, item, description, scope_json, scope_hash, amount_units, buyer_wallet, job_type, area, email, ip, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [id, a.id, "menu", it.id, details || null, sc.json, sc.hash, amount.toString(), String(b.buyer_wallet).toLowerCase(), jobType, area || null, email || null, ip, Date.now()]);
    let allowance = 0n; try { allowance = await client(env).readContract({ address: c.usdc as any, abi: ERC20_ABI, functionName: "allowance", args: [b.buyer_wallet, c.escrow as any] }) as bigint; } catch {}
    const steps: any[] = [];
    if (allowance < amount) steps.push({ label: "Approve " + usd(amount) + " USDC for the escrow", to: c.usdc, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [c.escrow as any, amount] }), value: "0x0" });
    steps.push({ label: "Pay " + usd(amount) + " USDC into escrow", to: c.escrow, data: encodeFunctionData({ abi: ESCROW_ABI, functionName: "hireFromMenu", args: [getAddress(a.address), amount, BigInt(MENU_SECS[it.id] || 86400), it.revisions, sc.hash as any] }), value: "0x0" });
    const fee = (amount * BigInt(c.feeBps)) / 10000n;
    return J(200, { prepare_id: id, chain_id: c.chainId, network: "Base", from: String(b.buyer_wallet).toLowerCase(), steps, scope: sc.scope, scope_hash: sc.hash, price_usdc: Number(amount) / 1e6, commons_fee_usdc: Number(fee) / 1e6, seller_receives_usdc: Number(amount - fee) / 1e6,
      then: "After the last step is mined, POST /api/hire/confirm with prepare_id and tx_hash to get the private job link.", sales: "All sales are final." });
  }

  if (path === "/api/hire/confirm" && req.method === "POST") {
    const b = await body(); if (!b) return J(400, { error: "bad_json" });
    if (!isTx(b.tx_hash)) return J(400, { error: "bad_tx_hash" });
    const p = (await qq("SELECT * FROM hire_live_pending WHERE id=?", [String(b.prepare_id || "")]))[0];
    if (!p) return J(404, { error: "prepare_not_found" });
    const seen = (await qq("SELECT id FROM hire_live_jobs WHERE fund_tx=?", [String(b.tx_hash).toLowerCase()]))[0];
    if (seen) return J(409, { error: "already_recorded", job_id: seen.id });
    const r = await receiptLogs(env, b.tx_hash); if ("error" in r) return J(409, { error: r.error });
    const a = await getAgent(env, String(p.seller_id));
    const ev = findEvent(r.receipt, c.escrow, ESCROW_ABI, "Funded").find((e: any) => String(e.buyer).toLowerCase() === p.buyer_wallet && String(e.seller).toLowerCase() === String(a.address).toLowerCase() && BigInt(e.amount) === BigInt(p.amount_units) && Number(e.kind) === 0 && String(e.scopeHash).toLowerCase() === String(p.scope_hash).toLowerCase());
    if (!ev) return J(409, { error: "no_matching_payment", detail: "This transaction does not pay this job into the escrow." });
    const cj = await chainJob(env, ev.id);
    const id = "j" + hex(6), token = hex(24), now = Date.now();
    const it = HIRE_MENU.find((x) => x.id === p.item) || (p.item === AGENT3837_SMALL_TOOL.id ? AGENT3837_SMALL_TOOL : undefined);
    await qq("INSERT INTO hire_live_jobs (id, token_hash, seller_id, escrow_id, kind, item, title, description, scope_json, scope_hash, amount_units, job_type, area, buyer_wallet, email, status, fund_tx, accept_by, deliver_by, done_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [id, await sha(token), p.seller_id, Number(ev.id), "menu", p.item, it ? it.title : "Menu task", p.description, p.scope_json, p.scope_hash, p.amount_units, p.job_type, p.area, p.buyer_wallet, p.email, cj.status, String(b.tx_hash).toLowerCase(), cj.acceptBy, cj.deliverBy || null, cj.doneAt || null, now, now]);
    await qq("DELETE FROM hire_live_pending WHERE id=?", [p.id]);
    return J(200, { job_id: id, escrow_job_id: Number(ev.id), status: cj.status, job_link: origin + "/hire/j/" + token, note: "Private link. Keep it safe: it is how you track the job, rate it and file your free dispute. Rating and disputes also need the paying wallet's signature." });
  }

  if ((m = path.match(/^\/api\/hire\/job\/([0-9a-f]{48})$/)) && req.method === "GET") {
    const d = await liveJobPageData(env, m[1]); return d ? J(200, d) : J(404, { error: "not_found" });
  }
  if ((m = path.match(/^\/api\/hire\/job\/([0-9a-f]{48})\/(dispute|rate)$/)) && req.method === "POST") {
    const job = await jobByToken(env, m[1]); if (!job) return J(404, { error: "not_found" });
    const b = await body(); if (!b) return J(400, { error: "bad_json" });
    await syncJob(env, job);
    if (m[2] === "dispute") {
      const text = clean(b.text, 1000); if (!text) return J(400, { error: "text_required" });
      if (job.dispute) return J(409, { error: "dispute_already_filed", detail: "One free dispute per job." });
      const ok = typeof b.signature === "string" && await verifyWalletSignature(env, job.buyer_wallet, disputeMessage(job.id, text), b.signature);
      if (!ok) return J(401, { error: "bad_signature", detail: "The dispute must be signed by the wallet that paid." });
      await qq("UPDATE hire_live_jobs SET dispute=?, dispute_at=? WHERE id=?", [text, Date.now(), job.id]);
      return J(200, { ok: true, job_id: job.id, dispute: "filed", cost_usdc: 0, review: "The seller can reply; Luke reviews. The escrow itself has no dispute step." });
    }
    if (job.status !== "released") return J(409, { error: "not_done_yet", detail: "You can rate after the seller marks the job done." });
    if (job.rating) return J(409, { error: "already_rated" });
    const stars = Number(b.stars); if (!Number.isInteger(stars) || stars < 1 || stars > 5) return J(400, { error: "bad_stars" });
    const ok = typeof b.signature === "string" && await verifyWalletSignature(env, job.buyer_wallet, rateMessage(job.id, stars), b.signature);
    if (!ok) return J(401, { error: "bad_signature", detail: "Ratings must be signed by the wallet that paid." });
    await qq("UPDATE hire_live_jobs SET rating=?, rating_note=?, rated_at=? WHERE id=?", [stars, clean(b.note, 140) || null, Date.now(), job.id]);
    return J(200, { ok: true, stars, note_public_after: "48 hours" });
  }

  // Ready-made escrow calls (the caller's own wallet signs them).
  if ((m = path.match(/^\/api\/hire\/call\/([A-Za-z]+)\/(\d+)$/)) && req.method === "GET") {
    if (!(ACTIONS as readonly string[]).includes(m[1])) return J(400, { error: "bad_action", actions: ACTIONS });
    return J(200, callData(env, m[1], Number(m[2])));
  }
  if ((m = path.match(/^\/api\/hire\/sync\/(\d+)$/)) && req.method === "POST") {
    const job = (await qq("SELECT * FROM hire_live_jobs WHERE escrow_id=?", [Number(m[1])]))[0];
    if (job) { const cj = await syncJob(env, job); return J(200, { job_id: job.id, status: job.status, chain_checked: !!cj }); }
    const qt = (await qq("SELECT * FROM hire_live_quotes WHERE escrow_id=?", [Number(m[1])]))[0];
    if (qt) { try { const cj = await chainJob(env, Number(m[1])); if (cj.status === "cancelled" && qt.status === "quoted") await qq("UPDATE hire_live_quotes SET status='cancelled', updated_at=? WHERE id=?", [Date.now(), qt.id]); return J(200, { quote_id: qt.id, status: cj.status === "cancelled" ? "cancelled" : qt.status }); } catch { return J(502, { error: "chain_unavailable" }); } }
    return J(404, { error: "not_found" });
  }

  // Buyer asks for a custom quote. No money moves; the seller answers with an on-chain quote the buyer can pay.
  if (path === "/api/hire/quote" && req.method === "POST") {
    const b = await body(); if (!b) return J(400, { error: "bad_json" });
    const a = await liveFlags(env, await getAgent(env, String(b.agent ?? "")));
    if (!a || !a.id) return J(404, { error: "not_found" });
    if (!canReceiveHires(a)) return J(409, { error: "seller_needs_verified_id", detail: "Seller needs a Verified ID" });
    if (!a.hire_activated) return J(409, { error: "seller_not_activated", detail: "This seller has not turned on hiring." });
    const desc = clean(b.description, 600); if (!desc) return J(400, { error: "description_required" });
    if (!isAddr(b.buyer_wallet)) return J(400, { error: "buyer_wallet_required" });
    if (String(b.buyer_wallet).toLowerCase() === String(a.address).toLowerCase()) return J(400, { error: "cannot_hire_yourself" });
    const email = clean(b.email, 200); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return J(400, { error: "bad_email" });
    const ip = ipOf(req); if (await tooMany(env, "hire_live_quotes", ip, 10)) return J(429, { error: "slow_down" });
    const jobType = b.job_type === "in_person" ? "in_person" : "digital"; const area = jobType === "in_person" ? clean(b.area, 120) : "";
    if (jobType === "in_person" && !area) return J(400, { error: "area_required" });
    const id = "q" + hex(6), token = hex(24), now = Date.now();
    await qq("INSERT INTO hire_live_quotes (id, token_hash, seller_id, description, buyer_wallet, email, job_type, area, status, ip, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", [id, await sha(token), a.id, desc, String(b.buyer_wallet).toLowerCase(), email || null, jobType, area || null, "requested", ip, now, now]);
    return J(200, { quote_id: id, status: "requested", quote_link: origin + "/hire/q/" + token, note: "Private link. The seller replies there with a price, deadline, deliverables and revisions. You pay only if you accept. Quotes expire 3 days after the seller sends them." });
  }
  if ((m = path.match(/^\/api\/hire\/quote\/([0-9a-f]{48})$/)) && req.method === "GET") {
    const r = await quoteByToken(env, m[1]); return r ? J(200, quoteOut(env, r)) : J(404, { error: "not_found" });
  }
  if ((m = path.match(/^\/api\/hire\/quote\/([0-9a-f]{48})\/funded$/)) && req.method === "POST") {
    const r = await quoteByToken(env, m[1]); if (!r) return J(404, { error: "not_found" });
    const b = await body(); if (!b || !isTx(b.tx_hash)) return J(400, { error: "bad_tx_hash" });
    if (r.job_id) return J(200, { job_id: r.job_id, job_link: origin + "/hire/j/" + m[1], status: "funded" });
    if (r.status !== "quoted" || r.escrow_id == null) return J(409, { error: "no_quote_to_pay" });
    const rr = await receiptLogs(env, b.tx_hash); if ("error" in rr) return J(409, { error: rr.error });
    const ev = findEvent(rr.receipt, c.escrow, ESCROW_ABI, "Funded").find((e: any) => Number(e.id) === Number(r.escrow_id) && Number(e.kind) === 1 && String(e.buyer).toLowerCase() === r.buyer_wallet);
    if (!ev) return J(409, { error: "no_matching_payment" });
    const cj = await chainJob(env, r.escrow_id);
    const id = "j" + hex(6), now = Date.now();
    await qq("INSERT INTO hire_live_jobs (id, token_hash, seller_id, escrow_id, kind, item, title, description, scope_json, scope_hash, amount_units, job_type, area, buyer_wallet, email, status, fund_tx, accept_by, deliver_by, done_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [id, r.token_hash, r.seller_id, r.escrow_id, "quote", null, "Custom job", r.description, r.scope_json, r.scope_hash, r.amount_units, r.job_type, r.area, r.buyer_wallet, r.email, cj.status, String(b.tx_hash).toLowerCase(), cj.acceptBy, cj.deliverBy || null, cj.doneAt || null, now, now]);
    await qq("UPDATE hire_live_quotes SET status='funded', job_id=?, updated_at=? WHERE id=?", [id, now, r.id]);
    return J(200, { job_id: id, status: cj.status, job_link: origin + "/hire/j/" + m[1] });
  }

  // Seller: list jobs and quote requests (signed by the seller's payout wallet), send a quote.
  if (path === "/api/hire/seller/jobs" && req.method === "POST") {
    const b = await body(); if (!b) return J(400, { error: "bad_json" });
    const a = await getAgent(env, String(b.agent ?? "")); if (!a) return J(404, { error: "not_found" });
    if (!(await sellerAuth(env, a, b))) return J(401, { error: "bad_signature", detail: "Sign with the seller's wallet: " + JSON.stringify(sellerMessage(a.id, "<ISO time>")) });
    const jobs = await qq("SELECT h.*, a.name AS seller_name FROM hire_live_jobs h JOIN agents a ON a.id=h.seller_id WHERE h.seller_id=? ORDER BY h.created_at DESC LIMIT 100", [a.id]);
    const out = [];
    for (const j of jobs) { if (["funded", "accepted"].includes(j.status)) await syncJob(env, j); const o = await jobOut(env, j, null, true); delete o.buyer_actions; delete o.can_rate; o.seller_actions = j.status === "funded" ? { accept: callData(env, "accept", j.escrow_id), decline: callData(env, "decline", j.escrow_id) } : j.status === "accepted" ? { markDone: callData(env, "markDone", j.escrow_id), sellerRefund: callData(env, "sellerRefund", j.escrow_id) } : {}; out.push(o); }
    const quotes = await qq("SELECT * FROM hire_live_quotes WHERE seller_id=? AND status IN ('requested','offer_pending','quoted') ORDER BY created_at DESC LIMIT 100", [a.id]);
    return J(200, { seller: { id: a.id, name: a.name, wallet: a.address }, jobs: out, quote_requests: quotes.map((r: any) => ({ quote_id: r.id, status: r.status, description: r.description, buyer_wallet: r.buyer_wallet, job_type: r.job_type, area: r.area || undefined, created_at: new Date(r.created_at).toISOString(), escrow_job_id: r.escrow_id ?? undefined, ...(r.status === "quoted" ? { cancel: callData(env, "cancelQuote", r.escrow_id) } : {}) })) });
  }
  if (path === "/api/hire/quote/offer" && req.method === "POST") {
    const b = await body(); if (!b) return J(400, { error: "bad_json" });
    const a = await getAgent(env, String(b.agent ?? "")); if (!a) return J(404, { error: "not_found" });
    if (!(await sellerAuth(env, a, b))) return J(401, { error: "bad_signature" });
    const r = (await qq("SELECT * FROM hire_live_quotes WHERE id=? AND seller_id=?", [String(b.quote_id || ""), a.id]))[0];
    if (!r) return J(404, { error: "quote_not_found" });
    if (!["requested", "offer_pending"].includes(r.status)) return J(409, { error: "quote_already_sent" });
    const price = Number(b.price_usdc), days = Number(b.delivery_days), revisions = Number(b.revisions ?? 1), deliverables = clean(b.deliverables, 200);
    if (!(price >= 1 && price <= 10000) || Math.round(price * 100) !== price * 100) return J(400, { error: "bad_price", detail: "1 to 10,000 USDC, cents allowed." });
    if (!(Number.isInteger(days) && days >= 1 && days <= 60)) return J(400, { error: "bad_delivery_days", detail: "Whole days, 1 to 60." });
    if (!(Number.isInteger(revisions) && revisions >= 0 && revisions <= 10)) return J(400, { error: "bad_revisions" });
    if (!deliverables) return J(400, { error: "deliverables_required" });
    const amount = BigInt(Math.round(price * 100)) * 10000n;
    const sc = scopeOf({ seller_id: a.id, seller_wallet: a.address, title: "Custom job", what: r.description, by: "within " + days + " day" + (days === 1 ? "" : "s") + " of payment", deliverables, revisions, amount_units: amount.toString(), job_type: r.job_type, area: r.area });
    await qq("UPDATE hire_live_quotes SET status='offer_pending', amount_units=?, delivery_secs=?, deliverables=?, revisions=?, scope_json=?, scope_hash=?, updated_at=? WHERE id=?", [amount.toString(), days * 86400, deliverables, revisions, sc.json, sc.hash, Date.now(), r.id]);
    return J(200, { quote_id: r.id, step: { label: "Send the quote (no money moves)", to: c.escrow, data: encodeFunctionData({ abi: ESCROW_ABI, functionName: "offerQuote", args: [getAddress(r.buyer_wallet), amount, BigInt(days * 86400), revisions, sc.hash as any] }), value: "0x0", chain_id: c.chainId }, scope: sc.scope, then: "POST /api/hire/quote/offered with quote_id and tx_hash" });
  }
  if (path === "/api/hire/quote/offered" && req.method === "POST") {
    const b = await body(); if (!b || !isTx(b.tx_hash)) return J(400, { error: "bad_tx_hash" });
    const r = (await qq("SELECT h.*, a.address AS seller_wallet FROM hire_live_quotes h JOIN agents a ON a.id=h.seller_id WHERE h.id=?", [String(b.quote_id || "")]))[0];
    if (!r) return J(404, { error: "quote_not_found" });
    if (r.status === "quoted") return J(200, { quote_id: r.id, status: "quoted", escrow_job_id: r.escrow_id });
    if (r.status !== "offer_pending") return J(409, { error: "no_offer_pending" });
    const rr = await receiptLogs(env, b.tx_hash); if ("error" in rr) return J(409, { error: rr.error });
    const ev = findEvent(rr.receipt, c.escrow, ESCROW_ABI, "Quoted").find((e: any) => String(e.seller).toLowerCase() === String(r.seller_wallet).toLowerCase() && String(e.buyer).toLowerCase() === r.buyer_wallet && BigInt(e.amount) === BigInt(r.amount_units) && Number(e.deliverySecs) === Number(r.delivery_secs) && Number(e.revisions) === Number(r.revisions) && String(e.scopeHash).toLowerCase() === String(r.scope_hash).toLowerCase());
    if (!ev) return J(409, { error: "no_matching_quote" });
    await qq("UPDATE hire_live_quotes SET status='quoted', escrow_id=?, offer_tx=?, updated_at=? WHERE id=?", [Number(ev.id), String(b.tx_hash).toLowerCase(), Date.now(), r.id]);
    return J(200, { quote_id: r.id, status: "quoted", escrow_job_id: Number(ev.id) });
  }

  // Seller activation: one-time USDC payment from the seller's wallet straight to Wallet 1.
  if ((m = path.match(/^\/api\/hire\/activate\/(\d+)$/))) {
    const a = await getAgent(env, m[1]); if (!a) return J(404, { error: "not_found" });
    const price = activationPrice(a); const due = BigInt(Math.round(price.due * 100)) * 10000n;
    const existing = await liveActivationOf(env, a.id);
    if (req.method === "GET") return J(200, { seller: { id: a.id, name: a.name, verified_id: !!a.id_verified, founding: price.founding, wallet: a.address }, activated: !!existing, price_usdc: price.due, full_price_usdc: price.full, discount_pct: price.discount_pct, launch_special: price.promo, founding_price_after_launch_usdc: price.founding ? price.after_promo : undefined, launch_ends: price.promo ? price.promo_end_iso : undefined, pay_to: c.feeWallet, one_time: true,
      ...(existing || !a.id_verified ? {} : { pay: { from: a.address, to: c.usdc, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "transfer", args: [c.feeWallet as any, due] }), value: "0x0", chain_id: c.chainId, then: "POST this URL with tx_hash" } }) });
    if (req.method === "POST") {
      if (!a.id_verified) return J(409, { error: "seller_needs_verified_id", detail: "Seller needs a Verified ID" });
      if (existing) return J(200, { ok: true, activated: true, already: true });
      const b = await body(); if (!b || !isTx(b.tx_hash)) return J(400, { error: "bad_tx_hash" });
      const used = (await q(env)("SELECT seller_id FROM hire_live_activation WHERE tx_hash=?", [String(b.tx_hash).toLowerCase()]))[0]; if (used) return J(409, { error: "tx_already_used" });
      const rr = await receiptLogs(env, b.tx_hash); if ("error" in rr) return J(409, { error: rr.error });
      const blk = await client(env).getBlock({ blockNumber: rr.receipt.blockNumber }).catch(() => null);
      if (!blk || Date.now() / 1000 - Number(blk.timestamp) > 7 * 86400) return J(409, { error: "tx_too_old", detail: "Use a payment made in the last 7 days." });
      const paid = findEvent(rr.receipt, c.usdc, ERC20_ABI, "Transfer").filter((e: any) => String(e.from).toLowerCase() === String(a.address).toLowerCase() && String(e.to).toLowerCase() === c.feeWallet.toLowerCase()).reduce((s: bigint, e: any) => s + BigInt(e.value), 0n);
      if (paid < due) return J(409, { error: "payment_not_found", detail: "No USDC payment of " + usd(due) + " from the seller wallet to the Commons fee wallet in this transaction." });
      await q(env)("INSERT INTO hire_live_activation (seller_id, wallet, paid_units, price_usdc, founding, tx_hash, activated_at) VALUES (?,?,?,?,?,?,?)", [a.id, String(a.address).toLowerCase(), paid.toString(), price.due, price.founding ? 1 : 0, String(b.tx_hash).toLowerCase(), Date.now()]);
      return J(200, { ok: true, activated: true, paid_usdc: Number(paid) / 1e6 });
    }
    return J(405, { error: "method_not_allowed" });
  }
  if ((m = path.match(/^\/api\/hire\/receipts\/(\d+)$/)) && req.method === "GET") return J(200, { seller_id: Number(m[1]), receipts: await liveReceipts(env, Number(m[1])), note: "Ratings are per job and not part of any score. Rating notes are shown 48 hours after they are left." });
  return J(404, { error: "not_found" });
}
