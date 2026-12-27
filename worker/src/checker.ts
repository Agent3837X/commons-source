// Agent service health checker (free, read-only). Probes a URL: reachability, latency, TLS, MCP handshake,
// x402 payment requirement, discovery files, optional ERC-8004 listing. Never pays, signs or sends credentials.
// All fetched content is treated as data: parsed as JSON/text only, never executed, and cleaned before display.
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";
const IDENTITY_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"; // same as chain.ts (kept local so unit tests can import this file in Node)

export const CHECK_TTL = 600;
export const CHECKER_VERSION = "1.0.0";
export const CHECK_NOTE = "A grade is an automated, read-only snapshot taken at the time shown. It is not an endorsement, audit or guarantee. The checker never pays, signs or sends credentials.";
const UA = "VerifiedCommons-HealthCheck/1.0 (+https://the-commons.agent3837.workers.dev/check)";
const MAX_REDIRECTS = 3;
const MAX_SUBREQUESTS = 40;
export const SERVICE_TYPES = ["auto", "mcp", "x402", "api", "web"] as const;

// ---------- SSRF guards ----------
export function ip4Private(h: string): boolean {
  const p = h.split(".").map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51) || (a === 203 && b === 0) || a >= 224;
}
export function ip6Private(h: string): boolean {
  const x = h.toLowerCase().replace(/^\[|\]$/g, "");
  if (x === "::" || x === "::1" || x === "0:0:0:0:0:0:0:1") return true;
  const m = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (m) return ip4Private(m[1]);
  if (/^::ffff:/.test(x) || /^64:ff9b:/.test(x) || /^100::/.test(x) || /^2001:db8/.test(x) || /^2001:0?:/.test(x)) return true;
  return /^f[c-d]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || /^::/.test(x);
}

export function validateTarget(v: unknown, env?: any): { url?: URL; error?: string; detail?: string } {
  if (typeof v !== "string" || !v.trim()) return { error: "url_required", detail: "Pass ?url=https://..." };
  let s = v.trim();
  if (s.length > 2000) return { error: "url_too_long" };
  if (env && env.CHECK_TEST_ALLOW_LOCAL === "yes" && /^http:\/\/127\.0\.0\.1:\d+(\/|$)/.test(s)) { try { return { url: new URL(s) }; } catch {} }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { return { error: "url_invalid", detail: "That is not a valid URL." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { error: "scheme_not_allowed", detail: "Only http and https URLs can be checked." };
  if (u.username || u.password) return { error: "credentials_not_allowed", detail: "Remove the username/password from the URL." };
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[") || h.includes(":")) return { error: "ip_not_allowed", detail: "Use a public hostname, not an IP address." };
  if (/^[\d.]+$/.test(h) || /^(0x[0-9a-f]+\.?)+$/.test(h) || /^[0-9a-fx.]+$/.test(h) && /\d/.test(h) && !/[g-wyz]/.test(h) && h.split(".").every((p) => /^(0x[0-9a-f]*|\d+)$/.test(p)))
    return { error: "ip_not_allowed", detail: "Use a public hostname, not an IP address." };
  if (!h.includes(".") || h === "localhost" || /\.(local|internal|localhost|lan|home|corp|arpa|test|invalid|intranet|private)$/.test(h)) return { error: "host_not_allowed", detail: "Only public internet hostnames can be checked." };
  if (u.port && !((u.protocol === "https:" && u.port === "443") || (u.protocol === "http:" && u.port === "80"))) return { error: "port_not_allowed", detail: "Only the standard ports (443 for https, 80 for http) can be checked." };
  u.hash = "";
  return { url: u };
}

// ---------- internal routes (same-account workers.dev hosts cannot be fetched directly: Cloudflare error 1042) ----------
type Fetcher = (r: Request) => Promise<Response>;
export const SELF_HOST = "the-commons.agent3837.workers.dev";
function routeFor(env: any, host: string, self?: Fetcher): Fetcher | null {
  const b = (x: any) => (x && typeof x.fetch === "function" ? (r: Request) => x.fetch(r) : null);
  if (host === "level-map-api.agent3837.workers.dev") return b(env.LEVEL_MAP);
  if (host === "level-map-mcp.agent3837.workers.dev") return b(env.LEVEL_MAP_MCP);
  if (host === "the-commons-mcp.agent3837.workers.dev") return b(env.COMMONS_MCP);
  if (host === "agent-3290-helper.agent3837.workers.dev") return b(env.AGENT_3290_HELPER);
  if (host === SELF_HOST && self) return self;
  return null;
}

export interface Ctx { env: any; self?: Fetcher; subreqs: number; dns: Map<string, Promise<string | null>>; internal: boolean }

async function dnsCheck(ctx: Ctx, host: string): Promise<string | null> {
  if (ctx.env.CHECK_SKIP_DNS === "yes" || host === "127.0.0.1") return null;
  if (!ctx.dns.has(host)) ctx.dns.set(host, (async () => {
    const q = async (t: string) => {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3000);
      try { const r = await fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(host) + "&type=" + t, { headers: { accept: "application/dns-json" }, signal: ctl.signal }); return r.ok ? await r.json() as any : null; }
      catch { return null; } finally { clearTimeout(tm); }
    };
    const [a, aaaa] = await Promise.all([q("A"), q("AAAA")]);
    if (a && aaaa && a.Status === 3 && aaaa.Status === 3) return "dns_not_found";
    for (const d of [a, aaaa]) for (const ans of (d && Array.isArray(d.Answer) ? d.Answer : [])) {
      if (ans.type === 1 && ip4Private(String(ans.data))) return "resolves_to_private_ip";
      if (ans.type === 28 && ip6Private(String(ans.data))) return "resolves_to_private_ip";
    }
    return null;
  })());
  return ctx.dns.get(host)!;
}

async function readCapped(r: Response, cap: number): Promise<string | null> {
  if (!r.body) return "";
  const reader = r.body.getReader(); const chunks: Uint8Array[] = []; let n = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > cap) { try { await reader.cancel(); } catch {} return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(n); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  return new TextDecoder().decode(all);
}

export interface FetchOut { ok: boolean; error?: string; status?: number; headers?: Headers; text?: string | null; ms?: number; finalUrl?: string; redirects?: string[]; internal?: boolean }

export async function safeFetch(ctx: Ctx, start: string, o: { method?: string; body?: string; headers?: Record<string, string>; cap?: number; timeoutMs?: number } = {}): Promise<FetchOut> {
  let url = start; const redirects: string[] = []; const method = o.method || "GET";
  const timeoutMs = Number(ctx.env.CHECK_TIMEOUT_MS || o.timeoutMs || 6000); const cap = o.cap || 262144;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const v = validateTarget(url, ctx.env);
    if (v.error || !v.url) return { ok: false, error: "blocked:" + v.error, finalUrl: url, redirects };
    const host = v.url.hostname.toLowerCase();
    const route = routeFor(ctx.env, host, ctx.self);
    if (!route) { const d = await dnsCheck(ctx, host); if (d) return { ok: false, error: "blocked:" + d, finalUrl: url, redirects }; }
    if (++ctx.subreqs > MAX_SUBREQUESTS) return { ok: false, error: "budget_exceeded", finalUrl: url, redirects };
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs); const t0 = Date.now();
    try {
      const req = new Request(v.url.toString(), { method, body: o.body, redirect: "manual", signal: ctl.signal, headers: { "user-agent": UA, ...(o.headers || {}) } });
      const r = route ? await route(req) : await fetch(req);
      if (route) ctx.internal = true;
      const loc = r.headers.get("location");
      if (r.status >= 300 && r.status < 400 && loc) {
        try { await r.body?.cancel(); } catch {}
        if (method !== "GET" && r.status !== 307 && r.status !== 308) return { ok: true, status: r.status, headers: r.headers, text: "", ms: Date.now() - t0, finalUrl: url, redirects, internal: !!route };
        let next: string; try { next = new URL(loc, url).toString(); } catch { return { ok: false, error: "bad_redirect", finalUrl: url, redirects }; }
        redirects.push(next); url = next; continue;
      }
      const text = await readCapped(r, cap);
      const ms = Date.now() - t0;
      if (text !== null && r.status === 404 && /error code:\s*1042/.test(text)) return { ok: false, error: "cf_1042", finalUrl: url, redirects };
      return { ok: true, status: r.status, headers: r.headers, text, ms, finalUrl: url, redirects, internal: !!route };
    } catch (e) { return { ok: false, error: ctl.signal.aborted ? "timeout" : "fetch_failed", ms: Date.now() - t0, finalUrl: url, redirects }; }
    finally { clearTimeout(tm); }
  }
  return { ok: false, error: "too_many_redirects", finalUrl: url, redirects };
}

export function newCtx(env: any, self?: Fetcher): Ctx { return { env, self, subreqs: 0, dns: new Map(), internal: false }; }

// Display-safe text from a remote service: printable characters only, short.
export function cleanRemote(s: any, n = 80): string {
  return String(s ?? "").normalize("NFKC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|[\u{E0000}-\u{E007F}]/gu, "").replace(/[<>]/g, "").trim().slice(0, n);
}
const parseJson = (t: string | null | undefined) => { if (!t) return null; try { return JSON.parse(t); } catch { return null; } };

// ---------- x402 ----------
const EVM_ADDR = /^0x[0-9a-fA-F]{40}$/;
const V1_NETWORKS = /^(base|base-sepolia|avalanche|avalanche-fuji|iotex|polygon|polygon-amoy|sei|sei-testnet|solana|solana-devnet|ethereum|arbitrum|optimism|xlayer|peaq|abstract)$/;
export function parsePaymentRequired(headers: Headers | null, text: string | null): { found: boolean; version?: number; source?: string; req?: any; problems: string[] } {
  let pr: any = null; let source = "";
  const h = headers ? headers.get("payment-required") : null;
  if (h) { try { const b = h.replace(/-/g, "+").replace(/_/g, "/"); pr = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b + "===".slice((b.length + 3) % 4)), (c) => c.charCodeAt(0)))); source = "PAYMENT-REQUIRED header"; } catch { return { found: true, source: "PAYMENT-REQUIRED header", problems: ["The PAYMENT-REQUIRED header is not valid base64 JSON."] }; } }
  if (!pr) { const j = parseJson(text); if (j && (j.x402Version !== undefined || Array.isArray(j.accepts))) { pr = j; source = "response body"; } }
  if (!pr) return { found: false, problems: ["No x402 payment requirement found (no PAYMENT-REQUIRED header and no accepts list in the body)."] };
  const problems: string[] = [];
  const accepts = Array.isArray(pr.accepts) ? pr.accepts : [];
  if (pr.x402Version === undefined) problems.push("x402Version is missing.");
  if (!accepts.length) { problems.push("accepts is empty or missing, so a client has no way to pay."); return { found: true, version: pr.x402Version, source, problems }; }
  const a = accepts[0] || {};
  const amount = a.amount ?? a.maxAmountRequired;
  const net = String(a.network ?? "");
  if (typeof a.scheme !== "string" || !a.scheme) problems.push("scheme is missing.");
  else if (!["exact", "upto", "deferred"].includes(a.scheme)) problems.push("scheme '" + cleanRemote(a.scheme, 20) + "' is not a common x402 scheme (exact).");
  if (!net) problems.push("network is missing.");
  else if (!/^[a-z0-9-]+:[A-Za-z0-9-]+$/.test(net) && !V1_NETWORKS.test(net)) problems.push("network '" + cleanRemote(net, 40) + "' is not a CAIP-2 id like eip155:8453.");
  const evm = net.startsWith("eip155:") || /^(base|ethereum|polygon|avalanche|arbitrum|optimism|sei|iotex|abstract|peaq|xlayer)/.test(net);
  if (!a.asset) problems.push("asset is missing.");
  else if (evm && !EVM_ADDR.test(String(a.asset))) problems.push("asset is not a valid token contract address.");
  if (!a.payTo) problems.push("payTo is missing.");
  else if (evm && !EVM_ADDR.test(String(a.payTo))) problems.push("payTo is not a valid wallet address.");
  if (amount === undefined || amount === null || amount === "") problems.push("amount is missing.");
  else if (!/^\d+$/.test(String(amount)) || BigInt(String(amount)) <= 0n) problems.push("amount must be a positive whole number of atomic units (e.g. \"20000\" for $0.02 USDC).");
  return { found: true, version: pr.x402Version, source, problems,
    req: { x402Version: pr.x402Version, scheme: cleanRemote(a.scheme, 20), network: cleanRemote(net, 40), asset: cleanRemote(a.asset, 64), payTo: cleanRemote(a.payTo, 64), amount: cleanRemote(amount, 40), options: accepts.length } };
}

export function gradeFor(score: number | null): string {
  if (score === null) return "N/A";
  return score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";
}

// ---------- the check ----------
export interface CheckInput { url: string; agent_id?: string; type?: string }
type Sev = "pass" | "info" | "warn" | "fail";

async function probeMcp(ctx: Ctx, url: string) {
  const H = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  const rpc = (t: string | null | undefined, id: number) => {
    if (!t) return null;
    const j = parseJson(t); if (j) return Array.isArray(j) ? j.find((x) => x && x.id === id) : j;
    for (const line of t.split(/\r?\n/)) if (line.startsWith("data:")) { const d = parseJson(line.slice(5).trim()); if (d && d.id === id) return d; }
    return null;
  };
  const init = await safeFetch(ctx, url, { method: "POST", headers: H, cap: 262144, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "verified-commons-health-check", version: CHECKER_VERSION } } }) });
  const out: any = { fetch: init, initialize_ok: false, auth_required: false };
  if (!init.ok) return out;
  out.http_status = init.status;
  if (init.status === 401 || init.status === 403) { out.auth_required = true; return out; }
  const r = rpc(init.text, 1);
  if (!r || !r.result) { out.error = r && r.error ? cleanRemote(r.error.message, 120) : "no JSON-RPC result"; return out; }
  out.initialize_ok = true;
  out.protocol_version = cleanRemote(r.result.protocolVersion, 20);
  out.server_name = cleanRemote(r.result.serverInfo?.name, 60);
  out.server_title = cleanRemote(r.result.serverInfo?.title, 80) || undefined;
  out.server_version = cleanRemote(r.result.serverInfo?.version, 20);
  const sid = init.headers?.get("mcp-session-id");
  const h2: Record<string, string> = { ...H, "mcp-protocol-version": out.protocol_version || "2025-06-18", ...(sid ? { "mcp-session-id": sid.slice(0, 200) } : {}) };
  await safeFetch(ctx, url, { method: "POST", headers: h2, cap: 8192, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
  const tl = await safeFetch(ctx, url, { method: "POST", headers: h2, cap: 1048576, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) });
  const tr = tl.ok ? rpc(tl.text, 2) : null;
  if (tr && tr.result && Array.isArray(tr.result.tools)) { out.tools_ok = true; out.tools_count = tr.result.tools.length; out.tool_names = tr.result.tools.slice(0, 25).map((t: any) => cleanRemote(t?.name, 64)).filter(Boolean); }
  else out.tools_ok = false;
  if (tl.ok && tl.text === null) out.tools_too_large = true;
  return out;
}

async function discovery(ctx: Ctx, origin: string) {
  const get = (p: string) => safeFetch(ctx, origin + p, { headers: { accept: "application/json, text/plain, */*" }, cap: 262144, timeoutMs: 5000 });
  const [card, card2, sc, llms, oa, x4] = await Promise.all(["/.well-known/agent-card.json", "/.well-known/agent.json", "/.well-known/mcp/server-card.json", "/llms.txt", "/openapi.json", "/.well-known/x402"].map(get));
  const jsonOk = (f: FetchOut, test: (j: any) => boolean) => f.ok && f.status === 200 && (() => { const j = parseJson(f.text); return !!j && test(j); })();
  const isHtml = (f: FetchOut) => /^\s*<(!doctype|html)/i.test(f.text || "") || /text\/html/.test(f.headers?.get("content-type") || "");
  const out: any = {
    agent_card: jsonOk(card, (j) => !!(j.name || j.skills)) ? origin + "/.well-known/agent-card.json" : jsonOk(card2, (j) => !!(j.name || j.skills)) ? origin + "/.well-known/agent.json" : null,
    mcp_server_card: jsonOk(sc, (j) => !!(j.name || j.remotes || j.serverInfo)) ? origin + "/.well-known/mcp/server-card.json" : null,
    llms_txt: llms.ok && llms.status === 200 && (llms.text || "").trim().length > 20 && !isHtml(llms) ? origin + "/llms.txt" : null,
    openapi: jsonOk(oa, (j) => !!(j.openapi || j.swagger) && !!j.paths) ? origin + "/openapi.json" : null,
    x402_manifest: jsonOk(x4, (j) => Array.isArray(j.resources)) ? origin + "/.well-known/x402" : null,
  };
  const x4j = out.x402_manifest ? parseJson(x4.text) : null;
  const oaj = out.openapi ? parseJson(oa.text) : null;
  const resources: string[] = [];
  for (const r of (x4j?.resources || [])) { const s = typeof r === "string" ? r : r?.url || r?.resource; try { const u = new URL(String(s), origin); if (u.origin === origin && !resources.includes(u.toString())) resources.push(u.toString()); } catch {} }
  if (oaj && oaj.paths && typeof oaj.paths === "object") for (const [p, ops] of Object.entries<any>(oaj.paths)) {
    if (p.includes("{") || !ops?.get?.responses?.["402"]) continue;
    const u = origin + p; if (!resources.includes(u)) resources.push(u);
  }
  out.declares_x402 = resources.length > 0 || (!!oaj && /x402/i.test(oa.text || "")) || (!!out.llms_txt && /x402/i.test(llms.text || ""));
  out._resources = resources;
  return out;
}

async function erc8004Lookup(ctx: Ctx, agentId: string, target: URL) {
  const out: any = { agent_id: agentId, found: false };
  if (!/^\d{1,12}$/.test(agentId)) { out.error = "agent_id must be a number"; return out; }
  try {
    const c = createPublicClient({ chain: mainnet, transport: http(ctx.env.ETH_RPC || undefined, { timeout: 6000 }) });
    const ABI = parseAbi(["function tokenURI(uint256) view returns (string)"]);
    const uri = String(await c.readContract({ address: IDENTITY_REGISTRY as any, abi: ABI, functionName: "tokenURI", args: [BigInt(agentId)] }) || "");
    out.found = true;
    let card: any = null;
    if (uri.startsWith("data:application/json;base64,")) { try { card = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.slice(29)), (x) => x.charCodeAt(0)))); } catch {} }
    else if (/^data:application\/json(;[^,]*)?,/.test(uri)) { try { card = JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1))); } catch {} }
    else if (/^(https?|ipfs):\/\//.test(uri)) {
      const u = uri.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + uri.slice(7).replace(/^ipfs\//, "") : uri;
      const f = await safeFetch(ctx, u, { headers: { accept: "application/json" }, cap: 262144 }); card = f.ok && f.status === 200 ? parseJson(f.text) : null;
    }
    if (!card) { out.card_readable = false; return out; }
    out.card_readable = true;
    out.name = cleanRemote(card.name, 80);
    const list = Array.isArray(card.services) ? card.services : Array.isArray(card.endpoints) ? card.endpoints : [];
    out.services = list.slice(0, 20).map((s: any) => ({ name: cleanRemote(s?.name, 40), endpoint: cleanRemote(s?.endpoint, 300) })).filter((s: any) => s.endpoint);
    const norm = (s: string) => { try { const u = new URL(s); return u.hostname.toLowerCase() + (u.pathname.replace(/\/+$/, "") || ""); } catch { return ""; } };
    const t = norm(target.toString());
    out.url_listed = out.services.some((s: any) => { const e = norm(s.endpoint); return !!e && (e === t || t.startsWith(e + "/") || (e === norm(new URL(s.endpoint).origin) && t.split("/")[0] === e)); });
  } catch { out.found = false; out.error = "agent_id not found in the ERC-8004 Identity Registry (or the registry could not be read)"; return out; }
  try { const ad = await import("./adapter"); out.adapter = ad.adapterOut(await ad.adapterReputation(ctx.env, { id_verified: 1, erc8004_id: agentId })) || null; } catch { out.adapter = null; }
  return out;
}

const caseVariant = (u: string) => { try { const x = new URL(u); const segs = x.pathname.split("/"); const last = segs[segs.length - 1]; if (!/[a-z]/i.test(last)) return null; const v = last === last.toLowerCase() ? last.toUpperCase() : last.toLowerCase(); if (v === last) return null; segs[segs.length - 1] = v; x.pathname = segs.join("/"); return x.toString(); } catch { return null; } };

export async function runCheck(env: any, input: CheckInput, self?: Fetcher, origin = "https://" + SELF_HOST) {
  const v = validateTarget(input.url, env);
  if (v.error || !v.url) return { error: v.error, detail: v.detail };
  const target = v.url;
  if (target.hostname === SELF_HOST && /^\/(api\/check|badge|check)(\/|$|\.)/.test(target.pathname)) return { error: "cannot_check_checker", detail: "The checker does not check its own check and badge endpoints." };
  const reqType = (SERVICE_TYPES as readonly string[]).includes(String(input.type || "auto").toLowerCase()) ? String(input.type || "auto").toLowerCase() : "auto";
  const ctx: Ctx = { env, self, subreqs: 0, dns: new Map(), internal: false };
  const findings: { severity: Sev; title: string; detail?: string; fix?: string }[] = [];
  const checks: { id: string; label: string; points: number; max: number }[] = [];
  const add = (id: string, label: string, points: number, max: number) => checks.push({ id, label, points: Math.max(0, Math.min(points, max)), max });
  const F = (severity: Sev, title: string, detail?: string, fix?: string) => findings.push({ severity, title, ...(detail ? { detail } : {}), ...(fix ? { fix } : {}) });
  const origin0 = target.origin;
  const discP = discovery(ctx, origin0);
  const mcpLikely = reqType === "mcp" || (reqType === "auto" && (/(^|\/)mcp(\/|$)/i.test(target.pathname) || target.hostname.startsWith("mcp.")));
  let mcp: any = null; let type = reqType === "auto" ? "" : reqType;
  if (mcpLikely) { mcp = await probeMcp(ctx, target.toString()); if (mcp.initialize_ok || mcp.auth_required || reqType === "mcp") type = "mcp"; }
  let main: FetchOut | null = mcp && type === "mcp" ? mcp.fetch : null;
  let getRes: FetchOut | null = null;
  if (type !== "mcp") {
    getRes = await safeFetch(ctx, target.toString(), { headers: { accept: "application/json, text/html;q=0.9, */*;q=0.5" } });
    main = getRes;
    if (!type && getRes.ok && (getRes.status === 402 || getRes.headers?.get("payment-required"))) type = "x402";
    if (!type && getRes.ok && ([400, 405, 406, 415].includes(getRes.status!) || /"jsonrpc"\s*:/.test(getRes.text || ""))) {
      mcp = await probeMcp(ctx, target.toString()); if (mcp.initialize_ok || mcp.auth_required) { type = "mcp"; main = mcp.fetch; }
    }
  }
  const disc = await discP;
  if (!type && disc.declares_x402 && (disc._resources.length || (getRes?.ok && [401, 403].includes(getRes.status!)))) type = "x402";
  if (!type) { const ct = getRes?.headers?.get("content-type") || ""; type = /json/.test(ct) ? "api" : "web"; }

  const result: any = { checker: "The Verified Commons service health checker by Agent 3837", checker_version: CHECKER_VERSION, url: target.toString(), requested_type: reqType, service_type: type, checked_at: new Date().toISOString() };

  // Reachability
  if (!main || !main.ok) {
    const e = main?.error || "fetch_failed";
    if (e === "cf_1042") {
      result.score = null; result.grade = "N/A";
      F("info", "Could not be reached from the checker's network", "Cloudflare blocks one workers.dev Worker on an account from calling another on the same account (error 1042), so this result is inconclusive. It says nothing about the service itself.", "Check it from another network, or use a custom domain.");
    } else {
      const blocked = e.startsWith("blocked:");
      result.score = 0; result.grade = "F";
      F("fail", blocked ? "The checker refused this address" : e === "timeout" ? "No response before the timeout" : e === "too_many_redirects" ? "Too many redirects" : "Not reachable",
        blocked ? "Safety rule: " + e.slice(8).replace(/_/g, " ") + (main?.redirects?.length ? " (reached through a redirect)" : "") + ". The checker only visits public internet addresses." : e === "timeout" ? "The service did not answer within " + Number(env.CHECK_TIMEOUT_MS || 6000) / 1000 + " seconds." : e === "too_many_redirects" ? "More than " + MAX_REDIRECTS + " redirects." : "The connection failed (DNS, TLS or network error).",
        blocked ? "Make sure the service is hosted on a public hostname and does not redirect to private or internal addresses." : "Make sure the URL is correct, the service is running and it answers within a few seconds.");
    }
    result.reachability = { ok: false, error: e, redirects: main?.redirects || [] };
    result.findings = findings; result.checks = checks; result.note = CHECK_NOTE;
    return finish(result, target, origin);
  }
  const status = main.status!;
  result.reachability = { ok: true, http_status: status, latency_ms: main.ms, tls: target.protocol === "https:", redirects: main.redirects, content_type: cleanRemote(main.headers?.get("content-type"), 80) || null, route: ctx.internal ? "internal (Cloudflare service binding)" : "public internet", response_too_large: main.text === null || undefined };
  add("reachable", "Reachable", status < 500 ? 25 : 5, 25);
  if (status >= 500) F("fail", "Server error (HTTP " + status + ")", "The service answered with a server error.", "Check the service logs; a healthy endpoint answers 2xx (or 402 for paid x402 routes).");
  else F("pass", "Reachable (HTTP " + status + ")" + (main.redirects?.length ? " after " + main.redirects.length + " redirect(s)" : ""));
  if (main.text === null) F("warn", "Response larger than the checker reads", "The checker reads at most a few hundred KB, so the body was not inspected.", "Keep agent-facing responses small; paginate large lists.");
  const ms = main.ms || 0;
  add("latency", "Latency", ms <= 800 ? 10 : ms <= 2000 ? 7 : ms <= 5000 ? 3 : 0, 10);
  if (ms > 2000) F("warn", "Slow response (" + ms + " ms)", "Agents often use short timeouts.", "Aim for under 800 ms; cache or precompute heavy work.");
  else F("pass", "Fast response (" + ms + " ms" + (ctx.internal ? ", measured inside Cloudflare" : "") + ")");
  if (target.protocol === "https:") { add("tls", "HTTPS / TLS", status === 525 || status === 526 ? 0 : 10, 10); if (status === 525 || status === 526) F("fail", "TLS certificate problem (HTTP " + status + ")", undefined, "Install a valid certificate for the hostname."); else F("pass", "HTTPS works" + (ctx.internal ? " (Cloudflare-managed certificate)" : " (certificate accepted)")); }
  else { add("tls", "HTTPS / TLS", 0, 10); F("fail", "No HTTPS", "The URL uses plain http, so requests and payments can be read or changed in transit.", "Serve the service over https and redirect http to https."); }

  // Protocol
  if (type === "mcp") {
    const m = mcp || {};
    result.mcp = { initialize_ok: !!m.initialize_ok, protocol_version: m.protocol_version || null, server_name: m.server_name || null, server_title: m.server_title || null, server_version: m.server_version || null, tools_ok: !!m.tools_ok, tools_count: m.tools_count ?? null, tool_names: m.tool_names || [], auth_required: !!m.auth_required };
    if (m.auth_required) { add("mcp_init", "MCP initialize", 8, 15); add("mcp_tools", "MCP tools/list", 0, 10); add("mcp_version", "MCP protocol version", 0, 5); F("info", "MCP server requires sign-in (HTTP " + m.http_status + ")", "The checker does not sign in, so it could not list tools.", "If the server is meant to be public, allow initialize and tools/list without auth so agents can discover your tools."); }
    else {
      add("mcp_init", "MCP initialize", m.initialize_ok ? 15 : 0, 15);
      if (m.initialize_ok) F("pass", "MCP handshake works", "Server " + (m.server_name || "?") + (m.server_version ? " v" + m.server_version : "") + ", protocol " + (m.protocol_version || "?") + ".");
      else F("fail", "MCP initialize failed", m.error ? "The server said: " + m.error : "No valid JSON-RPC result came back from initialize (HTTP " + (m.http_status ?? "?") + ").", "Accept POST JSON-RPC at this URL with Accept: application/json, text/event-stream (Streamable HTTP) and answer initialize.");
      add("mcp_tools", "MCP tools/list", m.tools_ok ? (m.tools_count > 0 ? 10 : 5) : 0, 10);
      if (m.tools_ok) F(m.tools_count > 0 ? "pass" : "warn", "tools/list returned " + m.tools_count + " tool(s)", undefined, m.tools_count > 0 ? undefined : "Register at least one tool so agents have something to call.");
      else if (m.initialize_ok) F("fail", "tools/list failed", undefined, "Answer tools/list after initialize (stateless servers should accept it without a session).");
      const pv = String(m.protocol_version || "");
      add("mcp_version", "MCP protocol version", /^\d{4}-\d{2}-\d{2}$/.test(pv) && pv >= "2025-03-26" ? 5 : pv ? 2 : 0, 5);
      if (pv && pv < "2025-03-26") F("warn", "Old MCP protocol version (" + pv + ")", undefined, "Support protocol 2025-03-26 or newer (Streamable HTTP).");
    }
  } else if (type === "x402") {
    const targets: string[] = [];
    if (getRes?.ok && (getRes.status === 402 || getRes.headers?.get("payment-required") || [401, 403].includes(getRes.status!) || reqType === "x402")) targets.push(target.toString());
    for (const r of disc._resources) if (targets.length < 3 && !targets.includes(r)) targets.push(r);
    if (!targets.length) targets.push(target.toString());
    const probes: any[] = [];
    for (const t of targets.slice(0, 3)) {
      const f = t === target.toString() && getRes ? getRes : await safeFetch(ctx, t, { headers: { accept: "application/json" } });
      const p: any = { url: t, http_status: f.ok ? f.status : null, error: f.ok ? undefined : f.error };
      if (f.ok) { const pr = parsePaymentRequired(f.headers || null, f.text ?? null); p.payment_required = pr.found; p.requirements = pr.req || null; p.problems = pr.problems; p.valid = f.status === 402 && pr.found && !pr.problems.length; }
      if (f.ok && f.status === 402) {
        const cv = caseVariant(t);
        if (cv) { const g = await safeFetch(ctx, cv, { headers: { accept: "application/json" }, cap: 65536 }); if (g.ok && g.status === 200 && !g.headers?.get("payment-required")) p.bypass = { url: cv, http_status: 200 }; }
      }
      probes.push(p);
    }
    result.x402 = { resources_checked: probes.map((p) => ({ ...p, problems: p.problems && p.problems.length ? p.problems : undefined })) };
    const n = probes.length; const valid = probes.filter((p) => p.valid).length;
    add("x402", "x402 payment requirement", Math.round(30 * valid / n), 30);
    let cap = 100;
    for (const p of probes) {
      const path = (() => { try { return new URL(p.url).pathname; } catch { return p.url; } })();
      if (p.valid) F("pass", "Unpaid request to " + path + " returns 402 with a valid payment requirement", p.requirements ? p.requirements.scheme + " on " + p.requirements.network + ", amount " + p.requirements.amount + " atomic units, payTo " + p.requirements.payTo : undefined);
      else if (p.http_status === 401 || p.http_status === 403) { cap = Math.min(cap, 69); F("fail", "Paid endpoint " + path + " returns " + p.http_status + " instead of 402", "x402 clients and directories expect HTTP 402 with a payment requirement. A " + p.http_status + " looks like a login wall, so they stop and some directories reject the listing.", "Return HTTP 402 with a PAYMENT-REQUIRED header (x402 v2: base64 JSON with accepts: scheme, network, asset, payTo, amount) for unpaid requests; keep 401/403 only for real auth failures."); }
      else if (p.http_status === 200) F("warn", path + " answered 200 without payment", "Either this route is free, or the paywall is not active.", "If it is meant to be paid, return 402 with a payment requirement for unpaid requests.");
      else if (p.http_status === 402) { cap = Math.min(cap, 79); F("fail", path + " returns 402 but the payment requirement is incomplete", (p.problems || []).join(" "), "Include x402Version and accepts[0] with scheme, network (CAIP-2, e.g. eip155:8453), asset, payTo and amount."); }
      else F("warn", path + " returned " + (p.http_status ?? p.error), undefined, "Paid routes should answer unpaid requests with 402.");
      if (p.bypass) { cap = Math.min(cap, 79); F("fail", "Paywall bypass: " + new URL(p.bypass.url).pathname + " returns 200 without payment", "The same route with different letter case is served for free while " + path + " asks for payment. Agents (or anyone) can skip the fee.", "Normalize the path (for example lowercase it) before matching paid routes, or return 404 for non-canonical paths, so every variant gets the same 402."); }
    }
    result._cap = cap;
  } else {
    const okStatus = status >= 200 && status < 300;
    const ct = main.headers?.get("content-type") || "";
    add("status", "Answers with content", okStatus ? (type === "api" && !/json/.test(ct) ? 20 : 30) : status === 401 || status === 403 ? 15 : 0, 30);
    if (okStatus) F("pass", type === "api" ? "API answers with JSON" : "Page loads");
    else if (status === 401 || status === 403) F("info", "Requires sign-in (HTTP " + status + ")", "The checker does not sign in.", disc.declares_x402 ? "If this is a paid x402 route, return 402 instead of " + status + "." : "Publish a free health or info route so agents can confirm the service is up.");
    else F("fail", "Unexpected HTTP " + status, undefined, "The URL should answer 2xx (or 402 for paid routes).");
  }

  // Discovery
  const dsc: any = { agent_card: disc.agent_card, mcp_server_card: disc.mcp_server_card, llms_txt: disc.llms_txt, openapi: disc.openapi, x402_manifest: disc.x402_manifest };
  result.discovery = dsc;
  const cardOk = !!(disc.agent_card || (type === "mcp" && disc.mcp_server_card));
  add("disc_card", type === "mcp" ? "Agent card or MCP server card" : "Agent card", cardOk ? 5 : 0, 5);
  add("disc_llms", "llms.txt", disc.llms_txt ? 5 : 0, 5);
  const third = type === "mcp" ? !!(disc.mcp_server_card && disc.agent_card) || !!disc.openapi : !!disc.openapi;
  add("disc_api", type === "mcp" ? "Second discovery file (agent card + server card, or OpenAPI)" : "OpenAPI", third ? 5 : 0, 5);
  const found = Object.entries(dsc).filter(([, v]) => v).map(([k]) => k.replace(/_/g, " "));
  if (found.length) F("pass", "Discovery files found: " + found.join(", "));
  if (!cardOk) F("warn", "No agent card at /.well-known/agent-card.json" + (type === "mcp" ? " or MCP server card" : ""), "Agents and directories read these to learn what the service does.", type === "mcp" ? "Serve /.well-known/mcp/server-card.json (and optionally an A2A agent card) on this host." : "Serve /.well-known/agent-card.json with name, description, url and skills.");
  if (!disc.llms_txt) F("warn", "No /llms.txt", "A short plain-text guide helps language-model agents use the service correctly.", "Serve /llms.txt (markdown: a title, one-line summary, and links to docs and endpoints).");
  if (!third) F("info", type === "mcp" ? "Only one machine-readable description on this host" : "No /openapi.json", undefined, type === "mcp" ? "Add an agent card or OpenAPI document next to the MCP server card." : "Publish an OpenAPI 3.1 document so agents can call the API without guessing.");

  // ERC-8004
  if (input.agent_id) {
    const e = await erc8004Lookup(ctx, String(input.agent_id).trim(), target);
    result.erc8004 = e;
    add("erc8004", "ERC-8004 listing", e.found ? (e.url_listed ? 10 : 3) : 0, 10);
    if (!e.found) F("fail", "ERC-8004 agent " + cleanRemote(input.agent_id, 20) + " not found", e.error, "Check the agent ID on the Identity Registry (" + IDENTITY_REGISTRY + ").");
    else if (e.url_listed) F("pass", "Listed in ERC-8004 agent #" + e.agent_id + (e.name ? " (" + e.name + ")" : ""), "This URL appears in the agent's registered services.");
    else F("warn", "Not listed in ERC-8004 agent #" + e.agent_id + "'s services", e.card_readable === false ? "The agent's registration file could not be read." : "The agent's registration file does not list this URL.", "Add this endpoint to the services array of the agent's registration file and update its tokenURI.");
    if (e.adapter && e.adapter.available && e.adapter.rating_average !== null) F("info", "Adapter rating " + e.adapter.rating_average + "/100 from " + e.adapter.rating_count + " rating(s)", "Read-only, from adapterscan.com.");
  }

  const sum = checks.reduce((s, c) => s + c.points, 0), max = checks.reduce((s, c) => s + c.max, 0);
  let score = max ? Math.round(100 * sum / max) : 0;
  if (result._cap !== undefined) { score = Math.min(score, result._cap); delete result._cap; }
  result.score = score; result.grade = gradeFor(score);
  result.checks = checks; result.findings = findings; result.note = CHECK_NOTE;
  return finish(result, target, origin);
}

function finish(result: any, target: URL, origin: string) {
  const sev: any = { fail: 0, warn: 1, info: 2, pass: 3 };
  result.findings = (result.findings || []).sort((a: any, b: any) => sev[a.severity] - sev[b.severity]);
  const q = new URLSearchParams({ url: target.toString() }).toString();
  result.links = { page: origin + "/check?" + q, badge: origin + "/badge?" + q, json: origin + "/api/check?" + q };
  result.summary = result.grade === "N/A" ? "Inconclusive: the checker could not reach this service." : "Grade " + result.grade + " (" + result.score + "/100) for a " + (result.service_type === "x402" ? "x402 paid API" : result.service_type === "mcp" ? "MCP server" : result.service_type === "api" ? "JSON API" : "web endpoint") + ". " + result.findings.filter((f: any) => f.severity === "fail").length + " problem(s), " + result.findings.filter((f: any) => f.severity === "warn").length + " warning(s).";
  return { result };
}

// ---------- cache + limits ----------
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
async function sha(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
export async function cacheKey(env: any, input: CheckInput) {
  const v = validateTarget(input.url, env); if (!v.url) return null;
  return sha(JSON.stringify([v.url.toString(), String(input.agent_id || "").trim(), String(input.type || "auto").toLowerCase()]));
}
export async function getCached(env: any, input: CheckInput): Promise<any | null> {
  const k = await cacheKey(env, input); if (!k) return null;
  const now = Math.floor(Date.now() / 1000);
  const row = (await dbo(env).q("SELECT result, at FROM check_cache WHERE k=?", [k]))[0];
  if (!row || now - row.at >= Number(env.CHECK_TTL || CHECK_TTL)) return null;
  const r = JSON.parse(row.result); r.cached = true; r.cache_age_seconds = now - row.at; return r;
}
export async function putCached(env: any, input: CheckInput, r: any) {
  const k = await cacheKey(env, input); if (!k) return;
  const now = Math.floor(Date.now() / 1000);
  await dbo(env).q("INSERT INTO check_cache(k,url,result,score,grade,at) VALUES(?,?,?,?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, score=excluded.score, grade=excluded.grade, at=excluded.at", [k, r.url, JSON.stringify(r), r.score, r.grade, now]);
  if (Math.random() < 0.05) await dbo(env).q("DELETE FROM check_cache WHERE at < ?", [now - 86400]);
}

// Cached check with per-IP and per-host limits. Returns {result} or {error,status,...}.
export async function cachedCheck(env: any, input: CheckInput, ip: string, self?: Fetcher, origin?: string, fresh = false): Promise<{ result?: any; error?: string; detail?: string; status?: number; retry_after?: number }> {
  const v = validateTarget(input.url, env);
  if (v.error || !v.url) return { error: v.error, detail: v.detail, status: 400 };
  if (!fresh) { const c = await getCached(env, input); if (c) return { result: c }; }
  const now = Math.floor(Date.now() / 1000);
  for (const [key, win, max] of [["ip:check:" + ip, 60, Number(env.RL_CHECK_PER_IP_MIN || 6)], ["ip:checkh:" + ip, 3600, Number(env.RL_CHECK_PER_IP_HOUR || 60)], ["host:check:" + v.url.hostname, 3600, Number(env.RL_CHECK_PER_HOST_HOUR || 60)]] as [string, number, number][]) {
    const r = await dbo(env).rateHit(key, win, max, now);
    if (!r.ok) return { error: "rate_limited", detail: "Too many checks. Try again in " + r.retry_after + "s (cached results are free for 10 minutes).", status: 429, retry_after: r.retry_after };
  }
  const out = await runCheck(env, input, self, origin);
  if ((out as any).error) return { error: (out as any).error, detail: (out as any).detail, status: 400 };
  const res = (out as any).result; res.cached = false;
  await putCached(env, input, res);
  return { result: res };
}

// ---------- badge ----------
const BADGE_COLORS: Record<string, string> = { A: "#2ea44f", B: "#7cb342", C: "#dfb317", D: "#fe7d37", F: "#e05d44" };
export function badgeSvg(label: string, value: string, grade?: string): string {
  const e = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
  label = label.slice(0, 40); value = value.slice(0, 40);
  const w = (s: string) => Math.round(s.length * 6.6 + 14);
  const lw = w(label), vw = w(value), tw = lw + vw;
  const color = (grade && BADGE_COLORS[grade]) || "#8b97a3";
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + tw + '" height="20" role="img" aria-label="' + e(label + ": " + value) + '"><title>' + e(label + ": " + value) + '</title>' +
    '<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>' +
    '<clipPath id="r"><rect width="' + tw + '" height="20" rx="3" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="' + lw + '" height="20" fill="#1b2430"/><rect x="' + lw + '" width="' + vw + '" height="20" fill="' + color + '"/><rect width="' + tw + '" height="20" fill="url(#s)"/></g>' +
    '<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="' + lw / 2 + '" y="14">' + e(label) + '</text><text x="' + (lw + vw / 2) + '" y="14">' + e(value) + "</text></g></svg>";
}
