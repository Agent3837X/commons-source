// Footprint report core (pure functions, no network): input parsing, social link parsing, look-alike checks, plain-language text.
// Privacy: only public accounts and wallets that link to each other. No emails, phones, addresses, names, balances or holdings.
export type NodeType = "agent" | "wallet" | "ens" | "basename" | "farcaster" | "lens" | "x" | "github" | "domain" | "instagram" | "facebook" | "linkedin" | "tiktok" | "youtube";
export type Seed = { type: NodeType; value: string; id: string };
export const EXPANDABLE: NodeType[] = ["agent", "wallet", "ens", "basename", "farcaster", "lens", "x", "github", "domain"];
export const FP_NOTE = "Automated snapshot, not an endorsement.";
export const FP_DOES_NOT = [
  "It does not prove who a person is in real life.",
  "It only shows public accounts and wallets that link to each other. It never shows home address, phone, email, family, employer, real names, balances or holdings.",
  "It cannot read X, Instagram, Facebook, LinkedIn or TikTok directly, so those show as claimed by one side.",
  "A missing link does not mean something is wrong. Many people just never linked their accounts.",
  "It never asks for a private key or seed phrase. Owner claims are opt-in, and owners can remove them with a wallet signature.",
];
export const TYPE_LABEL: Record<NodeType, string> = { agent: "AI agent", wallet: "Wallet", ens: "ENS name", basename: "Basename", farcaster: "Farcaster", lens: "Lens", x: "X", github: "GitHub", domain: "Website", instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube" };
export const nodeId = (type: NodeType, value: string) => type + ":" + value.toLowerCase();
const HOST_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const X_RESERVED = new Set(["share", "intent", "home", "i", "search", "hashtag", "explore", "settings", "messages", "notifications", "login", "signup", "tos", "privacy", "compose"]);
export function short(a: string) { return a && a.length > 12 ? a.slice(0, 6) + "…" + a.slice(-4) : a; }

// A URL or "@handle" -> a social account, or null. Only profile URLs count (not posts, shares or intents).
export function socialFromUrl(raw: string): { type: NodeType; value: string } | null {
  let s = String(raw || "").trim(); if (!s || s.length > 300) return null;
  if (/^\/\//.test(s)) s = "https:" + s;
  if (!/^https?:\/\//i.test(s)) return null;
  let u: URL; try { u = new URL(s); } catch { return null; }
  const h = u.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, "");
  const segs = u.pathname.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const one = segs.length === 1;
  if (h === "x.com" || h === "twitter.com") { const m = one && /^@?([A-Za-z0-9_]{1,15})$/.exec(segs[0]); return m && !X_RESERVED.has(m[1].toLowerCase()) ? { type: "x", value: m[1] } : null; }
  if (h === "instagram.com") { const m = one && /^([A-Za-z0-9._]{1,30})$/.exec(segs[0]); return m && !["p", "reel", "reels", "explore", "stories", "accounts"].includes(m[1].toLowerCase()) ? { type: "instagram", value: m[1] } : null; }
  if (h === "facebook.com" || h === "fb.com") { const m = one && /^([A-Za-z0-9.]{3,50})$/.exec(segs[0]); return m && !["sharer", "sharer.php", "share", "dialog", "plugins", "profile.php", "groups", "events"].includes(m[1].toLowerCase()) ? { type: "facebook", value: m[1] } : null; }
  if (h === "linkedin.com") { return segs.length === 2 && /^(in|company)$/.test(segs[0]) && /^[A-Za-z0-9_-]{2,100}$/.test(segs[1]) ? { type: "linkedin", value: segs[0] + "/" + segs[1] } : null; }
  if (h === "tiktok.com") { const m = one && /^@([A-Za-z0-9._]{2,24})$/.exec(segs[0]); return m ? { type: "tiktok", value: m[1] } : null; }
  if (h === "youtube.com") { if (one && /^@[A-Za-z0-9._-]{3,30}$/.test(segs[0])) return { type: "youtube", value: segs[0] }; if (segs.length === 2 && /^(c|channel|user)$/.test(segs[0]) && /^[A-Za-z0-9_-]{2,60}$/.test(segs[1])) return { type: "youtube", value: segs[0] + "/" + segs[1] }; return null; }
  if (h === "github.com") { const m = one && /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))$/.exec(segs[0]); return m && !["sponsors", "orgs", "about", "features", "login", "settings", "marketplace", "topics"].includes(m[1].toLowerCase()) ? { type: "github", value: m[1] } : null; }
  if (h === "warpcast.com" || h === "farcaster.xyz") { const m = one && /^([a-z0-9][a-z0-9.-]{0,30})$/i.exec(segs[0]); return m && !["~", "settings"].includes(m[1]) ? { type: "farcaster", value: m[1].toLowerCase() } : null; }
  if (h === "hey.xyz") { const m = segs.length === 2 && segs[0] === "u" && /^[a-z0-9_]{2,31}$/i.exec(segs[1]); return m ? { type: "lens", value: segs[1].toLowerCase() + ".lens" } : null; }
  return null;
}
export function profileUrl(type: NodeType, v: string): string | null {
  switch (type) {
    case "x": return "https://x.com/" + v; case "instagram": return "https://www.instagram.com/" + v + "/"; case "facebook": return "https://www.facebook.com/" + v;
    case "linkedin": return "https://www.linkedin.com/" + v; case "tiktok": return "https://www.tiktok.com/@" + v; case "youtube": return "https://www.youtube.com/" + v;
    case "github": return "https://github.com/" + v; case "farcaster": return "https://farcaster.xyz/" + v; case "lens": return "https://hey.xyz/u/" + v.replace(/\.lens$/, "");
    case "ens": return "https://app.ens.domains/" + v; case "basename": return "https://www.base.org/name/" + v.replace(/\.base\.eth$/, "");
    case "domain": return "https://" + v; case "wallet": return "https://etherscan.io/address/" + v; case "agent": return null;
  }
  return null;
}
export function nodeLabel(type: NodeType, v: string): string {
  if (type === "x" || type === "tiktok") return "@" + v;
  if (type === "wallet") return short(v);
  if (type === "agent") return "Agent #" + v.replace(/^1:/, "");
  if (type === "instagram") return "instagram.com/" + v;
  if (type === "facebook") return "facebook.com/" + v;
  if (type === "linkedin") return "linkedin.com/" + v;
  if (type === "youtube") return "youtube.com/" + v;
  if (type === "github") return "github.com/" + v;
  if (type === "farcaster") return "farcaster: " + v;
  return v;
}
// Turn a raw handle from an ENS text record / profile field into a value for a type.
export function handleFor(type: NodeType, raw: string): string | null {
  const s = String(raw || "").trim(); if (!s || s.length > 200) return null;
  const fromUrl = socialFromUrl(s); if (fromUrl) return fromUrl.type === type ? fromUrl.value : null;
  if (/^https?:/i.test(s)) return null;
  const v = s.replace(/^@/, "");
  const ok: Partial<Record<NodeType, RegExp>> = { x: /^[A-Za-z0-9_]{1,15}$/, github: /^[A-Za-z0-9-]{1,39}$/, instagram: /^[A-Za-z0-9._]{1,30}$/, tiktok: /^[A-Za-z0-9._]{2,24}$/, facebook: /^[A-Za-z0-9.]{3,50}$/, farcaster: /^[a-z0-9][a-z0-9.-]{0,30}$/i, linkedin: /^(in|company)\/[A-Za-z0-9_-]{2,100}$/, youtube: /^@[A-Za-z0-9._-]{3,30}$/ };
  if (type === "youtube" && /^[A-Za-z0-9._-]{3,30}$/.test(v)) return "@" + v;
  if (type === "linkedin" && /^[A-Za-z0-9_-]{2,100}$/.test(v)) return "in/" + v;
  return ok[type] && ok[type]!.test(v) ? (type === "farcaster" ? v.toLowerCase() : v) : null;
}
export function domainFrom(raw: string): string | null {
  let s = String(raw || "").trim().toLowerCase(); if (!s || s.length > 300) return null;
  if (!/^https?:\/\//.test(s)) s = "https://" + s;
  try { const h = new URL(s).hostname.replace(/^www\./, ""); return HOST_RE.test(h) && !h.endsWith(".eth") ? h : null; } catch { return null; }
}

// Footprint input: up to 3 items separated by commas, spaces, "+" or "and".
export function parseFootprintQuery(q: unknown): { seeds: Seed[]; error?: string } {
  const s = String(q ?? "").trim();
  if (!s) return { seeds: [], error: "Type a handle, name, wallet, agent ID or website." };
  if (s.length > 300) return { seeds: [], error: "That is too long." };
  const parts = s.split(/\s*(?:,|\+|\s+and\s+|\s+)\s*/i).filter(Boolean).slice(0, 3);
  const seeds: Seed[] = []; const bad: string[] = [];
  for (const p of parts) { const sd = parseOne(p); if (sd) { if (!seeds.find((x) => x.id === sd.id)) seeds.push(sd); } else bad.push(p); }
  if (!seeds.length) return { seeds, error: "We could not tell what " + JSON.stringify(bad[0] || s).slice(0, 60) + " is. Try @name for X, name.eth, 0x… wallet, gh:name, fc:name, a website, or an agent ID." };
  return { seeds };
}
export function parseOne(raw: string): Seed | null {
  if (/[<>"'`]/.test(raw)) return null;
  const p = raw.trim().replace(/\s/g, ""); if (!p || p.length > 120) return null;
  const mk = (type: NodeType, value: string): Seed => ({ type, value, id: nodeId(type, value) });
  let m;
  if ((m = /^(?:agent:|#)?(\d{1,20})$/i.exec(p))) return mk("agent", m[1]);
  if ((m = /^(?:base:|8453:)(\d{1,20})$/i.exec(p))) return mk("agent", "8453:" + m[1]);
  if (/^0x[0-9a-f]{40}$/i.test(p)) return mk("wallet", p.toLowerCase());
  if ((m = /^(?:gh|github):@?([A-Za-z0-9-]{1,39})$/i.exec(p))) return mk("github", m[1]);
  if ((m = /^(?:fc|farcaster):@?([a-z0-9][a-z0-9.-]{0,30})$/i.exec(p))) return mk("farcaster", m[1].toLowerCase());
  if ((m = /^(?:lens):@?([a-z0-9_]{2,31})(?:\.lens)?$/i.exec(p))) return mk("lens", m[1].toLowerCase() + ".lens");
  if ((m = /^(?:x|twitter):@?([A-Za-z0-9_]{1,15})$/i.exec(p))) return mk("x", m[1]);
  if ((m = /^@([A-Za-z0-9_]{1,15})$/.exec(p))) return mk("x", m[1]);
  if (/^https?:\/\//i.test(p) || /^(www\.)?(x|twitter|github|warpcast|farcaster|instagram|hey)\.(com|xyz)\//i.test(p)) {
    const so = socialFromUrl(/^https?:/i.test(p) ? p : "https://" + p);
    if (so && ["x", "github", "farcaster", "lens"].includes(so.type)) return mk(so.type, so.value);
    if (so) return null;
  }
  if (/^[a-z0-9_-]{1,63}\.base\.eth$/i.test(p)) return mk("basename", p.toLowerCase());
  if (/^([a-z0-9_-]{1,63}\.)+eth$/i.test(p)) return mk("ens", p.toLowerCase());
  if (/^[a-z0-9_]{2,31}\.lens$/i.test(p)) return mk("lens", p.toLowerCase());
  const d = domainFrom(p); if (d && /\./.test(p)) return mk("domain", d);
  if (/^[A-Za-z0-9_]{1,15}$/.test(p) && !/^\d+$/.test(p)) return mk("x", p);
  return null;
}

// ---------- look-alikes ----------
const CONF: [RegExp, string][] = [[/rn/g, "m"], [/vv/g, "w"], [/0/g, "o"], [/[1il|]/g, "l"], [/5/g, "s"], [/3/g, "e"], [/4/g, "a"], [/8/g, "b"], [/_/g, ""], [/-/g, ""]];
export function skeleton(s: string) { let x = String(s || "").normalize("NFKC").toLowerCase().replace(/^@/, ""); for (const [re, r] of CONF) x = x.replace(re, r); return x; }
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length];
}
// Name look-alike: different text, but edit distance 1-2 or the same once confusable characters (0/o, l/1, rn/m) are folded.
export function nameLooksLike(typed: string, known: string): boolean {
  const a = String(typed || "").toLowerCase().replace(/^@/, ""), b = String(known || "").toLowerCase().replace(/^@/, "");
  if (!a || !b || a === b) return false;
  if (skeleton(a) === skeleton(b)) return true;
  const core = (s: string) => s.replace(/\.(base\.)?eth$|\.lens$/, "");
  const ca = core(a), cb = core(b); if (ca.length < 4 || cb.length < 4) return false;
  const d = editDistance(ca, cb, 2); return d >= 1 && d <= 2;
}
// Address poisoning: same first and last characters as a known address, but a different address.
export function addressLooksLike(typed: string, known: string): { match: boolean; prefix: number; suffix: number } {
  const a = String(typed || "").toLowerCase().replace(/^0x/, ""), b = String(known || "").toLowerCase().replace(/^0x/, "");
  if (a.length !== 40 || b.length !== 40 || a === b) return { match: false, prefix: 0, suffix: 0 };
  let p = 0; while (p < 40 && a[p] === b[p]) p++;
  let s = 0; while (s < 40 && a[39 - s] === b[39 - s]) s++;
  return { match: (p >= 4 && s >= 4) || p >= 6 || s >= 6, prefix: p, suffix: s };
}

// ---------- times ----------
export function fmtET(iso: string | number | undefined, withTime = true): string {
  if (!iso) return ""; const d = new Date(typeof iso === "number" ? iso * 1000 : iso); if (isNaN(d.getTime())) return "";
  try { return d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) }) + (withTime ? " ET" : ""); } catch { return d.toISOString().slice(0, 16).replace("T", " ") + " UTC"; }
}
export function sinceLabel(iso: string): string { const d = new Date(iso); if (isNaN(d.getTime())) return ""; try { return "Since " + d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", year: "numeric" }); } catch { return "Since " + iso.slice(0, 7); } }
