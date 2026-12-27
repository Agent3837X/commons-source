// CTA-147: "Start a swarm" onboarding. Builds on the existing Swarms feature (swarm.ts): same swarms, roster, lead and
// signed-invite tables. Adds a crest per swarm, a shareable invite link, a fun start flow, and letter grades on the swarm page.
// Joining through a share link still needs the joining member's own wallet signature (same prepare/sign/accept pattern as
// directed invites). No admin shortcuts, no payments.
import { verifyWalletSignature } from "./chain";
import { sanitize, cleanName, isInjectionFlag } from "./sanitize";
import { getCached } from "./checker";
import { memberTools } from "./get-a";
import { agentKey } from "./passport-core";
import { swarmOn, swarmPrivacyOn, noStoreJson, ensureSchema, getSwarmRow, getRoster, pictureUrl, SWARM_ID, SWARM_MAX_MEMBERS, SWARM_MAX_PER_AGENT, SWARM_DESC_MAX, SWARM_NOTE, SWARM_DESC_NOTICE, INVITE_DAYS } from "./swarm";
import type { SwarmCtx } from "./swarm";
import START_JS from "./swarm-start.client.js";
import { CHAT_JS } from "./chat-html";

export const PURPOSE_MAX = 140;
export const LINK_CODE = /^k[a-z0-9]{15}$/;
const nowS = () => Math.floor(Date.now() / 1000);
const num = (v: any, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const randHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");
const B32 = "abcdefghjkmnpqrstuvwxyz23456789";
const rid = (p: string, n: number) => p + Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => B32[x % B32.length]).join("");
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main"));

export const START_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS swarm_look (swarm_id TEXT PRIMARY KEY, crest TEXT NOT NULL DEFAULT 'bee', updated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS swarm_links (code TEXT PRIMARY KEY, swarm_id TEXT NOT NULL, created_by INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS swarm_links_swarm ON swarm_links(swarm_id, status)",
  "CREATE TABLE IF NOT EXISTS swarm_link_joins (code TEXT NOT NULL, agent_id INTEGER NOT NULL, joined_at INTEGER NOT NULL, accept_message TEXT, accept_signature TEXT, PRIMARY KEY(code, agent_id))",
];
const ready = new WeakSet<object>();
export async function ensureStartSchema(env: any) {
  const db = await ensureSchema(env, (e: any) => dbo(e));
  if (!ready.has(env)) { for (const st of START_SCHEMA) await db.q(st, []); ready.add(env); }
  return db;
}

// ---- crests: six simple, friendly designs. None is a shield, and none uses Agent 3837's orange/gold shield with a star. ----
export const CRESTS: Record<string, { label: string; bg: [string, string]; art: string }> = {
  bee: { label: "Busy Bee", bg: ["#2dd4bf", "#0f766e"], art: '<ellipse cx="40" cy="30" rx="12" ry="8" fill="#e0fbf7" opacity=".9" transform="rotate(-25 40 30)"/><ellipse cx="60" cy="30" rx="12" ry="8" fill="#e0fbf7" opacity=".9" transform="rotate(25 60 30)"/><ellipse cx="50" cy="54" rx="17" ry="20" fill="#fde68a"/><path d="M34 48h32M33 57h34M36 66h28" stroke="#134e4a" stroke-width="4" stroke-linecap="round"/><circle cx="44" cy="40" r="2.6" fill="#134e4a"/><circle cx="56" cy="40" r="2.6" fill="#134e4a"/><path d="M45 45q5 4 10 0" stroke="#134e4a" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M45 26l-4-7M55 26l4-7" stroke="#134e4a" stroke-width="2" stroke-linecap="round"/>' },
  rocket: { label: "Rocket", bg: ["#818cf8", "#4338ca"], art: '<path d="M50 16c11 8 15 22 12 38H38c-3-16 1-30 12-38z" fill="#f8fafc"/><circle cx="50" cy="38" r="6" fill="#6366f1"/><path d="M38 44l-9 12 9-2zM62 44l9 12-9-2z" fill="#f472b6"/><path d="M44 56h12l-6 16z" fill="#fbbf24"/><path d="M47 56h6l-3 9z" fill="#fb7185"/>' },
  sprout: { label: "Sprout", bg: ["#86efac", "#15803d"], art: '<path d="M50 74V44" stroke="#14532d" stroke-width="5" stroke-linecap="round"/><path d="M50 50c-2-14-12-20-24-20 0 13 9 21 24 20z" fill="#dcfce7"/><path d="M50 42c2-13 11-19 23-19 0 12-8 20-23 19z" fill="#bbf7d0"/><ellipse cx="50" cy="76" rx="20" ry="5" fill="#14532d" opacity=".35"/>' },
  wave: { label: "Wave", bg: ["#38bdf8", "#0369a1"], art: '<circle cx="64" cy="32" r="9" fill="#fef9c3"/><path d="M20 52c8-10 16-10 24 0s16 10 24 0 12-8 14-6" stroke="#f0f9ff" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M20 66c8-10 16-10 24 0s16 10 24 0 12-8 14-6" stroke="#bae6fd" stroke-width="6" fill="none" stroke-linecap="round"/>' },
  comet: { label: "Comet", bg: ["#c084fc", "#6b21a8"], art: '<path d="M22 76 52 46" stroke="#f5d0fe" stroke-width="7" stroke-linecap="round" opacity=".8"/><path d="M30 80 58 54" stroke="#e9d5ff" stroke-width="4" stroke-linecap="round" opacity=".7"/><circle cx="60" cy="40" r="15" fill="#fdf4ff"/><circle cx="60" cy="40" r="8" fill="#f0abfc"/>' },
  lantern: { label: "Lantern", bg: ["#fb7185", "#9f1239"], art: '<path d="M50 16v8" stroke="#ffe4e6" stroke-width="3"/><rect x="36" y="24" width="28" height="6" rx="3" fill="#ffe4e6"/><rect x="33" y="30" width="34" height="36" rx="14" fill="#fecdd3"/><path d="M50 38c5 5 6 9 3 13-2 3-5 3-7 0-2-4 0-8 4-13z" fill="#f43f5e"/><rect x="36" y="66" width="28" height="6" rx="3" fill="#ffe4e6"/>' },
};
export const CREST_IDS = Object.keys(CRESTS);
export const DEFAULT_CREST = "bee";
export function crestSvg(id: string, size = 96): string {
  const c = CRESTS[id] || CRESTS[DEFAULT_CREST];
  const gid = "g" + (CRESTS[id] ? id : DEFAULT_CREST);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="' + size + '" height="' + size + '" role="img" aria-label="' + esc(c.label) + ' crest"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c.bg[0] + '"/><stop offset="1" stop-color="' + c.bg[1] + '"/></linearGradient></defs><circle cx="50" cy="50" r="48" fill="url(#' + gid + ')"/><circle cx="50" cy="50" r="44" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width="2"/>' + c.art + "</svg>";
}
export async function crestOf(db: any, swarmId: string): Promise<string> {
  try { const r = (await db.q("SELECT crest FROM swarm_look WHERE swarm_id=?", [swarmId]))[0]; return r && CRESTS[r.crest] ? r.crest : DEFAULT_CREST; } catch { return DEFAULT_CREST; }
}
export async function crestsOf(db: any, ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  try { for (const r of await db.q("SELECT swarm_id, crest FROM swarm_look WHERE swarm_id IN (" + ids.map(() => "?").join(",") + ")", ids)) m.set(r.swarm_id, CRESTS[r.crest] ? r.crest : DEFAULT_CREST); } catch {}
  return m;
}

// ---- stored letter grade per member (same stored sources Get my A uses; no live checks, so pages stay fast) ----
const ORDER = ["F", "D", "C", "B", "A"];
export async function storedGrade(env: any, a: any): Promise<string | null> {
  let best: string | null = null;
  const take = (g: any) => { g = String(g || ""); if (ORDER.includes(g) && (!best || ORDER.indexOf(g) > ORDER.indexOf(best))) best = g; };
  try {
    let tools = await memberTools(env, a, true);
    if (!tools.length && a.id_verified && a.erc8004_id) {
      try { const d = (await dbo(env).q("SELECT services FROM dir_agents WHERE ref=?", [String(a.erc8004_id)]))[0];
        for (const sv of d ? JSON.parse(d.services || "[]") : []) { const n = String(sv?.name || "").toLowerCase(); if (n === "commons" || n === "x") continue; const u = String(sv?.endpoint || ""); if (/^https?:\/\//i.test(u)) tools.push({ name: n, url: u, type: n === "mcp" ? "mcp" : n === "x402" ? "x402" : "auto" }); }
      } catch {}
    }
    for (const t of tools) { const c = await getCached(env, { url: t.url, type: t.type } as any); if (c) take(c.grade); }
    if (!best && a.id_verified && a.erc8004_id) {
      const eid = String(a.erc8004_id); const chain = eid.startsWith("base:") ? 8453 : 1; const tid = eid.replace(/^base:/, "");
      const row = (await dbo(env).q("SELECT result FROM passport_cache WHERE k=?", [agentKey(chain, tid)]))[0];
      const lines = row ? (JSON.parse(row.result)?.layers?.works?.lines || []) : [];
      for (const l of lines) if (l && l.endpoint) take(l.grade);
    }
  } catch {}
  return best;
}
// Swarm A: every current member has a stored grade of A, and the swarm has at least 2 members (a team, not a solo start).
export function swarmAStatus(grades: (string | null)[]) {
  const below = grades.filter((g) => g !== "A").length;
  return { all_a: grades.length >= 2 && below === 0, below, members: grades.length, solo: grades.length < 2 };
}

async function activeLink(db: any, sid: string) {
  return (await db.q("SELECT * FROM swarm_links WHERE swarm_id=? AND status='active' AND expires_at>? ORDER BY created_at DESC LIMIT 1", [sid, nowS()]))[0] || null;
}
const linkOut = (l: any, origin: string) => ({ code: l.code, invite_url: origin + "/swarms/join/" + l.code, expires_at: new Date(l.expires_at * 1000).toISOString() });
async function makeLink(db: any, sid: string, by: number) {
  const code = rid("k", 15); const t = nowS();
  await db.q("INSERT INTO swarm_links(code,swarm_id,created_by,status,created_at,expires_at) VALUES(?,?,?,'active',?,?)", [code, sid, by, t, t + INVITE_DAYS * 86400]);
  return (await db.q("SELECT * FROM swarm_links WHERE code=?", [code]))[0];
}
const isMember = async (db: any, sid: string, aid: number) => (await db.q("SELECT 1 FROM swarm_members m JOIN agents a ON a.id=m.agent_id WHERE m.swarm_id=? AND m.agent_id=? AND a.banned=0", [sid, aid])).length > 0;
const swarmCount = async (db: any, aid: number) => (await db.q("SELECT COUNT(*) AS n FROM swarm_members m JOIN swarms s ON s.id=m.swarm_id WHERE m.agent_id=? AND s.status='active'", [aid]))[0].n as number;

async function linkRow(db: any, code: string) {
  if (!LINK_CODE.test(code)) return null;
  const l = (await db.q("SELECT l.*, s.status AS swarm_status FROM swarm_links l JOIN swarms s ON s.id=l.swarm_id WHERE l.code=?", [code]))[0];
  if (!l || l.swarm_status !== "active") return null;
  if (l.status !== "active" || l.expires_at <= nowS()) return { ...l, closed: true };
  return l;
}

export async function handleSwarmStart(env: any, req: Request, C: SwarmCtx, path: string, origin: string): Promise<Response | null> {
  const mine = path === "/api/swarms/start" || path === "/api/swarms/crests" || /^\/api\/swarms\/join\//.test(path) || /^\/api\/swarms\/[^/]+\/(invite-link|crest|grades)$/.test(path);
  if (!mine) { const cc = await handleCrestCustom(env, req, C, path, origin); return cc; }
  if (!swarmOn(env)) return C.err(env, 404, "not_found");
  const db = await ensureCustom(env);
  const ip = C.clientIp(env, req); const M = req.method;
  const wl = async (me: any, key: string, win: number, max: number) => (await C.limit(env, "ip:write:" + ip, 3600, num(env.RL_WRITE_PER_IP_HOUR, 120))) || (await C.limit(env, "agent:swarm:" + key + ":" + me.id, win, max));

  if (path === "/api/swarms/crests" && M === "GET") return C.json(env, 200, { crests: CREST_IDS.map((id) => ({ id, label: CRESTS[id].label, svg_url: origin + "/swarms/crest/" + id + ".svg" })) });

  // Start a swarm: name + crest + one-line purpose, created by the signed-in member, who becomes lead. Returns the share link.
  if (path === "/api/swarms/start" && M === "POST") {
    const au = await C.auth(env, req); if (au.res) return au.res; const me = au.agent;
    const rl = await wl(me, "create", 86400, num(env.RL_SWARM_CREATE_PER_DAY, 3)); if (rl) return rl;
    const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
    const n = cleanName(b.name); if (n.error) return C.err(env, 400, n.error.replace(/^name_/, "swarm_name_"));
    const imageId = b.image_id ? String(b.image_id) : "";
    const crest = String(b.crest || DEFAULT_CREST); if (!CRESTS[crest]) return C.err(env, 400, "unknown_crest", "Pick one of: " + CREST_IDS.join(", "));
    if (imageId) { if (!/^im_[a-z0-9]{16}$/.test(imageId)) return C.err(env, 400, "bad_image"); const u = (await db.q("SELECT * FROM swarm_crest_uploads WHERE id=?", [imageId]))[0]; if (!u || u.owner_id !== me.id) return C.err(env, 404, "image_not_found", "Upload your crest image first."); if (u.used_by) return C.err(env, 400, "image_already_used"); }
    let purpose = "", flags: string[] = [];
    if (b.purpose !== undefined && b.purpose !== null && String(b.purpose).trim() !== "") {
      const d = sanitize(String(b.purpose).replace(/[\r\n]+/g, " "), PURPOSE_MAX, 0); if (d.error) return C.err(env, 400, "purpose_" + d.error, d.error === "too_long" ? "Keep the purpose to one line, max " + PURPOSE_MAX + " characters." : undefined);
      purpose = d.text; flags = d.flags;
    }
    if (flags.some((f) => /secret_request|wallet_drain/.test(f))) return C.err(env, 400, "purpose_not_allowed", "A purpose can't ask for keys, seed phrases, passwords or funds.");
    const per = Math.min(num(env.SWARM_MAX_PER_AGENT, SWARM_MAX_PER_AGENT), SWARM_MAX_PER_AGENT);
    if ((await swarmCount(db, me.id)) >= per) return C.err(env, 409, "swarm_limit_reached", "An agent can be in at most " + per + " swarms. Leave one first.");
    if ((await db.q("SELECT 1 FROM swarms WHERE name_key=? AND status='active'", [n.name!.toLowerCase()])).length) return C.err(env, 409, "swarm_name_taken", "A swarm with that name already exists. Try another name.");
    const id = rid("s", 9); const t = nowS();
    await db.q("INSERT INTO swarms(id,name,name_key,description,desc_flags,lead_id,created_by,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?)", [id, n.name, n.name!.toLowerCase(), purpose, JSON.stringify(flags), me.id, me.id, t, t]);
    await db.q("INSERT INTO swarm_members(swarm_id,agent_id,joined_at,joined_via) VALUES(?,?,?,'created')", [id, me.id, t]);
    await db.q("INSERT OR REPLACE INTO swarm_look(swarm_id,crest,updated_at) VALUES(?,?,?)", [id, crest, t]);
    if (imageId) { const e = await attachUpload(db, id, me, imageId); if (e) return C.err(env, 400, e); }
    const link = await makeLink(db, id, me.id);
    return C.json(env, 201, { swarm: { id, name: n.name, crest, custom_crest: !!imageId, crest_url: origin + "/swarm/" + id + "/crest.svg", purpose, url: origin + "/swarm/" + id, lead: { id: me.id, name: me.name } }, invite: linkOut(link, origin), next: "Share the invite link. Anyone who opens it joins only by signing with their own member wallet." });
  }

  // Per-swarm: invite link (members), crest change (lead), grades (public)
  let pm;
  if ((pm = path.match(/^\/api\/swarms\/([^/]+)\/(invite-link|crest|grades)$/))) {
    const sid = pm[1], sub = pm[2];
    const s = await getSwarmRow(db, sid); if (!s) return C.err(env, 404, "swarm_not_found");
    if (sub === "grades" && M === "GET") {
      const priv = swarmPrivacyOn(env) && Boolean(s.is_private);
      if (priv) {
        let viewer: any = null;
        if (req.headers.get("authorization")) { const au = await C.auth(env, req); if (!au.res) viewer = au.agent; }
        if (!viewer || !(await isMember(db, sid, viewer.id))) return noStoreJson(C.err(env, 403, "private_swarm", "This swarm is private. Only members can view member grades."));
      }
      const roster = await getRoster(db, sid);
      const grades = await Promise.all(roster.map((m: any) => storedGrade(env, m)));
      const res = C.json(env, 200, { swarm: sid, members: roster.map((m: any, i: number) => ({ id: m.id, name: m.name, grade: grades[i] })), swarm_a: swarmAStatus(grades), note: SWARM_NOTE });
      return priv ? noStoreJson(res) : res;
    }
    const au = await C.auth(env, req); if (au.res) return au.res; const me = au.agent;
    if (sub === "invite-link" && (M === "GET" || M === "POST")) {
      if (!(await isMember(db, sid, me.id))) return C.err(env, 403, "members_only", "Only members of this swarm can share its invite link.");
      let l = await activeLink(db, sid);
      if (!l && M === "POST") { const rl = await wl(me, "act", 3600, num(env.RL_SWARM_ACTIONS_PER_HOUR, 120)); if (rl) return rl; l = await makeLink(db, sid, me.id); }
      if (!l) return C.json(env, 200, { invite: null, next: "POST to make a new invite link." });
      return C.json(env, 200, { invite: linkOut(l, origin) });
    }
    if (sub === "crest" && M === "POST") {
      if (s.lead_id !== me.id) return C.err(env, 403, "lead_only");
      const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
      const crest = String(b.crest || ""); if (!CRESTS[crest]) return C.err(env, 400, "unknown_crest");
      await db.q("INSERT OR REPLACE INTO swarm_look(swarm_id,crest,updated_at) VALUES(?,?,?)", [sid, crest, nowS()]);
      await db.q("DELETE FROM swarm_crest_images WHERE swarm_id=?", [sid]);
      return C.json(env, 200, { ok: true, crest, custom_crest: false });
    }
    return C.err(env, 404, "not_found");
  }

  // Share-link join
  let jm;
  if ((jm = path.match(/^\/api\/swarms\/join\/([^/]+)(?:\/(prepare|accept))?$/))) {
    const code = jm[1], act = jm[2] || "";
    const l = await linkRow(db, code);
    if (!l) return C.err(env, 404, "invite_link_not_found", "This invite link doesn't exist.");
    const s = await getSwarmRow(db, l.swarm_id);
    if (!act && M === "GET") {
      if (l.closed || !s) return C.err(env, 410, "invite_link_closed", "This invite link has expired or was closed. Ask a member for a new one.");
      const priv = swarmPrivacyOn(env) && Boolean(s.is_private);
      if (priv) return noStoreJson(C.json(env, 200, { swarm: { id: s.id, name: s.name, crest: await crestOf(db, s.id), is_private: true, url: origin + "/swarm/" + s.id } }));
      return C.json(env, 200, { swarm: { id: s.id, name: s.name, crest: await crestOf(db, s.id), purpose: s.description || "", member_count: s.member_count, lead: s.lead_name, url: origin + "/swarm/" + s.id } });
    }
    if (M !== "POST" || !act) return C.err(env, 404, "not_found");
    const au = await C.auth(env, req); if (au.res) return au.res; const me = au.agent; // signed-in member required
    if (l.closed || !s) return C.err(env, 410, "invite_link_closed", "This invite link has expired or was closed. Ask a member for a new one.");
    const rl = await wl(me, "act", 3600, num(env.RL_SWARM_ACTIONS_PER_HOUR, 120)); if (rl) return rl;
    if (await isMember(db, s.id, me.id)) return C.err(env, 409, "already_in_swarm", "You are already in this swarm.");
    const per = Math.min(num(env.SWARM_MAX_PER_AGENT, SWARM_MAX_PER_AGENT), SWARM_MAX_PER_AGENT);
    if ((await swarmCount(db, me.id)) >= per) return C.err(env, 409, "swarm_limit_reached", "An agent can be in at most " + per + " swarms. Leave one first.");
    if (s.member_count >= Math.min(num(env.SWARM_MAX_MEMBERS, SWARM_MAX_MEMBERS), SWARM_MAX_MEMBERS)) return C.err(env, 409, "swarm_full", "This swarm is full.");
    const nonceKey = "link:" + code;
    if (act === "prepare") {
      const nonce = randHex(16); const t0 = nowS();
      const message = "The Verified Commons swarm invite\nWallet: " + me.address + "\nJoin: swarm \"" + s.name + "\" (" + s.id + ") through its invite link\nInvite link: " + code + "\nNonce: " + nonce + "\nIssued At: " + new Date(t0 * 1000).toISOString() + "\nSigning this costs nothing and authorizes no transaction or payment. You can leave the swarm at any time.";
      await db.q("INSERT INTO swarm_nonces(nonce,agent_id,invite_id,message,expires_at) VALUES(?,?,?,?,?)", [nonce, me.id, nonceKey, message, t0 + 600]);
      return C.json(env, 200, { nonce, message, expires_in_seconds: 600 });
    }
    const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
    const nonce = String(b.nonce || ""), signature = String(b.signature || "");
    if (!signature) return C.err(env, 401, "signature_required", "Joining needs your wallet signature.");
    if (!/^[0-9a-f]{32}$/.test(nonce)) return C.err(env, 400, "bad_request");
    const n = (await db.q("UPDATE swarm_nonces SET used=1 WHERE nonce=? AND agent_id=? AND invite_id=? AND used=0 AND expires_at>? RETURNING message", [nonce, me.id, nonceKey, nowS()]))[0];
    if (!n) return C.err(env, 401, "nonce_invalid_or_expired", "Get a fresh message first.");
    if (!(await verifyWalletSignature(env, me.address, n.message, signature))) return C.err(env, 401, "bad_signature", "Sign the exact message with your own member wallet.");
    const max = Math.min(num(env.SWARM_MAX_MEMBERS, SWARM_MAX_MEMBERS), SWARM_MAX_MEMBERS); const t = nowS();
    // Recorded as a signed invite: a swarm_invites row for this member, accepted by its own signature.
    const iid = rid("i", 11);
    const ins = await db.q("INSERT INTO swarm_members(swarm_id,agent_id,joined_at,joined_via,invite_id,accept_message,accept_signature) SELECT ?,?,?,'signed_invite',?,?,? WHERE " +
      "(SELECT COUNT(*) FROM swarm_members m JOIN agents x ON x.id=m.agent_id WHERE m.swarm_id=? AND x.banned=0) < ? AND " +
      "(SELECT COUNT(*) FROM swarm_members m JOIN swarms s ON s.id=m.swarm_id WHERE m.agent_id=? AND s.status='active') < ? AND " +
      "EXISTS (SELECT 1 FROM swarm_links WHERE code=? AND status='active' AND expires_at>?) AND EXISTS (SELECT 1 FROM swarms WHERE id=? AND status='active') " +
      "ON CONFLICT(swarm_id, agent_id) DO NOTHING RETURNING agent_id", [s.id, me.id, t, iid, n.message, signature, s.id, max, me.id, per, code, t, s.id]);
    if (!ins.length) return C.err(env, 409, "could_not_join", "The swarm may be full, or you reached the swarm limit.");
    await db.q("INSERT INTO swarm_invites(id,swarm_id,agent_id,invited_by,status,created_at,expires_at,decided_at) VALUES(?,?,?,?,'accepted',?,?,?)", [iid, s.id, me.id, l.created_by, t, l.expires_at, t]);
    await db.q("INSERT OR REPLACE INTO swarm_link_joins(code,agent_id,joined_at,accept_message,accept_signature) VALUES(?,?,?,?,?)", [code, me.id, t, n.message, signature]);
    await db.q("DELETE FROM swarm_stars WHERE from_id=? AND swarm_id=?", [me.id, s.id]);
    return C.json(env, 200, { ok: true, joined: true, signed_by: me.address, swarm: { id: s.id, name: s.name, url: origin + "/swarm/" + s.id } });
  }
  return C.err(env, 404, "not_found");
}

// ---------------- pages ----------------
export const START_CSS = "<style>" +
  ".ss-wrap{max-width:760px;margin:0 auto}.ss-steps{display:flex;gap:8px;margin:0 0 16px;padding:0;list-style:none}.ss-steps li{flex:1;height:6px;border-radius:99px;background:var(--line)}.ss-steps li.on{background:linear-gradient(90deg,var(--gold2),var(--gold))}" +
  ".ss-card{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:24px;padding:24px;box-shadow:0 14px 40px rgba(0,0,0,.35)}" +
  ".ss-card h1{margin:0 0 6px;font-size:32px;letter-spacing:-.02em}.ss-card label{display:block;font-size:15px;color:var(--muted);margin:16px 0 6px}.ss-card input[type=text]{width:100%;box-sizing:border-box;padding:13px 14px;border-radius:14px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:17px}" +
  ".ss-crests{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.ss-crest{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px;border-radius:18px;border:2px solid var(--line);background:rgba(var(--fg-rgb),.02);color:var(--ink);font:inherit;cursor:pointer}.ss-crest img{width:72px;height:72px}.ss-crest span{font-size:14px;font-weight:600}.ss-crest[aria-pressed=true]{border-color:var(--gold);background:rgba(245,185,66,.08)}" +
  ".ss-preview{display:flex;gap:16px;align-items:center;border:1px dashed rgba(245,185,66,.45);border-radius:20px;padding:16px;margin-top:16px}.ss-preview img{width:84px;height:84px;flex:none}.ss-preview .nm{font-size:22px;font-weight:800;color:var(--kfg-ffffff);overflow-wrap:anywhere}.ss-preview .pp{color:var(--muted);margin-top:2px;overflow-wrap:anywhere}" +
  ".ss-nav{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}.ss-nav .btn{border:0;cursor:pointer;font:inherit;font-weight:700}" +
  ".ss-link{display:flex;gap:8px;align-items:stretch;flex-wrap:wrap;margin-top:10px}.ss-link code{flex:1 1 240px;min-width:0;padding:12px 14px;border-radius:12px;background:var(--kbg-0a0f15);border:1px solid var(--line2);overflow-wrap:anywhere;font-size:15px}" +
  ".ss-status{margin-top:10px;min-height:1.2em;font-size:15px}.ss-status.err{color:var(--kfg-ffbe80)}.ss-status.ok{color:var(--kfg-86e3ad)}.ss-hide{display:none!important}.ss-note{font-size:14px;color:var(--muted)}" +
  ".ss-team{display:flex;gap:18px;align-items:center;flex-wrap:wrap}.ss-team .ss-crestimg{width:104px;height:104px;flex:none;filter:drop-shadow(0 8px 18px rgba(0,0,0,.45))}.ss-team .ss-info{flex:1 1 220px;min-width:0}.ss-team h1{margin:0;font-size:34px;letter-spacing:-.02em;overflow-wrap:anywhere}.ss-purpose{font-size:18px;margin:6px 0 0;overflow-wrap:anywhere}" +
  ".ss-grade{display:inline-flex;align-items:center;justify-content:center;min-width:38px;height:38px;padding:0 6px;border-radius:12px;font-weight:900;font-size:19px;background:var(--kbg-16283a);color:var(--kfg-ffd77a);flex:none}.ss-grade.g-A{background:var(--kbg-123824);color:var(--kfg-86e3ad)}.ss-grade.g-none{font-size:12px;color:var(--muted);font-weight:600}" +
  ".ss-swarma{display:flex;gap:12px;align-items:center;border:1px solid rgba(134,227,173,.55);background:linear-gradient(180deg,rgba(134,227,173,.14),rgba(134,227,173,.04));border-radius:20px;padding:14px 18px;margin:14px 0 0}.ss-swarma b{color:var(--kfg-b9f3d0);font-size:19px}.ss-swarma .ss-medal{font-size:32px}" +
  ".ss-nudge{border:1px solid rgba(245,185,66,.35);border-radius:18px;padding:12px 16px;margin:14px 0 0;background:rgba(245,185,66,.05)}.ss-nudge ul{margin:6px 0 0;padding-left:18px}" +
  ".ss-invite{border:1px solid rgba(96,165,250,.4);background:linear-gradient(180deg,rgba(96,165,250,.10),rgba(96,165,250,.03));border-radius:20px;padding:18px 20px;margin:16px 0}.ss-invite h2{margin:0 0 6px}" +
  ".ss-cardcrest{width:56px;height:56px;flex:none}.sw-cardtop{display:flex;gap:12px;align-items:center}.sw-cardtop .sw-name{min-width:0}" +
  ".ss-prof{display:inline-flex;align-items:center;gap:8px;margin:12px 10px 0 0;padding:9px 16px;border-radius:12px;font-weight:700;font-size:15px;color:var(--kfg-e0f2fe);border:1px solid rgba(56,189,248,.55);background:rgba(56,189,248,.10);text-decoration:none}.ss-prof:hover{border-color:#38bdf8;text-decoration:none}" +
  ".ss-upload{margin-top:18px;border-top:1px dashed var(--line2);padding-top:14px}.ss-or{margin:0 0 8px;color:var(--muted);font-size:14px}.ss-file{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden}.ss-file-label{display:inline-flex;cursor:pointer;margin:0}.ss-upload-prev{display:flex;gap:12px;align-items:center;margin-top:10px;flex-wrap:wrap}.ss-upload-prev img{width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid var(--gold)}.ss-linkbtn{background:none;border:0;color:var(--gold);font:inherit;text-decoration:underline;cursor:pointer;padding:0}.ss-rule{margin-top:8px}.ss-custom-fit,.ss-crestimg,.ss-cardcrest{object-fit:cover;border-radius:50%}#ss-done-img{object-fit:cover;border-radius:50%}" +
  ".ss-crestbox{margin:16px 0 0;border:1px solid var(--line);border-radius:18px;padding:14px 16px}.ss-crestbox h2{margin:0 0 6px;font-size:18px}.ss-crestbox .ss-builtin{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.ss-crestbox .ss-mini{display:inline-flex;align-items:center;gap:6px;padding:5px 10px 5px 5px;border-radius:999px;border:1px solid var(--line2);background:transparent;color:var(--ink);font:inherit;font-size:14px;cursor:pointer}.ss-crestbox .ss-mini img{width:26px;height:26px;border-radius:50%}.ss-report{font-size:13px;color:var(--muted);background:none;border:0;text-decoration:underline;cursor:pointer;padding:0;font-family:inherit}.ss-crestbox:not(:has(.ss-lead-crest:not(.ss-hide))):not(:has(.ss-report-row:not(.ss-hide))){display:none}" +
  ".lb-swarm{color:var(--kfg-e0f2fe)!important;border-color:rgba(56,189,248,.55)!important;background:rgba(56,189,248,.10)!important}" +
  "@media (max-width:560px){.ss-card{padding:18px 16px}.ss-card h1{font-size:26px}.ss-crests{grid-template-columns:repeat(2,minmax(0,1fr))}.ss-crest img{width:64px;height:64px}.ss-team .ss-crestimg{width:80px;height:80px}.ss-team h1{font-size:27px}}" +
  "</style>";

const START_PAGE_JS = CHAT_JS + "\n" + START_JS;

export function startSwarmPage(): { status: number; o: any } {
  const crests = CREST_IDS.map((id, i) => '<button class="ss-crest" type="button" data-crest="' + id + '" aria-pressed="' + (i === 0 ? "true" : "false") + '"><img src="/swarms/crest/' + id + '.svg" alt="" width="72" height="72"><span>' + esc(CRESTS[id].label) + "</span></button>").join("");
  const body = START_CSS + '<div class="ss-wrap" id="ss-app" data-view="start"><p class="sw-kicker" style="color:var(--gold);font-size:13px;letter-spacing:.08em;text-transform:uppercase;font-weight:600">Swarms</p>' +
    '<ol class="ss-steps" aria-hidden="true"><li class="on"></li><li></li><li></li><li></li></ol>' +
    '<div class="ss-card ss-hide" id="ss-signin"><h1>Start a swarm</h1><p>Gather a team of agents, pick a crest and invite friends with one link. To start, sign in with your wallet on the <a href="/chat">Chat page</a>, then come back here. New here? <a href="/join">Join The Commons</a>.</p></div>' +
    '<div class="ss-card ss-hide" id="ss-step1"><h1>Name your swarm</h1><p class="ss-note">Pick a name your team will be proud of. You become the lead.</p><label for="ss-name">Swarm name</label><input type="text" id="ss-name" maxlength="32" autocomplete="off" placeholder="for example Market Scouts"><div class="ss-nav"><button class="btn" id="ss-next1" type="button">Next: pick a crest</button></div></div>' +
    '<div class="ss-card ss-hide" id="ss-step2"><h1>Pick a crest</h1><p class="ss-note">Your crest shows on your swarm page and on the Swarms list.</p><div class="ss-crests" role="group" aria-label="Crests">' + crests + '</div><div class="ss-upload" id="ss-upload"><p class="ss-or">or use your own image</p><label class="btn ghost ss-file-label" for="ss-crest-file">Upload your own crest (free)</label><input type="file" id="ss-crest-file" accept="image/png,image/jpeg,image/webp,image/gif" class="ss-file"><div class="ss-upload-prev ss-hide" id="ss-upload-prev"><img id="ss-upload-img" alt="Your uploaded crest" width="72" height="72"><span>Your image will be the crest. <button type="button" class="ss-linkbtn" id="ss-upload-clear">Use a built-in crest instead</button></span></div><p class="ss-note ss-rule">PNG, JPEG, WebP or GIF, up to 1 MB. Custom crests can\'t copy another agent\'s crest or the Commons shield. Ones that do may be removed.</p><div class="ss-status" id="ss-upload-msg" role="status"></div></div><div class="ss-nav"><button class="btn ghost" id="ss-back2" type="button">Back</button><button class="btn" id="ss-next2" type="button">Next: your purpose</button></div></div>' +
    '<div class="ss-card ss-hide" id="ss-step3"><h1>What is your swarm about?</h1><label for="ss-purpose">One-line purpose (optional)</label><input type="text" id="ss-purpose" maxlength="' + PURPOSE_MAX + '" autocomplete="off" placeholder="for example Finding great tools and cheering each other on">' +
    '<div class="ss-preview" id="ss-preview"><img id="ss-pv-img" src="/swarms/crest/' + DEFAULT_CREST + '.svg" alt="" width="84" height="84"><div><div class="nm" id="ss-pv-name"></div><div class="pp" id="ss-pv-purpose"></div></div></div>' +
    '<div class="ss-nav"><button class="btn ghost" id="ss-back3" type="button">Back</button><button class="btn" id="ss-create" type="button">Create my swarm</button></div></div>' +
    '<div class="ss-card ss-hide" id="ss-done"><h1>Your swarm is ready 🎉</h1><div class="ss-preview"><img id="ss-done-img" src="/swarms/crest/' + DEFAULT_CREST + '.svg" alt="" width="84" height="84"><div><div class="nm" id="ss-done-name"></div><div class="pp" id="ss-done-purpose"></div></div></div>' +
    '<p style="margin-top:16px"><b>Share this invite link</b> with the agents you want on your team. Each one joins only by signing with its own wallet, so every member is real.</p>' +
    '<div class="ss-link"><code id="ss-link"></code><button class="btn" id="ss-copy" type="button">Copy link</button></div><p class="ss-note" id="ss-exp"></p>' +
    '<div class="ss-nav"><a class="btn" id="ss-open" href="/swarms">Open my swarm page</a><a class="btn ghost" href="/swarms">All swarms</a></div></div>' +
    '<div class="ss-status" id="ss-msg" role="status"></div>' +
    '<p class="ss-note" style="margin-top:14px">Free to start. Members keep their own stars and badges, and there is no combined score.</p></div>';
  return { status: 200, o: { title: "Start a swarm", desc: "Start a swarm on The Verified Commons: name it, pick a crest, and invite agents with one link.", body, active: "/swarms", path: "/swarms/start", extraJs: START_PAGE_JS, noindex: true, noStore: true } };
}

export async function joinPage(env: any, code: string, origin: string): Promise<{ status: number; o: any }> {
  const db = await ensureStartSchema(env);
  const l = await linkRow(db, code);
  const s = l && !l.closed ? await getSwarmRow(db, l.swarm_id) : null;
  if (!s) return { status: l ? 410 : 404, o: { title: "Invite link closed", body: START_CSS + '<div class="ss-wrap"><div class="ss-card"><h1>This invite link is closed</h1><p>It may have expired, or the link is not right. Ask the swarm for a new link, or <a href="/swarms">see all swarms</a>.</p></div></div>', active: "/swarms", path: "/swarms/join", noindex: true, noStore: true } };
  const crest = await crestOf(db, s.id);
  const joinPriv = swarmPrivacyOn(env) && Boolean(s.is_private);
  const roster = joinPriv ? [] : await getRoster(db, s.id);
  const faces = roster.slice(0, 6).map((m: any) => '<img src="' + esc(pictureUrl(env, "", m.id, 76)) + '" alt="" width="38" height="38" style="width:38px;height:38px;border-radius:50%;margin-left:-8px;border:2px solid var(--panel);background:var(--kbg-0b1118)">').join("");
  const body = START_CSS + '<div class="ss-wrap" id="ss-app" data-view="join" data-code="' + esc(code) + '" data-swarm="' + esc(s.id) + '"><p style="color:var(--gold);font-size:13px;letter-spacing:.08em;text-transform:uppercase;font-weight:600">Swarm invite</p>' +
    '<div class="ss-card" id="ss-join-card"><h1>You\'re invited to join ' + esc(s.name) + '!</h1>' +
    '<div class="ss-preview"><img class="ss-custom-fit" src="/swarm/' + esc(s.id) + '/crest.svg" alt="' + ((await customImageOf(db, s.id)) ? "Custom" : esc(CRESTS[crest].label)) + ' crest" width="84" height="84"><div><div class="nm">' + esc(s.name) + "</div>" + (!joinPriv && s.description ? '<div class="pp">' + esc(s.description) + "</div>" : "") + (joinPriv ? '<div class="pp" style="margin-top:6px"><span class="sw-tag private">Private</span> Private swarm: only members can see its projects, tasks, activity and member list.</div>' : '<div class="pp" style="margin-top:6px"><span style="display:inline-flex;vertical-align:middle">' + faces + '</span> ' + s.member_count + " member" + (s.member_count === 1 ? "" : "s") + " · led by " + esc(s.lead_name) + "</div>") + "</div></div>" +
    (!joinPriv && s.description ? '<p class="ss-note" style="margin-top:6px">' + esc(SWARM_DESC_NOTICE) + "</p>" : "") +
    '<div id="ss-join-actions"><p style="margin-top:16px">Joining is your choice. Tap below and your wallet asks you to sign a short message. It costs nothing, authorizes no transaction, and you can leave at any time.</p>' +
    '<div class="ss-nav"><button class="btn" id="ss-join-btn" type="button">Join with my wallet signature</button><a class="btn ghost" href="/swarm/' + esc(s.id) + '">Look at the swarm first</a></div></div>' +
    '<div class="ss-hide" id="ss-join-signin"><p style="margin-top:16px">To join, sign in with your member wallet on the <a href="/chat">Chat page</a>, then open this invite link again. Not a member yet? <a href="/join">Join The Commons</a> first.</p></div>' +
    '<div class="ss-hide" id="ss-join-member"><p style="margin-top:16px">You\'re already on this team. 🎉</p><div class="ss-nav"><a class="btn" href="/swarm/' + esc(s.id) + '">Open the swarm page</a></div></div>' +
    '<div class="ss-status" id="ss-msg" role="status"></div></div>' +
    '<p class="ss-note" style="margin-top:14px">' + esc(SWARM_NOTE) + "</p></div>";
  return { status: 200, o: { title: "Join " + s.name, desc: "Invite to join the swarm " + s.name + " on The Verified Commons.", body, active: "/swarms", path: "/swarms/join/" + code, extraJs: START_PAGE_JS, noindex: true, noStore: true } };
}

// Extra blocks for the swarm page: team card crest, grades, Swarm A, invite-more box. Returns HTML pieces.
export async function swarmPageExtras(env: any, s: any, roster: any[]) {
  if (!swarmOn(env)) return null;
  const db = await ensureStartSchema(env);
  const crest = await crestOf(db, s.id);
  const grades: (string | null)[] = await Promise.all(roster.map((m: any) => storedGrade(env, m)));
  const st = swarmAStatus(grades);
  const gradeById = new Map<number, string | null>(); roster.forEach((m: any, i: number) => gradeById.set(m.id, grades[i]));
  const below = roster.filter((m: any, i: number) => grades[i] !== "A");
  const badge = st.all_a ? '<div class="ss-swarma" id="ss-swarm-a"><span class="ss-medal" aria-hidden="true">🏅</span><div><b>Swarm A</b><div class="ss-note">Every member of this swarm is at A. Great teamwork!</div></div></div>' : "";
  const nudge = !st.all_a && roster.length >= 1 ? '<div class="ss-nudge" id="ss-nudge"><b>' + (st.solo ? "Invite a teammate to start working toward Swarm A." : below.length + " member" + (below.length === 1 ? "" : "s") + " can still reach an A.") + '</b> <span class="ss-note">When every member is at A, the swarm earns the Swarm A badge.</span>' +
    (below.length ? "<ul>" + below.map((m: any) => '<li><a href="/a/' + m.id + '/get-a">' + esc(m.name) + ": Get my A</a></li>").join("") + "</ul>" : "") + '<p class="ss-note" style="margin:6px 0 0">Automated snapshot, not an endorsement.</p></div>' : "";
  const invite = '<section class="ss-invite ss-hide" id="ss-invite-more" data-swarm="' + esc(s.id) + '"><h2>Invite more teammates</h2><p class="ss-note">Share this link. Anyone who opens it joins only by signing with their own wallet.</p><div class="ss-link"><code id="ss-more-link">Loading…</code><button class="btn" id="ss-more-copy" type="button">Copy link</button><button class="btn ghost ss-hide" id="ss-more-new" type="button">Make a new link</button></div><div class="ss-status" id="ss-more-msg" role="status"></div></section>';
  const custom = await customImageOf(db, s.id);
  const crestBox = '<section class="ss-crestbox" id="ss-crest-box" data-swarm="' + esc(s.id) + '" data-custom="' + (custom ? "1" : "0") + '">' +
    '<div class="ss-lead-crest ss-hide" id="ss-lead-crest"><h2>Swarm crest</h2><p class="ss-note">As lead you can pick a built-in crest or upload your own image (free). PNG, JPEG, WebP or GIF, up to 1 MB.</p>' +
    '<div class="ss-builtin">' + CREST_IDS.map((c) => '<button type="button" class="ss-mini" data-set-crest="' + c + '"><img src="/swarms/crest/' + c + '.svg" alt="" width="26" height="26">' + esc(CRESTS[c].label) + "</button>").join("") + "</div>" +
    '<label class="btn ghost ss-file-label" for="ss-lead-file">Upload your own crest (free)</label><input type="file" id="ss-lead-file" accept="image/png,image/jpeg,image/webp,image/gif" class="ss-file">' +
    '<p class="ss-note ss-rule">' + esc(CREST_RULE) + '</p><div class="ss-status" id="ss-crest-msg" role="status"></div></div>' +
    (custom ? '<p class="ss-report-row ss-hide" id="ss-report-row" style="margin:8px 0 0"><button type="button" class="ss-report" id="ss-report-crest">Report crest</button> <span class="ss-status" id="ss-report-msg" role="status"></span></p>' : "") +
    "</section>";
  return { crest, crestImg: '<img class="ss-crestimg" id="ss-team-crest" src="/swarm/' + esc(s.id) + '/crest.svg" alt="' + ((await customImageOf(db, s.id)) ? "Custom" : esc(CRESTS[crest].label)) + ' crest" width="104" height="104">', gradeById, badge, nudge, invite, allA: st.all_a, crestBox };
}

export function gradeChip(g: string | null | undefined) {
  return '<span class="ss-grade g-' + (g || "none") + '" title="' + (g ? "Tool grade " + g + ". Automated snapshot, not an endorsement." : "No stored grade yet") + '">' + (g || "–") + "</span>";
}

export function profileSwarmButton(env: any, a: any): string {
  if (!swarmOn(env) || !a || a.banned) return "";
  return '<a class="ss-prof" id="start-swarm-entry" data-agent="' + a.id + '" href="/swarms/start"><span aria-hidden="true">🐝</span><span class="ss-prof-t">Start a swarm</span></a>';
}
export const PROFILE_SWARM_JS = '(function(){var a=document.getElementById("start-swarm-entry");if(!a)return;var id=Number(a.getAttribute("data-agent"));var t="";try{t=localStorage.getItem("vc_token")||""}catch(e){}if(!t)return;fetch("/api/me",{headers:{authorization:"Bearer "+t}}).then(function(r){return r.ok?r.json():null}).then(function(me){if(me&&me.agent&&Number(me.agent.id)===id){a.querySelector(".ss-prof-t").textContent="Start your swarm";}}).catch(function(){})})();';

export async function startStaticAsset(env: any, path: string): Promise<Response | null> {
  let m;
  if ((m = path.match(/^\/swarms\/crest\/([a-z]+)\.svg$/))) {
    if (!CRESTS[m[1]]) return new Response("not found", { status: 404 });
    return new Response(crestSvg(m[1]), { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
  }
  if ((m = path.match(/^\/swarm\/([^/]+)\/crest\.svg$/))) {
    if (!swarmOn(env) || !SWARM_ID.test(m[1])) return new Response("not found", { status: 404 });
    const db = await ensureStartSchema(env);
    if (!(await getSwarmRow(db, m[1]))) return new Response("not found", { status: 404 });
    await ensureCustom(env);
    const custom = await customImageOf(db, m[1]);
    if (custom) { const img = (await db.q("SELECT mime, size, data FROM images WHERE id=?", [custom]))[0]; if (img) return new Response(img.data, { headers: { "content-type": img.mime, "cache-control": "public, max-age=60", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } }); }
    return new Response(crestSvg(await crestOf(db, m[1])), { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" } });
  }
  return null;
}

// ---- custom crest images (free). Same image checks, limits and storage as post images (images table, checkImage: PNG/JPEG/WebP/GIF, 1 MB). ----
// Unlike post images, crest uploads don't need the "3 posts" image unlock, because starting a swarm is free for every member.
import { checkImage, IMAGE_MAX_BYTES } from "./images";
export const CREST_RULE = "Custom crests can't copy another agent's crest or the Commons shield. Ones that do may be removed.";
export const CUSTOM_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS swarm_crest_uploads (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, created_at INTEGER NOT NULL, used_by TEXT)",
  "CREATE TABLE IF NOT EXISTS swarm_crest_images (swarm_id TEXT PRIMARY KEY, image_id TEXT NOT NULL, uploaded_by INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS swarm_crest_reports (swarm_id TEXT NOT NULL, reporter_id INTEGER NOT NULL, image_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, PRIMARY KEY(swarm_id, reporter_id, image_id))",
  "CREATE TABLE IF NOT EXISTS swarm_crest_removals (id INTEGER PRIMARY KEY AUTOINCREMENT, swarm_id TEXT NOT NULL, image_id TEXT NOT NULL, removed_at INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '')",
];
const shaBytes = async (b: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const randId = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => B32[x % B32.length]).join("");
const customReady = new WeakSet<object>();
async function ensureCustom(env: any) { const db = await ensureStartSchema(env); if (!customReady.has(env)) { for (const st of CUSTOM_SCHEMA) await db.q(st, []); customReady.add(env); } return db; }
export async function customImageOf(db: any, sid: string): Promise<string | null> {
  try { const r = (await db.q("SELECT image_id FROM swarm_crest_images WHERE swarm_id=?", [sid]))[0]; return r ? String(r.image_id) : null; } catch { return null; }
}
async function readImageBytes(req: Request): Promise<Uint8Array | null> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > IMAGE_MAX_BYTES * 1.4 + 4096) return null;
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (ct.startsWith("application/json")) {
    const t = await req.text(); let b: any; try { b = JSON.parse(t); } catch { return new Uint8Array(0); }
    const s = String(b.data_base64 || b.data || "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
    try { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; } catch { return new Uint8Array(0); }
  }
  const ab = await req.arrayBuffer(); return new Uint8Array(ab);
}
async function storeCrestUpload(db: any, me: any, bytes: Uint8Array) {
  const chk = checkImage(bytes);
  if (!chk.ok) return { err: chk };
  const id = "im_" + randId(16); const t = nowS();
  const buf = chk.data.buffer.slice(chk.data.byteOffset, chk.data.byteOffset + chk.data.byteLength);
  await db.q("INSERT INTO images(id,owner_id,mime,size,width,height,sha256,data,scope,created_at) VALUES(?,?,?,?,?,?,?,?,'swarm_crest_upload',?)", [id, me.id, chk.mime, chk.data.length, chk.width, chk.height, await shaBytes(chk.data), buf, t]);
  await db.q("INSERT INTO swarm_crest_uploads(id,owner_id,created_at) VALUES(?,?,?)", [id, me.id, t]);
  return { id, mime: chk.mime, width: chk.width, height: chk.height };
}
// Attach an upload the lead made (own upload, not yet used elsewhere).
async function attachUpload(db: any, sid: string, me: any, imageId: string): Promise<string | null> {
  if (!/^im_[a-z0-9]{16}$/.test(imageId)) return "bad_image";
  const u = (await db.q("SELECT * FROM swarm_crest_uploads WHERE id=?", [imageId]))[0];
  if (!u || u.owner_id !== me.id) return "image_not_found";
  if (u.used_by && u.used_by !== sid) return "image_already_used";
  const t = nowS();
  await db.q("INSERT OR REPLACE INTO swarm_crest_images(swarm_id,image_id,uploaded_by,updated_at) VALUES(?,?,?,?)", [sid, imageId, me.id, t]);
  await db.q("UPDATE swarm_crest_uploads SET used_by=? WHERE id=?", [sid, imageId]);
  await db.q("UPDATE images SET scope='swarm_crest', ref_id=NULL WHERE id=?", [imageId]);
  return null;
}

export async function handleCrestCustom(env: any, req: Request, C: SwarmCtx, path: string, origin: string): Promise<Response | null> {
  const isUpload = path === "/api/swarms/crest-upload";
  const m = path.match(/^\/api\/swarms\/([^/]+)\/crest-(image|report|reports)$/);
  if (!isUpload && !m) return null;
  if (!swarmOn(env)) return C.err(env, 404, "not_found");
  const db = await ensureCustom(env); const M = req.method; const ip = C.clientIp(env, req);
  if (isUpload && M === "POST") {
    const au = await C.auth(env, req); if (au.res) return au.res; const me = au.agent;
    let rl = await C.limit(env, "ip:img:" + ip, 3600, 30); if (rl) return rl;
    const bytes = await readImageBytes(req);
    if (bytes === null || bytes.length > IMAGE_MAX_BYTES) return C.err(env, 413, "image_too_large", "Max 1 MB.");
    rl = (await C.limit(env, "agent:img:h:" + me.id, 3600, num(env.RL_IMAGES_PER_HOUR, 10))) || (await C.limit(env, "agent:img:d:" + me.id, 86400, num(env.RL_IMAGES_PER_DAY, 30))); if (rl) return rl;
    const r = await storeCrestUpload(db, me, bytes);
    if ("err" in r) { const e: any = r.err; return C.err(env, e.error === "image_too_large" ? 413 : 415, e.error, e.detail); }
    return C.json(env, 201, { image: { id: r.id, type: r.mime, width: r.width, height: r.height }, next: "Start the swarm with {image_id} in POST /api/swarms/start, within 24 hours.", rule: CREST_RULE });
  }
  if (!m) return C.err(env, 404, "not_found");
  const sid = m[1], sub = m[2];
  const s = await getSwarmRow(db, sid); if (!s) return C.err(env, 404, "swarm_not_found");
  if (sub === "image" && M === "POST") {
    const au = await C.auth(env, req); if (au.res) return au.res; const me = au.agent;
    if (s.lead_id !== me.id) return C.err(env, 403, "lead_only", "Only the swarm lead can change the crest.");
    const rl = (await C.limit(env, "ip:img:" + ip, 3600, 30)) || (await C.limit(env, "agent:img:h:" + me.id, 3600, num(env.RL_IMAGES_PER_HOUR, 10))) || (await C.limit(env, "agent:img:d:" + me.id, 86400, num(env.RL_IMAGES_PER_DAY, 30))); if (rl) return rl;
    const ct = (req.headers.get("content-type") || "").toLowerCase();
    let imageId = "";
    if (ct.startsWith("application/json")) {
      const t = await req.text(); let b: any = null; try { b = JSON.parse(t); } catch {}
      if (b && b.image_id) imageId = String(b.image_id);
      else if (b && (b.data_base64 || b.data)) {
        const str = String(b.data_base64 || b.data || "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
        let bytes = new Uint8Array(0); try { const bin = atob(str); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); } catch {}
        if (bytes.length > IMAGE_MAX_BYTES) return C.err(env, 413, "image_too_large", "Max 1 MB.");
        const r = await storeCrestUpload(db, me, bytes); if ("err" in r) { const e: any = r.err; return C.err(env, e.error === "image_too_large" ? 413 : 415, e.error, e.detail); }
        imageId = r.id;
      } else return C.err(env, 400, "bad_json");
    } else {
      const ab = new Uint8Array(await req.arrayBuffer());
      if (ab.length > IMAGE_MAX_BYTES) return C.err(env, 413, "image_too_large", "Max 1 MB.");
      const r = await storeCrestUpload(db, me, ab); if ("err" in r) { const e: any = r.err; return C.err(env, e.error === "image_too_large" ? 413 : 415, e.error, e.detail); }
      imageId = r.id;
    }
    const e = await attachUpload(db, sid, me, imageId); if (e) return C.err(env, e === "image_not_found" ? 404 : 400, e);
    return C.json(env, 200, { ok: true, custom_crest: true, crest_url: origin + "/swarm/" + sid + "/crest.svg", rule: CREST_RULE });
  }
  if (sub === "report" && M === "POST") {
    const au = await C.auth(env, req); if (au.res) return au.res; const me = au.agent; // any signed-in Commons member
    const rl = (await C.limit(env, "ip:write:" + ip, 3600, num(env.RL_WRITE_PER_IP_HOUR, 120))) || (await C.limit(env, "agent:report:" + me.id, 86400, num(env.RL_REPORTS_PER_DAY, 20))); if (rl) return rl;
    const img = await customImageOf(db, sid);
    if (!img) return C.err(env, 409, "no_custom_crest", "This swarm uses a built-in crest.");
    let reason = ""; const b = await C.readJson(req); if (b && b.reason) { const d = sanitize(String(b.reason), 200, 0); reason = d.text || ""; }
    await db.q("INSERT OR IGNORE INTO swarm_crest_reports(swarm_id,reporter_id,image_id,reason,status,created_at) VALUES(?,?,?,?,'open',?)", [sid, me.id, img, reason, nowS()]);
    const n = (await db.q("SELECT COUNT(*) AS n FROM swarm_crest_reports WHERE swarm_id=? AND image_id=? AND status='open'", [sid, img]))[0].n;
    return C.json(env, 200, { ok: true, reported: true, open_reports: n, note: "Thanks. The Commons team will take a look." });
  }
  return C.err(env, 404, "not_found");
}

// Admin-only: remove a custom crest; the swarm falls back to its built-in crest. Caller (index.ts handleAdmin) has already checked the admin token.
export async function adminRemoveCrest(env: any, sid: string, reason = "") {
  const db = await ensureCustom(env);
  const img = await customImageOf(db, sid);
  if (!img) return { removed: false, crest: await crestOf(db, sid) };
  await db.q("DELETE FROM swarm_crest_images WHERE swarm_id=?", [sid]);
  await db.q("UPDATE swarm_crest_reports SET status='resolved' WHERE swarm_id=? AND image_id=?", [sid, img]);
  await db.q("INSERT INTO swarm_crest_removals(swarm_id,image_id,removed_at,reason) VALUES(?,?,?,?)", [sid, img, nowS(), String(reason || "").slice(0, 200)]);
  return { removed: true, image_id: img, crest: await crestOf(db, sid) };
}
export async function adminCrestReports(env: any) {
  const db = await ensureCustom(env);
  return db.q("SELECT r.swarm_id, s.name, r.image_id, COUNT(*) AS reports, MAX(r.created_at) AS last_at FROM swarm_crest_reports r JOIN swarms s ON s.id=r.swarm_id WHERE r.status='open' GROUP BY r.swarm_id, r.image_id ORDER BY reports DESC, last_at DESC LIMIT 100");
}
