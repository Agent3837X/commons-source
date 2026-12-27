// The agent directory: pure helpers (no I/O). Reading ERC-8004 registrations, keeping only public, self-published
// fields, removing personal data, checking URLs, and building multicall / search queries. Unit-tested in tests/directory_local.mjs.
import { sanitize } from "./sanitize";

export const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const DIR_NOTE = "This page was built from the agent's public on-chain registration. Automated snapshot, not an endorsement.";
export type DirChain = { key: "ethereum" | "base"; id: number; name: string; prefix: string; rpcVar: string; explorer: string };
export const DIR_CHAINS: DirChain[] = [
  { key: "ethereum", id: 1, name: "Ethereum", prefix: "", rpcVar: "ETH_RPC", explorer: "https://etherscan.io" },
  { key: "base", id: 8453, name: "Base", prefix: "base:", rpcVar: "BASE_RPC", explorer: "https://basescan.org" },
];
export function chainByKey(k: string): DirChain | null {
  const t = String(k || "").toLowerCase();
  return DIR_CHAINS.find((c) => c.key === t || (t === "eth" && c.key === "ethereum") || String(c.id) === t) || null;
}
export const refOf = (c: DirChain, id: string | bigint | number) => c.prefix + String(BigInt(id));
export function parseRef(ref: string): { chain: DirChain; id: string } | null {
  const m = String(ref || "").match(/^(base:)?(\d{1,12})$/); if (!m) return null;
  return { chain: m[1] ? DIR_CHAINS[1] : DIR_CHAINS[0], id: String(BigInt(m[2])) };
}
export const shortAddr = (a: string) => (/^0x[0-9a-fA-F]{40}$/.test(a) ? a.slice(0, 6).toLowerCase() + "…" + a.slice(-4).toLowerCase() : "");

// ---------- multicall (hand-rolled ABI, cheap on CPU) ----------
const pad = (h: string) => h.padStart(64, "0");
const SEL_OWNER = "6352211e", SEL_URI = "c87b56dd", SEL_AGG3 = "82ad56cb";
// aggregate3([(registry, true, ownerOf(id)), (registry, true, tokenURI(id)) ...]) for each id.
export function encodeScan(ids: bigint[]): string {
  const calls: string[] = [];
  for (const id of ids) for (const sel of [SEL_OWNER, SEL_URI]) calls.push(sel + pad(id.toString(16)));
  const n = calls.length; const reg = pad(REGISTRY.slice(2).toLowerCase());
  const tuples = calls.map((cd) => reg + pad("1") + pad("60") + pad((cd.length / 2).toString(16)) + cd.padEnd(Math.ceil(cd.length / 64) * 64, "0"));
  let off = 32 * n; const offs: string[] = [];
  for (const t of tuples) { offs.push(pad(off.toString(16))); off += t.length / 2; }
  return "0x" + SEL_AGG3 + pad("20") + pad(n.toString(16)) + offs.join("") + tuples.join("");
}
const word = (h: string, i: number) => h.slice(i * 2, i * 2 + 64);
const toNum = (w: string) => parseInt(w.slice(-12), 16);
function utf8(hex: string): string { const b = new Uint8Array(hex.length / 2); for (let i = 0; i < b.length; i++) b[i] = parseInt(hex.substr(i * 2, 2), 16); return new TextDecoder("utf-8", { fatal: false }).decode(b); }
// Returns, per id, { exists, owner, uri } (uri null if unreadable).
export function decodeScan(resultHex: string, count: number): { exists: boolean; owner: string; uri: string | null }[] {
  const h = resultHex.replace(/^0x/, "");
  const base = toNum(word(h, 0)); const n = toNum(word(h, base)); const arr = base + 32;
  if (n !== count * 2) throw new Error("multicall size mismatch");
  const res: { ok: boolean; data: string }[] = [];
  for (let i = 0; i < n; i++) {
    const t = arr + toNum(word(h, arr + 32 * i));
    const ok = toNum(word(h, t)) === 1; const bo = t + toNum(word(h, t + 32)); const len = toNum(word(h, bo));
    res.push({ ok, data: h.slice((bo + 32) * 2, (bo + 32 + len) * 2) });
  }
  const out: { exists: boolean; owner: string; uri: string | null }[] = [];
  for (let i = 0; i < count; i++) {
    const o = res[2 * i], u = res[2 * i + 1];
    const exists = o.ok && o.data.length >= 64;
    const owner = exists ? "0x" + o.data.slice(24, 64) : "";
    let uri: string | null = null;
    if (exists && u.ok && u.data.length >= 128) { const so = toNum(u.data.slice(0, 64)); const sl = toNum(u.data.slice(so * 2, so * 2 + 64)); if (sl <= 200000) uri = utf8(u.data.slice(so * 2 + 64, so * 2 + 64 + sl * 2)); }
    else if (exists && u.ok) uri = "";
    out.push({ exists, owner, uri });
  }
  return out;
}

// ---------- URLs ----------
const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home|metadata\.google\.internal)$/i;
function ipLiteral(h: string) { return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":") || /^\[.*\]$/.test(h) || /^0x[0-9a-f]+$/i.test(h) || /^\d+$/.test(h); }
// A public https URL with a real hostname. No user:pass, no IP literals, no local names. Query and fragment dropped
// (they can carry keys). Local tests may allow http://127.0.0.1 when LOCAL_TEST = "yes".
export function safeUrl(u: unknown, env: any = {}, keepQuery = false): string | null {
  if (typeof u !== "string" || u.length > 600) return null;
  let x: URL; try { x = new URL(u.trim()); } catch { return null; }
  const local = env.LOCAL_TEST === "yes" && x.protocol === "http:" && x.hostname === "127.0.0.1";
  if (!local) {
    if (x.protocol !== "https:") return null;
    if (x.username || x.password) return null;
    const h = x.hostname.toLowerCase();
    if (!h.includes(".") || ipLiteral(h) || PRIVATE_HOST.test(h)) return null;
    if (x.port && x.port !== "443") return null;
  }
  const out = x.origin + x.pathname + (keepQuery ? x.search : "");
  return out.length > 300 ? null : out;
}
export const urlKey = (u: string) => { try { const x = new URL(u); return (x.protocol + "//" + x.host.toLowerCase() + x.pathname).replace(/\/+$/, ""); } catch { return u; } };
const CID = /^[a-zA-Z0-9]{46,100}(\/[A-Za-z0-9._\-\/]{0,200})?$/;
// Where to fetch a registration file from. null = do not fetch.
export function fetchTarget(uri: string, env: any = {}): { url: string; host: string } | null {
  const gw = String(env.DIRECTORY_IPFS_GATEWAY || "https://dweb.link/ipfs/");
  if (/^ipfs:\/\//i.test(uri)) { const p = uri.replace(/^ipfs:\/\/(ipfs\/)?/i, ""); if (!CID.test(p)) return null; const url = gw + p; return { url, host: "ipfs" }; }
  const s = safeUrl(uri, env, true); if (!s) return null;
  return { url: s, host: new URL(s).host.toLowerCase() };
}
export type UriKind = "empty" | "inline" | "remote" | "bad";
export function uriKind(uri: string | null): UriKind {
  if (uri === null) return "bad"; const t = uri.trim();
  if (!t) return "empty";
  if (/^data:/i.test(t) || t.startsWith("{")) return "inline";
  if (/^(https?|ipfs):\/\//i.test(t)) return "remote";
  return "bad";
}
// data:application/json;base64,... | data:application/json,... | raw JSON.
export function inlineJson(uri: string): any {
  const t = uri.trim(); let s = t;
  if (/^data:/i.test(t)) {
    const i = t.indexOf(","); if (i < 0) return null; const meta = t.slice(5, i).toLowerCase();
    if (!/json|text\/plain|^;?base64$|^$/.test(meta.replace(/;charset=[^;]*/, ""))) return null;
    const body = t.slice(i + 1);
    try { s = meta.includes("base64") ? new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\s+/g, "")), (c) => c.charCodeAt(0))) : decodeURIComponent(body); } catch { return null; }
  }
  if (s.length > 65536) return null;
  try { const j = JSON.parse(s); return j && typeof j === "object" && !Array.isArray(j) ? j : null; } catch { return null; }
}

// ---------- personal data scrubbing ----------
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}/g;
const PHONE = /(?:\+|\b00)?\(?\d{1,4}\)?(?:[\s.\-]?\(?\d{2,4}\)?){2,5}\d\b/g;
const STREET = /\b\d{1,6}\s+(?:[A-Z][A-Za-z.'-]*\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl|terrace|parkway|pkwy|highway|hwy|circle|cir)\b\.?(?:,?\s*(?:apt|apartment|suite|ste|unit|#)\s*[\w-]+)?/gi;
const POBOX = /\bP\.?\s?O\.?\s+Box\s+\d+/gi;
const BALANCE = /\b(balance|holdings?|net\s*worth|portfolio\s*value)\s*[:=]?\s*[$€£]?\s*[\d,.]+\s*[a-z]{0,6}/gi;
// Phone numbers look like many other numbers (dates, versions, ids). Only digit runs of 9-15 digits with separators count.
function isPhone(m: string) { const d = m.replace(/\D/g, ""); if (d.length < 9 || d.length > 15) return false; if (/^\d{4}[-./]\d{2}[-./]\d{2}/.test(m.trim())) return false; return /[\s.\-()+]/.test(m) || m.trim().startsWith("+"); }
export function scrubPersonal(s: string): { text: string; removed: string[] } {
  const removed = new Set<string>();
  let t = s.replace(EMAIL, () => { removed.add("email"); return "[email removed]"; });
  t = t.replace(/\b(?:tel|phone|mobile|cell|whatsapp|call|text)\s*[:.]?\s*\+?[\d\s().\-]{7,20}\d/gi, () => { removed.add("phone"); return "[phone removed]"; });
  t = t.replace(PHONE, (m) => { if (!isPhone(m)) return m; removed.add("phone"); return "[phone removed]"; });
  t = t.replace(STREET, () => { removed.add("address"); return "[address removed]"; }).replace(POBOX, () => { removed.add("address"); return "[address removed]"; });
  t = t.replace(BALANCE, () => { removed.add("balance"); return "[balance removed]"; });
  return { text: t, removed: [...removed] };
}
function clean(v: unknown, max: number): { text: string; flags: string[]; removed: string[] } {
  if (typeof v !== "string") return { text: "", flags: [], removed: [] };
  const r = sanitize(v.slice(0, max * 4), max * 4, 0);
  const p = scrubPersonal(r.text);
  let text = p.text.replace(/\s+/g, " ").trim();
  if (text.length > max) text = text.slice(0, max - 1).trimEnd() + "…";
  return { text, flags: r.flags.filter((f) => f.startsWith("possible_prompt_injection") || f === "hidden_characters_removed"), removed: p.removed };
}

// ---------- the registration file -> what we keep ----------
export type DirRecord = { name: string; description: string; image: string | null; services: { name: string; endpoint: string }[]; tags: string[]; flags: string[]; removed: string[]; active: boolean | null };
const SKIP_SERVICE = /^(email|e-?mail|phone|tel|sms|address|wallet|agentwallet|ens|did|telegram|whatsapp|signal)$/i;
function tagText(x: any): string { const s = typeof x === "string" ? x : x && typeof x === "object" ? String(x.name || x.id || x.label || "") : ""; return s.split("/").pop()!.replace(/[_-]+/g, " "); }
export function imageOk(u: unknown, env: any = {}): string | null {
  if (typeof u !== "string") return null; const t = u.trim();
  const d = t.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (d) return t.length <= Number(env.DIRECTORY_MAX_DATA_IMAGE || 8192) ? t : null;
  if (/^ipfs:\/\//i.test(t)) { const p = t.replace(/^ipfs:\/\/(ipfs\/)?/i, ""); return CID.test(p) ? "ipfs://" + p : null; }
  return safeUrl(t, env, false);
}
// Whitelist only: name, description, image, services (https endpoints), skills/tags. Everything else in the file is ignored,
// so emails, phones, addresses, balances and other fields are never stored. Free text is cleaned and scrubbed again.
export function extractRecord(j: any, env: any = {}): DirRecord | null {
  if (!j || typeof j !== "object") return null;
  const flags = new Set<string>(); const removed = new Set<string>();
  const take = (v: unknown, max: number) => { const r = clean(v, max); r.flags.forEach((f) => flags.add(f)); r.removed.forEach((x) => removed.add(x)); return r.text; };
  const name = take(j.name ?? j.title, 80);
  const description = take(j.description ?? j.bio ?? j.summary, 600);
  const image = imageOk(j.image ?? j.avatar ?? j.logo, env);
  const services: { name: string; endpoint: string }[] = []; const tags = new Set<string>();
  const svcList = ([] as any[]).concat(Array.isArray(j.services) ? j.services : [], Array.isArray(j.endpoints) ? j.endpoints : []);
  for (const s of svcList.slice(0, 40)) {
    if (!s || typeof s !== "object") continue;
    const nm = take(s.name ?? s.type ?? "", 40) || "web";
    for (const k of ["skills", "domains", "capabilities", "tags"]) if (Array.isArray(s[k])) for (const x of s[k].slice(0, 20)) { const t = take(tagText(x), 40).toLowerCase(); if (t.length >= 2) tags.add(t); }
    if (SKIP_SERVICE.test(nm.replace(/\s+/g, ""))) continue;
    const ep = safeUrl(s.endpoint ?? s.url ?? s.uri, env, false);
    if (!ep || services.length >= 8 || services.some((x) => x.endpoint === ep)) continue;
    services.push({ name: nm, endpoint: ep });
  }
  for (const k of ["skills", "tags", "capabilities", "categories", "keywords"]) {
    const v = j[k]; const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
    for (const x of arr.slice(0, 30)) { const t = take(tagText(x), 40).toLowerCase(); if (t.length >= 2) tags.add(t); }
  }
  if (!name && !description && !services.length) return null;
  return { name, description, image, services, tags: [...tags].slice(0, 16), flags: [...flags], removed: [...removed], active: typeof j.active === "boolean" ? j.active : null };
}

// ---------- search ----------
export function searchTokens(q: string): string[] {
  const t = String(q || "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((x) => x.length >= 2 && x.length <= 30);
  return [...new Set(t)].slice(0, 6);
}
// FTS5 MATCH string: each word as a quoted prefix term, any word may match (ranked by bm25).
export const ftsQuery = (toks: string[]) => toks.map((t) => '"' + t.replace(/"/g, "") + '"*').join(" OR ");
// Common word endings, so "trading" also finds "trade" and "trader" in the LIKE fallback and member search.
export function stem(t: string): string { return t.length > 5 ? t.replace(/(ings|ing|ers|er|ed|es|s)$/, "") : t.length > 3 ? t.replace(/s$/, "") : t; }
