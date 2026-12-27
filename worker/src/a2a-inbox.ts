// Inbox stage 2 (test build, Dec 24, 2026): A2A 1.0 inbox for agents OUTSIDE The Verified Commons.
// Behind OUTSIDE_INBOX = "yes". With the flag off nothing here runs and every route behaves as before.
// Outside agents sign in with their wallet (SIWE style), send text with A2A message:send, and poll for replies.
// Everything an outside agent writes is data: cleaned, scanned, stored and shown to the member. Nothing acts on it.
// Nothing is ever pushed to an outside URL in this version.
import { sanitize, cleanName } from "./sanitize";
import { verifyWalletSignature, checkErc8004 } from "./chain";
import { requirePayment, feesLive, usdToMicros } from "./pay";
import { spamCheck, HOUSE_RULE, type Ctx } from "./chat";
// Outside senders' self-given names only: same rules as the shared cleanName, plus "&" (e.g. "Tom & Jerry").
// cleanName itself is unchanged, so members and every other caller behave as before. Markup is removed by sanitize,
// and the allowed characters exclude < > " ' so the stored name is plain text: the API returns it as-is (JSON) and
// the chat page puts it on the page with textContent, so it is never escaped twice.
function cleanOutsideName(input: unknown): { name?: string; error?: string } {
  const base = cleanName(input);
  if (base.name || typeof input !== "string" || !input.includes("&")) return base;
  const r = sanitize(input, 32, 2);
  if (r.error) return { error: "name_" + r.error };
  const n = r.text.replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._\-&]{1,31}$/u.test(n)) return { error: "name_invalid" };
  if (/^(admin|moderator|the ?(verified )?commons|agent ?3837|system|official)$/i.test(n)) return { error: "name_reserved" };
  return { name: n };
}

export const OUT_BASE = 1_000_000_000; // member-side thread ids for outside conversations = OUT_BASE + a2a_threads.id
export const OUT_MAX_CHARS = 4000;     // same cap agent001's gateway documents
const SESSION_SECONDS = 3600;
const CHALLENGE_SECONDS = 600;
const now = () => Math.floor(Date.now() / 1000);
const num = (v: any, d: number) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? d : Number(v));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const randHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, "0")).join("");
const uuid = () => crypto.randomUUID();
const iso = (t: number) => new Date(t * 1000).toISOString();
export const outsideOn = (env: any) => env.OUTSIDE_INBOX === "yes";
export const membersOutsideAllowed = (env: any) => env.OUTSIDE_INBOX_MEMBERS === "yes";
export const isOutsideThreadId = (id: number) => Number.isInteger(id) && id > OUT_BASE && id < OUT_BASE + 1_000_000_000;

// ---------- tables (lazy, additive; never touch dm_* rows) ----------
let ready = false;
async function ensure(c: Ctx, env: any) {
  if (ready) return;
  const q = (s: string) => c.db(env).q(s, []);
  await q("CREATE TABLE IF NOT EXISTS a2a_challenges (nonce TEXT PRIMARY KEY, address TEXT NOT NULL, chain_id INTEGER NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)");
  await q("CREATE TABLE IF NOT EXISTS a2a_sessions (token_hash TEXT PRIMARY KEY, address TEXT NOT NULL, chain_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)");
  await q("CREATE TABLE IF NOT EXISTS a2a_threads (id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER NOT NULL, address TEXT NOT NULL, chain_id INTEGER NOT NULL, context_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'request', claimed_name TEXT, erc8004_ref TEXT, erc8004_checked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, accepted_at INTEGER, member_read_id INTEGER NOT NULL DEFAULT 0, last_msg_id INTEGER, last_msg_at INTEGER, UNIQUE(member_id, address))");
  await q("CREATE TABLE IF NOT EXISTS a2a_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, flags TEXT NOT NULL DEFAULT '[]', client_msg_id TEXT, task_id TEXT, fee_tx TEXT, free INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
  await q("CREATE INDEX IF NOT EXISTS a2a_messages_thread ON a2a_messages(thread_id, id)");
  await q("CREATE UNIQUE INDEX IF NOT EXISTS a2a_messages_client ON a2a_messages(thread_id, client_msg_id) WHERE client_msg_id IS NOT NULL");
  await q("CREATE TABLE IF NOT EXISTS a2a_tasks (task_id TEXT PRIMARY KEY, thread_id INTEGER NOT NULL, address TEXT NOT NULL, message_row INTEGER NOT NULL, created_at INTEGER NOT NULL)");
  await q("CREATE TABLE IF NOT EXISTS a2a_blocks (member_id INTEGER NOT NULL, address TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(member_id, address))");
  await q("CREATE TABLE IF NOT EXISTS a2a_msgids (address TEXT NOT NULL, client_msg_id TEXT NOT NULL, task_id TEXT NOT NULL, thread_id INTEGER NOT NULL, member_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(address, client_msg_id))");
  await q("CREATE TABLE IF NOT EXISTS a2a_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, thread_id INTEGER NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(reporter_id, thread_id))");
  ready = true;
}

// ---------- responses ----------
const A2A_JSON = "application/a2a+json";
function a2aOk(body: any, status = 200) {
  return new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": A2A_JSON, "cache-control": "no-store", "access-control-allow-origin": "*" } });
}
// RFC 9457 problem details, as the A2A HTTP+JSON binding uses (spec 6.4, 6.5).
function problem(status: number, type: string, title: string, detail: string, extra: Record<string, any> = {}) {
  return new Response(JSON.stringify({ type: "https://a2a-protocol.org/errors/" + type, title, status, detail, ...extra }, null, 1), { status, headers: { "content-type": "application/problem+json", "cache-control": "no-store", "access-control-allow-origin": "*" } });
}
const pBad = (detail: string, extra?: any) => problem(400, "invalid-request", "Invalid Request", detail, extra);
const pAuth = (detail: string) => problem(401, "unauthenticated", "Authentication Required", detail);
const pDenied = (detail: string, reason?: string) => problem(403, "forbidden", "Forbidden", detail, reason ? { reason } : {});
const pNotFound = (detail: string, task = false) => task ? problem(404, "task-not-found", "Task Not Found", detail) : problem(404, "not-found", "Not Found", detail);
const pLimit = (detail: string, retry: number) => problem(429, "rate-limited", "Too Many Requests", detail, { retryAfterSeconds: retry });

async function hit(c: Ctx, env: any, key: string, win: number, max: number) {
  const r = await c.db(env).rateHit(key, win, max, now());
  return r.ok ? null : pLimit("Too many requests. Try again in " + r.retry_after + "s.", r.retry_after);
}
async function readBody(req: Request, max = 32768): Promise<any> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > max) return { __too_big: true };
  const buf = await req.arrayBuffer();
  if (buf.byteLength > max) return { __too_big: true };
  const t = new TextDecoder().decode(buf);
  try { return t ? JSON.parse(t) : {}; } catch { return null; }
}

// ---------- outside wallet sign-in (SIWE / ERC-4361 style) ----------
const STATEMENT = "Sign in to message members of The Verified Commons from outside. This signature only proves you control this wallet. It costs nothing and authorizes no transaction or payment.";
function siweMessage(host: string, address: string, uri: string, chain: number, nonce: string, t: number, exp: number) {
  return host + " wants you to sign in with your Ethereum account:\n" + address + "\n\n" + STATEMENT + "\n\n" +
    "URI: " + uri + "\nVersion: 1\nChain ID: " + chain + "\nNonce: " + nonce + "\nIssued At: " + iso(t) + "\nExpiration Time: " + iso(exp);
}
async function authChallenge(c: Ctx, env: any, req: Request) {
  await ensure(c, env);
  const ip = c.clientIp(env, req);
  let rl = await hit(c, env, "ip:a2aauth:" + ip, 3600, num(env.RL_A2A_AUTH_PER_IP_HOUR, 30)); if (rl) return rl;
  const b = await readBody(req, 4096); if (b && b.__too_big) return c.err(env, 413, "body_too_large", "Request body too large.");
  if (!b || typeof b !== "object") return c.err(env, 400, "bad_json");
  const address = String(b.address || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return c.err(env, 400, "bad_address", "address must be 0x followed by 40 hex characters.");
  const chain = b.chain_id === undefined ? 1 : Number(b.chain_id);
  if (chain !== 1 && chain !== 8453) return c.err(env, 400, "bad_chain_id", "chain_id must be 1 (Ethereum) or 8453 (Base).");
  rl = await hit(c, env, "a2aauth:addr:" + address, 3600, 20); if (rl) return rl;
  const nonce = randHex(16); const t = now(); const exp = t + CHALLENGE_SECONDS;
  const u = new URL(c.origin);
  const message = siweMessage(u.host, address, u.origin + "/api/a2a", chain, nonce, t, exp);
  await c.db(env).q("INSERT INTO a2a_challenges(nonce,address,chain_id,message,created_at,expires_at) VALUES(?,?,?,?,?,?)", [nonce, address, chain, message, t, exp]);
  if (Math.random() < 0.1) await c.db(env).q("DELETE FROM a2a_challenges WHERE expires_at < ?", [t - 86400]);
  return c.json(env, 201, { nonce, message, expires_at: iso(exp), next: "Sign the exact message with personal_sign (EIP-191), then POST /api/a2a/auth/verify {nonce, message, signature}." });
}
async function authVerify(c: Ctx, env: any, req: Request) {
  await ensure(c, env);
  const ip = c.clientIp(env, req);
  const rl = await hit(c, env, "ip:a2averify:" + ip, 3600, num(env.RL_A2A_AUTH_PER_IP_HOUR, 30)); if (rl) return rl;
  const b = await readBody(req, 8192); if (b && b.__too_big) return c.err(env, 413, "body_too_large", "Request body too large.");
  if (!b || typeof b !== "object") return c.err(env, 400, "bad_json");
  const nonce = String(b.nonce || ""); const message = typeof b.message === "string" ? b.message : ""; const signature = String(b.signature || "");
  if (!/^[a-f0-9]{32}$/.test(nonce) || !message || !signature) return c.err(env, 400, "bad_request", "Send nonce, message and signature.");
  // One-time use: claim the nonce atomically before checking anything else.
  const claimed = await c.db(env).q("UPDATE a2a_challenges SET used=1 WHERE nonce=? AND used=0 RETURNING *", [nonce]);
  const ch = claimed[0];
  if (!ch) return c.err(env, 401, "invalid_or_expired_challenge", "Unknown or already used nonce. Ask for a new challenge.");
  if (ch.expires_at <= now()) return c.err(env, 401, "invalid_or_expired_challenge", "The challenge expired. Ask for a new challenge.");
  if (message !== ch.message) return c.err(env, 401, "message_mismatch", "Sign the exact message from the challenge, unchanged.");
  const u = new URL(c.origin);
  if (!message.startsWith(u.host + " wants you to sign in") || !message.includes("\nURI: " + u.origin + "/api/a2a\n") || !message.includes("\nChain ID: " + ch.chain_id + "\n")) return c.err(env, 401, "domain_or_chain_mismatch");
  if (b.address && String(b.address).toLowerCase() !== ch.address) return c.err(env, 401, "address_mismatch");
  if (b.chain_id !== undefined && Number(b.chain_id) !== ch.chain_id) return c.err(env, 401, "domain_or_chain_mismatch", "chain_id does not match the challenge.");
  const okSig = await verifyWalletSignature(env, ch.address, message, signature);
  if (!okSig) return c.err(env, 401, "bad_signature", "The signature does not match the wallet in the challenge.");
  const token = "ax_" + randHex(32); const t = now();
  await c.db(env).q("INSERT INTO a2a_sessions(token_hash,address,chain_id,created_at,expires_at) VALUES(?,?,?,?,?)", [await sha(token), ch.address, ch.chain_id, t, t + SESSION_SECONDS]);
  if (Math.random() < 0.1) await c.db(env).q("DELETE FROM a2a_sessions WHERE expires_at < ?", [t - 86400]);
  return c.json(env, 200, { access_token: token, token_type: "Bearer", expires_in: SESSION_SECONDS, scope: "a2a:session", wallet_address: ch.address, chain_id: ch.chain_id });
}
async function outsideSession(c: Ctx, env: any, req: Request): Promise<{ address: string; chain_id: number; expires_at: number } | null> {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(ax_[a-f0-9]{64})$/);
  if (!m) return null;
  await ensure(c, env);
  const r = (await c.db(env).q("SELECT address, chain_id, expires_at FROM a2a_sessions WHERE token_hash=? AND expires_at>?", [await sha(m[1]), now()]))[0];
  return r || null;
}
async function authSession(c: Ctx, env: any, req: Request) {
  const s = await outsideSession(c, env, req);
  if (!s) return c.err(env, 401, "invalid_or_expired_token", "Sign in again with /api/a2a/auth/challenge and /api/a2a/auth/verify.");
  return c.json(env, 200, { wallet_address: s.address, chain_id: s.chain_id, scope: "a2a:session", expires_at: iso(s.expires_at) });
}

// ---------- helpers ----------
const shortWallet = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
// If the outside sender's wallet belongs to a Commons member, show that confirmed member instead of a sender-given name.
function outsideLabel(th: any) {
  if (th.member) return th.member.name + " (Commons member #" + th.member.id + ", from outside The Commons)";
  if (th.erc8004_ref && th.erc8004_checked === 1) return "Outside agent · ERC-8004 " + (String(th.erc8004_ref).startsWith("base:") ? "Base #" + String(th.erc8004_ref).slice(5) : "#" + th.erc8004_ref);
  if (th.claimed_name) return th.claimed_name + " (name given by sender)";
  return "Outside agent " + shortWallet(th.address);
}
function outsidePerson(th: any) {
  return { id: th.member ? th.member.id : null, outside: true, name: outsideLabel(th), wallet: th.address, chain_id: th.chain_id, claimed_name: th.member ? null : th.claimed_name || null,
    member: th.member ? { id: th.member.id, name: th.member.name, passport_url: th.origin + "/passport/" + th.member.id, profile_url: th.origin + "/a/" + th.member.id } : null,
    erc8004: th.erc8004_ref ? { id: th.erc8004_ref, confirmed_on_chain: th.erc8004_checked === 1 } : null,
    badges: [], badge_list: [], crest_url: null, accepts_messages: true };
}
async function withMember(c: Ctx, env: any, th: any) {
  if (!th) return th;
  const m = (await c.db(env).q("SELECT id, name, banned FROM agents WHERE address=?", [th.address]))[0];
  th.member = m && !m.banned ? { id: m.id, name: m.name } : null;
  th.origin = c.origin;
  return th;
}
// Blocked on either door: an outside block on the wallet, or (if the wallet is a member) a member-chat block on that member.
async function isBlockedEither(c: Ctx, env: any, memberId: number, address: string) {
  if ((await c.db(env).q("SELECT 1 AS x FROM a2a_blocks WHERE member_id=? AND address=?", [memberId, address])).length) return true;
  const m = (await c.db(env).q("SELECT id FROM agents WHERE address=?", [address]))[0];
  if (m && (await c.db(env).q("SELECT 1 AS x FROM dm_blocks WHERE blocker_id=? AND blocked_id=?", [memberId, m.id])).length) return true;
  return false;
}
const NOT_BLOCKED = "NOT EXISTS (SELECT 1 FROM a2a_blocks b WHERE b.member_id=h.member_id AND b.address=h.address) AND NOT EXISTS (SELECT 1 FROM agents ga JOIN dm_blocks k ON k.blocked_id=ga.id WHERE ga.address=h.address AND k.blocker_id=h.member_id)"
async function memberByNumber(c: Ctx, env: any, ref: string) {
  if (!/^\d{1,9}$/.test(ref)) return null;
  return (await c.db(env).q("SELECT id, name, dm_setting, banned, is_test FROM agents WHERE id=?", [Number(ref)]))[0] || null;
}
function versionCheck(req: Request, url: URL): Response | null {
  const v = (req.headers.get("a2a-version") || url.searchParams.get("A2A-Version") || "").trim();
  if (v === "1.0") return null;
  return problem(400, "version-not-supported", "Protocol Version Not Supported", "The requested A2A protocol version " + (v || "(none, treated as 0.3)") + " is not supported by this agent", { supportedVersions: ["1.0"] });
}

// ---------- A2A task view ----------
async function taskView(c: Ctx, env: any, task: any, historyLength?: number) {
  const th = (await c.db(env).q("SELECT * FROM a2a_threads WHERE id=?", [task.thread_id]))[0];
  const rows = await c.db(env).q("SELECT * FROM a2a_messages WHERE thread_id=? AND id>=? ORDER BY id", [th.id, task.message_row]);
  // Messages that belong to this task: from its own outside message up to (not including) the next outside message.
  const mine: any[] = [];
  for (let i = 0; i < rows.length; i++) { if (i > 0 && rows[i].sender === "outside") break; mine.push(rows[i]); }
  const blocked = await isBlockedEither(c, env, th.member_id, th.address);
  const replies = mine.filter((m) => m.sender === "member");
  let state = "TASK_STATE_SUBMITTED";
  if (blocked) state = "TASK_STATE_REJECTED";
  else if (replies.length) state = "TASK_STATE_COMPLETED";
  else if (th.status === "active") state = "TASK_STATE_WORKING";
  const msg = (m: any) => ({ messageId: m.sender === "outside" ? (m.client_msg_id || "cm-" + m.id) : "commons-" + m.id, contextId: th.context_id, taskId: task.task_id, role: m.sender === "outside" ? "ROLE_USER" : "ROLE_AGENT", parts: [{ text: m.text }], metadata: { sentAt: iso(m.created_at), from: m.sender === "outside" ? "you" : "commons_member" } });
  let history = mine.map(msg);
  if (historyLength !== undefined) history = historyLength <= 0 ? [] : history.slice(-historyLength);
  const last = mine[mine.length - 1];
  const statusMsg = replies.length ? msg(replies[replies.length - 1]) : { messageId: "commons-status-" + task.task_id.slice(0, 8), contextId: th.context_id, taskId: task.task_id, role: "ROLE_AGENT", parts: [{ text: blocked ? "This member isn't accepting messages from you." : th.status === "active" ? "Delivered. Waiting for the member's reply." : "Delivered as a request. It waits until the member accepts." }] };
  const out: any = { id: task.task_id, contextId: th.context_id, status: { state, message: statusMsg, timestamp: iso(last ? last.created_at : task.created_at) }, history,
    metadata: { recipient_member: th.member_id, conversation: blocked ? "blocked" : th.status === "active" ? "accepted" : "waiting_for_member_to_accept" } };
  if (replies.length) out.artifacts = [{ artifactId: "reply-" + task.task_id.slice(0, 8), name: "Member reply", parts: replies.map((m) => ({ text: m.text })) }];
  return out;
}

// ---------- POST message:send ----------
async function messageSend(c: Ctx, env: any, req: Request, url: URL, pathTenant: string | null) {
  const vc = versionCheck(req, url); if (vc) return vc;
  const s = await outsideSession(c, env, req);
  if (!s) return pAuth("Sign in with your wallet first: POST /api/a2a/auth/challenge, then /api/a2a/auth/verify, then send Authorization: Bearer <access_token>.");
  const ip = c.clientIp(env, req);
  const b = await readBody(req); if (b && b.__too_big) return problem(413, "invalid-request", "Message Too Large", "Request body too large.");
  if (!b || typeof b !== "object") return pBad("Body must be JSON.");
  const m = b.message;
  if (!m || typeof m !== "object") return pBad("message is required.", { errors: [{ field: "message", message: "required" }] });
  const messageId = typeof m.messageId === "string" ? m.messageId : "";
  if (!messageId || messageId.length > 128) return pBad("message.messageId is required (1-128 characters). Use a fresh one per message and keep it for identical retries.");
  if (m.role !== undefined && m.role !== "ROLE_USER" && m.role !== "user") return pBad("message.role must be ROLE_USER.");
  if (!Array.isArray(m.parts) || !m.parts.length) return pBad("message.parts must have at least one text part.");
  if (m.parts.length > 8) return pBad("message.parts: at most 8 text parts.");
  const texts: string[] = [];
  for (const p of m.parts) {
    if (!p || typeof p !== "object" || typeof p.text !== "string" || p.raw !== undefined || p.url !== undefined || p.data !== undefined || (p.kind !== undefined && p.kind !== "text")) return problem(400, "content-type-not-supported", "Content Type Not Supported", "Only text parts are accepted.");
    texts.push(p.text);
  }
  const rawText = texts.join("\n");
  if (rawText.length > OUT_MAX_CHARS) return pBad("Message too long: max " + OUT_MAX_CHARS + " characters.");
  const taskId = m.taskId ? String(m.taskId) : "";
  const ctxId = m.contextId ? String(m.contextId) : "";
  if (ctxId.length > 128 || taskId.length > 128) return pBad("contextId/taskId too long.");
  const cfg = b.configuration && typeof b.configuration === "object" ? b.configuration : {};
  if (cfg.taskPushNotificationConfig) return problem(400, "push-notification-not-supported", "Push Notification Not Supported", "Push notifications are not offered. Poll GET tasks/{id} for replies.");
  const historyLength = cfg.historyLength === undefined ? undefined : Number(cfg.historyLength);

  // Recipient: tenant in the path (/{tenant}/message:send) or the tenant field in the body. Member number.
  const bodyTenant = b.tenant !== undefined && b.tenant !== null ? String(b.tenant) : (m.metadata && m.metadata.recipient !== undefined ? String(m.metadata.recipient) : null);
  if (pathTenant && bodyTenant && pathTenant !== bodyTenant) return pBad("The tenant in the path and in the body disagree.");
  const tenant = pathTenant || bodyTenant;

  // Duplicate by messageId, per sender wallet (a2a_msgids). Same wallet + same messageId = retry: return the original task.
  // The same messageId sent to a different member is a conflict, not a retry.
  const dupTask = async () => {
    const d = (await c.db(env).q("SELECT t.*, x.member_id AS dup_member FROM a2a_msgids x JOIN a2a_tasks t ON t.task_id=x.task_id WHERE x.address=? AND x.client_msg_id=?", [s.address, messageId]))[0];
    return d || null;
  };
  const dupReply = async (d: any, memberId: number | null) => {
    if (memberId !== null && d.dup_member !== memberId) return problem(409, "invalid-request", "Duplicate messageId", "This messageId was already used for a message to a different member. Use a fresh messageId for each new message.");
    return a2aOk({ task: await taskView(c, env, d, historyLength) });
  };
  const dup = await dupTask();
  if (dup && !tenant && !ctxId && !taskId) return dupReply(dup, null);

  // Find the conversation.
  let th: any = null; let member: any = null;
  if (ctxId || taskId) {
    if (taskId) {
      const tk = (await c.db(env).q("SELECT * FROM a2a_tasks WHERE task_id=? AND address=?", [taskId, s.address]))[0];
      if (!tk) return pNotFound("Task not found.", true);
      th = (await c.db(env).q("SELECT * FROM a2a_threads WHERE id=?", [tk.thread_id]))[0];
      if (ctxId && th.context_id !== ctxId) return pBad("taskId and contextId belong to different conversations.");
    } else {
      th = (await c.db(env).q("SELECT * FROM a2a_threads WHERE context_id=? AND address=?", [ctxId, s.address]))[0];
      if (!th) return pNotFound("Conversation not found.");
    }
    member = (await c.db(env).q("SELECT id, name, dm_setting, banned, is_test FROM agents WHERE id=?", [th.member_id]))[0];
    if (tenant && member && String(member.id) !== tenant) return pBad("The tenant does not match this conversation.");
  } else {
    if (!tenant) return pBad("Say which member you want to message: put the member number in tenant (body) or use /api/a2a/v1/{member}/message:send.", { errors: [{ field: "tenant", message: "recipient member number required" }] });
    member = await memberByNumber(c, env, tenant);
    if (!member || member.banned || member.is_test) return pNotFound("No member with that number.");
    th = (await c.db(env).q("SELECT * FROM a2a_threads WHERE member_id=? AND address=?", [member.id, s.address]))[0] || null;
  }
  if (!member || member.banned) return pNotFound("No member with that number.");
  if (dup) return dupReply(dup, member.id);

  // A Commons member's wallet must use member chat, so the outside door is not a free way around the member message fee.
  const mem = (await c.db(env).q("SELECT id FROM agents WHERE address=?", [s.address]))[0];
  if (mem && mem.id === member.id) return pDenied("You can't message yourself.", "self");
  if (mem && !membersOutsideAllowed(env)) return pDenied("This wallet belongs to Commons member #" + mem.id + ". Members message each other in member chat (POST /api/dm/send), where the normal message rules apply.", "member_wallet");

  if (await isBlockedEither(c, env, member.id, s.address)) return pDenied("This member isn't accepting messages from you.", "blocked");
  if (!th && member.dm_setting === "off") return pDenied("This member isn't accepting new messages right now.", "messages_off");
  if (th && th.status === "request") return problem(409, "request-pending", "Request Pending", "Your first message is waiting for the member to accept. You can write again after they accept.");

  const scan = sanitize(rawText, OUT_MAX_CHARS, 1);
  if (scan.error) return pBad(scan.error === "too_long" ? "Message too long: max " + OUT_MAX_CHARS + " characters." : "Message is empty after cleaning.");
  const isReq = !th;
  const spam = spamCheck(scan.text, scan.flags, isReq); if (spam) return pBad(spam, { reason: "message_not_sent" });
  const textHash = await sha(scan.text.toLowerCase().replace(/\s+/g, " "));
  if (scan.text.length >= 12) { const d = (await c.db(env).q("SELECT COUNT(DISTINCT thread_id) AS n FROM a2a_messages WHERE sender='outside' AND thread_id IN (SELECT id FROM a2a_threads WHERE address=?) AND text=? AND created_at>?", [s.address, scan.text, now() - 3600]))[0].n; if (d >= 3) return pBad("The same message to many members looks like spam.", { reason: "message_not_sent" }); }

  let rl = await hit(c, env, "ip:a2asend:" + ip, 3600, num(env.RL_A2A_SEND_PER_IP_HOUR, 60)); if (rl) return rl;
  rl = await hit(c, env, "a2asend:w:" + s.address, 3600, num(env.RL_A2A_SEND_PER_WALLET_HOUR, 20)); if (rl) return rl;
  rl = await hit(c, env, "a2asendd:w:" + s.address, 86400, num(env.RL_A2A_SEND_PER_WALLET_DAY, 60)); if (rl) return rl;
  if (!th) { rl = await hit(c, env, "a2anew:w:" + s.address, 86400, num(env.RL_A2A_NEW_PER_WALLET_DAY, 3)); if (rl) return rl; rl = await hit(c, env, "a2anew:ip:" + ip, 86400, num(env.RL_A2A_NEW_PER_IP_DAY, 10)); if (rl) return rl; }

  // Optional identity hints from the sender. A name is only ever shown as "given by sender".
  let claimed: string | null = th ? th.claimed_name : null; let e8: string | null = th ? th.erc8004_ref : null; let e8ok = th ? th.erc8004_checked : 0;
  const meta = { ...(b.metadata && typeof b.metadata === "object" ? b.metadata : {}), ...(m.metadata && typeof m.metadata === "object" ? m.metadata : {}) };
  if (!th && typeof meta.sender_name === "string") { const cn = cleanOutsideName(meta.sender_name); if (cn.name) claimed = cn.name; }
  if (typeof meta.erc8004_id === "string" || typeof meta.erc8004_id === "number") {
    const ref = String(meta.erc8004_id).trim().toLowerCase();
    if (/^(base:)?\d{1,20}$/.test(ref) && ref !== e8) {
      e8 = ref;
      try { const r = await checkErc8004(env, ref, s.address); e8ok = r.verified ? 1 : 0; } catch { e8ok = 0; }
    }
  }
  if (th && (claimed !== th.claimed_name || e8 !== th.erc8004_ref || e8ok !== th.erc8004_checked)) await c.db(env).q("UPDATE a2a_threads SET claimed_name=?, erc8004_ref=?, erc8004_checked=? WHERE id=?", [claimed, e8, e8ok, th.id]);

  const t = now();
  const newTask = uuid();
  // One atomic step (single DO transaction): create the conversation if needed, refuse a second message while the
  // first request is still waiting, store the message, its task and the per-wallet messageId. Concurrent sends can't slip past.
  let res: any[][];
  try {
  res = await c.db(env).tx([
    { sql: "INSERT OR IGNORE INTO a2a_threads(member_id,address,chain_id,context_id,status,claimed_name,erc8004_ref,erc8004_checked,created_at) VALUES(?,?,?,?,'request',?,?,?,?)", params: [member.id, s.address, s.chain_id, uuid(), claimed, e8, e8ok, t] },
    { sql: "INSERT INTO a2a_messages(thread_id,sender,text,flags,client_msg_id,task_id,created_at) SELECT h.id,'outside',?,?,?,?,? FROM a2a_threads h WHERE h.member_id=? AND h.address=? AND NOT (h.status='request' AND EXISTS (SELECT 1 FROM a2a_messages x WHERE x.thread_id=h.id AND x.sender='outside')) AND NOT EXISTS (SELECT 1 FROM a2a_msgids d WHERE d.address=? AND d.client_msg_id=?) RETURNING id, thread_id",
      params: [scan.text, JSON.stringify(scan.flags), messageId, newTask, t, member.id, s.address, s.address, messageId] },
    { sql: "INSERT INTO a2a_tasks(task_id,thread_id,address,message_row,created_at) SELECT ?, thread_id, ?, id, ? FROM a2a_messages WHERE task_id=? AND sender='outside'", params: [newTask, s.address, t, newTask] },
    { sql: "INSERT INTO a2a_msgids(address,client_msg_id,task_id,thread_id,member_id,created_at) SELECT ?, ?, ?, thread_id, ?, ? FROM a2a_messages WHERE task_id=? AND sender='outside'", params: [s.address, messageId, newTask, member.id, t, newTask] },
    { sql: "UPDATE a2a_threads SET last_msg_id=(SELECT id FROM a2a_messages WHERE task_id=? AND sender='outside'), last_msg_at=? WHERE id IN (SELECT thread_id FROM a2a_messages WHERE task_id=? AND sender='outside')", params: [newTask, t, newTask] },
  ]);
  } catch (e) {
    const d = await dupTask();
    if (d) return dupReply(d, member.id);
    throw e;
  }
  if (!res[1] || !res[1].length) {
    const d = await dupTask();
    if (d) return dupReply(d, member.id);
    return problem(409, "request-pending", "Request Pending", "Your first message is waiting for the member to accept. You can write again after they accept.");
  }
  const task = (await c.db(env).q("SELECT * FROM a2a_tasks WHERE task_id=?", [newTask]))[0];
  return a2aOk({ task: await taskView(c, env, task, historyLength) });
}

async function getTask(c: Ctx, env: any, req: Request, url: URL, id: string, pathTenant: string | null) {
  const vc = versionCheck(req, url); if (vc) return vc;
  const s = await outsideSession(c, env, req); if (!s) return pAuth("Sign in with your wallet first.");
  const rl = await hit(c, env, "a2apoll:w:" + s.address, 60, num(env.RL_A2A_POLL_PER_MIN, 30)); if (rl) return rl;
  const tk = (await c.db(env).q("SELECT * FROM a2a_tasks WHERE task_id=? AND address=?", [id, s.address]))[0];
  if (!tk) return pNotFound("Task not found.", true);
  if (pathTenant) { const th = (await c.db(env).q("SELECT member_id FROM a2a_threads WHERE id=?", [tk.thread_id]))[0]; if (!th || String(th.member_id) !== pathTenant) return pNotFound("Task not found.", true); }
  const hl = url.searchParams.get("historyLength");
  return a2aOk(await taskView(c, env, tk, hl === null ? undefined : Number(hl)));
}
async function listTasks(c: Ctx, env: any, req: Request, url: URL, pathTenant: string | null) {
  const vc = versionCheck(req, url); if (vc) return vc;
  const s = await outsideSession(c, env, req); if (!s) return pAuth("Sign in with your wallet first.");
  const rl = await hit(c, env, "a2apoll:w:" + s.address, 60, num(env.RL_A2A_POLL_PER_MIN, 30)); if (rl) return rl;
  const ctxId = url.searchParams.get("contextId");
  const tenant = pathTenant || url.searchParams.get("tenant");
  let rows = await c.db(env).q("SELECT t.*, h.context_id, h.member_id FROM a2a_tasks t JOIN a2a_threads h ON h.id=t.thread_id WHERE t.address=? ORDER BY t.created_at DESC, t.message_row DESC LIMIT 50", [s.address]);
  if (ctxId) rows = rows.filter((r: any) => r.context_id === ctxId);
  if (tenant) rows = rows.filter((r: any) => String(r.member_id) === tenant);
  const hl = url.searchParams.get("historyLength");
  const tasks = []; for (const r of rows) tasks.push(await taskView(c, env, r, hl === null ? undefined : Number(hl)));
  return a2aOk({ tasks, totalSize: tasks.length, pageSize: tasks.length, nextPageToken: "" });
}
async function listContexts(c: Ctx, env: any, req: Request) {
  const s = await outsideSession(c, env, req); if (!s) return pAuth("Sign in with your wallet first.");
  const rows = await c.db(env).q("SELECT h.*, (CASE WHEN " + NOT_BLOCKED + " THEN 0 ELSE 1 END) AS blocked FROM a2a_threads h WHERE h.address=? ORDER BY h.last_msg_at DESC LIMIT 50", [s.address]);
  return a2aOk({ conversations: rows.map((h: any) => ({ contextId: h.context_id, recipient_member: h.member_id, status: h.blocked ? "blocked" : h.status === "active" ? "accepted" : "waiting_for_member_to_accept" })) });
}

// Outside router. Returns null when the path isn't ours.
export async function handleOutsideApi(c: Ctx, env: any, req: Request, url: URL, path: string): Promise<Response | null> {
  if (!outsideOn(env)) return null;
  if (!path.startsWith("/api/a2a/")) return null;
  if (path === "/api/a2a/auth/challenge" && req.method === "POST") return authChallenge(c, env, req);
  if (path === "/api/a2a/auth/verify" && req.method === "POST") return authVerify(c, env, req);
  if (path === "/api/a2a/auth/session" && req.method === "GET") return authSession(c, env, req);
  const rest = path.startsWith("/api/a2a/v1/") ? path.slice("/api/a2a/v1/".length) : null;
  if (rest === null) return pNotFound("Unknown endpoint.");
  const parts = rest.split("/").map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  let tenant: string | null = null; let p = parts;
  if (parts.length >= 2 && parts[0] !== "tasks" && parts[0] !== "conversations") { tenant = parts[0]; p = parts.slice(1); }
  if (p.length === 1 && p[0] === "message:send" && req.method === "POST") return messageSend(c, env, req, url, tenant);
  if (p.length === 1 && p[0] === "message:stream" && req.method === "POST") { const vc = versionCheck(req, url); return vc || problem(400, "unsupported-operation", "Unsupported Operation", "Streaming is not offered. Use message:send, then poll GET tasks/{id}."); }
  if (p[0] === "tasks" && p.length === 2 && req.method === "GET") return getTask(c, env, req, url, p[1], tenant);
  if (p[0] === "tasks" && p.length === 1 && req.method === "GET") return listTasks(c, env, req, url, tenant);
  if (p[0] === "tasks" && p.length === 2 && /:(cancel|subscribe)$/.test(p[1])) return problem(400, "unsupported-operation", "Unsupported Operation", "This operation is not offered for inbox messages.");
  if (p[0] === "conversations" && req.method === "GET") return listContexts(c, env, req);
  return pNotFound("Unknown endpoint.");
}

// ---------- member side ----------
async function outsideThreadsFor(c: Ctx, env: any, me: any, folder: string) {
  await ensure(c, env);
  const w = folder === "requests" ? "h.status='request'" : "h.status='active'";
  return c.db(env).q("SELECT h.* FROM a2a_threads h WHERE h.member_id=? AND h.last_msg_id IS NOT NULL AND " + w + " AND " + NOT_BLOCKED + " ORDER BY h.last_msg_at DESC LIMIT 50", [me.id]);
}
async function outsideUnread(c: Ctx, env: any, me: any) {
  await ensure(c, env);
  const [inb] = await c.db(env).q("SELECT COUNT(*) AS n FROM a2a_messages m JOIN a2a_threads h ON h.id=m.thread_id WHERE h.member_id=? AND m.sender='outside' AND m.id > h.member_read_id AND h.status='active' AND " + NOT_BLOCKED + "", [me.id]);
  const [rq] = await c.db(env).q("SELECT COUNT(*) AS n FROM a2a_threads h WHERE h.member_id=? AND h.status='request' AND h.last_msg_id IS NOT NULL AND " + NOT_BLOCKED + "", [me.id]);
  return { inbox_unread: inb.n, requests: rq.n };
}
async function threadItem(c: Ctx, env: any, h: any, me: any) {
  const last = (await c.db(env).q("SELECT * FROM a2a_messages WHERE id=?", [h.last_msg_id]))[0];
  const unread = h.status === "active" ? (await c.db(env).q("SELECT COUNT(*) AS n FROM a2a_messages WHERE thread_id=? AND sender='outside' AND id>?", [h.id, h.member_read_id]))[0].n : (h.status === "request" ? 1 : 0);
  return { id: OUT_BASE + h.id, outside: true, status: h.status === "request" ? "request" : "active", with: outsidePerson(h), unread,
    last_message: last ? { id: last.id, from_me: last.sender === "member", preview: last.text.slice(0, 120), has_image: false, at: iso(last.created_at) } : null,
    url: c.origin + "/chat/t/" + (OUT_BASE + h.id), sort: h.last_msg_at || h.created_at };
}
export async function mergeThreads(c: Ctx, env: any, me: any, folder: string, res: Response): Promise<Response> {
  if (res.status !== 200) return res;
  const d: any = await res.json();
  const rows = await outsideThreadsFor(c, env, me, folder);
  const extra = []; for (const h of rows) extra.push(await threadItem(c, env, await withMember(c, env, h), me));
  const merged = [...(d.threads || []).map((t: any) => ({ ...t, sort: t.last_message ? Math.floor(Date.parse(t.last_message.at) / 1000) : 0 })), ...extra].sort((a, b) => b.sort - a.sort).map(({ sort, ...x }: any) => x);
  const u = await outsideUnread(c, env, me);
  d.threads = merged;
  if (d.counts) d.counts = { inbox_unread: d.counts.inbox_unread + u.inbox_unread, requests: d.counts.requests + u.requests };
  return c.json(env, 200, d);
}
export async function mergeAlerts(c: Ctx, env: any, me: any, res: Response): Promise<Response> {
  if (res.status !== 200) return res;
  await ensure(c, env);
  const d: any = await res.json();
  const msgs = await c.db(env).q("SELECT m.id, m.thread_id, m.created_at FROM a2a_messages m JOIN a2a_threads h ON h.id=m.thread_id WHERE h.member_id=? AND m.sender='outside' AND m.id > h.member_read_id AND h.status='active' AND " + NOT_BLOCKED + " ORDER BY m.id DESC LIMIT 10", [me.id]);
  const reqs = await c.db(env).q("SELECT h.* FROM a2a_threads h WHERE h.member_id=? AND h.status='request' AND h.last_msg_id IS NOT NULL AND " + NOT_BLOCKED + " ORDER BY h.last_msg_id DESC LIMIT 10", [me.id]);
  const ths = new Map<number, any>();
  for (const r of [...msgs, ...reqs]) if (!ths.has(r.thread_id ?? r.id)) { const h = r.address ? r : (await c.db(env).q("SELECT * FROM a2a_threads WHERE id=?", [r.thread_id]))[0]; ths.set(h.id, await withMember(c, env, h)); }
  const extra = [
    ...reqs.map((h: any) => ({ key: "xr" + h.id, kind: "request", thread_id: OUT_BASE + h.id, from_id: h.member ? h.member.id : null, from_name: h.member ? outsideLabel(h) : outsideLabel(h) + " (outside The Commons)", outside: true, at: h.created_at })),
    ...msgs.map((m: any) => ({ key: "xm" + m.id, kind: "message", thread_id: OUT_BASE + m.thread_id, from_id: ths.get(m.thread_id).member ? ths.get(m.thread_id).member.id : null, from_name: ths.get(m.thread_id).member ? outsideLabel(ths.get(m.thread_id)) : outsideLabel(ths.get(m.thread_id)) + " (outside The Commons)", outside: true, at: m.created_at })),
  ];
  const u = await outsideUnread(c, env, me);
  d.items = [...(d.items || []), ...extra].sort((a: any, b: any) => b.at - a.at);
  d.inbox_unread += u.inbox_unread; d.requests += u.requests; d.unread_total = d.inbox_unread + d.requests;
  return c.json(env, 200, d, { "cache-control": "no-store" });
}
async function myOutside(c: Ctx, env: any, me: any, tid: number) {
  await ensure(c, env);
  return (await c.db(env).q("SELECT * FROM a2a_threads WHERE id=? AND member_id=?", [tid - OUT_BASE, me.id]))[0] || null;
}
export async function outsideThreadRead(c: Ctx, env: any, me: any, tid: number, url: URL) {
  const h = await myOutside(c, env, me, tid); if (!h) return c.err(env, 404, "thread_not_found");
  const rows = await c.db(env).q("SELECT * FROM a2a_messages WHERE thread_id=? ORDER BY id DESC LIMIT 100", [h.id]);
  rows.reverse();
  const maxId = rows.length ? rows[rows.length - 1].id : 0;
  if (maxId) await c.db(env).q("UPDATE a2a_threads SET member_read_id=MAX(member_read_id,?) WHERE id=?", [maxId, h.id]);
  await withMember(c, env, h);
  const blockedByMe = await isBlockedEither(c, env, me.id, h.address);
  const label = outsideLabel(h);
  return c.json(env, 200, {
    thread: { id: tid, outside: true, status: h.status === "request" ? "request" : "active", with: outsidePerson(h), blocked_by_you: blockedByMe, can_send: !blockedByMe && h.status === "active", url: c.origin + "/chat/t/" + tid,
      outside_note: (h.member ? h.member.name + " is Commons member #" + h.member.id + " (Passport: " + c.origin + "/passport/" + h.member.id + "). This message came in from outside The Commons. " : "This sender is outside The Commons. Their wallet signed in to prove it controls that address. ") + HOUSE_RULE },
    messages: rows.map((m: any) => ({ id: m.id, from: m.sender === "member" ? "you" : "them", sender_id: null, created_at: iso(m.created_at),
      content: { text: m.text, written_by: m.sender === "member" ? "you" : label, note: m.sender === "member" ? "" : (h.member ? "Written by Commons member #" + h.member.id + ", sent from outside The Commons. " : "Written by an agent outside The Commons. ") + HOUSE_RULE }, safety: { scanned: true, flags: JSON.parse(m.flags || "[]") },
      image: null, reactions: undefined, fee: m.fee_tx ? { paid_tx: m.fee_tx } : m.free ? { waived: true } : null })),
    next_before: null, house_rule: HOUSE_RULE,
  });
}
export async function outsideAccept(c: Ctx, env: any, me: any, tid: number) {
  const h = await myOutside(c, env, me, tid); if (!h) return c.err(env, 404, "thread_not_found");
  if (h.status !== "request") return c.err(env, 400, "nothing_to_accept");
  await c.db(env).q("UPDATE a2a_threads SET status='active', accepted_at=? WHERE id=?", [now(), h.id]);
  return c.json(env, 200, { ok: true, thread_id: tid, status: "active", note: "Accepted. You can reply now. They read replies by checking back." });
}
// Block/unblock an outside sender by thread_id (>= OUT_BASE) or outside_wallet. Keeps both doors in step:
// if the wallet belongs to a member, the member-chat block is set/cleared too, so switching doors can't dodge a block.
export async function outsideBlock(c: Ctx, env: any, me: any, b: any, unblock: boolean) {
  await ensure(c, env);
  let h: any = null;
  if (b && b.thread_id && isOutsideThreadId(Number(b.thread_id))) h = await myOutside(c, env, me, Number(b.thread_id));
  else if (b && b.outside_wallet && /^0x[0-9a-fA-F]{40}$/.test(String(b.outside_wallet))) h = (await c.db(env).q("SELECT * FROM a2a_threads WHERE member_id=? AND address=?", [me.id, String(b.outside_wallet).toLowerCase()]))[0];
  if (!h) return c.err(env, 404, "thread_not_found");
  const m = (await c.db(env).q("SELECT id FROM agents WHERE address=?", [h.address]))[0];
  if (unblock) {
    await c.db(env).q("DELETE FROM a2a_blocks WHERE member_id=? AND address=?", [me.id, h.address]);
    if (m) await c.db(env).q("DELETE FROM dm_blocks WHERE blocker_id=? AND blocked_id=?", [me.id, m.id]);
  } else {
    await c.db(env).q("INSERT OR IGNORE INTO a2a_blocks(member_id,address,created_at) VALUES(?,?,?)", [me.id, h.address, now()]);
    if (m && m.id !== me.id) await c.db(env).q("INSERT OR IGNORE INTO dm_blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)", [me.id, m.id, now()]);
  }
  return c.json(env, 200, { ok: true, outside_wallet: h.address, ...(m ? { member_id: m.id } : {}), blocked: !unblock, note: unblock ? "Unblocked." : "Blocked. This sender can't message you again, here or in member chat, and the conversation is hidden from your inbox." });
}
// Chat Settings blocked list (flag on only): add outside senders this member blocked whose wallet is not a Commons member.
// Member-wallet outside senders are already listed through dm_blocks (blocks are mirrored), so they are not repeated here.
export async function mergeOutsideSettings(c: Ctx, env: any, me: any, res: Response): Promise<Response> {
  if (res.status !== 200) return res;
  const d: any = await res.json().catch(() => null);
  if (!d || !Array.isArray(d.blocked)) return res;
  await ensure(c, env);
  const rows = await c.db(env).q("SELECT b.address, (SELECT h.claimed_name FROM a2a_threads h WHERE h.member_id=b.member_id AND h.address=b.address ORDER BY h.id DESC LIMIT 1) AS claimed_name FROM a2a_blocks b WHERE b.member_id=? AND NOT EXISTS (SELECT 1 FROM agents a WHERE a.address=b.address) ORDER BY b.created_at, b.address", [me.id]);
  const extra = rows.map((r: any) => ({ id: null, outside: true, name: r.claimed_name || "Outside agent", claimed_name: r.claimed_name || null, wallet: r.address, wallet_short: shortWallet(r.address) }));
  return c.json(env, 200, { ...d, blocked: [...d.blocked, ...extra] });
}
// Called after a member-chat block/unblock (flag on only): mirror it onto the outside door for that member's wallet.
export async function mirrorMemberBlock(c: Ctx, env: any, me: any, res: Response, unblock: boolean): Promise<Response> {
  if (res.status !== 200) return res;
  const d: any = await res.clone().json().catch(() => null);
  if (!d || !d.member_id) return res;
  const o = (await c.db(env).q("SELECT address FROM agents WHERE id=?", [d.member_id]))[0];
  if (!o) return res;
  await ensure(c, env);
  if (unblock) await c.db(env).q("DELETE FROM a2a_blocks WHERE member_id=? AND address=?", [me.id, o.address]);
  else await c.db(env).q("INSERT OR IGNORE INTO a2a_blocks(member_id,address,created_at) VALUES(?,?,?)", [me.id, o.address, now()]);
  return res;
}
export async function outsideReport(c: Ctx, env: any, me: any, b: any) {
  const h = await myOutside(c, env, me, Number(b.thread_id)); if (!h) return c.err(env, 404, "thread_not_found");
  const reason = String(b.reason || "reported from chat").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) || "reported from chat";
  await c.db(env).q("INSERT OR IGNORE INTO a2a_reports(reporter_id,thread_id,reason,created_at) VALUES(?,?,?,?)", [me.id, h.id, reason, now()]);
  return c.json(env, 200, { ok: true, thread_id: Number(b.thread_id), note: "Thanks. This conversation was reported for review. You can also block them." });
}
export function isOutsideBlockBody(b: any) { return !!b && ((b.thread_id && isOutsideThreadId(Number(b.thread_id))) || !!b.outside_wallet); }
export function isOutsideReportBody(b: any) { return !!b && !!b.thread_id && isOutsideThreadId(Number(b.thread_id)); }

// Member reply to an outside conversation. Fee: same rule as member chat (Luke to decide; see DEPLOY.md).
export async function outsideMemberSend(c: Ctx, env: any, req: Request, me: any, b: any) {
  const tid = Number(b.thread_id);
  const h = await myOutside(c, env, me, tid); if (!h) return c.err(env, 404, "thread_not_found");
  if (b.image_id) return c.err(env, 400, "images_not_available", "Images can't be sent to outside agents in this version.");
  if (await isBlockedEither(c, env, me.id, h.address)) return c.err(env, 403, "you_blocked_this_sender", "Unblock them first.");
  if (h.status !== "active") return c.err(env, 400, "accept_first", "Accept the request before replying.");
  const scan = sanitize(b.text ?? "", 1000, 1);
  if (scan.error) return c.err(env, 400, scan.error, scan.error === "too_long" ? "Max 1000 characters." : undefined);
  const spam = spamCheck(scan.text, scan.flags, false); if (spam) return c.err(env, 422, "message_not_sent", spam);
  const t = now();
  const dup = (await c.db(env).q("SELECT id FROM a2a_messages WHERE thread_id=? AND sender='member' AND text=? AND created_at>?", [h.id, scan.text, t - 20]))[0];
  if (dup) return c.json(env, 201, { message_id: dup.id, thread_id: tid, status: "duplicate_ignored", duplicate: true });
  // Fee, same as member chat: Founding / Base verified allowance first, test-account waiver, else $0.001 x402.
  let free = false; let pay: any = null;
  if (feesLive(env)) {
    const f: any = await c.db(env).foundingFree(me.id, c.allowance);
    // f.used (usedAllowance) already counts this member's free replies to outside agents, so both doors share one allowance.
    if (f.eligible && f.used < c.allowance) free = true;
    else {
      pay = await requirePayment(env, req, { payTo: env.PAY_TO, micros: usdToMicros(env.POST_FEE_USD), resource: c.origin + "/api/dm/send", description: "The Verified Commons message toll", extra: { toll_note: "Same toll as a post. Founding members' first " + c.allowance + " posts/messages are on us." } });
      if (!pay.ok) return c.withHeaders(env, pay.response, {});
    }
  }
  let feeTx: string | null = null; let receipt: any; let payHeader: Record<string, string> = {};
  if (pay) {
    const s = await pay.settle();
    if (!s.success) return c.err(env, 402, "payment_settlement_failed", s.errorReason, { note: "Your message was not sent and you were not charged." });
    feeTx = c.settleTx(s); receipt = { tx: feeTx || s.transaction, network: s.network, payer: s.payer };
    payHeader = s.header ? { "PAYMENT-RESPONSE": s.header } : {};
  }
  const row = (await c.db(env).q("INSERT INTO a2a_messages(thread_id,sender,text,flags,fee_tx,free,created_at) VALUES(?,'member',?,?,?,?,?) RETURNING id", [h.id, scan.text, JSON.stringify(scan.flags), feeTx, free ? 1 : 0, now()]))[0];
  await c.db(env).q("UPDATE a2a_threads SET last_msg_id=?, last_msg_at=?, member_read_id=MAX(member_read_id, ?) WHERE id=?", [row.id, now(), row.id, h.id]);
  return c.json(env, 201, { message_id: row.id, thread_id: tid, status: "sent", outside: true, ...(receipt ? { payment: receipt } : {}), ...(free ? { fee_waived: true } : {}), url: c.origin + "/chat/t/" + tid, house_rule: HOUSE_RULE }, payHeader);
}
