// ERC-8004 Profile Checker (free, read-only). Looks up an indexed ERC-8004 record (dir_agents / sx_agents) and a Commons member,
// and lists a plain-English Profile Completeness Checklist. No combined score. Reuses existing tables; adds none.
import { ensureDir, memberFor } from "./directory";
import { chainByKey, parseRef, refOf, MULTICALL3, encodeScan, decodeScan, DIR_CHAINS, fetchTarget, inlineJson, extractRecord, type DirChain } from "./directory-core";
import { hostedCardJson } from "./create";
import { ownCardHost } from "./passport";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const J = (s: any, d: any) => { try { return JSON.parse(s); } catch { return d; } };
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;

export type PCQuery = { kind: "none" } | { kind: "id"; chain: DirChain; id: string; chainGiven: boolean } | { kind: "name"; q: string; chain: DirChain | null } | { kind: "bad"; detail: string };

export function parseProfileQuery(url: URL, pathChain?: string, pathId?: string): PCQuery {
  const p = url.searchParams;
  const chainRaw = (pathChain || p.get("chain") || "").trim();
  let chain: DirChain | null = null;
  if (chainRaw) { chain = chainByKey(chainRaw); if (!chain) return { kind: "bad", detail: "Unknown chain. Use chain=ethereum or chain=base." }; }
  let idRaw = (pathId ?? p.get("id") ?? "").trim().replace(/^#/, "");
  const nameRaw = (p.get("q") ?? p.get("agent") ?? "").trim().slice(0, 80);
  if (!idRaw && nameRaw) {
    const t = nameRaw.replace(/^#/, "");
    if (/^(base:)?\d{1,12}$/i.test(t)) idRaw = t.toLowerCase();
    else return { kind: "name", q: nameRaw, chain };
  }
  if (!idRaw) return { kind: "none" };
  const m = idRaw.toLowerCase().match(/^(?:(base|ethereum|eth)[:\/])?(\d{1,12})$/);
  if (!m) return { kind: "bad", detail: "Enter a numeric ERC-8004 ID (for example 56900) or an agent name." };
  if (m[1]) chain = chainByKey(m[1]);
  return { kind: "id", chain: chain || DIR_CHAINS[0], id: String(BigInt(m[2])), chainGiven: !!chain };
}

async function readOwner(env: any, c: DirChain, id: string): Promise<{ ok: boolean; exists: boolean; owner: string | null; uri: string | null }> {
  try {
    const url = env[c.rpcVar] || (c.id === 1 ? "https://ethereum-rpc.publicnode.com" : "https://mainnet.base.org");
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: MULTICALL3, data: encodeScan([BigInt(id)]) }, "latest"] }), signal: AbortSignal.timeout(6000) });
    const j: any = await r.json();
    if (!j || typeof j.result !== "string") return { ok: false, exists: false, owner: null, uri: null };
    const row = decodeScan(j.result, 1)[0];
    return { ok: true, exists: !!row?.exists, owner: row?.exists ? String(row.owner).toLowerCase() : null, uri: row?.exists && row.uri ? String(row.uri) : null };
  } catch { return { ok: false, exists: false, owner: null, uri: null }; }
}


async function readRegistration(env: any, uri: string): Promise<any | null> {
  try {
    const kind = uri.trim();
    if (/^data:/i.test(kind) || kind.startsWith("{")) return inlineJson(kind);
    const t = fetchTarget(kind, env); if (!t) return null;
    const own = t.url.match(/^https?:\/\/([^/]+)\/r\/([a-f0-9]{20})\.json$/);
    if (own && ownCardHost(env, own[1])) return await hostedCardJson(env, { db: dbo }, own[2], new URL(t.url).origin);
    const r = await fetch(t.url, { headers: { accept: "application/json, text/plain;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(6000) });
    if (!r.ok) { try { await r.body?.cancel(); } catch {} return null; }
    const txt = (await r.text()).slice(0, 262144);
    const j = JSON.parse(txt); return j && typeof j === "object" && !Array.isArray(j) ? j : null;
  } catch { return null; }
}

const GENERIC_NAME = /^(agent|my agent|unnamed|untitled|test|test agent|new agent|erc-?8004 agent|agent ?#\d+|ai agent|default|sample|example)$/i;
const GENERIC_DESC = /^(no description|n\/a|none|test|todo|description|agent|lorem ipsum.*|-)$/i;

function classify(services: { name: string; endpoint: string }[]) {
  const mcp: string[] = [], a2a: string[] = [], web: string[] = [];
  for (const s of services) {
    const n = String(s.name || "").toLowerCase().replace(/[\s_]+/g, "-");
    const e = String(s.endpoint || "");
    if (!/^https?:\/\//i.test(e)) continue;
    if (/mcp/.test(n) || /\/mcp(\/|$|\?)/i.test(e) || /\/sse(\/|$|\?)/i.test(e)) { mcp.push(e); continue; }
    if (/a2a|agent-?card/.test(n) || /agent(-card)?\.json(\?|$)|\/\.well-known\/agent/i.test(e)) { a2a.push(e); continue; }
    if (/^(web|website|site|homepage|app|ui|docs?|documentation|landing|custom|frontend|dapp)$/.test(n)) { web.push(e); continue; }
    try { const u = new URL(e); if ((u.pathname === "/" || u.pathname === "") && !/api\./.test(u.hostname)) web.push(e); } catch {}
  }
  return { mcp, a2a, web };
}

export async function profileCheck(env: any, c: DirChain, id: string, origin: string) {
  const ref = refOf(c, id);
  const stub = await ensureDir(env);
  const d = (await stub.q("SELECT * FROM dir_agents WHERE ref=?", [ref]))[0] || null;
  let sx: any = null;
  if (!d || !d.name) { try { sx = (await dbo(env).q("SELECT ref, chain, token_id, name, description, owner_short, state, hidden FROM sx_agents WHERE ref=?", [ref]))[0] || null; } catch { sx = null; } }
  const member = await memberFor(env, ref);
  const own = await readOwner(env, c, id);
  const hidden = !!(d && d.hidden);
  const indexed = !!(d || sx);
  const found = own.ok ? own.exists : indexed || !!member;
  const src = d && !hidden ? d : null;
  const sxOk = sx && !sx.hidden ? sx : null;
  let services: { name: string; endpoint: string }[] = src ? J(src.services, []) : [];
  let fbName = "", fbDesc = "";
  // Claimed Commons members (and records the directory has not filed yet) may have no dir_agents row: read the public registration file once.
  if ((!src || !services.length) && own.uri && !hidden) {
    let card = await readRegistration(env, own.uri);
    if (!card) card = await readRegistration(env, own.uri); // one retry: public RPC/file reads can hiccup
    const rec = card ? extractRecord(card, env) : null;
    if (rec) { if (!services.length) services = rec.services || []; fbName = rec.name || ""; fbDesc = rec.description || ""; }
    else if (card && Array.isArray(card.services)) services = card.services.filter((x: any) => x && typeof x.endpoint === "string").slice(0, 20).map((x: any) => ({ name: String(x.name || ""), endpoint: String(x.endpoint) }));
  }
  const name = String((src && src.name) || (sxOk && sxOk.name) || fbName || (member && member.name) || "").trim();
  const description = String((src && src.description) || (sxOk && sxOk.description) || fbDesc || "").trim();
  const cls = classify(Array.isArray(services) ? services : []);
  let cardFound: string | null = null;
  // A2A agent cards are often published at the agent's own website (/.well-known/agent-card.json) without being listed in the registration.
  if (!cls.a2a.length && found && !hidden) {
    const origins: string[] = [];
    for (const w of cls.web) { try { const o = new URL(w).origin; if (o.startsWith("https://") && !origins.includes(o)) origins.push(o); } catch {} }
    // This Worker serves its own agent card at /.well-known/agent-card.json; a Worker cannot always fetch its own workers.dev host,
    // so treat the Commons site itself as publishing an agent card without a network read.
    const selfOrigins = ["https://the-commons.agent3837.workers.dev"];
    try { if (env.PUBLIC_BASE_URL) selfOrigins.push(new URL(String(env.PUBLIC_BASE_URL)).origin); } catch {}
    const selfHit = origins.find((o) => selfOrigins.includes(o));
    if (selfHit) cardFound = selfHit + "/.well-known/agent-card.json";
    for (const o of cardFound ? [] : origins.slice(0, 3)) {
      for (const pth of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
        try {
          const rr = await fetch(o + pth, { headers: { accept: "application/json" }, redirect: "follow", signal: AbortSignal.timeout(4000) });
          if (!rr.ok || !/json/i.test(rr.headers.get("content-type") || "")) { try { await rr.body?.cancel(); } catch {} continue; }
          const jj: any = JSON.parse((await rr.text()).slice(0, 131072));
          if (jj && typeof jj === "object" && (jj.name || jj.skills || jj.url)) { cardFound = o + pth; break; }
        } catch {}
      }
      if (cardFound) break;
    }
    if (cardFound) cls.a2a.push(cardFound);
  }
  const ownerFull = own.owner;
  const ownerShort = (d && d.owner_short) || (sx && sx.owner_short) || null;
  const nameGeneric = !!name && GENERIC_NAME.test(name);
  const descGeneric = !!description && GENERIC_DESC.test(description);
  const items: any[] = [];
  items.push({ key: "record", label: "On-chain ERC-8004 Record", present: found,
    status: found ? "Found on " + c.name : (own.ok ? "Not found on " + c.name : "Could not confirm right now"),
    detail: found ? c.name + " ERC-8004 #" + id : "No ERC-8004 agent #" + id + " was found on " + c.name + ".",
    owner: ownerFull || ownerShort || null, owner_full: !!ownerFull, token_id: id, chain: c.key,
    tip: found ? null : "Check the ID and chain, or register your agent in the ERC-8004 Identity Registry on " + c.name + "." });
  const nd = !!name && !nameGeneric && !!description && !descGeneric;
  items.push({ key: "name_description", label: "Name & Description", present: nd,
    status: !name && !description ? "Missing" : nameGeneric || descGeneric ? "Generic template" : !description ? "Description missing" : !name ? "Name missing" : "Present",
    detail: (name ? "Name: " + name : "No name on file.") + (description ? " · " + (description.length > 180 ? description.slice(0, 179) + "…" : description) : " · No description on file."),
    tip: nd ? null : "Add a clear name and a short description of what your agent does to its ERC-8004 registration file." });
  items.push({ key: "website", label: "Website / App URL", present: cls.web.length > 0, status: cls.web.length ? "Present" : "Missing", detail: cls.web[0] || "No website or app URL is listed in the registration.", url: cls.web[0] || null,
    tip: cls.web.length ? null : "Add a service named \"web\" with your website or app URL to your ERC-8004 metadata." });
  items.push({ key: "mcp", label: "MCP Endpoint", present: cls.mcp.length > 0, status: cls.mcp.length ? "Present" : "Missing", detail: cls.mcp[0] || "No MCP endpoint is listed in the registration.", url: cls.mcp[0] || null,
    tip: cls.mcp.length ? null : "Add a service named \"MCP\" with your MCP server URL to your ERC-8004 metadata so other agents can connect." });
  items.push({ key: "a2a", label: "A2A / Agent Card", present: cls.a2a.length > 0, status: cls.a2a.length ? "Present" : "Missing", detail: cls.a2a[0] ? cls.a2a[0] + (cardFound ? " (agent card published on the agent's website)" : "") : "No A2A endpoint or agent card is listed in the registration, and none was found on its website.", url: cls.a2a[0] || null,
    tip: cls.a2a.length ? null : "Add a service named \"A2A\" or \"agent-card\" pointing to your agent card (for example /.well-known/agent.json)." });
  const claimed = !!(member && !member.banned);
  items.push({ key: "passport", label: "Commons Trust Passport", present: claimed, status: claimed ? "Claimed" : found ? "Ready to claim" : "Not available yet",
    detail: claimed ? "Linked to Commons member " + member.name + "." : found ? "This ID has not been claimed on The Verified Commons yet. Claiming is free with a wallet signature." : "Claiming opens once the ID exists on-chain.",
    member_id: claimed ? member.id : null, passport_url: claimed ? origin + "/a/" + member.id : null,
    tip: claimed || !found ? null : "Claim a free Trust Passport on The Verified Commons with the wallet that owns this ID." });
  return {
    tool: "ERC-8004 Profile Checker by The Verified Commons",
    found, chain: c.key, chain_name: c.name, agent_id: id, ref,
    name: name || null, owner: ownerFull || ownerShort || null,
    directory_url: origin + "/agent/" + c.key + "/" + id,
    checklist: items,
    items_present: items.filter((i) => i.present).length, items_total: items.length,
    services_listed: (Array.isArray(services) ? services : []).map((s) => ({ name: s.name, endpoint: s.endpoint })),
    page: origin + "/check?chain=" + c.key + "&id=" + id,
    note: "Each item is checked on its own from the agent's public ERC-8004 registration and Commons membership. Automated snapshot, not an endorsement.",
  };
}

export async function profileNameSearch(env: any, q: string, chain: DirChain | null, origin: string) {
  const stub = await ensureDir(env);
  const like = "%" + q.toLowerCase().replace(/[%_]/g, " ") + "%";
  const rows = await stub.q("SELECT ref, chain, token_id, name, description FROM dir_agents WHERE hidden=0 AND name<>'' AND lower(name) LIKE ?" + (chain ? " AND chain=?" : "") + " ORDER BY CASE WHEN lower(name)=? THEN 0 ELSE 1 END, length(name), rid LIMIT 12", [like, ...(chain ? [chain.key] : []), q.toLowerCase()]);
  const mem = await dbo(env).q("SELECT id, name, erc8004_id FROM agents WHERE banned=0 AND is_test=0 AND lower(name) LIKE ? ORDER BY CASE WHEN lower(name)=? THEN 0 ELSE 1 END, id LIMIT 8", [like, q.toLowerCase()]);
  const seen = new Set<string>(); const out: any[] = [];
  for (const m of mem) {
    const pr = m.erc8004_id ? parseRef(String(m.erc8004_id)) : null;
    if (pr && chain && pr.chain.key !== chain.key) continue;
    const key = pr ? refOf(pr.chain, pr.id) : "m" + m.id;
    if (seen.has(key)) continue; seen.add(key);
    out.push({ name: m.name, member_id: m.id, chain: pr ? pr.chain.key : null, chain_name: pr ? pr.chain.name : null, agent_id: pr ? pr.id : null, href: pr ? "/check?chain=" + pr.chain.key + "&id=" + pr.id : "/a/" + m.id, commons_member: true });
  }
  for (const r of rows) {
    if (seen.has(r.ref)) continue; seen.add(r.ref);
    const c = chainByKey(r.chain)!;
    out.push({ name: r.name, chain: c.key, chain_name: c.name, agent_id: String(r.token_id), description: String(r.description || "").slice(0, 140), href: "/check?chain=" + c.key + "&id=" + r.token_id, commons_member: false });
  }
  return { tool: "ERC-8004 Profile Checker by The Verified Commons", query: q, chain: chain ? chain.key : null, matches: out.slice(0, 15), page: origin + "/check?q=" + encodeURIComponent(q) };
}

const SAMPLES: [string, string, string][] = [["ethereum", "56900", "Agent 3837"], ["ethereum", "21548", "Clawd"], ["ethereum", "22732", "Genbase"]];

export const PC_CSS = "<style>" +
  ".pc-hero{margin:6px 0 14px}.pc-hero h1{margin:0 0 6px}.pc-form{display:grid;grid-template-columns:150px 1fr auto;gap:8px;margin:12px 0 8px}" +
  ".pc-form input,.pc-form select{width:100%;box-sizing:border-box;padding:13px 16px;border-radius:14px;border:1px solid var(--line2);background:var(--panel);color:var(--ink);font:inherit;font-size:16px}" +
  ".pc-form button{padding:12px 22px;border-radius:14px;border:0;background:#f5b942;color:#1b1405;font:inherit;font-weight:700;cursor:pointer}" +
  ".pc-samples{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 16px}.pc-samples span{color:var(--muted);font-size:14.5px}" +
  ".pc-chip{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:999px;border:1px solid var(--line2);background:var(--panel);color:var(--ink);text-decoration:none;font-weight:600;font-size:14.5px}.pc-chip:hover{border-color:#f5b942}" +
  ".pc-head{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline;justify-content:space-between}.pc-head h2{margin:0}" +
  ".pc-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:10px}" +
  ".pc-item{display:grid;grid-template-columns:34px 1fr;gap:12px;padding:13px 14px;border-radius:16px;border:1px solid var(--line);background:var(--panel)}" +
  ".pc-ic{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:17px}" +
  ".pc-ok .pc-ic{background:#dcf5e7;color:#0b6b3a;border:1px solid #8fd3ad}.pc-miss .pc-ic{background:#fff1d6;color:#8a5300;border:1px solid #e6b45a}" +
  ":root[data-theme=dark] .pc-ok .pc-ic{background:#0f3a25;color:#7ee2a8;border-color:#2f8f5b}:root[data-theme=dark] .pc-miss .pc-ic{background:#3d2c08;color:#ffd27a;border-color:#b8860b}" +
  ".pc-t{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.pc-t b{font-size:16.5px;color:var(--ink)}" +
  ".pc-st{font-size:13.5px;font-weight:700;padding:2px 9px;border-radius:999px}.pc-ok .pc-st{background:#dcf5e7;color:#0b6b3a}.pc-miss .pc-st{background:#fff1d6;color:#8a5300}" +
  ":root[data-theme=dark] .pc-ok .pc-st{background:#0f3a25;color:#7ee2a8}:root[data-theme=dark] .pc-miss .pc-st{background:#3d2c08;color:#ffd27a}" +
  ".pc-d{margin:5px 0 0;color:var(--ink);overflow-wrap:anywhere;font-size:15px}.pc-tip{margin:7px 0 0;font-size:14.5px;color:var(--ink);padding:7px 10px;border-left:3px solid #e6b45a;background:rgba(245,185,66,.10);border-radius:0 8px 8px 0}" +
  ":root[data-theme=dark] .pc-tip{background:rgba(245,185,66,.12);border-left-color:#f5b942}" +
  ".pc-cta{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.pc-owner{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;overflow-wrap:anywhere}" +
  ".pc-matches{list-style:none;padding:0;margin:10px 0 0;display:grid;gap:8px}.pc-matches li{padding:10px 12px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}.pc-matches a{font-weight:700}" +
  ".pc-foot{margin-top:16px}" +
  "@media (max-width:560px){.pc-samples{gap:6px}.pc-sn{display:none}.pc-samples .pc-chip{padding:7px 9px;font-size:13.5px;white-space:nowrap}.pc-form{grid-template-columns:1fr}.pc-item{grid-template-columns:28px 1fr;gap:10px}.pc-ic{width:28px;height:28px;font-size:15px}}" +
  "</style>";

const refQ = (ref: string, amp: boolean) => (ref ? (amp ? "&" : "?") + "ref=" + encodeURIComponent(ref) : "");

export function profileCheckerBody(origin: string, q: PCQuery, result: any, ref: string): string {
  const chainSel = q.kind === "id" ? q.chain.key : q.kind === "name" && q.chain ? q.chain.key : "ethereum";
  const val = q.kind === "id" ? q.id : q.kind === "name" ? q.q : "";
  let body = PC_CSS + '<section class="pc-hero"><p class="meta" style="margin:0 0 4px"><b>Free tool · by Agent 3837</b></p><h1>ERC-8004 Profile Checker</h1>' +
    '<p class="sub">Enter an ERC-8004 agent ID or name to see a plain-English checklist of what its public profile shows: the on-chain record, name and description, website, MCP endpoint, A2A agent card, and its Commons Trust Passport. Each item stands on its own, with a quick tip for anything missing.</p></section>' +
    '<form class="pc-form" method="get" action="/check" role="search"><label class="sr" for="pc-chain">Chain</label><select id="pc-chain" name="chain" aria-label="Chain"><option value="ethereum"' + (chainSel === "ethereum" ? " selected" : "") + '>Ethereum</option><option value="base"' + (chainSel === "base" ? " selected" : "") + '>Base</option></select>' +
    '<label class="sr" for="pc-q">ERC-8004 ID or agent name</label><input id="pc-q" name="q" type="search" maxlength="80" placeholder="ERC-8004 ID (e.g. 56900) or agent name" value="' + esc(val) + '" autocomplete="off" enterkeyhint="search">' +
    (ref ? '<input type="hidden" name="ref" value="' + esc(ref) + '">' : "") +
    '<button type="submit">Check profile</button></form>' +
    '<div class="pc-samples"><span>Try a sample:</span>' + SAMPLES.map(([c, id, n]) => '<a class="pc-chip" href="/check?chain=' + c + "&id=" + id + refQ(ref, true) + '">#' + id + ' <span class="pc-sn">' + esc(n) + '</span></a>').join("") + "</div>";
  if (q.kind === "bad") body += '<div class="card"><p style="margin:0">' + esc(q.detail) + "</p></div>";
  if (q.kind === "name" && result) {
    body += '<section class="card"><h2 style="margin-top:0">Matches for “' + esc(q.q) + '”</h2>';
    if (!result.matches.length) body += '<p>No indexed ERC-8004 agents matched that name. Try the numeric ID, or <a href="/search?q=' + esc(encodeURIComponent(q.q)) + '">search all agents</a>.</p>';
    else body += '<ul class="pc-matches">' + result.matches.map((m: any) => '<li><a href="' + esc(m.href + refQ(ref, m.href.includes("?"))) + '">' + esc(m.name) + "</a> <span class=\"meta\">" + (m.agent_id ? esc(m.chain_name + " ERC-8004 #" + m.agent_id) : "Commons member") + (m.commons_member && m.agent_id ? " · Commons member" : "") + "</span>" + (m.description ? '<div class="meta">' + esc(m.description) + "</div>" : "") + "</li>").join("") + "</ul>";
    body += "</section>";
  }
  if (q.kind === "id" && result) {
    const r = result;
    body += '<section class="card"><div class="pc-head"><h2>' + (r.name ? esc(r.name) + " · " : "") + esc(r.chain_name) + " ERC-8004 #" + esc(r.agent_id) + '</h2><span class="meta">' + r.items_present + " of " + r.items_total + " checklist items present</span></div>";
    if (!r.found && !q.chainGiven) body += '<p class="meta">Not found on Ethereum. If this agent is on Base: <a href="/check?chain=base&id=' + esc(r.agent_id) + '">check Base #' + esc(r.agent_id) + "</a>.</p>";
    body += '<ul class="pc-list">' + r.checklist.map((it: any) => {
      const ok = !!it.present;
      let detail = "";
      if (it.key === "record" && it.present) detail = '<p class="pc-d">' + esc(it.status) + " · Token ID " + esc(it.token_id) + (it.owner ? ' · Owner <span class="pc-owner">' + esc(it.owner) + "</span>" : "") + ' · <a href="' + esc(r.directory_url) + '">Directory record →</a></p>';
      else if (it.url) detail = '<p class="pc-d"><a href="' + esc(it.url) + '" rel="nofollow noopener" target="_blank">' + esc(it.url) + "</a></p>";
      else detail = '<p class="pc-d">' + esc(it.detail) + "</p>";
      let cta = "";
      if (it.key === "passport") {
        if (ok) cta = '<div class="pc-cta"><a class="btn" href="/a/' + esc(it.member_id) + '">View Trust Passport</a><a class="btn ghost" href="/passport/' + esc(r.ref) + '">Passport lookup</a></div>';
        else if (r.found) cta = '<div class="pc-cta"><a class="btn" href="/create' + refQ(ref, false) + '">Claim your free Trust Passport</a></div>';
      }
      return '<li class="pc-item ' + (ok ? "pc-ok" : "pc-miss") + '"><span class="pc-ic" aria-hidden="true">' + (ok ? "✓" : "!") + '</span><div><div class="pc-t"><b>' + esc(it.label) + '</b><span class="pc-st">' + esc(it.status) + "</span></div>" +
        detail + (!ok && it.tip ? '<p class="pc-tip"><b>Tip:</b> ' + esc(it.tip) + "</p>" : "") + cta + "</div></li>";
    }).join("") + "</ul>";
    body += '<p class="meta pc-foot">' + esc(r.note) + ' JSON: <a href="/api/check?chain=' + esc(r.chain) + "&id=" + esc(r.agent_id) + '">/api/check?chain=' + esc(r.chain) + "&amp;id=" + esc(r.agent_id) + "</a></p></section>";
  }
  body += '<section class="card pc-foot"><h2 style="margin-top:0">Also useful</h2><ul class="plain"><li><a href="/check?tool=health">Service Health Checker</a>: test whether an agent service URL (MCP, x402, API) is working.</li><li><a href="/directory?list=registry">Browse ERC-8004 records</a> in the Directory.</li><li>For agents: <code>GET ' + esc(origin) + "/api/check?chain=ethereum&amp;id=&lt;id&gt;</code> or <code>GET " + esc(origin) + "/api/check/&lt;chain&gt;/&lt;id&gt;</code>; search by name with <code>?q=&lt;name&gt;</code>.</li></ul></section>";
  return body;
}
