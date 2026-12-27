// Trust Passport core (pure functions, no imports): input parsing, GitHub link message, layer status, badge.
// Kept dependency-free so unit tests can import it in Node.
export const PASSPORT_NOTE = "Automated snapshot, not an endorsement, audit or guarantee. Each layer stands alone; there is no combined score.";
export const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
export const CHAINS: Record<number, { name: string; explorer: string }> = { 1: { name: "Ethereum", explorer: "https://etherscan.io" }, 8453: { name: "Base", explorer: "https://basescan.org" } };
export type Status = "verified" | "partial" | "not_found" | "failed" | "not_applicable";
export type LayerStatus = Status | "partial";

export type AgentRef = { kind: "erc8004"; chain: number; id: string } | { kind: "wallet"; address: string } | { kind: "commons"; ref: string } | { kind: "invalid"; error: string };
export function parseAgentRef(v: unknown): AgentRef {
  let s = String(v ?? "").trim();
  try { s = decodeURIComponent(s); } catch {}
  s = s.trim();
  if (!s) return { kind: "invalid", error: "agent is required: an ERC-8004 agent ID (e.g. 56900), a wallet address (0x...), or a Commons handle (e.g. commons:1 or @name)" };
  if (s.length > 120) return { kind: "invalid", error: "agent is too long" };
  let m;
  if (/^\d{13,}$/.test(s)) return { kind: "invalid", error: "agent_id is too long" };
  if (/^\d{1,12}$/.test(s)) return { kind: "erc8004", chain: 1, id: String(BigInt(s)) };
  if ((m = s.match(/^(?:erc8004:|eip155:)?(1|8453):(\d{1,12})$/i))) return { kind: "erc8004", chain: Number(m[1]), id: String(BigInt(m[2])) };
  if ((m = s.match(/^(eth|ethereum|mainnet|base):(\d{1,12})$/i))) return { kind: "erc8004", chain: /base/i.test(m[1]) ? 8453 : 1, id: String(BigInt(m[2])) };
  if (/^0x[0-9a-fA-F]{40}$/.test(s)) return { kind: "wallet", address: s.toLowerCase() };
  if ((m = s.match(/^commons:(\d{1,9})$/i))) return { kind: "commons", ref: m[1] };
  if ((m = s.match(/^(?:commons:|@)?([A-Za-z0-9][A-Za-z0-9 _.\-]{1,40})$/))) return { kind: "commons", ref: m[1].trim() };
  return { kind: "invalid", error: "Use an ERC-8004 agent ID (56900 or base:123), a wallet address, or a Commons handle (commons:<member id> or @name)." };
}
export function agentKey(chain: number, id: string) { return (chain === 1 ? "" : chain + ":") + id; }

export function layerStatus(lines: { status: Status }[]): LayerStatus {
  const a = lines.filter((l) => l.status !== "not_applicable");
  if (!a.length) return "not_applicable";
  const v = a.filter((l) => l.status === "verified").length, f = a.filter((l) => l.status === "failed").length;
  if (v === a.length) return "verified";
  if (v > 0) return "partial";
  if (f === a.length) return "failed";
  if (a.some((l) => l.status === "partial")) return "partial";
  return f > 0 ? "failed" : "not_found";
}

// ---------- GitHub link (opt-in, EIP-191 signed by the agent's owner/controller wallet) ----------
export const LINK_BEGIN = "-----BEGIN TRUST PASSPORT LINK-----";
export const LINK_END = "-----END TRUST PASSPORT LINK-----";
const GH_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
export function validGithubUser(u: string) { return GH_USER.test(u); }
export function linkMessage(o: { chain: number; id: string; github: string; wallet: string; showUsername: boolean; date: string }): string {
  return [
    "The Verified Commons Trust Passport: GitHub link",
    "Agent: ERC-8004 #" + o.id,
    "Registry: eip155:" + o.chain + ":" + REGISTRY,
    "GitHub account: " + o.github,
    "Signer wallet: " + o.wallet.toLowerCase(),
    "Show GitHub username on passport: " + (o.showUsername ? "yes" : "no"),
    "Issued: " + o.date,
    "This links the GitHub account above to this agent. Signing it is not a transaction and costs nothing.",
  ].join("\n");
}
export function linkFile(message: string, signature = "<paste your signature here>") { return LINK_BEGIN + "\n" + message + "\n" + LINK_END + "\nSignature: " + signature + "\n"; }
export function parseLinkText(text: string): { message?: string; signature?: string; fields?: Record<string, string>; error?: string } {
  const t = String(text || "").replace(/\r\n?/g, "\n");
  const a = t.indexOf(LINK_BEGIN), b = t.indexOf(LINK_END);
  if (a < 0 || b < 0 || b < a) return { error: "No TRUST PASSPORT LINK block found in the published file." };
  const message = t.slice(a + LINK_BEGIN.length, b).split("\n").map((l) => l.replace(/\s+$/, "")).filter((l, i, arr) => !(l === "" && (i === 0 || i === arr.length - 1))).join("\n").trim();
  const sm = t.slice(b).match(/Signature:\s*(0x[0-9a-fA-F]{130,4000})/);
  if (!sm) return { error: "No Signature: 0x... line after the block." };
  const fields: Record<string, string> = {};
  for (const l of message.split("\n")) { const i = l.indexOf(": "); if (i > 0) fields[l.slice(0, i)] = l.slice(i + 2).trim(); }
  return { message, signature: sm[1], fields };
}
// Checks the signed fields against the passport agent and the GitHub owner of the evidence URL. Signature is checked by the caller.
export function checkLinkFields(f: Record<string, string>, o: { chain: number; id: string; githubOwner: string }): { ok: boolean; error?: string; wallet?: string; github?: string; showUsername?: boolean } {
  if (f["Agent"] !== "ERC-8004 #" + o.id) return { ok: false, error: "The message is for a different agent (" + (f["Agent"] || "missing") + ")." };
  if ((f["Registry"] || "").toLowerCase() !== ("eip155:" + o.chain + ":" + REGISTRY).toLowerCase()) return { ok: false, error: "The message names a different registry or chain." };
  const gh = f["GitHub account"] || "";
  if (!validGithubUser(gh) || gh.toLowerCase() !== o.githubOwner.toLowerCase()) return { ok: false, error: "The GitHub account in the message (" + (gh || "missing") + ") is not the account that published the file (" + o.githubOwner + ")." };
  const w = (f["Signer wallet"] || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(w)) return { ok: false, error: "Signer wallet is missing or invalid." };
  return { ok: true, wallet: w, github: gh, showUsername: (f["Show GitHub username on passport"] || "no").toLowerCase() === "yes" };
}
// Accepted evidence locations. Returns the owner (authoritative) and how to fetch it.
export function parseGithubEvidence(u: string, testLocal = false): { kind?: "gist" | "file"; owner?: string; gistId?: string; raw?: string; canonical?: string; error?: string } {
  let x: URL; try { x = new URL(String(u || "").trim()); } catch { return { error: "Not a valid URL." }; }
  const p = x.pathname.split("/").filter(Boolean);
  if (testLocal && x.protocol === "http:" && x.hostname === "127.0.0.1" && p[0] === "gh" && p.length >= 3 && validGithubUser(p[1])) return { kind: "file", owner: p[1], raw: x.toString(), canonical: x.toString() };
  if (x.protocol !== "https:") return { error: "Use an https GitHub URL." };
  const h = x.hostname.toLowerCase();
  if (h === "gist.github.com" && p.length >= 2 && validGithubUser(p[0]) && /^[0-9a-f]{20,40}$/i.test(p[1])) return { kind: "gist", gistId: p[1], owner: p[0], canonical: "https://gist.github.com/" + p[0] + "/" + p[1] };
  if (h === "gist.githubusercontent.com" && p.length >= 2 && validGithubUser(p[0]) && /^[0-9a-f]{20,40}$/i.test(p[1])) return { kind: "gist", gistId: p[1], owner: p[0], canonical: "https://gist.github.com/" + p[0] + "/" + p[1] };
  if (h === "github.com" && p.length >= 5 && p[2] === "blob" && validGithubUser(p[0])) return { kind: "file", owner: p[0], raw: "https://raw.githubusercontent.com/" + [p[0], p[1], ...p.slice(3)].join("/"), canonical: x.origin + x.pathname };
  if (h === "raw.githubusercontent.com" && p.length >= 4 && validGithubUser(p[0])) return { kind: "file", owner: p[0], raw: x.origin + x.pathname, canonical: "https://github.com/" + p[0] + "/" + p[1] + "/blob/" + p.slice(2).join("/") };
  return { error: "Use a public gist (https://gist.github.com/<user>/<id>) or a file in a public repo (https://github.com/<user>/<repo>/blob/<branch>/<file>)." };
}

// ---------- badge: layers as ticks, no score ----------
const TICK: Record<string, [string, string]> = { verified: ["✓", "#2ea44f"], partial: ["◐", "#7cb342"], failed: ["✕", "#e05d44"], not_found: ["–", "#5b6773"], not_applicable: ["–", "#5b6773"] };
export function passportBadgeSvg(layers: { label: string; status: string }[] | null, message?: string): string {
  const e = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
  const label = "trust passport"; const w = (s: string) => Math.round(s.length * 6.6 + 14);
  const lw = w(label);
  const segs = layers ? layers.map((l) => { const [t, c] = TICK[l.status] || TICK.not_found; const text = t + " " + l.label; return { text, c, w: w(text) }; }) : [{ text: (message || "unavailable").slice(0, 30), c: "#8b97a3", w: w((message || "unavailable").slice(0, 30)) }];
  const tw = lw + segs.reduce((s, x) => s + x.w, 0);
  const aria = label + ": " + (layers ? layers.map((l) => l.label + " " + l.status.replace("_", " ")).join(", ") : message || "unavailable");
  let x = lw, rects = "", texts = "";
  for (const s of segs) { rects += '<rect x="' + x + '" width="' + s.w + '" height="20" fill="' + s.c + '"/>'; texts += '<text x="' + (x + s.w / 2) + '" y="14">' + e(s.text) + "</text>"; x += s.w; }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + tw + '" height="20" role="img" aria-label="' + e(aria) + '"><title>' + e(aria) + "</title>" +
    '<clipPath id="r"><rect width="' + tw + '" height="20" rx="3" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="' + lw + '" height="20" fill="#1b2430"/>' + rects + "</g>" +
    '<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="' + lw / 2 + '" y="14">' + label + "</text>" + texts + "</g></svg>";
}
