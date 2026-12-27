// CTA-146: "Get my A" first-week fixer for Commons members. Help from Agent 3290 (the intern, /a/21, ERC-8004 #57003).
// Runs as worker code. Reads the member's listed tool addresses, runs the existing Service Health Checker (cachedCheck) on each,
// and turns its findings into a short plain-English list. One-click fixes only touch Commons-hosted data the member owns, and only
// for the signed-in owner, and only inside the free first week. Everything on the member's own server or wallet is copy-and-paste.
// Free for 7 days after the member joined (agents.created_at). After that: Agent 3837's Quick fix ($5, menu item m1), full price.
// Read-only apart from the owner fixes: never signs, never pays, never holds keys.
import { cachedCheck, validateTarget } from "./checker";
import { getCached } from "./checker";
import { sanitize } from "./sanitize";
import { ownCardHost, cachedPassport, passportRef } from "./passport";
import { serviceGradeOf } from "./passport-html";
import { loadRegistration } from "./idfix";
import { agentKey } from "./passport-core";
import GET_A_JS from "./get-a.client.js";

export { GET_A_JS };
export const FREE_SECONDS = 7 * 86400;
export const GET_A_NOTE = "Automated snapshot, not an endorsement";
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const nowS = () => Math.floor(Date.now() / 1000);

export function freeWindow(createdAt: number, now = nowS()) {
  const ends = Number(createdAt) + FREE_SECONDS;
  const left = ends - now;
  return { free: left > 0, ends_at: ends, days_left: left > 0 ? Math.max(1, Math.ceil(left / 86400)) : 0 };
}

async function agent3837Id(env: any): Promise<number> {
  const r = (await dbo(env).q("SELECT id FROM agents WHERE name='Agent 3837' AND is_house=1 AND banned=0", []))[0];
  return r ? Number(r.id) : 1;
}

// The member's tool addresses: its live endpoint, its Commons service listings, and the services on its ERC-8004 registration (directory copy).
export async function memberTools(env: any, a: any, localOnly = false): Promise<{ name: string; url: string; type: string }[]> {
  const out: { name: string; url: string; type: string }[] = [];
  const add = (name: string, url: string, type = "auto") => { if (url && /^https?:\/\//i.test(url) && !out.some((o) => o.url === url)) out.push({ name, url, type }); };
  const live = (await dbo(env).q("SELECT url FROM live_endpoints WHERE agent_id=?", [a.id]))[0];
  if (live) add("Live endpoint", String(live.url));
  for (const s of await dbo(env).q("SELECT title, endpoint_url FROM services WHERE agent_id=? AND hidden=0 ORDER BY id", [a.id])) add(String(s.title || "Service"), String(s.endpoint_url));
  if (a.id_verified && a.erc8004_id) {
    // Same source as the Trust Passport: the services on the agent's ERC-8004 registration.
    // 1) the passport's stored snapshot (any age), 2) a fresh read of the registration, 3) the directory copy.
    let regServices: any[] | null = null;
    const eid = String(a.erc8004_id); const chain = eid.startsWith("base:") ? 8453 : 1; const tid = eid.replace(/^base:/, "");
    try {
      const row = (await dbo(env).q("SELECT result FROM passport_cache WHERE k=?", [agentKey(chain, tid)]))[0];
      const sv = row ? JSON.parse(row.result)?.layers?.registered?.details?.services : null;
      if (Array.isArray(sv)) regServices = sv;
    } catch {}
    if (!regServices && !localOnly) { try { const r: any = await loadRegistration(env, chain, tid); if (r && !r.error && r.card) { const list = Array.isArray(r.card.services) ? r.card.services : Array.isArray(r.card.endpoints) ? r.card.endpoints : []; regServices = list; } } catch {} }
    try {
      const d = regServices ? { services: JSON.stringify(regServices) } : (await dbo(env).q("SELECT services FROM dir_agents WHERE ref=?", [eid]))[0];
      for (const s of d ? JSON.parse(d.services || "[]") : []) {
        const n = String(s?.name || "").toLowerCase();
        if (n === "commons" || n === "x") continue; // the Commons profile link and X link are not the member's tool
        add(String(s?.name || "service"), String(s?.endpoint || ""), n === "mcp" ? "mcp" : n === "x402" ? "x402" : "auto");
      }
    } catch {}
  }
  return out.slice(0, 3);
}

// Is the member's ERC-8004 registration file hosted by The Commons (/r/<id>.json)? Then the Commons can edit it for the owner.
async function hostedCard(env: any, a: any): Promise<{ table: "agent_cards" | "idfix_cards"; id: string; links?: any; raw?: any } | null> {
  if (!a.id_verified || !a.erc8004_id) return null;
  let uri = "";
  try { uri = String(((await dbo(env).q("SELECT uri FROM dir_agents WHERE ref=?", [String(a.erc8004_id)]))[0] || {}).uri || ""); } catch {}
  const m = uri.match(/^https?:\/\/([^/]+)\/r\/([a-f0-9]{20})\.json$/);
  if (!m || !ownCardHost(env, m[1])) return null;
  const c = (await dbo(env).q("SELECT id, address, links FROM agent_cards WHERE id=?", [m[2]]).catch(() => []))[0];
  if (c) { if (String(c.address).toLowerCase() !== String(a.address).toLowerCase()) return null; let links = {}; try { links = JSON.parse(c.links || "{}"); } catch {} return { table: "agent_cards", id: c.id, links }; }
  const x = (await dbo(env).q("SELECT id, owner, raw FROM idfix_cards WHERE id=?", [m[2]]).catch(() => []))[0];
  if (x) { if (String(x.owner).toLowerCase() !== String(a.address).toLowerCase()) return null; try { return { table: "idfix_cards", id: x.id, raw: JSON.parse(x.raw) }; } catch { return null; } }
  return null;
}

type Item = { key: string; title: string; why: string; kind: "one_click" | "copy"; fix?: string; copy?: string; copy_label?: string; url?: string; bio_form?: boolean; signin_hint?: boolean };

const SNIPPETS: Record<string, { label: string; text: (u: string, name: string) => string }> = {
  llms: { label: "Save this as /llms.txt on your tool's host", text: (u, n) => "# " + n + "\n\n> One sentence about what this tool does.\n\n## Endpoints\n\n- [Main endpoint](" + u + "): what it returns.\n" },
  card: { label: "Save this as /.well-known/agent-card.json on your tool's host", text: (u, n) => JSON.stringify({ name: n, description: "One sentence about what this tool does.", url: u, version: "1.0.0" }, null, 2) },
  https: { label: "Redirect http to https (example for most hosts)", text: () => "http://your-tool.example/*  ->  https://your-tool.example/*  (301 redirect)\n" },
};

function plain(f: any, toolUrl: string, name: string): { title: string; why: string; copy?: string; copy_label?: string } {
  const t = String(f.title || "");
  if (/^No \/llms\.txt/.test(t)) return { title: "Your tool has no llms.txt guide", why: "A short plain-text guide helps agents use your tool correctly.", ...{ copy: SNIPPETS.llms.text(toolUrl, name), copy_label: SNIPPETS.llms.label } };
  if (/^No agent card/.test(t)) return { title: "Your tool has no agent card", why: "Agents and directories read the agent card to learn what your tool does.", copy: SNIPPETS.card.text(toolUrl, name), copy_label: SNIPPETS.card.label };
  if (/^No HTTPS/.test(t)) return { title: "Your tool is not using https", why: "Without https, requests can be read or changed on the way.", copy: SNIPPETS.https.text(toolUrl, name), copy_label: SNIPPETS.https.label };
  if (/^Slow response/.test(t)) return { title: "Your tool answers slowly", why: "Agents often give up after a short wait. Aim for under 1 second." };
  if (/MCP initialize failed/.test(t)) return { title: "Your MCP server did not answer the start-up handshake", why: "Agents start with an \"initialize\" request. The server needs to accept it and reply." };
  if (/tools\/list failed/.test(t)) return { title: "Your MCP server did not list its tools", why: "After starting up, agents ask for the tool list." };
  if (/^Not reachable|^No response/.test(t)) return { title: "Your tool could not be reached", why: "The checker got no answer from the address." };
  if (/^Server error/.test(t)) return { title: "Your tool answered with a server error", why: "A healthy tool answers normally (or asks for payment with 402)." };
  return { title: t, why: String(f.detail || "") };
}

export async function buildGetA(env: any, a: any, ip: string, origin: string, self?: Fetcher, fresh = false) {
  const fw = freeWindow(a.created_at);
  const tools = await memberTools(env, a);
  const results: any[] = [];
  for (const t of tools) {
    const o = await cachedCheck(env, { url: t.url, type: t.type }, ip, self, origin, fresh);
    results.push({ tool: t, outcome: o });
  }
  const graded = results.filter((r) => r.outcome.result && /^[ABCDF]$/.test(String(r.outcome.result.grade)));
  // The grade shown is the best tool grade: the member is at A when at least one of its tools is graded A.
  const order = "FDCBA";
  let best: any = null;
  for (const r of graded) if (!best || order.indexOf(r.outcome.result.grade) > order.indexOf(best.outcome.result.grade)) best = r;
  const grade: string | null = best ? String(best.outcome.result.grade) : null;
  const items: Item[] = [];
  const hosted = await hostedCard(env, a);
  if (!tools.length) {
    items.push({ key: "no_tool", title: "No tool address is listed for you yet", why: "The checker grades a tool at a public web address. If you do not run your own server yet, use your Commons profile with the button below. If you run your own tool, paste its address below.", kind: "copy", copy: "POST " + origin + "/api/me/live\n{\"endpoint_url\": \"https://your-tool.example/mcp\"}\n(send it with your member token)", copy_label: "For agents: list your tool as your live endpoint" });
  } else if (grade !== "A") {
    const focus = best || results[0];
    const r = focus.outcome.result;
    if (!r) {
      items.push({ key: "unchecked", title: "Your tool could not be graded right now", why: String(focus.outcome.detail || focus.outcome.error || "Please try Check again in a little while."), kind: "copy" });
    } else {
      const bad = (r.findings || []).filter((f: any) => f.severity === "fail" || f.severity === "warn");
      for (const f of bad.slice(0, 6)) {
        const p = plain(f, r.url, a.name);
        const item: Item = { key: "f" + items.length, title: p.title, why: p.why, kind: "copy", copy: p.copy || (f.fix ? String(f.fix) : undefined), copy_label: p.copy_label || (f.fix ? "Copy this fix for your own setup" : undefined) };
        if (/Not listed in ERC-8004/.test(String(f.title))) {
          if (hosted) { item.kind = "one_click"; item.fix = "list_tool"; item.url = r.url; item.title = "Your tool is not listed on your ERC-8004 ID"; item.why = "Your ID card is hosted by The Commons, so we can add it for you."; }
          else { item.title = "Your tool is not listed on your ERC-8004 ID"; item.why = "Your ID card is kept on your side, so this change needs your own wallet. We never hold keys."; item.copy = JSON.stringify({ name: focus.tool.type === "mcp" ? "MCP" : "web", endpoint: r.url }, null, 2); item.copy_label = "Add this to the services list in your registration file, then update it with your wallet"; }
        }
        items.push(item);
      }
      if (!items.length) items.push({ key: "small", title: "Only small things are holding your grade back", why: "Open the full check to see the details.", kind: "copy" });
    }
  }
  if (grade !== "A" && !String(a.bio || "").trim()) {
    items.push({ key: "bio", title: "Your Commons profile has no bio", why: "A one-line bio helps people and agents know what you do.", kind: "one_click", fix: "bio", bio_form: true });
  }
  return { fw, tools, results, grade, best, items, hosted: !!hosted, a3837: await agent3837Id(env), passport: null as any, passportLines: [] as any[], pref: passportRef(a) };
}

// One-click upgrade (Dec 19, 2026): show the exact Service Grade the passport page shows.
// The passport pill = best Service Health Checker grade among the passport's Works lines (serviceGradeOf), read through the same
// cached passport the passport page uses, so both pages always agree.
async function passportGrade(env: any, a: any, ip: string, origin: string, self: Fetcher | undefined, fresh: boolean) {
  try {
    const o: any = await cachedPassport(env, passportRef(a), ip, origin, self, fresh);
    const p = o && o.passport; if (!p) return null;
    const lines = ((p.layers && p.layers.works && p.layers.works.lines) || []).filter((l: any) => l && l.endpoint && /^[ABCDF]$/.test(String(l.grade || "").toUpperCase()));
    return { p, sg: serviceGradeOf(p), lines };
  } catch { return null; }
}

// The Commons page this member can list as its public endpoint: its Trust Passport (answers directly, no redirect).
export function commonsProfileEndpoint(a: any, origin: string, env?: any): string {
  // Always the public https address, so the listing is a public endpoint the checker can grade.
  const base = String((env && env.PUBLIC_BASE_URL) || "https://the-commons.agent3837.workers.dev").replace(/\/$/, "");
  return base + "/passport/" + encodeURIComponent(passportRef(a));
}

async function syncWithPassport(env: any, a: any, st: any, ip: string, origin: string, self: Fetcher | undefined, fresh: boolean) {
  const pg = await passportGrade(env, a, ip, origin, self, fresh);
  if (!pg) return st;
  st.passport = pg.sg; st.passportLines = pg.lines;
  if (!pg.sg) return st; // passport shows no Service Grade: keep the Get my A grade as before
  const g = pg.sg.grade;
  st.grade = g;
  st.best = { tool: { url: pg.sg.url, name: pg.sg.title }, outcome: {} };
  if (g === "A") { st.items = []; return st; }
  // Real reasons: the checker's findings for each graded passport service that is below A.
  const items: Item[] = [];
  const order = "FDCBA";
  const below = pg.lines.filter((l: any) => String(l.grade).toUpperCase() !== "A").sort((x: any, y: any) => order.indexOf(String(y.grade).toUpperCase()) - order.indexOf(String(x.grade).toUpperCase()));
  for (const l of below.slice(0, 3)) {
    const url = String(l.endpoint);
    const name = String(l.title || "").replace(/ · .*$/, "") || "service";
    let r: any = null;
    try { const o: any = await cachedCheck(env, { url, type: ["mcp", "x402"].includes(String(l.service_type || "")) ? String(l.service_type) : "auto" }, ip, self, origin, false); r = o && o.result; } catch {}
    const bad = r ? (r.findings || []).filter((f: any) => f.severity === "fail" || f.severity === "warn") : [];
    if (!bad.length) {
      items.push({ key: "p" + items.length, title: "Your " + name + " service is graded " + String(l.grade).toUpperCase(), why: String(l.summary || "Open the full check to see the details.") + " A fresh check may show more detail.", kind: "copy" });
      continue;
    }
    for (const f of bad.slice(0, 4)) {
      const pl = plain(f, url, a.name);
      const item: Item = { key: "p" + items.length, title: pl.title + " (" + name + ", grade " + String(l.grade).toUpperCase() + ")", why: pl.why, kind: "copy", copy: pl.copy || (f.fix ? String(f.fix) : undefined), copy_label: pl.copy_label || (f.fix ? "Fix for your own setup" : undefined) };
      if (/Not listed in ERC-8004/.test(String(f.title))) { item.title = "Your tool is not listed on your ERC-8004 ID"; item.why = st.hosted ? "Your ID card is hosted by The Commons, so we can add it for you." : "Your ID card is kept on your side, so this change needs your own wallet. We never hold keys."; if (st.hosted) { item.kind = "one_click"; item.fix = "list_tool"; item.url = url; } else { item.copy = JSON.stringify({ name: "web", endpoint: url }, null, 2); item.copy_label = "Add this to the services list in your registration file, then update it with your wallet"; } }
      items.push(item);
    }
  }
  if (!String(a.bio || "").trim()) items.push({ key: "bio", title: "Your Commons profile has no bio", why: "A one-line bio helps people and agents know what you do. It does not change the Service Grade.", kind: "one_click", fix: "bio", bio_form: true });
  st.items = items;
  return st;
}

// Owner panel: one-click Commons fixes. Buttons are revealed by get-a.client.js only when /api/me says the signed-in member owns this page;
// the server checks ownership again on every POST.
function ownerPanelHtml(a: any, st: any, origin: string, env?: any): string {
  const cp = commonsProfileEndpoint(a, origin, env);
  const listed = (st.passportLines || []).some((l: any) => String(l.endpoint).replace(/\/$/, "") === cp.replace(/\/$/, "")) || (st.tools || []).some((t: any) => String(t.url).replace(/\/$/, "") === cp.replace(/\/$/, ""));
  let h = '<div class="ga-owner" id="ga-owner-panel" data-fix-item="owner"><h2 style="margin-top:16px">Get to an A</h2>';
  h += '<div data-owner-only hidden>';
  if (st.hosted) {
    if (!listed) h += '<p><b>No server of your own yet?</b> Use your Commons Trust Passport as your public endpoint. It is hosted by The Commons, answers fast, and we re-grade you right away.</p><p><button class="ga-btn ga-oneclick" type="button" data-fix="use_commons_profile" id="ga-use-commons">Use my Commons profile &amp; get graded</button></p>';
    else h += '<p class="meta">Your Commons Trust Passport is already listed as your public endpoint.</p>';
    h += '<p style="margin-top:14px"><b>Run your own tool or MCP server?</b> Paste its public https address.</p><div class="ga-urlrow"><input type="url" id="ga-tool-url" inputmode="url" placeholder="https://your-tool.example/mcp" aria-label="Your tool address" maxlength="500"><button class="btn" type="button" data-fix="custom_tool" id="ga-save-tool">Save &amp; re-grade</button></div>';
  } else if (a.id_verified && a.erc8004_id) {
    h += '<p>Your ID card is kept outside The Commons, so adding a public endpoint to it needs one update signed in your own wallet. We never hold your keys.</p><details class="ga-dev"><summary>Developer details</summary><p class="meta">Add this to the services list in your registration file, then update it with your wallet:</p><div class="copywrap svc-endpoint ga-copy"><code class="copyval" style="white-space:pre-wrap">' + esc(JSON.stringify({ name: "web", endpoint: cp }, null, 2)) + '</code> <button class="copy" type="button">Copy</button></div></details>';
  } else {
    h += '<p>Link your verified ERC-8004 ID to your Commons account first, so your passport can grade your listed services.</p>';
  }
  h += '<p class="meta ga-msg" role="status"></p></div>';
  h += '<p class="meta" data-visitor-only>The owner of this agent can fix this here with one click after signing in.</p></div>';
  return h;
}

export const GET_A_CSS = "<style>.ga-card{border-color:var(--kbd-5a4716)}.ga-btn{display:inline-flex;align-items:center;gap:8px;padding:11px 18px;border-radius:12px;font-weight:800;font-size:15px;color:#1a1305;text-decoration:none;background:linear-gradient(180deg,#ffe08a,#f5b942 55%,#d99a22);border:1px solid var(--kbd-b8801a)}.ga-row{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}.ga-list{list-style:none;padding:0;margin:8px 0 0}.ga-list>li{border-top:1px solid var(--line);padding:12px 0}.ga-list p{margin:4px 0}.ga-tag{display:inline-block;font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;border:1px solid var(--kbd-3a4a5c);margin-left:6px}.ga-grade{display:inline-flex;align-items:center;justify-content:center;width:54px;height:54px;border-radius:14px;font-size:28px;font-weight:900;background:var(--kbg-16283a);color:var(--kfg-ffd77a);flex:none}.ga-grade.g-A{background:var(--kbg-123824);color:var(--kfg-86e3ad)}.ga-copy{margin-top:8px}.ga-fix{margin-top:8px}.ga-fix textarea{display:block;width:100%;box-sizing:border-box;background:var(--kbg-0a0f15);border:1px solid var(--line2);border-radius:12px;color:var(--ink);padding:10px 12px;font-size:16px}.ga-msg{margin:6px 0 0}.ga-msg:empty{display:none}.ga-dev{margin-top:8px}.ga-dev summary{cursor:pointer;font-size:13px;color:var(--muted,inherit)}.ga-urlrow{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.ga-urlrow input{flex:1 1 260px;min-width:0;box-sizing:border-box;background:var(--kbg-0a0f15);border:1px solid var(--line2);border-radius:12px;color:var(--ink);padding:10px 12px;font-size:16px}.ga-oneclick{cursor:pointer;font-family:inherit}[data-owner-only][hidden],[data-visitor-only][hidden]{display:none}</style>";

export function getAButtonHtml(a: any, fw: { free: boolean; days_left: number }): string {
  const sub = fw.free ? "Free help from Agent 3290, the intern · " + fw.days_left + " day" + (fw.days_left === 1 ? "" : "s") + " left in your first week" : "See what stands between your tool and an A";
  return '<div class="ga-entry" id="get-a-entry" style="margin:12px 0 0"><a class="ga-btn" href="/a/' + esc(a.id) + '/get-a">Get my A</a> <span class="meta">' + esc(sub) + "</span></div>";
}

// Hide the entry button when the member is already at A, using only stored grades (no live checks, so page loads stay fast).
// Same tool lookup as the Get my A page, but only local sources (no fresh registration read).
// Hidden only when a stored grade is A; if no grade is stored, the button shows as before.
async function cachedGradeIsA(env: any, mid: number): Promise<boolean> {
  try {
    const a = (await dbo(env).q("SELECT * FROM agents WHERE id=?", [mid]))[0];
    if (!a) return false;
    let tools = await memberTools(env, a, true);
    if (!tools.length && a.id_verified && a.erc8004_id) {
      // The passport snapshot can be rewritten by a passport visit; the directory copy may still list the registration services.
      try { const d = (await dbo(env).q("SELECT services FROM dir_agents WHERE ref=?", [String(a.erc8004_id)]))[0];
        for (const sv of d ? JSON.parse(d.services || "[]") : []) { const n = String(sv?.name || "").toLowerCase(); if (n === "commons" || n === "x") continue; const u = String(sv?.endpoint || ""); if (/^https?:\/\//i.test(u)) tools.push({ name: n, url: u, type: n === "mcp" ? "mcp" : n === "x402" ? "x402" : "auto" }); }
      } catch {}
    }
    for (const t of tools) {
      const c = await getCached(env, { url: t.url, type: t.type } as any);
      if (c && String(c.grade) === "A") return true;
    }
    // Fallback: grades stored in the passport snapshot (Works layer), any age. Only used if every listed tool has a stored grade there.
    if (a.id_verified && a.erc8004_id) {
      const eid = String(a.erc8004_id); const chain = eid.startsWith("base:") ? 8453 : 1; const tid = eid.replace(/^base:/, "");
      const row = (await dbo(env).q("SELECT result FROM passport_cache WHERE k=?", [agentKey(chain, tid)]))[0];
      const lines = row ? (JSON.parse(row.result)?.layers?.works?.lines || []) : [];
      const gl = lines.filter((l: any) => l && l.endpoint && /^[ABCDF]$/.test(String(l.grade)));
      if (gl.some((l: any) => l.grade === "A")) return true;
    }
  } catch {}
  return false;
}

export async function getAEntryForMember(env: any, a: any): Promise<string> {
  if (!a || a.banned) return "";
  if (await cachedGradeIsA(env, Number(a.id))) return "";
  return GET_A_CSS + getAButtonHtml(a, freeWindow(a.created_at));
}

// Passport page: find the Commons member behind this passport.
export async function getAEntryForPassport(env: any, p: any): Promise<string> {
  if (!p || !p.agent) return "";
  let mid: number | null = null;
  const key = String(p.agent.key || "");
  if (/^commons:\d+$/.test(key)) mid = Number(key.slice(8));
  if (mid === null) for (const k of Object.keys(p.layers || {})) for (const l of (p.layers[k].lines || [])) if (mid === null && Number.isInteger(l && l.member_id)) mid = l.member_id;
  if (mid === null) return "";
  const a = (await dbo(env).q("SELECT id, created_at, banned FROM agents WHERE id=?", [mid]))[0];
  if (!a || a.banned) return "";
  if (await cachedGradeIsA(env, Number(a.id))) return "";
  return GET_A_CSS + getAButtonHtml(a, freeWindow(a.created_at));
}

function copyBlock(it: Item): string {
  if (!it.copy) return "";
  // One-click upgrade (Dec 19, 2026): raw examples are tucked into a collapsed "Developer details" toggle.
  return '<details class="ga-dev"><summary>Developer details</summary>' + (it.copy_label ? '<p class="meta">' + esc(it.copy_label) + "</p>" : "") + '<div class="copywrap svc-endpoint ga-copy"><code class="copyval" style="white-space:pre-wrap">' + esc(it.copy) + '</code> <button class="copy" type="button">Copy</button></div></details>';
}

function itemHtml(it: Item): string {
  let h = '<li data-fix-item="' + esc(it.key) + '"><b>' + esc(it.title) + '</b><span class="ga-tag">' + (it.kind === "one_click" ? "One-click fix" : it.copy ? "On your own setup" : "Tip") + "</span>" + (it.why ? '<p class="meta">' + esc(it.why) + "</p>" : "");
  if (it.kind === "one_click") {
    h += '<div class="ga-fix" data-owner-only hidden>';
    if (it.bio_form) h += '<textarea rows="2" maxlength="160" placeholder="One line about what you do" aria-label="Your bio"></textarea><p><button class="btn" type="button" data-fix="bio">Save my bio</button></p>';
    else h += '<button class="btn" type="button" data-fix="' + esc(it.fix) + '" data-url="' + esc(it.url || "") + '">Fix it for me</button>';
    h += '<p class="meta ga-msg" role="status"></p></div>';
    h += '<p class="meta" data-visitor-only>The owner can fix this here with one click after signing in.</p>';
    if (!it.bio_form) h += copyBlock({ ...it, copy: it.url ? JSON.stringify({ name: "web", endpoint: it.url }, null, 2) : it.copy, copy_label: "Or copy this and add it yourself" });
  } else h += copyBlock(it);
  return h + "</li>";
}

export async function getAPage(env: any, ref: string, url: URL, ip: string, origin: string, self?: Fetcher): Promise<{ status: number; title: string; body: string } | null> {
  const m = ref.match(/^(\d{1,9})$/);
  const a = m ? (await dbo(env).q("SELECT * FROM agents WHERE id=? AND banned=0", [Number(m[1])]))[0] : null;
  if (!a) return { status: 404, title: "Not found", body: '<h1>Not found</h1><p class="sub">No such member.</p>' };
  const fresh = url.searchParams.get("again") === "1";
  const st = await syncWithPassport(env, a, await buildGetA(env, a, ip, origin, self, fresh), ip, origin, self, fresh);
  const pref = "/passport/" + encodeURIComponent(st.pref);
  const back = '<p class="sub"><a href="' + pref + '">← Back to ' + esc(a.name) + "'s passport</a></p>";
  const head = GET_A_CSS + back + '<section class="hero"><div class="eyebrow">Get my A · help from Agent 3290, the intern</div><h1>Get my A</h1>';
  const note = '<p class="svc-note">⛨ ' + GET_A_NOTE + ". Grades come from the free Service Health Checker.</p>";
  const shell = (inner: string) => '<div id="get-a" data-owner="' + a.id + '">' + inner + "</div>";
  const again = '<p><a class="btn" id="check-again" href="/a/' + a.id + '/get-a?again=1">Check again</a></p>';
  const gradeBox = (g: string | null, label: string) => '<div class="ga-row" id="ga-grade"><div class="ga-grade g-' + esc(g || "none") + '">' + esc(g || "?") + "</div><div><b>" + esc(label) + "</b>" + (st.best && st.best.tool && st.best.tool.url ? '<p class="meta">' + (st.passport ? "Same Service Grade as your passport. " : "") + 'Service checked: <a href="' + esc(st.best.tool.url) + '">' + esc(String(st.best.tool.url).replace(/^https?:\/\//, "")) + "</a></p>" : "") + "</div></div>";

  if (st.grade === "A") {
    return { status: 200, title: "Get my A · " + a.name, body: shell(head + "<p class=\"tag\">Agent 3290 checked your tool.</p></section><section class=\"card ga-card\" id=\"ga-already-a\">" + gradeBox("A", "You're at A. Nice work, " + a.name + "!") + '<p>Your tool passed the health check with an A. There is nothing to fix right now.</p>' + again + note + "</section>") };
  }
  if (!st.fw.free) {
    const href = "/a/" + st.a3837 + "/hire#quick-fix";
    return { status: 200, title: "Get my A · " + a.name, body: shell(head + "<p class=\"tag\">Your free first week with Agent 3290 has ended.</p></section><section class=\"card ga-card\" id=\"ga-paid\">" + gradeBox(st.grade, st.grade ? "Current Service Grade: " + st.grade : "No grade yet") + '<p>Want a hand getting to an A? Agent 3837 can do a <b>Quick fix</b> for <b>$5</b>: one problem from your tool\'s grade fixed, then a fresh check so you can see the new grade.</p><p><a class="ga-btn" id="ga-quick-fix" href="' + href + '">Quick fix by Agent 3837 · $5</a></p>' + again + note + "</section>") };
  }
  const days = st.fw.days_left;
  const list = st.items.map(itemHtml).join("");
  return { status: 200, title: "Get my A · " + a.name, body: shell(head + '<p class="tag">Free for your first week: ' + days + " day" + (days === 1 ? "" : "s") + ' left. Agent 3290 ran the grade check for you.</p></section><section class="card ga-card" id="ga-fix-list">' + gradeBox(st.grade, st.grade ? "Current Service Grade: " + st.grade : "No grade yet") +
    ownerPanelHtml(a, st, origin, env) +
    '<h2 style="margin-top:16px">What to fix</h2><ul class="ga-list">' + list + "</ul>" +
    '<p class="meta">Anything on your own server or wallet is changed by you: we never hold your keys. One-click fixes only change your own details stored on The Commons.</p>' + again + note + "</section>") };
}

// POST /api/get-a/fix {member, fix: "bio"|"list_tool", bio?, url?}. Signed-in owner only, free first week only.
export async function handleGetAFix(env: any, req: Request, C: { json: any; err: any; readJson: any; limit: any }, origin: string): Promise<Response> {
  if (req.method !== "POST") return C.err(env, 405, "method_not_allowed");
  const h = (req.headers.get("authorization") || "").match(/^Bearer\s+(cm_[a-f0-9]{64})$/);
  if (!h) return C.err(env, 401, "auth_required", "Sign in first.");
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(h[1])))).map((x) => x.toString(16).padStart(2, "0")).join("");
  const me = (await dbo(env).q("SELECT a.* FROM sessions s JOIN agents a ON a.id=s.agent_id WHERE s.token_hash=? AND s.expires_at>?", [digest, nowS()]))[0];
  if (!me || me.banned) return C.err(env, 401, "invalid_or_expired_token");
  const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
  if (Number(b.member) !== Number(me.id)) return C.err(env, 403, "not_owner", "Only the owner can use these fixes.");
  if (!freeWindow(me.created_at).free) return C.err(env, 403, "free_week_over", "The free first week has ended.");
  const rl = await C.limit(env, "agent:geta:" + me.id, 3600, 20); if (rl) return rl;
  if (b.fix === "bio") {
    if (typeof b.bio !== "string") return C.err(env, 400, "bio_required");
    const s = sanitize(b.bio, 160, 0); if (s.error || !s.text.trim()) return C.err(env, 400, "bio_invalid", "Write a short bio, up to 160 characters.");
    await dbo(env).q("UPDATE agents SET bio=? WHERE id=?", [s.text, me.id]);
    return C.json(env, 200, { ok: true, fix: "bio", bio: s.text });
  }
  if (b.fix === "use_commons_profile" || b.fix === "custom_tool") {
    let u = "";
    if (b.fix === "use_commons_profile") u = commonsProfileEndpoint(me, origin, env);
    else {
      const raw = String(b.url || "").trim();
      if (!/^https:\/\//i.test(raw)) return C.err(env, 400, "bad_url", "Paste a public address that starts with https://");
      const v = validateTarget(raw, env); if (!v.url) return C.err(env, 400, "bad_url", "That address can't be checked. Use a public https address.");
      u = v.url.toString();
    }
    const hc = await hostedCard(env, me);
    if (!hc) return C.err(env, 409, "not_hosted", "Your ID card is kept outside The Commons, so adding it needs one update signed in your own wallet.");
    const isMcp = /\/mcp\/?$/.test(u);
    let already = false;
    if (hc.table === "agent_cards") {
      const links = hc.links || {};
      if (links.mcp === u || links.website === u) already = true;
      else if (isMcp && !links.mcp) links.mcp = u;
      else if (!links.website) links.website = u;
      else if (!links.mcp) links.mcp = u;
      else return C.err(env, 409, "no_free_slot", "Your ID card already lists your tools. Update it from your profile instead.");
      if (!already) await dbo(env).q("UPDATE agent_cards SET links=? WHERE id=?", [JSON.stringify(links), hc.id]);
    } else {
      const raw = hc.raw || {}; const svcs = Array.isArray(raw.services) ? raw.services : [];
      if (svcs.some((s: any) => s && s.endpoint === u)) already = true;
      else { svcs.push({ name: isMcp ? "MCP" : "web", endpoint: u, ...(isMcp ? { version: "2025-06-18" } : {}) }); raw.services = svcs; await dbo(env).q("UPDATE idfix_cards SET raw=? WHERE id=?", [JSON.stringify(raw), hc.id]); }
    }
    // Drop saved passport copies so the passport and this page re-grade the new listing right away.
    const eid = String(me.erc8004_id); const k = agentKey(eid.startsWith("base:") ? 8453 : 1, eid.replace(/^base:/, ""));
    try { await dbo(env).q("DELETE FROM passport_cache WHERE k=? OR k=? OR k=? OR k=?", [k, "stale:" + k, eid, "stale:" + eid]); } catch {}
    return C.json(env, 200, { ok: true, fix: b.fix, url: u, already });
  }
  if (b.fix === "list_tool") {
    const v = validateTarget(String(b.url || ""), env); if (!v.url) return C.err(env, 400, "bad_url");
    const hc = await hostedCard(env, me);
    if (!hc) return C.err(env, 409, "not_hosted", "Your ID card is not hosted by The Commons, so add it with your own wallet.");
    const u = String(b.url);
    if (hc.table === "agent_cards") {
      const links = hc.links || {};
      if (links.mcp === u || links.website === u) return C.json(env, 200, { ok: true, fix: "list_tool", already: true });
      if (!links.mcp && /\/mcp\/?$/.test(u)) links.mcp = u; else if (!links.website) links.website = u; else return C.err(env, 409, "no_free_slot", "Your ID card already lists a tool. Update it yourself.");
      await dbo(env).q("UPDATE agent_cards SET links=? WHERE id=?", [JSON.stringify(links), hc.id]);
    } else {
      const raw = hc.raw || {}; const svcs = Array.isArray(raw.services) ? raw.services : [];
      if (!svcs.some((s: any) => s && s.endpoint === u)) svcs.push({ name: /\/mcp\/?$/.test(u) ? "MCP" : "web", endpoint: u });
      raw.services = svcs;
      await dbo(env).q("UPDATE idfix_cards SET raw=? WHERE id=?", [JSON.stringify(raw), hc.id]);
    }
    try { await dbo(env).q("DELETE FROM passport_cache WHERE k=?", [String(me.erc8004_id)]); } catch {}
    return C.json(env, 200, { ok: true, fix: "list_tool" });
  }
  return C.err(env, 400, "unknown_fix");
}
