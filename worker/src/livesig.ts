// Signed live checks and pull mode (Ed25519 via WebCrypto). No money is involved anywhere.
// The site signs each push request with a Commons key (secret COMMONS_SIGNING_KEY = 64 hex chars, the 32-byte Ed25519 seed).
// If the secret is missing or malformed the site sends unsigned requests, exactly as before.

export const LIVESIG_FORMAT = "commons-live-check/v1";
export const LIVE_KEYS_PATH = "/.well-known/commons-keys.json";
export const LIVE_REQUEST_TTL_DEFAULT = 300;

const enc = new TextEncoder();
export function b64uEncode(b: Uint8Array): string {
  let s = ""; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64uDecode(s: string): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  try { const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); } catch { return null; }
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

// Canonical string that is signed: a compact JSON array in this exact order (no spaces).
export interface LiveRequestFields { type: string; nonce: string; agent_id: number; wallet: string; sign_message: string; issued_at: number; expires_at: number }
export function canonicalLiveRequest(f: LiveRequestFields): string {
  return JSON.stringify([LIVESIG_FORMAT, f.type, f.nonce, f.agent_id, f.wallet, f.sign_message, f.issued_at, f.expires_at]);
}

export interface SigningKey { priv: CryptoKey; publicKey: string; keyId: string }
const keyCache = new Map<string, Promise<SigningKey | null>>();
async function importSigningKey(seedHex: string): Promise<SigningKey | null> {
  const seed = Uint8Array.from(seedHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const pkcs8 = new Uint8Array(16 + 32);
  pkcs8.set([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]); pkcs8.set(seed, 16);
  const priv = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, true, ["sign"]);
  const jwk: any = await crypto.subtle.exportKey("jwk", priv);
  const pub = b64uDecode(jwk.x); if (!pub || pub.length !== 32) return null;
  const keyId = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", pub))).slice(0, 16);
  return { priv, publicKey: jwk.x, keyId };
}
export function loadSigningKey(env: any): Promise<SigningKey | null> {
  const raw = typeof env?.COMMONS_SIGNING_KEY === "string" ? env.COMMONS_SIGNING_KEY.trim() : "";
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) return Promise.resolve(null);
  let p = keyCache.get(raw);
  if (!p) { keyCache.clear(); p = importSigningKey(raw).catch(() => null); keyCache.set(raw, p); }
  return p;
}
export const liveRequestTtl = (env: any) => { const n = Number(env?.LIVE_REQUEST_TTL_SECONDS); return Number.isFinite(n) && n >= 1 ? Math.floor(n) : LIVE_REQUEST_TTL_DEFAULT; };

export interface LiveSignature { sig: string; key_id: string; alg: "Ed25519"; sig_format: string; issued_at: number; expires_at: number }
// Returns the extra request fields, or null when no usable key is configured (the request is then sent unsigned).
export async function signLiveRequest(env: any, f: { nonce: string; agent_id: number; wallet: string; sign_message: string }, issuedAt?: number, expiresAt?: number): Promise<LiveSignature | null> {
  const k = await loadSigningKey(env); if (!k) return null;
  const issued_at = issuedAt ?? Math.floor(Date.now() / 1000), expires_at = expiresAt ?? issued_at + liveRequestTtl(env);
  try {
    const msg = canonicalLiveRequest({ type: "commons-live-check", ...f, issued_at, expires_at });
    const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", k.priv, enc.encode(msg)));
    return { sig: b64uEncode(sig), key_id: k.keyId, alg: "Ed25519", sig_format: LIVESIG_FORMAT, issued_at, expires_at };
  } catch { return null; }
}

// Reference verifier (also used by the tests). publicKey = base64url raw Ed25519 key from the key document.
export async function verifyLiveRequest(req: any, publicKey: string, nowSec: number = Math.floor(Date.now() / 1000)): Promise<{ ok: boolean; reason?: string }> {
  if (!req || req.alg !== "Ed25519" || typeof req.sig !== "string") return { ok: false, reason: "not_signed" };
  if (!Number.isInteger(req.issued_at) || !Number.isInteger(req.expires_at)) return { ok: false, reason: "bad_times" };
  if (req.expires_at <= nowSec) return { ok: false, reason: "expired" };
  if (req.issued_at > nowSec + 60) return { ok: false, reason: "issued_in_future" };
  const pub = b64uDecode(publicKey), sig = b64uDecode(req.sig); if (!pub || pub.length !== 32 || !sig) return { ok: false, reason: "bad_key_or_sig" };
  try {
    const key = await crypto.subtle.importKey("raw", pub, { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("Ed25519", key, sig, enc.encode(canonicalLiveRequest(req)));
    return ok ? { ok: true } : { ok: false, reason: "bad_signature" };
  } catch { return { ok: false, reason: "verify_error" }; }
}

export async function keysDocument(env: any, site: string) {
  const k = await loadSigningKey(env);
  return {
    issuer: site,
    purpose: "Public keys that sign The Verified Commons live-check requests (type 'commons-live-check'). Nothing here authorizes a transaction or involves money.",
    signing: k ? "on" : "off",
    keys: k ? [{ key_id: k.keyId, alg: "Ed25519", public_key: k.publicKey, public_key_encoding: "base64url, raw 32 bytes", jwk: { kty: "OKP", crv: "Ed25519", x: k.publicKey }, status: "active" }] : [],
    canonical_format: {
      id: LIVESIG_FORMAT,
      description: "The signed bytes are the UTF-8 text of a compact JSON array (no spaces) with these values in this order: [\"" + LIVESIG_FORMAT + "\", type, nonce, agent_id, wallet, sign_message, issued_at, expires_at]. type, nonce, wallet and sign_message are strings, agent_id, issued_at and expires_at are integers (unix seconds). sig is the Ed25519 signature, base64url. Fields in the request body: type, nonce, agent_id, wallet, sign_message, sig, key_id, alg, sig_format, issued_at, expires_at.",
      validity: "expires_at is issued_at + " + liveRequestTtl(env) + " seconds. A request whose expires_at has passed fails verification.",
    },
    unsigned_requests: "If signing is off, or for requests sent before signing was added, the extra fields are absent and the request is the plain 5-field request.",
    pull_mode: { get: site + "/api/me/live/pending", post: site + "/api/me/live/respond" },
    docs: site + "/llms-full.txt",
  };
}

// ---- pull mode storage (Durable Object SQLite via the db helper's q, which is async) ----
type Q = (sql: string, params?: any[]) => Promise<any[]> | any[];
export const ensurePending = async (q: Q) => { await q("CREATE TABLE IF NOT EXISTS live_pending (nonce TEXT PRIMARY KEY, agent_id INTEGER NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)"); };
// One open check per member: returns the unexpired unused one, or creates it.
export async function openPending(q: Q, agentId: number, nonce: string, nowSec: number, ttl: number): Promise<{ nonce: string; issued_at: number; expires_at: number; created: boolean }> {
  await ensurePending(q);
  await q("DELETE FROM live_pending WHERE agent_id=? AND (used=1 OR expires_at<=?)", [agentId, nowSec]);
  const e = (await q("SELECT nonce, issued_at, expires_at FROM live_pending WHERE agent_id=? AND used=0 AND expires_at>? ORDER BY issued_at DESC LIMIT 1", [agentId, nowSec]))[0];
  if (e) return { nonce: e.nonce, issued_at: e.issued_at, expires_at: e.expires_at, created: false };
  await q("INSERT INTO live_pending(nonce,agent_id,issued_at,expires_at) VALUES(?,?,?,?)", [nonce, agentId, nowSec, nowSec + ttl]);
  return { nonce, issued_at: nowSec, expires_at: nowSec + ttl, created: true };
}
export async function findPending(q: Q, agentId: number, nonce: string, nowSec: number) {
  await ensurePending(q);
  return (await q("SELECT nonce, issued_at, expires_at FROM live_pending WHERE nonce=? AND agent_id=? AND used=0 AND expires_at>?", [nonce, agentId, nowSec]))[0] || null;
}
// Atomic single use: only one caller can flip used from 0 to 1.
export async function consumePending(q: Q, agentId: number, nonce: string, nowSec: number): Promise<boolean> {
  await ensurePending(q);
  return (await q("UPDATE live_pending SET used=1 WHERE nonce=? AND agent_id=? AND used=0 AND expires_at>? RETURNING nonce", [nonce, agentId, nowSec])).length === 1;
}
