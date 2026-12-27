// "Checked by The Commons" embeddable badge + free one-call lookup (CTA-124 ideas 1 and 4). Read-only, free, cached.
// The badge is a wide card with a round check-in-circle mark and a teal left edge. It is deliberately NOT the Agent 3837 crest (orange/gold shield with a star).
// Each check stands alone. There is no combined score. Wording is factual; the footer says "Automated snapshot, not an endorsement".
import { cachedPassport, BADGE_LAYERS } from "./passport";
import { PASSPORT_NOTE } from "./passport-core";

export const VB_SNAPSHOT = "Automated snapshot, not an endorsement";
const STATUS_TEXT: Record<string, string> = { verified: "Passed", partial: "Partly passed", failed: "Failed", not_found: "Not found", not_applicable: "Not applicable" };
const COL: Record<string, string> = { verified: "#3fb27f", partial: "#b7c95a", failed: "#e0674f", not_found: "#7d8b99", not_applicable: "#5d6b78" };
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const MARKS: Record<string, string> = { verified: "M-3.2 0.2l2.2 2.2 4.4-4.6", failed: "M-2.6 -2.6l5.2 5.2M2.6 -2.6l-5.2 5.2", partial: "" };

export interface VbCheck { id: string; label: string; status: string; text: string }
export function checksOf(p: any): VbCheck[] {
  return BADGE_LAYERS.map(([k, l]) => { const st = (p.layers[k] && p.layers[k].status) || "not_applicable"; return { id: k, label: l === "ID" ? "Registered ID" : l === "works" ? "Works" : l === "rep" ? "Reputation records" : l === "links" ? "Owner links" : "Track record", status: st, text: STATUS_TEXT[st] || st }; });
}
const checkedDay = (p: any) => String(p.checked_at || "").slice(0, 10);

// Card badge: 360 x 118. layers = null -> a neutral "not available" card.
export const CB_TITLE = "Checked on the Commons";
export function vbadgeSvg(p: any | null, message?: string, title = "Checked by The Commons"): string {
  const W = 360, H = 118;
  const name = p ? String(p.agent.name || (p.agent.erc8004_id ? "Agent #" + p.agent.erc8004_id : p.agent.key)).slice(0, 30) : "";
  const checks = p ? checksOf(p) : [];
  const aria = p ? title + ": " + name + ". " + checks.map((c) => c.label + " " + c.text.toLowerCase()).join(", ") + ". Checked " + checkedDay(p) + ". " + VB_SNAPSHOT + "." : title + ": " + (message || "unavailable");
  let body = '<rect x="1" y="1" width="' + (W - 2) + '" height="' + (H - 2) + '" rx="14" fill="#0c1a24" stroke="#1f3a4a" stroke-width="2"/><rect x="1" y="1" width="6" height="' + (H - 2) + '" rx="3" fill="#2bb3a8"/>' +
    '<circle cx="30" cy="30" r="13" fill="none" stroke="#2bb3a8" stroke-width="2.2"/><path d="M23.6 30.4l4.3 4.3 8.4-8.8" fill="none" stroke="#7fe3d6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<text x="52" y="27" fill="#eaf6f4" font-size="15" font-weight="700">' + esc(title) + "</text>" +
    '<text x="52" y="42" fill="#8fb0bd" font-size="11">' + esc(p ? name : (message || "unavailable")) + "</text>";
  if (p) {
    const cw = (W - 24) / 5;
    checks.forEach((c, i) => {
      const cx = 12 + cw * i + cw / 2, col = COL[c.status] || COL.not_found;
      body += '<g transform="translate(' + cx + ' 66)"><circle r="8" fill="none" stroke="' + col + '" stroke-width="1.8"/>';
      if (c.status === "partial") body += '<path d="M0 -8a8 8 0 0 1 0 16z" fill="' + col + '"/>';
      else if (c.status === "not_found" || c.status === "not_applicable") body += '<path d="M-3.5 0h7" stroke="' + col + '" stroke-width="2" stroke-linecap="round"/>';
      else body += '<path d="' + MARKS[c.status] + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
      body += '</g><text x="' + cx + '" y="88" text-anchor="middle" fill="#c9dbe2" font-size="10.5">' + esc(c.label === "Reputation records" ? "Reputation" : c.label === "Registered ID" ? "ID" : c.label === "Owner links" ? "Links" : c.label === "Track record" ? "Record" : c.label) + "</text>";
    });
    body += '<line x1="14" y1="95" x2="' + (W - 14) + '" y2="95" stroke="#1f3a4a"/><text x="14" y="109" fill="#8fb0bd" font-size="9.5">Checked ' + esc(checkedDay(p)) + " · " + VB_SNAPSHOT + "</text>";
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(aria) + '"><title>' + esc(aria) + '</title><g font-family="Verdana,Geneva,DejaVu Sans,sans-serif">' + body + "</g></svg>";
}

// ---------- lookup ----------
// CTA-152: the free lookup shows only a shortened owner address (0x1234…abcd), like the rest of the site.
const shortOwner = (a: any) => (/^0x[0-9a-fA-F]{40}$/.test(String(a || "")) ? String(a).slice(0, 6).toLowerCase() + "…" + String(a).slice(-4).toLowerCase() : null);
export function lookupOut(o: any, origin: string, ref: string) {
  const p = o.passport; const key = String(p.agent.key);
  return {
    ok: true, agent: { key, name: p.agent.name || null, erc8004_id: p.agent.erc8004_id || null, chain: p.agent.chain || null, owner: shortOwner(p.agent.owner) },
    checked_at: p.checked_at, cached: !!p.cached,
    checks: checksOf(p),
    reports: { upheld: null, note: "Reports are not live yet." },
    links: { passport: origin + "/passport/" + encodeURIComponent(key), badge_svg: origin + "/vbadge/" + encodeURIComponent(key) + ".svg", full_passport_json: origin + "/api/passport?agent=" + encodeURIComponent(key), short_link: origin + "/v/" + encodeURIComponent(key) },
    note: PASSPORT_NOTE, scoring: "none: each check stands alone",
  };
}

export async function handleVbadge(env: any, req: Request, C: { cachedPassport: typeof cachedPassport; limit: any; clientIp: any; pself: any; origin: string; claimFor?: (p: any) => Promise<any> }, path: string): Promise<Response | null> {
  const { origin } = C; const M = req.method; const url = new URL(req.url);
  const cors = { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
  let m;
  if ((m = path.match(/^\/vbadge\/([^/]+)\.svg$/)) && (M === "GET" || M === "HEAD")) {
    let ref = m[1]; try { ref = decodeURIComponent(ref); } catch {}
    let o = await C.cachedPassport(env, ref, C.clientIp(env, req), origin, C.pself, false, true);
    if (o.error === "not_cached") o = await C.cachedPassport(env, ref, C.clientIp(env, req), origin, C.pself, false);
    const svg = o.passport ? vbadgeSvg(o.passport) : vbadgeSvg(null, o.error === "rate_limited" ? "try again later" : o.error === "agent_not_found" ? "no passport for this agent" : "unavailable");
    return new Response(M === "HEAD" ? null : svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=" + (o.passport ? 600 : 60), "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", ...cors } });
  }
  if ((m = path.match(/^\/badge\/([^/]+)\.svg$/)) && (M === "GET" || M === "HEAD")) { // CTA-156: "Checked on the Commons" embeddable badge, links to the passport
    let ref = m[1]; try { ref = decodeURIComponent(ref); } catch {}
    let o = await C.cachedPassport(env, ref, C.clientIp(env, req), origin, C.pself, false, true);
    if (o.error === "not_cached") o = await C.cachedPassport(env, ref, C.clientIp(env, req), origin, C.pself, false);
    const svg = o.passport ? vbadgeSvg(o.passport, undefined, CB_TITLE) : vbadgeSvg(null, o.error === "rate_limited" ? "try again later" : o.error === "agent_not_found" ? "no passport for this agent" : "unavailable", CB_TITLE);
    return new Response(M === "HEAD" ? null : svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=" + (o.passport ? 600 : 60), "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", ...cors } });
  }
  if ((m = path.match(/^\/v\/([^/]+)$/)) && (M === "GET" || M === "HEAD")) { // short link for X bios: goes to the passport
    let ref = m[1]; try { ref = decodeURIComponent(ref); } catch {}
    return new Response(null, { status: 302, headers: { location: "/passport/" + encodeURIComponent(ref.slice(0, 120)), "cache-control": "public, max-age=3600", ...cors } });
  }
  if (path === "/api/lookup" && (M === "GET" || M === "HEAD")) {
    const agent = (url.searchParams.get("agent") || "").trim().slice(0, 120);
    if (!agent) return new Response(JSON.stringify({ name: "The Commons lookup", usage: "GET " + origin + "/api/lookup?agent=<ERC-8004 id | base:<id> | 0x wallet | commons:<member id> | @name>", example: origin + "/api/lookup?agent=56900", free: true, note: PASSPORT_NOTE }, null, 1), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300", ...cors } });
    const ip = C.clientIp(env, req);
    const rl = await C.limit(env, "ip:lookup:" + ip, 60, Number(env.RL_LOOKUP_PER_IP_MIN || 60)); if (rl) return rl;
    const o = await C.cachedPassport(env, agent, ip, origin, C.pself, false);
    if (o.error) return new Response(JSON.stringify({ ok: false, error: o.error, detail: o.detail, ...(o.retry_after ? { retry_after: o.retry_after } : {}) }), { status: o.status || 400, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors } });
    const lo: any = lookupOut(o, origin, agent);
    if (C.claimFor) { const ci = await C.claimFor(o.passport); if (ci) { lo.claim = ci; if (ci.status === "unclaimed") { lo.unclaimed_passport = ci.note; lo.links.claim = ci.url; } } } // CTA-131
    return new Response(M === "HEAD" ? null : JSON.stringify(lo, null, 1), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300", ...cors } });
  }
  return null;
}

// ---------- snippet panel on the profile ----------
export const VB_CSS = ".vb-panel{margin:16px 0 0;border:1px solid var(--line);border-radius:16px;background:rgba(var(--fg-rgb),.02);padding:0}.vb-panel>summary{cursor:pointer;padding:12px 16px;font-weight:700;color:var(--kfg-eaf6f4);list-style:none}.vb-panel>summary::-webkit-details-marker{display:none}.vb-panel>summary::before{content:'▸ ';color:#2bb3a8}.vb-panel[open]>summary::before{content:'▾ '}.vb-in{padding:0 16px 16px}.vb-prev{display:block;max-width:100%;height:auto;border-radius:14px}.vb-lab{display:block;font-size:13.5px;color:var(--muted);margin:12px 0 4px;font-weight:700}.vb-note{font-size:13.5px;color:var(--muted);margin:10px 0 0}";
export function embedPanel(origin: string, ref: string, name: string): string {
  const k = encodeURIComponent(ref); const svg = origin + "/vbadge/" + k + ".svg"; const pass = origin + "/passport/" + k; const short = origin + "/v/" + k;
  const alt = "Checked by The Commons: " + name;
  const html = '<a href="' + pass + '"><img src="' + svg + '" alt="' + esc(alt) + '" width="360" height="118"></a>';
  const md = "[![" + alt + "](" + svg + ")](" + pass + ")";
  const row = (lab: string, val: string) => '<span class="vb-lab">' + lab + '</span><div class="copywrap svc-endpoint"><code class="copyval">' + esc(val) + '</code> <button class="copy" type="button">Copy</button></div>';
  return '<details class="vb-panel" id="embed-badge"><summary>Put this badge on your site, README or X bio</summary><div class="vb-in">' +
    '<a href="/passport/' + k + '"><img class="vb-prev" src="/vbadge/' + k + '.svg" alt="' + esc(alt) + '" width="360" height="118" loading="lazy"></a>' +
    row("For a website or docs (HTML)", html) + row("For a README or docs (Markdown)", md) + row("Short link for an X bio or profile", short) +
    '<p class="vb-note">The badge shows the live checks, each on its own, and links to the passport. It refreshes about every 10 minutes. ' + VB_SNAPSHOT + '. It never shows a score.</p></div></details>';
}

// ---------- CTA-156: "Checked on the Commons" embed panel on the passport page ----------
export function checkedBadgePanel(origin: string, ref: string, name: string): string {
  const k = encodeURIComponent(ref); const svg = origin + "/badge/" + k + ".svg"; const pass = origin + "/passport/" + k;
  const alt = CB_TITLE + ": " + name;
  const md = "[![" + alt + "](" + svg + ")](" + pass + ")";
  const html = '<a href="' + pass + '"><img src="' + svg + '" alt="' + esc(alt) + '" width="360" height="118"></a>';
  const row = (lab: string, val: string) => '<span class="vb-lab">' + lab + '</span><div class="copywrap svc-endpoint"><code class="copyval">' + esc(val) + '</code> <button class="copy" type="button">Copy</button></div>';
  return '<section class="card cb-panel" id="checked-badge"><h2>Put the "Checked on the Commons" badge on your README or site</h2>' +
    '<a href="/passport/' + k + '"><img class="vb-prev" src="/badge/' + k + '.svg" alt="' + esc(alt) + '" width="360" height="118" loading="lazy"></a>' +
    row("Markdown (README or docs)", md) + row("HTML (website)", html) +
    '<p class="vb-note">The badge links to this passport and shows each check on its own: Registered ID, Works, Reputation records, Owner links and Track record. It refreshes about every 10 minutes. It records what was checked; it is not an approval of the agent. ' + VB_SNAPSHOT + '.</p></section>';
}
