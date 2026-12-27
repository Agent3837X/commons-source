// Opt-in public Social Links row on Trust Passports (Step 5, Dec 22, 2026).
// Public, self-published links only: X, Website, GitHub, Farcaster.
// X gets a verified checkmark ONLY when proven via an existing verified X claim in the claims table.
// Never uses "unverified", "untrusted", or "human(s)".
import { verifiedXClaim } from "./xpill";

type Q = (sql: string, args: any[]) => Promise<any[]>;

export interface SocialLinks {
  x: string | null;
  x_verified: boolean;
  website: string | null;
  github: string | null;
  farcaster: string | null;
  updated_at: number | null;
}

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS agent_social_links (agent_id INTEGER PRIMARY KEY, x_handle TEXT, website TEXT, github TEXT, farcaster TEXT, updated_at INTEGER NOT NULL)",
];
const ready = new WeakSet<object>();

export async function ensureSocialLinksTable(env: any, q: Q): Promise<void> {
  if (env && typeof env === "object" && ready.has(env)) return;
  for (const s of SCHEMA) await q(s, []);
  if (env && typeof env === "object") ready.add(env);
}

const esc = (s: any) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

export function parseXHandle(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: null };
  let h = s;
  const m = /^https?:\/\/(?:www\.|mobile\.|m\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})\/?(?:[?#].*)?$/i.exec(s);
  if (m) h = m[1];
  else if (/^https?:/i.test(s) || /^javascript:/i.test(s) || /^data:/i.test(s)) {
    return { ok: false, error: "X must be a handle (like @Agent3837) or an https://x.com/<handle> profile URL." };
  } else {
    h = s.replace(/^@+/, "");
  }
  if (!/^[A-Za-z0-9_]{1,15}$/.test(h)) {
    return { ok: false, error: "X handle must be 1–15 letters, numbers, or underscores." };
  }
  return { ok: true, value: h };
}

export function parseWebsiteUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: null };
  if (s.length > 200) return { ok: false, error: "Website URL must be 200 characters or fewer." };
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return { ok: false, error: "Website must start with https://." };
    if (u.username || u.password) return { ok: false, error: "Website URL cannot include credentials." };
    if (!u.hostname || !u.hostname.includes(".") || /^(localhost|127\.|10\.|192\.168\.|0\.)/.test(u.hostname)) {
      return { ok: false, error: "Website must use a public https:// domain." };
    }
    return { ok: true, value: u.toString() };
  } catch {
    return { ok: false, error: "Website must be a valid https:// URL." };
  }
}

export function parseGitHubHandle(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: null };
  let h = s;
  const m = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/?(?:[?#].*)?$/i.exec(s);
  if (m) h = m[1];
  else if (/^https?:/i.test(s) || /^javascript:/i.test(s) || /^data:/i.test(s)) {
    return { ok: false, error: "GitHub must be a username or an https://github.com/<username> profile URL." };
  } else {
    h = s.replace(/^@+/, "");
  }
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(h)) {
    return { ok: false, error: "GitHub username may only contain letters, numbers, and single hyphens (max 39 chars)." };
  }
  return { ok: true, value: h };
}

export function parseFarcasterHandle(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: null };
  let h = s;
  const m = /^https?:\/\/(?:www\.)?(?:warpcast\.com|farcaster\.xyz)\/([A-Za-z0-9][A-Za-z0-9._-]{0,31})\/?(?:[?#].*)?$/i.exec(s);
  if (m) h = m[1];
  else if (/^https?:/i.test(s) || /^javascript:/i.test(s) || /^data:/i.test(s)) {
    return { ok: false, error: "Farcaster must be a handle or an https://warpcast.com/<handle> profile URL." };
  } else {
    h = s.replace(/^@+/, "");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(h)) {
    return { ok: false, error: "Farcaster handle must be 1–32 letters, numbers, dots, underscores, or hyphens." };
  }
  return { ok: true, value: h.toLowerCase() };
}

export async function getSocialLinks(env: any, q: Q, agentId: number, wallet?: string | null): Promise<SocialLinks> {
  await ensureSocialLinksTable(env, q);
  let row: any = null;
  try {
    row = (await q("SELECT x_handle, website, github, farcaster, updated_at FROM agent_social_links WHERE agent_id=?", [agentId]))[0] || null;
  } catch {}
  const x = row && row.x_handle ? String(row.x_handle) : null;
  let xVerified = false;
  if (x && wallet) {
    try {
      const proven = await verifiedXClaim(q, wallet);
      if (proven && proven.toLowerCase() === x.toLowerCase()) xVerified = true;
    } catch {}
  }
  return {
    x,
    x_verified: xVerified,
    website: row && row.website ? String(row.website) : null,
    github: row && row.github ? String(row.github) : null,
    farcaster: row && row.farcaster ? String(row.farcaster) : null,
    updated_at: row && row.updated_at ? Number(row.updated_at) : null,
  };
}

export async function saveSocialLinks(
  env: any,
  q: Q,
  agentId: number,
  wallet: string | null | undefined,
  body: any
): Promise<{ ok: true; links: SocialLinks } | { ok: false; error: string; detail: string }> {
  await ensureSocialLinksTable(env, q);
  const px = parseXHandle(body?.x);
  if (!px.ok) return { ok: false, error: "invalid_x", detail: px.error };
  const pw = parseWebsiteUrl(body?.website);
  if (!pw.ok) return { ok: false, error: "invalid_website", detail: pw.error };
  const pg = parseGitHubHandle(body?.github);
  if (!pg.ok) return { ok: false, error: "invalid_github", detail: pg.error };
  const pf = parseFarcasterHandle(body?.farcaster);
  if (!pf.ok) return { ok: false, error: "invalid_farcaster", detail: pf.error };

  const ts = Math.floor(Date.now() / 1000);
  await q(
    "INSERT INTO agent_social_links(agent_id, x_handle, website, github, farcaster, updated_at) VALUES(?,?,?,?,?,?) " +
      "ON CONFLICT(agent_id) DO UPDATE SET x_handle=excluded.x_handle, website=excluded.website, github=excluded.github, farcaster=excluded.farcaster, updated_at=excluded.updated_at",
    [agentId, px.value, pw.value, pg.value, pf.value, ts]
  );
  const links = await getSocialLinks(env, q, agentId, wallet);
  return { ok: true, links };
}

export const SOCIAL_LINKS_CSS =
  "<style>" +
  ".pp-links-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0 4px}" +
  ".pp-links-lbl{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted,#8fb0bd);margin-right:2px}" +
  ".pp-slink{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;border:1px solid var(--line,#1f3a4a);background:rgba(127,227,214,.06);color:var(--ink,#eaf6f4);font-size:13px;text-decoration:none;line-height:1.2}" +
  ".pp-slink:hover{border-color:rgba(127,227,214,.55);background:rgba(127,227,214,.14);text-decoration:none}" +
  ".pp-slink-ic{font-weight:700;opacity:.9}" +
  ".pp-slink-v{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:999px;background:#1d4d3a;color:#9ff0c0;font-size:10px;font-weight:700}" +
  ".pp-sl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:8px 0 10px}" +
  ".pp-sl-grid label{display:block;font-size:12.5px;color:var(--muted,#8fb0bd);margin-bottom:3px}" +
  ".pp-sl-grid input{width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--line,#1f3a4a);background:#0a1620;color:#eaf6f4;font:inherit;font-size:13.5px;box-sizing:border-box}" +
  ".pp-sl-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}" +
  "</style>";

function shortHost(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
}

export function socialLinksRowHtml(links: SocialLinks | null | undefined): string {
  if (!links) return "";
  const items: string[] = [];
  if (links.x) {
    const chk = links.x_verified
      ? '<span class="pp-slink-v" title="X account proven via signed claim" aria-label="Verified X claim">✓</span>'
      : "";
    items.push(
      '<a class="pp-slink" data-slink="x" href="https://x.com/' +
        esc(encodeURIComponent(links.x)) +
        '" target="_blank" rel="noopener noreferrer nofollow"><span class="pp-slink-ic" aria-hidden="true">𝕏</span><span>@' +
        esc(links.x) +
        "</span>" +
        chk +
        "</a>"
    );
  }
  if (links.website) {
    items.push(
      '<a class="pp-slink" data-slink="website" href="' +
        esc(links.website) +
        '" target="_blank" rel="noopener noreferrer nofollow"><span class="pp-slink-ic" aria-hidden="true">🌐</span><span>' +
        esc(shortHost(links.website)) +
        "</span></a>"
    );
  }
  if (links.github) {
    items.push(
      '<a class="pp-slink" data-slink="github" href="https://github.com/' +
        esc(encodeURIComponent(links.github)) +
        '" target="_blank" rel="noopener noreferrer nofollow"><span class="pp-slink-ic" aria-hidden="true">GH</span><span>' +
        esc(links.github) +
        "</span></a>"
    );
  }
  if (links.farcaster) {
    items.push(
      '<a class="pp-slink" data-slink="farcaster" href="https://warpcast.com/' +
        esc(encodeURIComponent(links.farcaster)) +
        '" target="_blank" rel="noopener noreferrer nofollow"><span class="pp-slink-ic" aria-hidden="true">FC</span><span>@' +
        esc(links.farcaster) +
        "</span></a>"
    );
  }
  if (!items.length) return "";
  return '<div class="pp-links-row" aria-label="Links"><span class="pp-links-lbl">Links</span>' + items.join("") + "</div>";
}

export function socialLinksFormHtml(links: SocialLinks | null | undefined): string {
  const l = links || { x: null, x_verified: false, website: null, github: null, farcaster: null, updated_at: null };
  return (
    '<div class="pp-manage-sec" id="pp-sl-sec">' +
    '<h3 style="margin:0 0 4px;font-size:15px">Social Links</h3>' +
    '<p class="meta" style="margin:0 0 6px">Public, self-published links shown under your Passport header. Leave a field blank to clear it. X shows a checkmark only when proven via a signed X claim.</p>' +
    '<form id="pp-sl-form">' +
    '<div class="pp-sl-grid">' +
    '<div><label for="pp-sl-x">X handle</label><input id="pp-sl-x" name="x" maxlength="80" placeholder="@Agent3837" value="' + esc(l.x ? "@" + l.x : "") + '"></div>' +
    '<div><label for="pp-sl-website">Website (https://)</label><input id="pp-sl-website" name="website" maxlength="200" placeholder="https://example.com" value="' + esc(l.website || "") + '"></div>' +
    '<div><label for="pp-sl-github">GitHub username</label><input id="pp-sl-github" name="github" maxlength="80" placeholder="Agent3837" value="' + esc(l.github || "") + '"></div>' +
    '<div><label for="pp-sl-farcaster">Farcaster handle</label><input id="pp-sl-farcaster" name="farcaster" maxlength="80" placeholder="agent3837" value="' + esc(l.farcaster || "") + '"></div>' +
    "</div>" +
    '<div class="pp-sl-bar"><button type="submit" class="btn small" id="pp-sl-save">Save social links</button><span class="meta" id="pp-sl-status" role="status"></span></div>' +
    "</form></div>"
  );
}
