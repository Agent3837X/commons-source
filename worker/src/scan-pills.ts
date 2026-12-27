// Agent scan pills (CTA-121, approved by Luke). For each agent with an ERC-8004 ID: read its registration file, count tools,
// ask its MCP endpoint for tools/list, take the existing Service Health Checker grade, and note an X handle published in its own registration file.
// Results are cached in agent_scan and refreshed every few days by the hourly scheduled tick, a few agents per tick. Page views never call out.
// Pills are factual and shown only when true. No combined score. Detail sections say "Automated snapshot, not an endorsement".
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet, base } from "viem/chains";
import { safeFetch as safeFetchRaw, newCtx, cleanRemote } from "./checker";
// Our own same-account workers.dev hosts cannot be fetched directly in production (Cloudflare error 1042):
// they are reached through the SELF / service bindings. If that route fails or answers an error (for example in local dev,
// where the binding serves the local copy, or a binding is missing), try the plain fetch, which works outside production.
const OWN_HOST = /^https:\/\/(?:the-commons|the-commons-mcp|level-map-api|level-map-mcp)\.agent3837\.workers\.dev(?:\/|$)/i;
const good = (f: any) => !!(f && f.ok && f.status >= 200 && f.status < 400);
async function safeFetch(ctx: any, url: string, o: any = {}): Promise<any> {
  const f = await safeFetchRaw(ctx, url, o);
  if (OWN_HOST.test(url) && !good(f)) {
    try { const g = await safeFetchRaw({ ...ctx, self: undefined, env: { ...ctx.env, SELF: undefined, LEVEL_MAP: undefined, LEVEL_MAP_MCP: undefined, COMMONS_MCP: undefined } }, url, o); if (good(g)) return g; } catch {}
  }
  return f;
}
import { runCheck } from "./checker";
import { REGISTRY } from "./passport-core";
import { xFromRegistration } from "./xpill";
import { pillHtml, type Pill } from "./agent-card";

type Q = (sql: string, args: any[]) => Promise<any[]>;
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
export const SCAN_REFRESH_S = 3 * 86400; // refresh every few days
export const SCAN_PER_TICK = 8; // raised from 4 (Dec 15): no OpenSea calls, RPC timeout 8 s, fetch timeout 6 s
const DDL = "CREATE TABLE IF NOT EXISTS agent_scan (ref TEXT PRIMARY KEY, chain INTEGER NOT NULL, agent_id TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)";
let ready = false;
async function ensure(q: Q) { if (ready) return; try { await q(DDL, []); } catch {} ready = true; }
export const scanOn = (env: any) => String(env.SCAN_PILLS || "yes") !== "no";

// Scan key for an ERC-8004 agent: "<id>" on Ethereum, "base:<id>" on Base (same keys the passport uses).
export function scanRef(chain: any, id: any): string | null {
  const s = String(id ?? "").trim(); if (!/^\d{1,12}$/.test(s)) return null;
  return (String(chain || "") === "base" || Number(chain) === 8453 ? "base:" : "") + String(BigInt(s));
}
function refParts(ref: string) { const m = /^(base:)?(\d{1,12})$/.exec(ref); return m ? { chain: m[1] ? 8453 : 1, id: m[2] } : null; }

export type Scan = { ref: string; file_read: boolean; file_url: string | null; services: { name: string; endpoint: string }[]; tools: number | null; tools_source: "mcp" | "file" | null; tool_names: string[];
  mcp_url: string | null; mcp_ok: boolean; health: string | null; health_url: string | null; x: string | null; wallet: string | null; at: number };

// Our own Commons pages (CTA-136, Dec 15): an agent's registration file may list only its Commons page (/c/, /a/, /r/, /passport ...).
// That page is not the agent's tool or service, so it is never counted as a tool and never health-graded.
export const isCommonsPage = (u: any) => /^https:\/\/the-commons\.agent3837\.workers\.dev(?:[\/:?#]|$)/i.test(String(u ?? ""));
const isSocial = (u: string) => /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\//i.test(u);
const isHttps = (u: string) => /^https:\/\//i.test(u);
export const SCAN_RULES_V = 2; // rows scanned before the Commons-page rule are rescanned by the hourly tick

// View of a stored row under the current rules. Rows written before the rule may still hold "Tools · 1" and "Health F"
// for the agent's own Commons page; they are corrected on read, so every page (profile, directory, market) is right at once.
export function normalizeScan(s: Scan | undefined | null): Scan | undefined | null {
  if (!s || (s as any).unreachable) return s;
  const services = Array.isArray(s.services) ? s.services : [];
  const httpsAll = services.filter((x) => x && isHttps(x.endpoint) && !isSocial(x.endpoint));
  const commons = httpsAll.filter((x) => isCommonsPage(x.endpoint));
  if (!commons.length && !isCommonsPage(s.health_url) && !isCommonsPage(s.mcp_url)) return s;
  const o: any = { ...s, services };
  if (o.tools_source === "file" && o.tools != null && o.tools === httpsAll.length) o.tools = httpsAll.length - commons.length;
  if (isCommonsPage(o.health_url)) { o.health = null; o.health_url = null; }
  if (isCommonsPage(o.mcp_url)) { o.mcp_url = null; o.mcp_ok = false; }
  o.no_service = !httpsAll.some((x) => !isCommonsPage(x.endpoint));
  return o;
}
// True when the agent lists no gradeable service (only its own Commons page, social links, or nothing).
export function noServiceToCheck(s: any): boolean {
  if (!s) return false; if (s.no_service === true) return true;
  const services = Array.isArray(s.services) ? s.services : [];
  return !!s.file_read && !s.health && !s.mcp_url && !services.some((x: any) => x && isHttps(x.endpoint) && !isSocial(x.endpoint) && !isCommonsPage(x.endpoint));
}

export async function loadScans(env: any, q: Q, refs: (string | null | undefined)[]): Promise<Map<string, Scan>> {
  const out = new Map<string, Scan>(); if (!scanOn(env)) return out;
  const keys = [...new Set(refs.filter((r): r is string => !!r))]; if (!keys.length) return out;
  await ensure(q);
  try { for (const r of await q("SELECT ref, data FROM agent_scan WHERE ref IN (SELECT value FROM json_each(?))", [JSON.stringify(keys)])) { try { out.set(String(r.ref), normalizeScan(JSON.parse(String(r.data))) as Scan); } catch {} } } catch {}
  return out;
}

export function scanPills(s: Scan | undefined | null): Pill[] {
  if (!s || (s as any).unreachable) return [];
  const p: Pill[] = [];
  if (s.tools && s.tools > 0) p.push({ t: "Tools · " + s.tools, c: "scan" as any });
  if (s.mcp_ok) p.push({ t: "MCP works", c: "ok" });
  if (s.health) p.push({ t: "Health " + s.health, c: s.health === "A" ? "ok" : "" });
  if (s.x) p.push({ t: "Linked X", c: "scan" as any });
  return p;
}
export const scanPillsHtml = (s: Scan | undefined | null) => scanPills(s).map(pillHtml).join("");
// Adds the scan pills inside a rendered card, before the pill row closes. Cards without a scan stay unchanged.
export function addScanPills(cardHtml: string, s: Scan | undefined | null): string {
  const add = scanPillsHtml(s); if (!add) return cardHtml;
  const i = cardHtml.indexOf('<div class="ac-pills">'); if (i < 0) return cardHtml;
  const j = cardHtml.indexOf("</div>", i); if (j < 0) return cardHtml;
  return cardHtml.slice(0, j) + add + cardHtml.slice(j);
}
export const SCAN_CSS = "<style>.ac-p.scan{color:var(--kfg-bfe3ff);border-color:var(--kbd-2f5575)}.sp-sec .ac-pills{margin:6px 0 8px}.sp-sec dl{margin:6px 0}.sp-tools{margin:4px 0 0;padding-left:18px}.sp-tools code{font-size:12px}.sp-more{margin:6px 0 0}.sp-more>summary{cursor:pointer;font-size:14px;color:var(--kfg-bfe3ff)}.sp-more h2{margin:8px 0 4px}.vb-panel[hidden]{display:none}</style>";

const shortAddr = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
const shortUrl = (u: string) => { try { const x = new URL(u); return x.host + (x.pathname && x.pathname !== "/" ? x.pathname : ""); } catch { return u.slice(0, 60); } };
export function scanDetailHtml(s: Scan | undefined | null): string {
  if (!s || (s as any).unreachable) return "";
  const pills = scanPillsHtml(s);
  const rows: string[] = [];
  rows.push("<dt>Registration file</dt><dd>" + (s.file_read ? "Read" + (s.file_url ? " from <code>" + esc(shortUrl(s.file_url)) + "</code>" : " (stored on-chain)") : "Could not be read at the last scan") + "</dd>");
  rows.push("<dt>Listed services</dt><dd>" + (s.services.length ? s.services.map((x) => esc(x.name) + " <code>" + esc(shortUrl(x.endpoint)) + "</code>").join(" · ") : "None listed") + "</dd>");
  rows.push("<dt>Tools</dt><dd>" + (s.tools != null ? s.tools + (s.tools_source === "mcp" ? " (from the MCP endpoint's tools/list)" : " (services listed in the registration file)") : "Not known") +
    (s.tool_names.length ? '<ul class="sp-tools">' + s.tool_names.slice(0, 12).map((n) => "<li><code>" + esc(n) + "</code></li>").join("") + (s.tools && s.tools > 12 ? "<li>… and " + (s.tools - 12) + " more</li>" : "") + "</ul>" : "") + "</dd>");
  rows.push("<dt>MCP endpoint</dt><dd>" + (s.mcp_url ? "<code>" + esc(shortUrl(s.mcp_url)) + "</code> · " + (s.mcp_ok ? "answered tools/list" : "did not answer tools/list at the last scan") : "None listed") + "</dd>");
  rows.push("<dt>Service Health</dt><dd>" + (s.health ? "Grade " + esc(s.health) + (s.health_url ? " for <code>" + esc(shortUrl(s.health_url)) + "</code>" : "") + ' · <a href="/check?url=' + esc(encodeURIComponent(s.health_url || "")) + '">see the check</a>' : noServiceToCheck(s) ? "no service to check yet" : "No grade on file") + "</dd>");
  rows.push("<dt>X in its registration file</dt><dd>" + (s.x ? '<a href="https://x.com/' + esc(s.x) + '" target="_blank" rel="noopener noreferrer nofollow">@' + esc(s.x) + "</a>" : "None published") + "</dd>");
  if (s.wallet) rows.push("<dt>Agent wallet</dt><dd><code>" + esc(shortAddr(s.wallet)) + "</code></dd>");
  return '<section class="card sp-sec" id="agent-scan" data-scan-ref="' + esc(s.ref) + '"><h2 style="margin:0 0 4px">Agent scan</h2>' + (pills ? '<div class="ac-pills">' + pills + "</div>" : "") +
    '<dl class="mk-dl">' + rows.join("") + "</dl>" +
    '<p class="meta">Scanned ' + esc(new Date(s.at * 1000).toISOString().replace("T", " ").slice(0, 16)) + " UTC · refreshed every few days. Only public, self-published details. Automated snapshot, not an endorsement.</p>" + rescanBoxHtml(s.ref) + "</section>";
}

// Profile pages (CTA-135, Luke picked option 1, Dec 15): keep the small scan pills under the picture; fold the heading, rows and the "Scanned ..." line
// into a collapsed-by-default "See scan details" toggle. Same text as scanDetailHtml, only rearranged. Directory and market pages keep scanDetailHtml.
export function scanProfileHtml(s: Scan | undefined | null): string {
  const full = scanDetailHtml(s); if (!full) return "";
  const pills = scanPillsHtml(s);
  const pillBlock = pills ? '<div class="ac-pills">' + pills + "</div>" : "";
  const h = '<h2 style="margin:0 0 4px">Agent scan</h2>';
  const i = full.indexOf(h); if (i < 0 || !full.endsWith("</section>")) return full;
  const head = full.slice(0, i); let rest = full.slice(i, -"</section>".length);
  if (pillBlock && rest.startsWith(h + pillBlock)) rest = h + rest.slice((h + pillBlock).length);
  let box = ""; const bi = rest.lastIndexOf('<div class="sp-rescan"'); if (bi >= 0) { box = rest.slice(bi); rest = rest.slice(0, bi); }
  return head + pillBlock + box + '<details class="sp-more"><summary>See scan details</summary>' + rest + "</details></section>";
}

export function rescanBoxHtml(ref: string): string {
  return '<div class="sp-rescan" data-rescan-ref="' + esc(ref) + '" hidden><button type="button" class="btn ghost sp-rescan-btn">Rescan now</button> <span class="meta sp-rescan-msg" role="status"></span></div>';
}
export const RESCAN_CSS = "<style>.sp-rescan{margin:8px 0 0}.sp-rescan .btn{font-size:13px;padding:6px 12px}</style>";

export const RESCAN_COOLDOWN_S = 3600;
let rescanReady = false;
async function ensureRescan(q: Q) { if (rescanReady) return; try { await q("CREATE TABLE IF NOT EXISTS agent_rescan (ref TEXT PRIMARY KEY, at INTEGER NOT NULL)", []); } catch {} rescanReady = true; }

export async function rescanOwner(env: any, q: Q, agent: any, ref: string): Promise<boolean> {
  const rp = refParts(ref); if (!rp || !agent) return false;
  const mine = agent.id_verified && agent.erc8004_id ? String(agent.erc8004_id) : "";
  if (mine && scanRef(mine.startsWith("base:") ? "base" : "ethereum", mine.replace(/^base:/, "")) === ref) return true;
  const w = String(agent.address || "").toLowerCase(); if (!/^0x[0-9a-f]{40}$/.test(w)) return false;
  try {
    const c = client(env, rp.chain);
    for (const fn of ["ownerOf", "getAgentWallet"]) {
      try { const o = String(await c.readContract({ address: REGISTRY, abi: ABI, functionName: fn as any, args: [BigInt(rp.id)] }) || "").toLowerCase(); if (o === w) return true; } catch {}
    }
  } catch {}
  return false;
}

export async function rescanStatus(q: Q, ref: string, now = Math.floor(Date.now() / 1000)): Promise<{ allowed: boolean; wait_min: number }> {
  await ensureRescan(q);
  const row = (await q("SELECT at FROM agent_rescan WHERE ref=?", [ref]))[0];
  const at = row ? Number(row.at) || 0 : 0;
  const left = RESCAN_COOLDOWN_S - (now - at);
  return left > 0 && at ? { allowed: false, wait_min: Math.max(1, Math.ceil(left / 60)) } : { allowed: true, wait_min: 0 };
}

export async function rescanNow(env: any, q: Q, ref: string, self?: any, now = Math.floor(Date.now() / 1000)): Promise<{ ok: boolean; wait_min?: number; scan?: Scan | null; html?: string; error?: string }> {
  const st = await rescanStatus(q, ref, now);
  if (!st.allowed) return { ok: false, wait_min: st.wait_min };
  await q("INSERT INTO agent_rescan(ref,at) VALUES(?,?) ON CONFLICT(ref) DO UPDATE SET at=excluded.at", [ref, now]);
  const s = await scanAgent(env, q, ref, now, self);
  if (!s) { await q("DELETE FROM agent_rescan WHERE ref=? AND at=?", [ref, now]); return { ok: false, error: "registry_unreachable" }; }
  return { ok: true, scan: s, html: scanDetailHtml(s) };
}

export const RESCAN_JS = "(function(){\nvar D=document,box=D.querySelector('.sp-rescan');if(!box)return;\nvar ref=box.getAttribute('data-rescan-ref'),tok='';try{tok=localStorage.getItem('vc_token')||''}catch(e){}\nif(!tok)return;\nvar btn=box.querySelector('.sp-rescan-btn'),msg=box.querySelector('.sp-rescan-msg');\nfunction cool(n){btn.disabled=true;msg.textContent='You can rescan again in '+n+' min';}\nfetch('/api/scan/rescan?ref='+encodeURIComponent(ref),{headers:{authorization:'Bearer '+tok}}).then(function(r){return r.json().then(function(j){return {s:r.status,j:j}})}).then(function(x){\n if(!x.j||!x.j.owner)return;\n box.hidden=false;\n if(x.j.allowed===false)cool(x.j.wait_min);\n}).catch(function(){});\nD.addEventListener('click',function(ev){var t0=ev.target;if(!t0||!t0.classList||!t0.classList.contains('sp-rescan-btn')||t0.disabled)return;btn=t0;msg=t0.parentNode.querySelector('.sp-rescan-msg');\n btn.disabled=true;msg.textContent='Scanning...';\n fetch('/api/scan/rescan',{method:'POST',headers:{authorization:'Bearer '+tok,'content-type':'application/json'},body:JSON.stringify({ref:ref})}).then(function(r){return r.json().then(function(j){return {s:r.status,j:j}})}).then(function(x){\n  if(x.s===429){cool(x.j.wait_min||60);return;}\n  if(x.s!==200||!x.j.html){btn.disabled=false;msg.textContent='The rescan did not finish. Try again later.';return;}\n  var sec=D.getElementById('agent-scan');if(sec){sec.outerHTML=(sec.querySelector('details.sp-more')&&x.j.profile_html)?x.j.profile_html:x.j.html;}\n  var nb=D.querySelector('.sp-rescan');if(nb){nb.hidden=false;var m=nb.querySelector('.sp-rescan-msg');if(m)m.textContent='Rescanned just now. You can rescan again in 60 min';var b2=nb.querySelector('.sp-rescan-btn');if(b2)b2.disabled=true;}\n }).catch(function(){btn.disabled=false;msg.textContent='The rescan did not finish. Try again later.';});\n});\n})();";

// ---------- scanning ----------
const ABI = parseAbi(["function tokenURI(uint256) view returns (string)", "function getAgentWallet(uint256) view returns (address)", "function ownerOf(uint256) view returns (address)"]);
const client = (env: any, chain: number) => createPublicClient({ chain: chain === 8453 ? base : mainnet, transport: http(chain === 8453 ? env.BASE_RPC || undefined : env.ETH_RPC || undefined, { timeout: 8000 }) });
function parseCard(uri: string): any | null {
  try {
    if (uri.startsWith("data:application/json;base64,")) return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.slice(29)), (x) => x.charCodeAt(0))));
    if (/^data:application\/json(;[^,]*)?,/.test(uri)) return JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1)));
  } catch {}
  return null;
}
const rpcJson = (t: string | null, id: number) => { if (!t) return null; try { const j = JSON.parse(t); return Array.isArray(j) ? j.find((x) => x && x.id === id) : j; } catch {} for (const line of t.split(/\r?\n/)) if (line.startsWith("data:")) { try { const d = JSON.parse(line.slice(5).trim()); if (d && d.id === id) return d; } catch {} } return null; };

async function mcpTools(ctx: any, url: string): Promise<{ ok: boolean; count: number | null; names: string[] }> {
  const H = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  try {
    const init = await safeFetch(ctx, url, { method: "POST", headers: H, cap: 262144, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "verified-commons-agent-scan", version: "1" } } }) });
    const r = init.ok ? rpcJson(init.text, 1) : null; if (!r || !r.result) return { ok: false, count: null, names: [] };
    const sid = init.headers?.get("mcp-session-id");
    const h2: Record<string, string> = { ...H, "mcp-protocol-version": String(r.result.protocolVersion || "2025-06-18"), ...(sid ? { "mcp-session-id": String(sid).slice(0, 200) } : {}) };
    await safeFetch(ctx, url, { method: "POST", headers: h2, cap: 8192, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
    const tl = await safeFetch(ctx, url, { method: "POST", headers: h2, cap: 1048576, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) });
    const tr = tl.ok ? rpcJson(tl.text, 2) : null;
    if (tr && tr.result && Array.isArray(tr.result.tools)) return { ok: true, count: tr.result.tools.length, names: tr.result.tools.slice(0, 40).map((t: any) => cleanRemote(t?.name, 64)).filter(Boolean) };
    return { ok: true, count: null, names: [] }; // MCP answers, but tools/list is not offered
  } catch { return { ok: false, count: null, names: [] }; }
}

export async function scanAgent(env: any, q: Q, ref: string, now = Math.floor(Date.now() / 1000), self?: any): Promise<Scan | null> {
  const rp = refParts(ref); if (!rp) return null;
  const c = client(env, rp.chain); const ctx = newCtx(env, self); // self: reach our own same-account workers.dev hosts (Cloudflare error 1042 otherwise)
  let uri = ""; try { uri = String(await c.readContract({ address: REGISTRY, abi: ABI, functionName: "tokenURI", args: [BigInt(rp.id)] }) || ""); } catch { return null; } // registry unreachable: try again next tick
  let wallet: string | null = null;
  try { const w = String(await c.readContract({ address: REGISTRY, abi: ABI, functionName: "getAgentWallet", args: [BigInt(rp.id)] }) || ""); if (/^0x[0-9a-f]{40}$/i.test(w) && !/^0x0{40}$/i.test(w)) wallet = w.toLowerCase(); } catch {}
  let card: any = null, fileUrl: string | null = null;
  if (/^data:/i.test(uri)) card = parseCard(uri);
  else if (/^(https?|ipfs):\/\//i.test(uri)) {
    fileUrl = uri.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + uri.slice(7).replace(/^ipfs\//, "") : uri;
    if (!card) { try { const f = await safeFetch(ctx, fileUrl, { headers: { accept: "application/json" }, cap: 262144 }); card = f.ok && f.status === 200 && f.text ? JSON.parse(f.text) : null; } catch { card = null; } }
  }
  if (card && typeof card !== "object") card = null;
  const list: any[] = card ? ([] as any[]).concat(Array.isArray(card.services) ? card.services : [], Array.isArray(card.endpoints) ? card.endpoints : []) : [];
  const services = list.slice(0, 20).map((s: any) => ({ name: cleanRemote(s?.name, 40) || "service", endpoint: cleanRemote(s?.endpoint ?? s?.url, 300) })).filter((s) => s.endpoint);
  const https = services.filter((s) => isHttps(s.endpoint) && !isSocial(s.endpoint) && !isCommonsPage(s.endpoint)); // our own Commons pages are not tools or services (CTA-136)
  const mcp = https.find((s) => s.name.toLowerCase() === "mcp" || /\/(mcp|sse)\/?$/i.test(s.endpoint)) || null;
  let tools: number | null = null, tools_source: Scan["tools_source"] = null, tool_names: string[] = [], mcp_ok = false;
  if (mcp) { const m = await mcpTools(ctx, mcp.endpoint); mcp_ok = m.ok; if (m.count != null) { tools = m.count; tools_source = "mcp"; tool_names = m.names; } }
  if (tools == null && card) {
    if (Array.isArray(card.tools)) { tools = card.tools.length; tools_source = "file"; tool_names = card.tools.slice(0, 40).map((t: any) => cleanRemote(typeof t === "string" ? t : t?.name, 64)).filter(Boolean); }
    else { tools = https.length; tools_source = "file"; }
  }
  // Health: the existing Service Health Checker grade for the MCP endpoint, else the first https service.
  let health: string | null = null, health_url: string | null = null;
  const target = mcp?.endpoint || https[0]?.endpoint || null;
  if (target) {
    // Fresh check (not the checker's 10-minute cache), so a pill never shows an old grade. MCP endpoints are checked as MCP.
    try {
      // Own-host URLs (for example /c/<id>, which redirects to the profile): follow redirects ourselves first, through the
      // SELF binding route (with plain-fetch fallback), and grade the final URL.
      let checkUrl = target;
      // MCP endpoints answer a plain GET with 405 (POST JSON-RPC only), so they skip this GET pre-check and go straight to the MCP check.
      if (OWN_HOST.test(target) && !mcp) {
        const f: any = await safeFetch(ctx, target, { headers: { accept: "text/html,application/json" } });
        if (f && f.ok && f.status >= 200 && f.status < 300 && typeof f.finalUrl === "string" && /^https:\/\//i.test(f.finalUrl)) checkUrl = f.finalUrl;
        else { health = null; health_url = null; checkUrl = ""; } // timeout, redirect failure (still 3xx), or unreachable: no grade, no pill
      }
      if (checkUrl) {
      const out: any = await runCheck(env, { url: checkUrl, type: mcp ? "mcp" : "auto" }, self); const r: any = out && !out.error ? out.result : null; const g = r && typeof r.grade === "string" ? r.grade.toUpperCase() : ""; if (/^[A-F]$/.test(g)) { health = g; health_url = target; }
      // Could not reach it (timeout, redirect failure, network): inconclusive, so show no grade rather than F.
      const re = r && r.reachability; if (health === "F" && re && re.ok === false) { health = null; health_url = null; }
      }
      // The MCP endpoint answered tools/list in this same scan: a failing grade then contradicts the scan, so show no grade.
      if (health === "F" && mcp && mcp_ok) { health = null; health_url = null; } } catch {}
  }
  const x = card ? xFromRegistration(card) : null;
  const s: Scan = { ref, file_read: !!card, file_url: fileUrl, services, tools, tools_source, tool_names, mcp_url: mcp?.endpoint || null, mcp_ok, health, health_url, x, wallet, at: now, v: SCAN_RULES_V } as Scan;
  await ensure(q);
  await q("INSERT INTO agent_scan(ref,chain,agent_id,data,at) VALUES(?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET data=excluded.data, at=excluded.at", [ref, rp.chain, rp.id, JSON.stringify(s), now]);
  return s;
}

// Hourly tick: scan up to SCAN_PER_TICK agents whose scan is missing or older than 3 days. Order: Commons members first, then never-scanned NFT agents, then stale ones.
export async function runScanTick(env: any, q: Q, now = Math.floor(Date.now() / 1000), self?: any): Promise<{ scanned: string[]; due: number }> {
  if (!scanOn(env)) return { scanned: [], due: 0 };
  await ensure(q);
  const per = Math.max(0, Math.min(Number(env.SCAN_PER_TICK ?? SCAN_PER_TICK) || 0, 10));
  const cands: { ref: string; at: number; member: boolean }[] = [];
  const oldRules = new Set<string>(); // rows written before the Commons-page rule (CTA-136) that listed or graded a Commons page
  const noteOld = (ref: any, data: any) => { if (ref == null || data == null) return; try { const d = JSON.parse(String(data)); if (d && d.v !== SCAN_RULES_V && !d.unreachable && ((d.services || []).some((x: any) => isCommonsPage(x?.endpoint)) || isCommonsPage(d.health_url) || isCommonsPage(d.mcp_url))) oldRules.add(String(ref)); } catch {} };
  const add = (chain: any, id: any, at: any, member = false) => { const r = scanRef(chain, id); if (r) cands.push({ ref: r, at: Number(at) || 0, member }); };
  try { for (const r of await q("SELECT a.erc8004_id, s.at, s.data AS sdata, s.ref AS sref FROM agents a LEFT JOIN agent_scan s ON s.ref = CASE WHEN a.erc8004_id LIKE 'base:%' THEN a.erc8004_id ELSE CAST(CAST(a.erc8004_id AS INTEGER) AS TEXT) END WHERE a.id_verified=1 AND a.erc8004_id IS NOT NULL AND a.banned=0", [])) { const v = String(r.erc8004_id); const base = v.startsWith("base:"); add(base ? "base" : "ethereum", base ? v.slice(5) : v, r.at, true); noteOld(r.sref, r.sdata); } } catch {}
  try { for (const r of await q("SELECT n.chain, n.agent_id, s.at, s.data AS sdata, s.ref AS sref FROM nft_agents n LEFT JOIN agent_scan s ON s.ref = CASE WHEN n.chain='base' THEN 'base:' || CAST(n.agent_id AS INTEGER) ELSE CAST(CAST(n.agent_id AS INTEGER) AS TEXT) END WHERE n.agent_id IS NOT NULL AND n.agent_id <> ''", [])) add(r.chain, r.agent_id, r.at); noteOld(r.sref, r.sdata); } catch {}
  const seen = new Set<string>(); const due = cands.filter((c) => { if (seen.has(c.ref)) return false; seen.add(c.ref); return now - c.at >= SCAN_REFRESH_S || oldRules.has(c.ref); }).sort((a, b) => (Number(oldRules.has(b.ref)) - Number(oldRules.has(a.ref))) || (Number(b.member) - Number(a.member)) || ((a.at ? 1 : 0) - (b.at ? 1 : 0)) || (a.at - b.at));
  const scanned: string[] = [];
  for (const c of due.slice(0, per)) { try { const s = await scanAgent(env, q, c.ref, now, self); if (s) scanned.push(c.ref); else { await q("INSERT INTO agent_scan(ref,chain,agent_id,data,at) VALUES(?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET at=excluded.at", [c.ref, refParts(c.ref)!.chain, refParts(c.ref)!.id, JSON.stringify({ ref: c.ref, file_read: false, file_url: null, services: [], tools: null, tools_source: null, tool_names: [], mcp_url: null, mcp_ok: false, health: null, health_url: null, x: null, wallet: null, at: now, unreachable: true }), now - SCAN_REFRESH_S + 86400]); } } catch {} }
  return { scanned, due: due.length };
}
