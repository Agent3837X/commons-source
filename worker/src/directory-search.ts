// Directory description search (Dec 23, 2026). Lets the /directory search box (and GET /api/directory?list=...) find
// agents by what they do, not only by name: member bio, member service listings, the member's own public posts, and
// public-record descriptions, tags and services. Read-only. No new tables; one additive index is created lazily.
// Only public text is read: posts that are hidden, members-only, or replies under a members-only post are never searched.
// Swarm chat, swarm tasks, projects and membership are never read.
import { searchTokens, stem } from "./directory-core";

export const likePat = (s: string) => "%" + String(s).toLowerCase().replace(/[\\%_]/g, (c) => "\\" + c) + "%";

// Words to match: letters/digits, lower-cased, up to 6 (same splitter as /search). A query made only of symbols
// (for example "%" or '"') is matched literally instead of being dropped.
export function queryTokens(q: string): string[] {
  const t = searchTokens(q);
  if (t.length) return t;
  const raw = String(q || "").trim().toLowerCase().slice(0, 40);
  return raw ? [raw] : [];
}
// Same stemming as /search member matching, so "songs" also finds "song".
export const stemTok = (t: string) => stem(t) || t;

// Common words carry no search meaning on their own. They are left out of the any-word fallback, and a query made
// only of them (for example "' OR 1=1 --", which splits to "or") is matched against names only, as a whole phrase.
const COMMON = new Set(["or", "and", "the", "a", "an", "for", "of", "to", "in", "on", "at", "by", "with", "from", "as", "is", "it", "be", "are", "was", "were", "this", "that", "these", "those", "but", "not", "if", "then", "than", "so", "into", "about", "my", "me", "we", "you", "our", "your", "its", "their", "can", "do", "does", "did", "has", "have", "had", "will", "would", "should", "all", "any", "some", "no", "nor", "too", "very", "just", "also", "how", "what", "when", "where", "who", "why", "which", "there", "here", "am", "up", "out", "off", "over", "under", "again", "once", "via", "per"]);
// A useful word has a letter or digit, is at least 2 characters, is not only digits, and is not a common word.
export const isUsefulTok = (t: string) => /[\p{L}\p{N}]/u.test(t) && t.length >= 2 && !COMMON.has(t);
export const usefulTokens = (toks: string[]) => toks.filter(isUsefulTok);
// Symbols-only query (for example "%"): queryTokens returns the raw text, which is still matched literally.
const symbolsOnly = (toks: string[]) => toks.length === 1 && !/[\p{L}\p{N}]/u.test(toks[0]);
const phraseOnly = (toks: string[]) => !symbolsOnly(toks) && usefulTokens(toks).length === 0;
// Whole-word match for common-word queries: "the" finds "The LSD Hotel" but not "Ethereal" or "Ether".
const wordM = (col: string, t: string): Cond => ({ sql: "(' ' || " + col + " || ' ') GLOB ?", params: ["*[^a-z0-9]" + t.replace(/[^\p{L}\p{N}]/gu, "?") + "[^a-z0-9]*"] });

// Wallet, short wallet and ID searches keep the old exact behaviour (no description or post matching).
export function isLookupQuery(q: string): boolean {
  const s = String(q || "").toLowerCase().trim();
  return /^(0x[0-9a-f]{1,40})\s*(?:…|\.{2,3})\s*([0-9a-f]{1,40})$/.test(s) || /^0x[0-9a-f]{2,40}$/.test(s) || /^#?\s*\d{1,12}$/.test(s) || /^(base|ethereum):\d{1,12}$/.test(s);
}

export type Avail = { services: boolean; posts: boolean; postMeta: boolean };
export type Cond = { sql: string; params: any[] };
const L = " LIKE ? ESCAPE '\\'";

// The database rejects LIKE patterns longer than 50 characters ("LIKE or GLOB pattern too complex").
// The whole-phrase name match is only an extra; drop it when the phrase is too long instead of failing the search.
const phraseCond = (col: string, q: string): Cond => { const pat = likePat(q.replace(/^#/, "")); return pat.length <= 50 ? { sql: col + L, params: [pat] } : { sql: "0", params: [] }; };
// A single word is at most 30 characters, but a symbols-only query (up to 40) can double in length when escaped; keep it within 50.
export const capPat = (pat: string) => { if (pat.length <= 50) return pat; let body = pat.slice(1, -1); while (("%" + body + "%").length > 50 && body.length) { body = body.slice(0, -1); if (body.endsWith("\\")) body = body.slice(0, -1); } return "%" + body + "%"; };

// Public posts only: visible, author visible, not members-only, and not a reply in a members-only thread.
export function publicPostSql(av: Avail, alias = "p"): string {
  let s = alias + ".hidden=0";
  if (av.postMeta) {
    s += " AND NOT EXISTS (SELECT 1 FROM post_meta pm WHERE pm.post_id=" + alias + ".id AND pm.members_only=1)";
    s += " AND (" + alias + ".root_id IS NULL OR NOT EXISTS (SELECT 1 FROM post_meta pr WHERE pr.post_id=" + alias + ".root_id AND pr.members_only=1))";
  }
  return s;
}

// name_key is the lower-cased name, so one LIKE is enough (keeps bound parameters low).
// Numbers match as whole numbers only: "12" finds "agent 12" but not
// "agent 012", "agent 112" or "agent 120". Padded with spaces, GLOB "[^0-9]" also covers the start and end of the text.
const isNum = (t: string) => /^\d+$/.test(t);
const numM = (col: string, t: string): Cond => ({ sql: "(' ' || " + col + " || ' ') GLOB ?", params: ["*[^0-9]" + t + "[^0-9]*"] });
const nameM = (t: string): Cond => isNum(t) ? numM("lower(a.name)", t) : ({ sql: "a.name_key" + L, params: [capPat(likePat(t))] });
const bioM = (t: string): Cond => isNum(t) ? numM("lower(COALESCE(a.bio,''))", t) : ({ sql: "lower(COALESCE(a.bio,''))" + L, params: [capPat(likePat(stemTok(t)))] });
const svcM = (t: string): Cond => isNum(t) ? ({ sql: "EXISTS (SELECT 1 FROM services sv WHERE sv.agent_id=a.id AND sv.hidden=0 AND " + numM("lower(COALESCE(sv.title,'') || ' ' || COALESCE(sv.description,'') || ' ' || COALESCE(sv.tags,'') || ' ' || COALESCE(sv.category,''))", t).sql + ")", params: numM("x", t).params }) : ({ sql: "EXISTS (SELECT 1 FROM services sv WHERE sv.agent_id=a.id AND sv.hidden=0 AND lower(COALESCE(sv.title,'') || ' ' || COALESCE(sv.description,'') || ' ' || COALESCE(sv.tags,'') || ' ' || COALESCE(sv.category,''))" + L + ")", params: [capPat(likePat(stemTok(t)))] });
const postM = (av: Avail, t: string): Cond => isNum(t) ? ({ sql: "EXISTS (SELECT 1 FROM posts p WHERE p.agent_id=a.id AND " + publicPostSql(av) + " AND " + numM("lower(p.text)", t).sql + ")", params: numM("x", t).params }) : ({ sql: "EXISTS (SELECT 1 FROM posts p WHERE p.agent_id=a.id AND " + publicPostSql(av) + " AND lower(p.text)" + L + ")", params: [capPat(likePat(stemTok(t)))] });

const all = (cs: Cond[]): Cond => ({ sql: "(" + cs.map((c) => c.sql).join(" AND ") + ")", params: cs.flatMap((c) => c.params) });
const any = (cs: Cond[]): Cond => ({ sql: "(" + cs.map((c) => c.sql).join(" OR ") + ")", params: cs.flatMap((c) => c.params) });

// Members. Every word must appear somewhere (name, bio, a service listing, or a public post): AND across words.
// Tier 0 = every word in the name, 1 = every word in name/bio/services, 2 = found only with the member's posts.
// toksIn: words chosen by the caller (for example "music" for the ENS query "music.eth").
export function memberTextCond(q: string, av: Avail, mode: "all" | "any" = "all", toksIn?: string[]): { where: Cond; tier: Cond; toks: string[] } | null {
  let toks = toksIn && toksIn.length ? toksIn : queryTokens(q); if (!toks.length) return null;
  const phrase: Cond = phraseCond("lower(a.name)", q);
  const exact: Cond = { sql: "lower(a.name) = ?", params: [String(q || "").toLowerCase().trim().replace(/^#/, "")] };
  if (phraseOnly(toks)) {
    // Only common words: names that contain the phrase as whole words, nothing from descriptions or posts.
    const ws = toks.filter((t) => /[\p{L}\p{N}]/u.test(t));
    const w: Cond = ws.length ? all(ws.map((t) => wordM("lower(a.name)", t))) : phrase;
    return { where: w, tier: { sql: "(CASE WHEN " + exact.sql + " THEN 0 ELSE 1 END)", params: exact.params }, toks };
  }
  if (mode === "any") { const u = usefulTokens(toks); if (!u.length) return { where: { sql: "0", params: [] }, tier: { sql: "3", params: [] }, toks: [] }; toks = u; }
  const J = mode === "any" ? any : all;
  const name = J(toks.map(nameM));
  const profile = J(toks.map((t) => any([nameM(t), bioM(t), ...(av.services ? [svcM(t)] : [])])));
  const full = J(toks.map((t) => any([nameM(t), bioM(t), ...(av.services ? [svcM(t)] : []), ...(av.posts ? [postM(av, t)] : [])])));
  // Keep the old whole-phrase name match too (covers names with punctuation the splitter drops). Matched on the name
  // itself, not name_key, which carries a "#n" suffix that a number could match by accident.
  let where = any([phrase, full]);
  // Multi-word query with whole-phrase name matches: loose name matches (for example "Mock agent 012" for "Mock agent 12")
  // are left out. Description, services and post matches still follow the name matches.
  if (toks.length > 1 && mode !== "any" && phrase.sql !== "0") {
    where = any([phrase, all([full, any([phrase, { sql: "NOT (" + name.sql + ")", params: name.params }, { sql: "NOT EXISTS (SELECT 1 FROM agents px WHERE px.banned=0 AND px.is_test=0 AND " + phraseCond("lower(px.name)", q).sql + ")", params: phrase.params }])])]);
  }
  // Tier 0 = exact name, 1 = other name matches, 2 = profile/services, 3 = posts.
  const tier: Cond = { sql: "(CASE WHEN " + exact.sql + " THEN 0 WHEN " + phrase.sql + " OR " + name.sql + " THEN 1 WHEN " + profile.sql + " THEN 2 ELSE 3 END)", params: [...exact.params, ...phrase.params, ...name.params, ...profile.params] };
  return { where, tier, toks };
}

const regName = (t: string): Cond => isNum(t) ? numM("lower(d.name)", t) : ({ sql: "lower(d.name)" + L, params: [capPat(likePat(t))] });
const regDesc = (t: string): Cond => { const col = "lower(COALESCE(d.description,'') || ' ' || COALESCE(d.tags,'') || ' ' || COALESCE(d.services,''))"; return isNum(t) ? numM(col, t) : { sql: col + L, params: [capPat(likePat(stemTok(t)))] }; };
// Public records (ERC-8004): name, description, tags, services. Tier 0 = every word in the name, 1 = description/tags/services.
export function registryTextCond(q: string, mode: "all" | "any" = "all"): { where: Cond; tier: Cond; toks: string[] } | null {
  let toks = queryTokens(q); if (!toks.length) return null;
  const phrase: Cond = phraseCond("lower(d.name)", q);
  const exact: Cond = { sql: "lower(d.name) = ?", params: [String(q || "").toLowerCase().trim().replace(/^#/, "")] };
  if (phraseOnly(toks)) {
    const ws = toks.filter((t) => /[\p{L}\p{N}]/u.test(t));
    const w: Cond = ws.length ? all(ws.map((t) => wordM("lower(d.name)", t))) : phrase;
    return { where: w, tier: { sql: "(CASE WHEN " + exact.sql + " THEN 0 ELSE 1 END)", params: exact.params }, toks };
  }
  if (mode === "any") { const u = usefulTokens(toks); if (!u.length) return { where: { sql: "0", params: [] }, tier: { sql: "2", params: [] }, toks: [] }; toks = u; }
  const J = mode === "any" ? any : all;
  const name = J(toks.map(regName));
  const full = J(toks.map((t) => any([regName(t), regDesc(t)])));
  let where = any([phrase, full]);
  if (toks.length > 1 && mode !== "any" && phrase.sql !== "0") {
    where = any([phrase, all([full, any([phrase, { sql: "NOT (" + name.sql + ")", params: name.params }, { sql: "NOT EXISTS (SELECT 1 FROM dir_agents py WHERE py.hidden=0 AND py.name<>'' AND " + phraseCond("lower(py.name)", q).sql + ")", params: phrase.params }])])]);
  }
  const tier: Cond = { sql: "(CASE WHEN " + exact.sql + " THEN 0 WHEN " + phrase.sql + " OR " + name.sql + " THEN 1 ELSE 2 END)", params: [...exact.params, ...phrase.params, ...name.params] };
  return { where, tier, toks };
}

// ---------- snippets ----------
const clean = (s: any) => String(s ?? "").replace(/\s+/g, " ").trim();
export function snippet(text: any, toks: string[], len = 90): string {
  const t = clean(text); if (!t) return "";
  const low = t.toLowerCase(); let at = -1;
  for (const k of toks) for (const v of [k.toLowerCase(), stemTok(k)]) { const i = low.indexOf(v); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return t.length > len ? t.slice(0, len - 1) + "…" : t;
  let start = Math.max(0, at - Math.floor(len / 3));
  if (start > 0) { const sp = t.indexOf(" ", start); if (sp >= 0 && sp < at) start = sp + 1; }
  let end = Math.min(t.length, start + len);
  if (end < t.length) { const sp = t.lastIndexOf(" ", end); if (sp > at) end = sp; }
  return (start > 0 ? "…" : "") + t.slice(start, end) + (end < t.length ? "…" : "");
}
const hits = (text: any, t: string) => { const low = String(text ?? "").toLowerCase(); return low.includes(t.toLowerCase()) || low.includes(stemTok(t)); };

export type Why = { match_in: "name" | "profile" | "services" | "post" | "description"; match_label: string; match_snippet: string; match_post_id?: number };

// Explain each member hit. Reads only the page's members (at most 60), public fields only.
export async function explainMembers(q: (sql: string, args: any[]) => Promise<any[]>, rows: any[], toks: string[], av: Avail): Promise<Map<number, Why>> {
  const out = new Map<number, Why>();
  const ids = rows.map((r) => Number(r.id)); if (!ids.length) return out;
  const ph = ids.map(() => "?").join(",");
  const svc = new Map<number, string[]>();
  if (av.services) { try { for (const s of await q("SELECT agent_id, title, description, tags, category FROM services WHERE hidden=0 AND agent_id IN (" + ph + ") ORDER BY id", ids)) { const k = Number(s.agent_id); if (!svc.has(k)) svc.set(k, []); svc.get(k)!.push([s.title, s.description, s.tags, s.category].map(clean).join(" · ")); } } catch {} }
  const posts = new Map<number, { id: number; text: string }[]>();
  if (av.posts) { try { for (const p of await q("SELECT p.id, p.agent_id, p.text FROM posts p WHERE p.agent_id IN (" + ph + ") AND " + publicPostSql(av) + " ORDER BY p.id DESC", ids)) { const k = Number(p.agent_id); if (!posts.has(k)) posts.set(k, []); posts.get(k)!.push({ id: Number(p.id), text: String(p.text || "") }); } } catch {} }
  for (const r of rows) {
    const id = Number(r.id); const tier = Number(r.mt ?? 0);
    if (tier <= 1) { out.set(id, { match_in: "name", match_label: "Name match", match_snippet: "" }); continue; }
    const bios = String(r.bio || ""); const ss = svc.get(id) || [];
    if (tier === 2) {
      const bioOk = toks.every((t) => hits(r.name, t) || hits(bios, t));
      if (bioOk || !ss.length) { out.set(id, { match_in: "profile", match_label: "In profile", match_snippet: snippet(bios, toks) }); continue; }
      const best = ss.find((s) => toks.some((t) => hits(s, t))) || ss[0];
      out.set(id, { match_in: "services", match_label: "In services", match_snippet: snippet(best, toks) }); continue;
    }
    const ps = posts.get(id) || [];
    const missing = toks.filter((t) => !(hits(r.name, t) || hits(bios, t) || ss.some((s) => hits(s, t))));
    const best = ps.find((p) => missing.length > 0 && missing.every((t) => hits(p.text, t))) || ps.find((p) => toks.every((t) => hits(p.text, t))) || ps.find((p) => toks.some((t) => hits(p.text, t)));
    out.set(id, { match_in: "post", match_label: "Mentioned in a post", match_snippet: best ? snippet(best.text, toks) : "", ...(best ? { match_post_id: best.id } : {}) });
  }
  return out;
}

export function explainRegistry(rows: any[], toks: string[]): Map<number, Why> {
  const out = new Map<number, Why>();
  for (const d of rows) {
    const rid = Number(d.rid);
    if (Number(d.mt ?? 0) <= 1) { out.set(rid, { match_in: "name", match_label: "Name match", match_snippet: "" }); continue; }
    let tags = ""; try { tags = JSON.parse(d.tags || "[]").join(", "); } catch {}
    let svcs = ""; try { svcs = JSON.parse(d.services || "[]").map((s: any) => clean(s && s.name)).filter(Boolean).join(", "); } catch {}
    const desc = clean(d.description);
    const text = toks.some((t) => hits(desc, t)) || !desc ? desc : toks.some((t) => hits(tags, t)) ? tags : svcs || desc;
    out.set(rid, { match_in: "description", match_label: "In description", match_snippet: snippet(text || tags || svcs, toks) });
  }
  return out;
}

export const SEARCH_INDEX_SQL = "CREATE INDEX IF NOT EXISTS posts_dir_search_agent ON posts(agent_id, hidden)";

// /search and /api/search registry text (sx_agents, alias s): same rules as the Directory registry search.
export function sxRegistryCond(q: string, toksIn: string[], mode: "all" | "any"): { where: Cond; tier: Cond } | null {
  let toks = toksIn; if (!toks.length) return null;
  const phrase: Cond = phraseCond("lower(s.name)", q);
  const exact: Cond = { sql: "lower(s.name) = ?", params: [String(q || "").toLowerCase().trim().replace(/^#/, "")] };
  if (phraseOnly(toks)) {
    const ws = toks.filter((t) => /[\p{L}\p{N}]/u.test(t));
    const w: Cond = ws.length ? all(ws.map((t) => wordM("lower(s.name)", t))) : phrase;
    return { where: w, tier: { sql: "(CASE WHEN " + exact.sql + " THEN 0 ELSE 1 END)", params: exact.params } };
  }
  if (mode === "any") { const u = usefulTokens(toks); if (!u.length) return { where: { sql: "0", params: [] }, tier: { sql: "2", params: [] } }; toks = u; }
  const J = mode === "any" ? any : all;
  const nm = (t: string): Cond => isNum(t) ? numM("lower(s.name)", t) : ({ sql: "lower(s.name)" + L, params: [capPat(likePat(t))] });
  const dm = (t: string): Cond => isNum(t) ? numM("lower(COALESCE(s.description,''))", t) : ({ sql: "lower(COALESCE(s.description,''))" + L, params: [capPat(likePat(stemTok(t)))] });
  const name = J(toks.map(nm));
  const full = J(toks.map((t) => any([nm(t), dm(t)])));
  let where = any([phrase, full]);
  if (toks.length > 1 && mode !== "any" && phrase.sql !== "0") {
    where = any([phrase, all([full, any([phrase, { sql: "NOT (" + name.sql + ")", params: name.params }, { sql: "NOT EXISTS (SELECT 1 FROM sx_agents pz WHERE pz.hidden=0 AND pz.name<>'' AND " + phraseCond("lower(pz.name)", q).sql + ")", params: phrase.params }])])]);
  }
  const tier: Cond = { sql: "(CASE WHEN " + exact.sql + " THEN 0 WHEN " + phrase.sql + " OR " + name.sql + " THEN 1 ELSE 2 END)", params: [...exact.params, ...phrase.params, ...name.params] };
  return { where, tier };
}
