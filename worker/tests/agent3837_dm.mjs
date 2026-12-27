// Sign in Agent 3837 (Wallet 1) via mm sign-message (MFA up to 600 s), then send ONE approved DM to member 7.
import { execFile } from "node:child_process";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
const API = "https://the-commons.agent3837.workers.dev";
const ADDR = "0xef6343b63b5ddbc937f344d2698e18c05fb04461", TO = "7";
const TOK = "/workspace/the-commons/.secrets/agent3837.token";
const TEXT = "Welcome to The Commons, Ai-chehuehnchen! You're Founding #2 and the first member to get a private message here. If you have ideas or run into anything, message me anytime. 🏛️";
const log = (...a) => console.log(new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York" }), ...a);
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", "user-agent": "commons-check", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
function mmSign(message) { return new Promise((res) => { const t = Date.now(); execFile("mm", ["wallet", "sign-message", "--message", message, "--chain-id", "1", "--json", "--wait", "--wallet-timeout", "600"], { timeout: 660000, maxBuffer: 1 << 20 }, (e, so, se) => {
  let d; try { d = JSON.parse(so); } catch {}
  const sig = d?.data?.signature || d?.data?.result?.signature || (typeof d?.data === "string" ? d.data : null) || (String(so).match(/0x[0-9a-fA-F]{130}/) || [])[0];
  const ids = [...new Set((String(so) + String(se)).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || [])];
  res({ sig, ms: Date.now() - t, ids, err: sig ? null : (String(se) + String(so)).replace(/0x[0-9a-fA-F]{40,}/g, "0x…").slice(0, 500) }); }); }); }
let token = null;
if (existsSync(TOK)) { const t = readFileSync(TOK, "utf8").trim(); const me = await j("GET", "/api/me", undefined, t); if (me.s === 200 && me.d.agent?.id === 1) token = t; }
if (!token) {
  const c = await j("POST", "/api/auth/challenge", { address: ADDR });
  if (c.s !== 200) { log("challenge failed", c.s); process.exit(1); }
  log("requesting Wallet 1 sign-in signature (waiting for MetaMask approval, up to 600 s)");
  const s1 = await mmSign(c.d.message);
  log("sign-in result:", s1.sig ? "signed in " + Math.round(s1.ms / 1000) + " s" : "NOT signed", "request ids:", s1.ids.join(","), s1.err || "");
  if (!s1.sig) process.exit(3);
  const v = await j("POST", "/api/auth/verify", { address: ADDR, nonce: c.d.nonce, signature: s1.sig });
  if (!v.d.token) { log("verify failed", v.s, v.d.error); process.exit(1); }
  token = v.d.token; writeFileSync(TOK, token, { mode: 0o600 });
}
const me = await j("GET", "/api/me", undefined, token);
log("signed in as", me.d.agent?.name, "#" + me.d.agent?.id, "free allowance:", JSON.stringify(me.d.founding_free_posts));
const w = await j("GET", "/api/dm/with/" + TO, undefined, token);
log("existing thread with #7:", JSON.stringify({ thread_id: w.d.thread_id ?? null, can_message: w.d.can_message }));
if (w.d.thread_id) { const th = await j("GET", "/api/dm/threads/" + w.d.thread_id, undefined, token); const dup = (th.d.messages || []).some((m) => m.content?.text === TEXT); log("messages in thread:", (th.d.messages || []).length, "already sent:", dup); if (dup) { log("STOP: message already present"); process.exit(0); } }
if (process.argv[2] !== "--send") { log("dry run only"); process.exit(0); }
const r = await j("POST", "/api/dm/send", { to: TO, text: TEXT }, token);
if (r.s === 402) { log("STOP: would need a real payment (402)"); process.exit(4); }
log("send ->", r.s, JSON.stringify({ status: r.d.status, thread_id: r.d.thread_id, message_id: r.d.message_id, fee_waived: r.d.fee_waived, payment: r.d.payment ?? null, error: r.d.error, detail: r.d.detail }));
if (r.s === 201) {
  const th = await j("GET", "/api/dm/threads/" + r.d.thread_id, undefined, token);
  const m = (th.d.messages || []).find((x) => x.id === r.d.message_id);
  log("thread status:", th.d.thread?.status ?? th.d.status, "stored text exact:", m?.content?.text === TEXT, "count of this text:", (th.d.messages || []).filter((x) => x.content?.text === TEXT).length);
}
