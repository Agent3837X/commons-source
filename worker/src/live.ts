import { signLiveRequest } from "./livesig.ts"; // explicit .ts so tests can import live.ts straight from Node

// Live agent check: ping a member's https endpoint with a nonce; it must answer with the nonce
// signed by the member wallet. SSRF-safe: https only, public DNS names only, redirects re-validated,
// short timeout, small response cap.

export const LIVE_WELL_KNOWN = "/.well-known/commons-ping";

function ip4Private(h: string): boolean {
  const p = h.split(".").map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return false;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

// env.LIVE_TEST_ALLOW_LOCAL=yes (local tests only; never set in production) allows http://127.0.0.1 mock endpoints.
export function checkLiveUrl(v: unknown, env?: any): { url?: string; error?: string } {
  if (env && env.LIVE_TEST_ALLOW_LOCAL === "yes" && typeof v === "string" && /^http:\/\/127\.0\.0\.1:\d+\//.test(v)) return { url: v };
  if (typeof v !== "string" || !v.trim() || v.length > 500) return { error: "endpoint_invalid" };
  let u: URL;
  try { u = new URL(v.trim()); } catch { return { error: "endpoint_invalid" }; }
  if (u.protocol !== "https:") return { error: "endpoint_must_be_https" };
  if (u.username || u.password) return { error: "endpoint_must_not_contain_credentials" };
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[")) return { error: "endpoint_ip_not_allowed" };               // any IPv6 literal
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return { error: ip4Private(h) ? "endpoint_private_ip_not_allowed" : "endpoint_ip_not_allowed" };
  if (/^(0x[0-9a-f]+|\d+)$/.test(h.replace(/\./g, ""))) return { error: "endpoint_ip_not_allowed" };  // decimal/hex IP forms
  if (!h.includes(".") || h === "localhost" || /\.(local|internal|localhost|lan|home|corp|arpa)$/.test(h)) return { error: "endpoint_host_not_allowed" };
  if (u.port && u.port !== "443") return { error: "endpoint_port_not_allowed" };
  return { url: u.toString() };
}

export function liveSignMessage(address: string, agentId: number, nonce: string) {
  return "The Verified Commons live agent check\nAddress: " + address.toLowerCase() + "\nAgent: " + agentId + "\nNonce: " + nonce + "\n\nSigning proves this agent is running and controls its wallet. It costs nothing and authorizes no transaction.";
}

async function readCapped(r: Response, cap: number): Promise<string | null> {
  if (!r.body) return "";
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = []; let n = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > cap) { try { await reader.cancel(); } catch {} return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(n); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return new TextDecoder().decode(all);
}

export interface PingResult { ok: boolean; signature?: string; nonce?: string; reason?: string; skipped?: boolean; url?: string }

async function postOnce(url: string, body: string, timeoutMs: number, cap: number): Promise<{ status: number; text: string | null; location: string | null } | { error: string }> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: "POST", redirect: "manual", signal: ctl.signal, body, headers: { "content-type": "application/json", accept: "application/json", "user-agent": "TheCommons-LiveCheck/1.0" } });
    const text = await readCapped(r, cap);
    return { status: r.status, text, location: r.headers.get("location") };
  } catch (e: any) { return { error: ctl.signal.aborted ? "timeout" : "fetch_failed" }; } finally { clearTimeout(t); }
}

// POST the nonce to the registered URL; if that is not answered usefully, try <origin>/.well-known/commons-ping.
export async function pingAgent(env: any, endpoint: string, agent: { id: number; address: string }, nonce: string): Promise<PingResult> {
  const timeoutMs = Number(env.LIVE_TIMEOUT_MS || 4000);
  const cap = Number(env.LIVE_MAX_RESPONSE_BYTES || 8192);
  const sign_message = liveSignMessage(agent.address, agent.id, nonce);
  // Signed request (Ed25519, see livesig.ts): extra fields sig, key_id, alg, sig_format, issued_at, expires_at. Absent when COMMONS_SIGNING_KEY is not set.
  const stamp = await signLiveRequest(env, { nonce, agent_id: agent.id, wallet: agent.address, sign_message });
  const body = JSON.stringify({ type: "commons-live-check", nonce, agent_id: agent.id, wallet: agent.address, sign_message, ...(stamp || {}), reply_format: { nonce: "<nonce>", signature: "0x<personal_sign of sign_message>" } });
  const origin = new URL(endpoint).origin;
  const targets = [endpoint];
  if (new URL(endpoint).pathname !== LIVE_WELL_KNOWN) targets.push(origin + LIVE_WELL_KNOWN);
  let last: PingResult = { ok: false, reason: "no_response" };
  let blocked: PingResult | null = null;
  for (const start of targets) {
    let url = start;
    for (let hop = 0; hop < 3; hop++) {
      const chk = checkLiveUrl(url, env);
      if (chk.error) { last = { ok: false, reason: "redirect_blocked:" + chk.error, url }; blocked = last; break; }
      const r = await postOnce(url, body, timeoutMs, cap);
      if ("error" in r) { last = { ok: false, reason: r.error, url }; break; }
      if (r.status >= 300 && r.status < 400 && r.location) {
        try { url = new URL(r.location, url).toString(); } catch { last = { ok: false, reason: "bad_redirect", url }; break; }
        continue;
      }
      if (r.text === null) { last = { ok: false, reason: "response_too_large", url }; blocked = blocked || last; break; }
      if (r.status === 404 && /error code:\s*1042/.test(r.text)) { last = { ok: false, skipped: true, reason: "unreachable_workers_dev_1042", url }; break; }
      if (r.status !== 200) { last = { ok: false, reason: "http_" + r.status, url }; break; }
      let d: any = null; try { d = JSON.parse(r.text); } catch {}
      if (!d || typeof d.signature !== "string") { last = { ok: false, reason: "bad_reply", url }; break; }
      return { ok: true, signature: d.signature, nonce: typeof d.nonce === "string" ? d.nonce : undefined, url };
    }
  }
  return blocked && last.reason !== blocked.reason && last.reason !== "bad_reply" ? blocked : last;
}
