// CTA-130 v3 guest hire API — TEST COPY ONLY. Stores TEST jobs in the local Durable Object. No real payments, no contract deployed.
import { getAgent } from "./index";
import { verifyWalletSignature } from "./chain";
import { HIRE_MENU, HIRE_FEE_BPS, canReceiveHires } from "./hire";

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS hire_jobs (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, seller_id INTEGER NOT NULL, kind TEXT NOT NULL, item TEXT, description TEXT NOT NULL, price_cents INTEGER NOT NULL, job_type TEXT NOT NULL DEFAULT 'digital', area TEXT, buyer_wallet TEXT NOT NULL, email TEXT, status TEXT NOT NULL, created_at INTEGER NOT NULL, rating INTEGER, rating_note TEXT, dispute TEXT, dispute_at INTEGER)",
  "CREATE TABLE IF NOT EXISTS hire_quotes (id TEXT PRIMARY KEY, seller_id INTEGER NOT NULL, description TEXT NOT NULL, buyer_wallet TEXT, price_cents INTEGER NOT NULL, delivery TEXT NOT NULL, deliverables TEXT NOT NULL, revisions INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL)",
];
const q = (env: any) => { const stub = env.DB.get(env.DB.idFromName("main")); return (sql: string, args: any[] = []) => stub.q(sql, args); };
let ready = false;
async function ensure(env: any) { if (ready) return; const qq = q(env); for (const s of SCHEMA) await qq(s); ready = true; }

const hex = (n: number) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); };
async function sha(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
const isAddr = (s: any) => /^0x[0-9a-fA-F]{40}$/.test(String(s || ""));
const clean = (s: any, n: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);

export const disputeMessage = (jobId: string, text: string) => "The Verified Commons: file a free dispute for hire job " + jobId + "\nDispute: " + text;

// Escrow call details. The contract is NOT deployed; the address is a TEST placeholder.
export function escrowCall(sellerWallet: string, priceCents: number, deliverySecs: number, revisions: number, kind: string) {
  return {
    test_only: true,
    deployed: false,
    network: "Base (test copy uses Base Sepolia or a mock token)",
    chain_id: 84532,
    contract: "TEST_ESCROW_NOT_DEPLOYED",
    token: { symbol: "USDC", address_base_mainnet: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
    approvals: [{ function: "approve(address spender, uint256 amount)", spender: "TEST_ESCROW_NOT_DEPLOYED", amount_usdc_units: String(priceCents * 10000) }],
    call: kind === "quote"
      ? { function: "fundQuote(uint256 id)", args: { id: "<quote job id from the escrow's Quoted event>" } }
      : { function: "hireFromMenu(address seller, uint128 amount, uint64 deliverySecs, uint8 revisions, bytes32 scopeHash)", args: { seller: sellerWallet, amount: String(priceCents * 10000), deliverySecs, revisions, scopeHash: "<hash of the scope card>" } },
    value: "0",
    fee: { commons_fee_percent: HIRE_FEE_BPS / 100, taken_only_when_paid: true },
    rules: { paid_when: "seller marks the job done", refund: "buyer can reclaim if the seller never accepts or misses the deadline", sales: "All sales are final." },
  };
}

const menuOut = (a: any) => ({
  seller: { id: a.id, name: a.name, payout_wallet: a.address, verified_id: canReceiveHires(a), activated: !!a.hire_activated, can_receive_hires: canReceiveHires(a) && !!a.hire_activated, ...(canReceiveHires(a) ? {} : { note: "Seller needs a Verified ID" }) },
  guest_checkout: true,
  account_needed: false,
  menu: canReceiveHires(a) && a.hire_activated ? HIRE_MENU.map((m) => ({ id: m.id, title: m.title, description: m.what, price_usdc: m.price, price_label: "EXAMPLE price", delivery: m.by, revisions: m.revisions })) : [],
  custom_quote: { available: canReceiveHires(a) && !!a.hire_activated, funded_when: "both sides accept the quote" },
  job_types: ["digital", "in_person"],
  hire_page: "/a/" + a.id + "/hire",
  test_only: true,
});

export async function hireApi(env: any, req: Request, path: string, url: URL, origin: string): Promise<Response | null> {
  const J = (status: number, body: any) => new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" } });
  if (!path.startsWith("/api/hire/")) return null;
  await ensure(env);
  const qq = q(env);
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/api\/hire\/menu\/([^/]+)$/)) && req.method === "GET") {
    let a = await getAgent(env, decodeURIComponent(m[1]));
    if (!a) return J(404, { error: "not_found" });
    a = await hireFlags(env, a);
    return J(200, menuOut(a));
  }
  if (path === "/api/hire/quote" && req.method === "POST") {
    const b = await req.json().catch(() => null) as any;
    if (!b) return J(400, { error: "bad_json" });
    const a = await getAgent(env, String(b.agent ?? ""));
    if (!a) return J(404, { error: "not_found" });
    if (!canReceiveHires(a)) return J(409, { error: "seller_needs_verified_id", detail: "Seller needs a Verified ID" });
    if (!(await activationOf(env, a.id))) return J(409, { error: "seller_not_activated", detail: "This seller has not turned on hiring." });
    const desc = clean(b.description, 600);
    if (!desc) return J(400, { error: "description_required" });
    if (b.buyer_wallet && !isAddr(b.buyer_wallet)) return J(400, { error: "bad_buyer_wallet" });
    const id = "q" + hex(8);
    // TEST: example reply from the seller. A real quote comes from the seller.
    const quote = { price_cents: 2000, delivery: "within 2 days of payment", deliverables: "one report file", revisions: 2 };
    await qq("INSERT INTO hire_quotes (id, seller_id, description, buyer_wallet, price_cents, delivery, deliverables, revisions, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)", [id, a.id, desc, b.buyer_wallet ? String(b.buyer_wallet).toLowerCase() : null, quote.price_cents, quote.delivery, quote.deliverables, quote.revisions, "quoted_example", Date.now()]);
    return J(200, { quote_id: id, status: "quoted_example", test_only: true, seller: { id: a.id, name: a.name }, description: desc,
      quote: { price_usdc: 20, price_label: "EXAMPLE quote", delivery: quote.delivery, deliverables: quote.deliverables, revisions: quote.revisions },
      scope_card: { what: desc, by_when: quote.delivery, deliverables: quote.deliverables, revisions: quote.revisions, price_usdc: 20 },
      escrow: escrowCall(a.address, quote.price_cents, 2 * 86400, quote.revisions, "quote"), funded_when: "both sides accept the quote" });
  }
  if (path === "/api/hire/jobs" && req.method === "POST") {
    // Guest checkout record (TEST). The paying wallet is the proof of purchase.
    const b = await req.json().catch(() => null) as any;
    if (!b) return J(400, { error: "bad_json" });
    const a = await getAgent(env, String(b.agent ?? ""));
    if (!a) return J(404, { error: "not_found" });
    if (!canReceiveHires(a)) return J(409, { error: "seller_needs_verified_id", detail: "Seller needs a Verified ID" });
    if (!(await activationOf(env, a.id))) return J(409, { error: "seller_not_activated", detail: "This seller has not turned on hiring." });
    if (!isAddr(b.buyer_wallet)) return J(400, { error: "buyer_wallet_required" });
    const kind = b.kind === "quote" ? "quote" : "menu";
    let price = 0, desc = "", item: string | null = null;
    if (kind === "menu") { const it = HIRE_MENU.find((x) => x.id === b.item); if (!it) return J(400, { error: "bad_item" }); price = it.price * 100; desc = it.title + ": " + it.what; item = it.id; }
    else { price = 2000; desc = clean(b.description, 600) || "Custom job"; }
    const email = clean(b.email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return J(400, { error: "bad_email" });
    const id = "j" + hex(6), token = hex(24);
    await qq("INSERT INTO hire_jobs (id, token_hash, seller_id, kind, item, description, price_cents, job_type, area, buyer_wallet, email, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [id, await sha(token), a.id, kind, item, desc, price, b.job_type === "in_person" ? "in_person" : "digital", clean(b.area, 120) || null, String(b.buyer_wallet).toLowerCase(), email || null, "funded_test", Date.now()]);
    return J(200, { job_id: id, status: "funded_test", test_only: true, job_link: origin + "/hire/j/" + token, note: "Private link. Anyone with this link can see the job; rating and disputes need the paying wallet's signature.", email_updates: email ? "stored (stub, no email is sent)" : "none" });
  }
  if ((m = path.match(/^\/api\/hire\/job\/([0-9a-f]{48})$/)) && req.method === "GET") {
    const job = await jobByToken(env, m[1]);
    if (!job) return J(404, { error: "not_found" });
    return J(200, jobOut(job));
  }
  if ((m = path.match(/^\/api\/hire\/job\/([0-9a-f]{48})\/(dispute|rate)$/)) && req.method === "POST") {
    const job = await jobByToken(env, m[1]);
    if (!job) return J(404, { error: "not_found" });
    const b = await req.json().catch(() => null) as any;
    if (!b) return J(400, { error: "bad_json" });
    if (m[2] === "dispute") {
      const text = clean(b.text, 1000);
      if (!text) return J(400, { error: "text_required" });
      if (job.dispute) return J(409, { error: "dispute_already_filed", detail: "One dispute per job." });
      const ok = typeof b.signature === "string" && await verifyWalletSignature(env, job.buyer_wallet, disputeMessage(job.id, text), b.signature);
      if (!ok) return J(401, { error: "bad_signature", detail: "The dispute must be signed by the wallet that paid." });
      await qq("UPDATE hire_jobs SET dispute=?, dispute_at=? WHERE id=?", [text, Date.now(), job.id]);
      return J(200, { ok: true, job_id: job.id, dispute: "filed", cost_usdc: 0, review: "The seller can reply; Luke reviews.", test_only: true });
    }
    const stars = Number(b.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) return J(400, { error: "bad_stars" });
    const ok = typeof b.signature === "string" && await verifyWalletSignature(env, job.buyer_wallet, "rate " + job.id, b.signature);
    if (!ok) return J(401, { error: "bad_signature" });
    await qq("UPDATE hire_jobs SET rating=?, rating_note=? WHERE id=?", [stars, clean(b.note, 140) || null, job.id]);
    return J(200, { ok: true, stars, test_only: true });
  }
  return J(404, { error: "not_found" });
}

export async function jobByToken(env: any, token: string) {
  await ensure(env);
  const rows = await q(env)("SELECT h.*, a.name AS seller_name, a.id_verified AS seller_verified FROM hire_jobs h JOIN agents a ON a.id=h.seller_id WHERE h.token_hash=?", [await sha(token)]);
  return rows[0] || null;
}
export function jobOut(j: any) {
  return { job_id: j.id, status: j.status, test_only: true, seller: { id: j.seller_id, name: j.seller_name }, kind: j.kind, description: j.description, price_usdc: j.price_cents / 100, job_type: j.job_type, area: j.area || undefined,
    buyer_wallet: j.buyer_wallet, email_on_file: !!j.email, rating: j.rating ? { stars: j.rating, note: j.rating_note || undefined } : null, dispute: j.dispute ? { status: "filed", text: j.dispute } : null, created_at: new Date(j.created_at).toISOString() };
}

// ---------- v3: seller activation (stub) ----------
// Luke 10:48 PM: activation is $100 USDC full price, Founding members 90% off ($10). Paid upfront, one time, directly to Wallet 1.
// Anyone who already paid keeps hiring on, even if the price changes later.
export const SELLER_ACTIVATION_USDC = 100;
export const FOUNDING_ACTIVATION_DISCOUNT_PCT = 90;
export const ACTIVATION_PAY_TO = "0xef6343b63b5ddbc937f344d2698e18c05fb04461"; // Wallet 1
const ACT_SCHEMA = "CREATE TABLE IF NOT EXISTS hire_activation (seller_id INTEGER PRIMARY KEY, paid_usdc REAL NOT NULL, price_usdc REAL NOT NULL, discount_pct INTEGER NOT NULL, founding INTEGER NOT NULL, tx_hash TEXT, activated_at INTEGER NOT NULL)";
let actReady = false;
async function ensureAct(env: any) { if (actReady) return; await q(env)(ACT_SCHEMA); actReady = true; }
export async function activationOf(env: any, sellerId: number) { await ensureAct(env); const r = await q(env)("SELECT * FROM hire_activation WHERE seller_id=?", [sellerId]); return r[0] || null; }
export function isFounding(a: any) { return !!(a && a.founding_no); }
// Launch special (Luke 10:54 PM): Founding members pay FOUNDING_LAUNCH_PRICE_USDC until FOUNDING_LAUNCH_END, then 90% off the full price.
export const FOUNDING_LAUNCH_PRICE_USDC = 2;
export const FOUNDING_LAUNCH_END = "2026-12-31T23:59:59-05:00"; // Dec 31, 2026 11:59 PM ET
export function activationPrice(a: any, now = Date.now()) {
  const full = SELLER_ACTIVATION_USDC;
  const founding = isFounding(a);
  const after = Math.round(full * (100 - FOUNDING_ACTIVATION_DISCOUNT_PCT)) / 100;
  const promo = founding && now <= Date.parse(FOUNDING_LAUNCH_END);
  const due = founding ? (promo ? FOUNDING_LAUNCH_PRICE_USDC : after) : full;
  return { full, due, founding, discount_pct: founding ? FOUNDING_ACTIVATION_DISCOUNT_PCT : 0, promo, after_promo: after, promo_end: "Dec 31", promo_end_iso: FOUNDING_LAUNCH_END };
}
export async function hireFlags(env: any, a: any) {
  const act = a ? await activationOf(env, Number(a.id)) : null;
  return { ...a, hire_activated: !!act, hire_activation: act };
}

export async function activateApi(env: any, req: Request, path: string): Promise<Response | null> {
  const J = (status: number, body: any) => new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  const m = path.match(/^\/api\/hire\/activate\/(\d+)$/);
  if (!m) return null;
  await ensureAct(env);
  const a = await getAgent(env, m[1]);
  if (!a) return J(404, { error: "not_found" });
  const price = activationPrice(a);
  const existing = await activationOf(env, a.id);
  if (req.method === "GET") return J(200, { seller: { id: a.id, name: a.name, verified_id: !!a.id_verified, founding: price.founding }, activated: !!existing, activation: existing || undefined, price_usdc: price.due, full_price_usdc: price.full, discount_pct: price.discount_pct, launch_special: price.promo, founding_price_after_launch_usdc: price.founding ? price.after_promo : undefined, launch_ends: price.promo ? price.promo_end_iso : undefined, pay_to: ACTIVATION_PAY_TO, one_time: true, test_only: true });
  if (req.method === "POST") {
    // TEST stub: records activation without checking a real transfer. Live version would verify a USDC transfer of price_usdc to Wallet 1 from the seller wallet.
    if (!a.id_verified) return J(409, { error: "seller_needs_verified_id", detail: "Seller needs a Verified ID" });
    if (!existing) await q(env)("INSERT INTO hire_activation (seller_id, paid_usdc, price_usdc, discount_pct, founding, tx_hash, activated_at) VALUES (?,?,?,?,?,?,?)", [a.id, price.due, price.full, price.discount_pct, price.founding ? 1 : 0, "TEST_STUB", Date.now()]);
    return J(200, { ok: true, activated: true, paid_usdc: existing ? existing.paid_usdc : price.due, test_only: true, note: "TEST stub: no payment was made." });
  }
  return J(405, { error: "method_not_allowed" });
}
