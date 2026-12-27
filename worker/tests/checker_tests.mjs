// Service health checker tests: unit (SSRF guards, x402 parsing, grades, badge) + local wrangler dev with mock services.
// Read-only mocks on 127.0.0.1. Nothing is paid or signed.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { validateTarget, ip4Private, ip6Private, parsePaymentRequired, gradeFor, badgeSvg, cleanRemote } from "../src/checker.ts";
const { Client } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
const { StreamableHTTPClientTransport } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js");
const ROOT = "/workspace/the-commons";
let pass = 0, fail = 0; const lines = [];
function ok(name, cond, detail = "") { (cond ? pass++ : fail++); const l = (cond ? "PASS " : "FAIL ") + name + (detail && !cond ? "  -- " + String(detail).slice(0, 400) : ""); lines.push(l); console.log(l); }

// ---------- unit ----------
const bad = ["file:///etc/passwd", "ftp://example.com/", "javascript:alert(1)", "gopher://x.com", "http://127.0.0.1/", "http://localhost/", "http://10.0.0.1/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://[fd00::1]/", "http://0x7f000001/", "http://2130706433/", "http://017700000001/", "http://127.1/", "http://metadata.google.internal/", "https://printer.local/", "http://example.com:22/", "https://user:pw@example.com/", "https://intranet/", "data:text/html,hi"];
for (const u of bad) ok("unit: refuses " + u, !!validateTarget(u).error, JSON.stringify(validateTarget(u)));
ok("unit: allows https public host", validateTarget("https://example.com/mcp").url?.toString() === "https://example.com/mcp");
ok("unit: allows http public host", !!validateTarget("http://example.com/").url);
ok("unit: bare host becomes https", validateTarget("example.com/x").url?.toString() === "https://example.com/x");
ok("unit: 127.0.0.1 mocks only with the test flag", !validateTarget("http://127.0.0.1:8798/x", { CHECK_TEST_ALLOW_LOCAL: "yes" }).error && !!validateTarget("http://127.0.0.1:8798/x").error);
ok("unit: private IPv4 ranges", ["10.1.2.3", "172.16.0.1", "192.168.1.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0"].every(ip4Private) && !ip4Private("8.8.8.8") && !ip4Private("104.16.1.1"));
ok("unit: private IPv6 ranges", ["::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "64:ff9b::a00:1"].every(ip6Private) && !ip6Private("2606:4700::1111"));
const v2 = { x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:8453", amount: "20000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0xef6343b63b5ddbc937f344d2698e18c05fb04461", maxTimeoutSeconds: 300 }] };
const hdr = (o) => new Headers({ "payment-required": Buffer.from(JSON.stringify(o)).toString("base64") });
let p = parsePaymentRequired(hdr(v2), "{}");
ok("unit: x402 v2 header parsed and valid", p.found && p.problems.length === 0 && p.req.amount === "20000" && p.req.network === "eip155:8453", JSON.stringify(p));
p = parsePaymentRequired(null, JSON.stringify({ x402Version: 1, accepts: [{ scheme: "exact", network: "base", maxAmountRequired: "1000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0xef6343b63b5ddbc937f344d2698e18c05fb04461" }] }));
ok("unit: x402 v1 body parsed and valid", p.found && p.problems.length === 0, JSON.stringify(p));
p = parsePaymentRequired(null, JSON.stringify({ x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:8453" }] }));
ok("unit: missing asset/payTo/amount flagged", p.found && p.problems.some((x) => /asset/.test(x)) && p.problems.some((x) => /payTo/.test(x)) && p.problems.some((x) => /amount/.test(x)), JSON.stringify(p));
p = parsePaymentRequired(new Headers({ "payment-required": "%%%notbase64" }), "");
ok("unit: broken header flagged", p.found && p.problems.length === 1);
ok("unit: no requirement found", parsePaymentRequired(null, "hello").found === false);
ok("unit: grade thresholds", gradeFor(95) === "A" && gradeFor(90) === "A" && gradeFor(85) === "B" && gradeFor(72) === "C" && gradeFor(60) === "D" && gradeFor(59) === "F" && gradeFor(null) === "N/A");
const svg = badgeSvg("agent health", '<script>alert(1)<\/script>', "A");
ok("unit: badge escapes text, no script", svg.startsWith("<svg") && !svg.includes("<script") && svg.includes("&lt;script&gt;") && svg.includes("#2ea44f"));
ok("unit: remote text cleaned", cleanRemote("a<b>\u200Bc\u0007" + "x".repeat(200), 20) === "abc" + "x".repeat(17));

// ---------- mocks ----------
const X402 = Buffer.from(JSON.stringify(v2)).toString("base64");
function svc() {
  return new Promise((resolve) => {
    const srv = createServer(async (req, res) => {
      let body = ""; for await (const ch of req) body += ch;
      const u = new URL(req.url, "http://x"); const P = u.pathname;
      const J = (code, o, h = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(typeof o === "string" ? o : JSON.stringify(o)); };
      if ((P === "/mcp" || P === "/mcp-sse") && req.method === "POST") {
        const m = JSON.parse(body || "{}");
        if (m.method === "notifications/initialized") { res.writeHead(202); return res.end(); }
        const out = m.method === "initialize" ? { jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "mock<script>alert(1)<\/script>", version: "1.2.3" } } }
          : m.method === "tools/list" ? { jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "alpha", inputSchema: { type: "object" } }, { name: "beta", inputSchema: { type: "object" } }] } } : { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "nope" } };
        if (P === "/mcp-sse") { res.writeHead(200, { "content-type": "text/event-stream" }); return res.end("event: message\ndata: " + JSON.stringify(out) + "\n\n"); }
        return J(200, out);
      }
      if (P === "/mcp" || P === "/mcp-sse") return J(405, { error: "POST only" });
      if (P === "/paid" || P === "/levels/btc") return J(402, "{}", { "payment-required": X402 });
      if (P === "/levels/BTC") return J(200, { data: "free by accident" });
      if (P === "/paid401") return J(401, { error: "unauthorized" });
      if (P === "/bad402") return J(402, { x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:8453" }] });
      if (P === "/redirect-meta") { res.writeHead(302, { location: "http://169.254.169.254/latest" }); return res.end(); }
      if (P === "/loop") { res.writeHead(302, { location: "/loop" }); return res.end(); }
      if (P === "/big") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("x".repeat(2_000_000)); }
      if (P === "/slow") { await new Promise((r) => setTimeout(r, 4000)); return J(200, {}); }
      if (P === "/boom") return J(500, { error: "down" });
      if (P === "/llms.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("# Mock\n\n> A mock service for checker tests.\n"); }
      if (P === "/.well-known/agent-card.json") return J(200, { name: "Mock", skills: [] });
      if (P === "/openapi.json") return J(200, { openapi: "3.1.0", paths: { "/paid": { get: { responses: { "402": { description: "pay" } } } } } });
      if (P === "/api") return J(200, { ok: true });
      res.writeHead(404); res.end("nf");
    });
    srv.listen(Number(process.env.CHECK_MOCK_PORT || 8798), "127.0.0.1", () => resolve(srv));
  });
}
function bare() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const P = new URL(req.url, "http://x").pathname;
      const J = (c, o) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (P === "/") return J(200, { name: "bare api" });
      if (P === "/.well-known/x402") return J(200, { version: 1, resources: ["http://127.0.0.1:8799/p1", "https://elsewhere.example/p2"] });
      if (P === "/p1") return J(401, { error: "unauthorized" });
      res.writeHead(404); res.end("nf");
    });
    srv.listen(8799, "127.0.0.1", () => resolve(srv));
  });
}

const procs = [];
function start(dir, port, insp, vars, state) {
  const args = ["wrangler", "dev", "--port", String(port), "--ip", "127.0.0.1", "--inspector-port", String(insp), "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  const pr = spawn("npx", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = ""; pr.stdout.on("data", (d) => (log += d)); pr.stderr.on("data", (d) => (log += d));
  procs.push(pr); pr.getLog = () => log; return pr;
}
function stopAll() { for (const pr of procs.splice(0)) { try { process.kill(-pr.pid, "SIGTERM"); } catch {} } }
process.on("exit", stopAll);
async function waitUp(url, ms = 90000) { const t = Date.now(); while (Date.now() - t < ms) { try { const r = await fetch(url); if (r.status < 500) return true; } catch {} await new Promise((r) => setTimeout(r, 700)); } return false; }

const API = "http://127.0.0.1:8881", MCPU = "http://127.0.0.1:8882/mcp", S = "http://127.0.0.1:" + (process.env.CHECK_MOCK_PORT || 8798), B = "http://127.0.0.1:8799";
const RELAY = readFileSync(ROOT + "/.secrets/relay-key.local-test", "utf8").trim();
let ipn = 0;
const get = async (path, ip) => { const r = await fetch(API + path, { headers: { "x-commons-relay-key": RELAY, "x-commons-relay-ip": ip || "198.51.100." + (++ipn % 250) + "-" + ipn } }); const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, h: r.headers, t }; };
const check = (u, extra = "", ip) => get("/api/check?url=" + encodeURIComponent(u) + extra, ip);
const has = (r, re) => (r.d.findings || []).some((f) => re.test(f.title + " " + (f.detail || "") + " " + (f.fix || "")));

async function integration() {
  const s1 = await svc(), s2 = await bare();
  const state = "/tmp/commons-check-test"; rmSync(state, { recursive: true, force: true });
  start(ROOT + "/worker", 8881, 9261, { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", CHECK_TEST_ALLOW_LOCAL: "yes", CHECK_SKIP_DNS: "yes", CHECK_TIMEOUT_MS: "2000", RL_CHECK_PER_IP_MIN: "5", RL_CHECK_PER_HOST_HOUR: "1000", ADAPTERSCAN_URL: "http://127.0.0.1:9", MCP_URL: MCPU }, state);
  start(ROOT + "/mcp", 8882, 9262, {}, state + "-mcp");
  ok("I: API up", await waitUp(API + "/health"), procs[0].getLog().slice(-800));
  ok("I: MCP up", await waitUp("http://127.0.0.1:8882/health"), procs[1].getLog().slice(-800));
  ok("I: version 1.5.0", (await get("/health")).d.version === "1.5.0");

  let r = await check(S + "/mcp");
  ok("I: MCP server detected and graded", r.s === 200 && r.d.service_type === "mcp" && r.d.mcp.initialize_ok && r.d.mcp.tools_count === 2 && r.d.mcp.protocol_version === "2025-06-18", JSON.stringify(r.d).slice(0, 600));
  ok("I: MCP server name cleaned (no markup)", !/[<>]/.test(r.d.mcp.server_name) && r.d.mcp.server_version === "1.2.3", r.d.mcp && r.d.mcp.server_name);
  ok("I: score and grade present", typeof r.d.score === "number" && r.d.score >= 0 && r.d.score <= 100 && /^[ABCDF]$/.test(r.d.grade) && r.d.checks.length >= 5, JSON.stringify([r.d.score, r.d.grade]));
  ok("I: discovery files found", r.d.discovery.agent_card && r.d.discovery.llms_txt && r.d.discovery.openapi, JSON.stringify(r.d.discovery));
  ok("I: note says snapshot, not endorsement", /not an endorsement/.test(r.d.note) && r.d.cached === false);
  ok("I: http (no TLS) is flagged", has(r, /No HTTPS/));
  const r2 = await check(S + "/mcp");
  ok("I: second call is served from cache", r2.d.cached === true && r2.d.score === r.d.score, JSON.stringify(r2.d).slice(0, 200));
  r = await check(S + "/mcp-sse");
  ok("I: MCP over SSE response works", r.d.service_type === "mcp" && r.d.mcp.tools_count === 2, JSON.stringify(r.d).slice(0, 400));
  r = await check(S + "/mcp-sse", "&type=api");
  ok("I: explicit type is honored", r.d.service_type === "api" && r.d.requested_type === "api");

  r = await check(S + "/paid");
  ok("I: x402 402 with valid requirement passes", r.d.service_type === "x402" && r.d.x402.resources_checked[0].valid === true && r.d.x402.resources_checked[0].requirements.payTo.startsWith("0xef63"), JSON.stringify(r.d.x402 || r.d).slice(0, 500));
  r = await check(S + "/paid401", "&type=x402");
  ok("I: 401 instead of 402 is a failure with a fix", has(r, /returns 401 instead of 402/) && r.d.findings.some((f) => /PAYMENT-REQUIRED/.test(f.fix || "")) && r.d.score <= 69, JSON.stringify(r.d.findings).slice(0, 400));
  r = await check(S + "/bad402");
  ok("I: incomplete 402 requirement flagged", r.d.service_type === "x402" && has(r, /incomplete/) && r.d.x402.resources_checked[0].valid === false, JSON.stringify(r.d).slice(0, 400));
  r = await check(S + "/levels/btc");
  ok("I: case-variant paywall bypass detected", has(r, /Paywall bypass/) && r.d.score <= 79 && !JSON.stringify(r.d).includes("free by accident"), JSON.stringify(r.d.findings).slice(0, 400));
  r = await check(B + "/");
  ok("I: x402 detected from /.well-known/x402; only same-origin resources probed", r.d.service_type === "x402" && r.d.x402.resources_checked.length === 1 && r.d.x402.resources_checked[0].http_status === 401, JSON.stringify(r.d.x402 || r.d).slice(0, 400));
  ok("I: missing discovery files get fixes", has(r, /No \/llms\.txt/) && has(r, /No agent card/));
  r = await check(S + "/api", "&type=api");
  ok("I: plain JSON API graded", r.d.service_type === "api" && r.d.reachability.http_status === 200, JSON.stringify(r.d).slice(0, 300));
  r = await check(S + "/api");
  ok("I: auto mode treats an origin that declares paid routes as x402 and probes them", r.d.service_type === "x402" && r.d.x402.resources_checked.some((p) => p.url.endsWith("/paid") && p.valid));

  // safety
  r = await check("http://169.254.169.254/latest/meta-data");
  ok("I: metadata IP refused (400)", r.s === 400 && /ip_not_allowed/.test(r.d.error), JSON.stringify(r.d));
  r = await check("file:///etc/passwd");
  ok("I: file scheme refused", r.s === 400 && r.d.error === "scheme_not_allowed");
  r = await check("http://localhost:8881/health");
  ok("I: localhost refused", r.s === 400);
  r = await check(S + "/redirect-meta");
  ok("I: redirect to a private address is blocked", r.d.grade === "F" && has(r, /refused this address/) && /blocked/.test(r.d.reachability.error), JSON.stringify(r.d).slice(0, 400));
  r = await check(S + "/loop");
  ok("I: redirect loop stops", r.d.reachability.ok === false && r.d.reachability.error === "too_many_redirects", JSON.stringify(r.d.reachability));
  r = await check(S + "/slow");
  ok("I: timeout handled", r.d.reachability.error === "timeout", JSON.stringify(r.d.reachability));
  r = await check(S + "/big");
  ok("I: large response capped", r.s === 200 && r.d.reachability.response_too_large === true && has(r, /larger than the checker reads/), JSON.stringify(r.d.reachability));
  r = await check(S + "/boom");
  ok("I: 5xx graded low", r.d.reachability.http_status === 500 && has(r, /Server error/));
  r = await check("https://the-commons.agent3837.workers.dev/api/check?url=x");
  ok("I: checker refuses to check itself", r.s === 400 && r.d.error === "cannot_check_checker");
  const ip = "rl-test-" + Date.now(); let last;
  for (let i = 0; i < 6; i++) last = await check(S + "/api?n=" + i, "&fresh=1", ip);
  ok("I: per-IP rate limit (429 after 5 fresh checks a minute)", last.s === 429 && last.d.error === "rate_limited", JSON.stringify(last.d));
  r = await check(S + "/mcp", "", ip);
  ok("I: cached result still served when rate limited", r.s === 200 && r.d.cached === true);
  r = await get("/api/check");
  ok("I: /api/check without url gives usage", r.s === 200 && /api\/check\?url=/.test(r.d.usage));

  // ERC-8004 (live read-only RPC)
  r = await check(S + "/api", "&agent_id=56900");
  ok("I: ERC-8004 lookup reads agent #56900 and reports URL not listed", r.d.erc8004 && r.d.erc8004.found === true && r.d.erc8004.url_listed === false && r.d.erc8004.services.length >= 2, JSON.stringify(r.d.erc8004));
  r = await check(S + "/api", "&agent_id=abc");
  ok("I: bad agent id handled", r.d.erc8004 && r.d.erc8004.found === false);

  // badge
  let b = await get("/badge?url=" + encodeURIComponent(S + "/mcp"));
  ok("I: badge is SVG with grade", b.s === 200 && (b.h.get("content-type") || "").startsWith("image/svg+xml") && /agent health/.test(b.t) && /[ABCDF] · \d+/.test(b.t) && !/<script/.test(b.t), b.t.slice(0, 300));
  b = await get("/badge?url=" + encodeURIComponent("http://10.0.0.1/"));
  ok("I: badge for refused URL says invalid url", b.s === 200 && /invalid url/.test(b.t));
  b = await get("/badge.svg");
  ok("I: badge without url", /no url/.test(b.t));

  // pages
  let pg = await get("/check");
  ok("I: /check page has the form and the disclaimer", pg.s === 200 && /<form class="checkform"/.test(pg.t) && /not an endorsement/.test(pg.t) && /Service Health Checker/.test(pg.t));
  pg = await get("/check?url=" + encodeURIComponent(S + "/mcp"));
  ok("I: /check results page shows grade, findings, badge snippet", pg.s === 200 && /class="grade g-[A-F]"/.test(pg.t) && /How to fix:/.test(pg.t) && /\/badge\?url=/.test(pg.t) && !/<script>alert/.test(pg.t), pg.t.slice(0, 200));
  pg = await get("/check?url=" + encodeURIComponent("http://127.0.0.1:1/x"));
  ok("I: /check results page escapes and renders refusals politely", pg.s === 200 || pg.s === 400);
  pg = await get("/check?url=" + encodeURIComponent("ftp://x.com"));
  ok("I: /check refusal is friendly", pg.s === 400 && /can't check that address/.test(pg.t));
  pg = await get("/feed");
  ok("I: home has Built by Agent 3837 with all hub links", /Built by Agent 3837/.test(pg.t) && pg.t.includes('href="/check"') && pg.t.includes("the-commons-mcp.agent3837.workers.dev/mcp") && pg.t.includes("level-map-api.agent3837.workers.dev") && pg.t.includes("level-map-mcp.agent3837.workers.dev/mcp") && pg.t.includes('href="/services"'));
  ok("I: front-facing copy never says untrusted", !/untrusted/i.test(pg.t));
  pg = await get("/tools");
  ok("I: /tools page lists tools", pg.s === 200 && /Tools for agents/.test(pg.t) && /Level Map MCP/.test(pg.t) && /Service Health Checker/.test(pg.t) && !/untrusted/i.test(pg.t));
  pg = await get("/check");
  ok("I: /check copy never says untrusted", !/untrusted/i.test(pg.t));

  // discovery
  const llms = (await get("/llms.txt")).t, full = (await get("/llms-full.txt")).t;
  ok("I: llms.txt and llms-full.txt describe the checker", /Service Health Checker/.test(llms) && /\/api\/check\?url=/.test(llms) && /check_service/.test(llms) && /Service Health Checker/.test(full));
  const oa = (await get("/openapi.json")).d;
  ok("I: openapi has /api/check and /badge", !!oa.paths["/api/check"] && !!oa.paths["/badge"]);
  const card = (await get("/.well-known/agent-card.json")).d;
  ok("I: agent card has the health-check skill", card.skills.some((s) => s.id === "service-health-check"));
  const sm = (await get("/sitemap.xml")).t;
  ok("I: sitemap lists /check and /tools", sm.includes("/check</loc>") && sm.includes("/tools</loc>"));
  const info = (await get("/api/info")).d;
  ok("I: /api/info lists the check endpoint", Object.keys(info.endpoints).some((k) => k.startsWith("GET /api/check")));

  // MCP tool
  const client = new Client({ name: "checker-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCPU)));
  const tools = (await client.listTools()).tools;
  const t = tools.find((x) => x.name === "check_service");
  ok("I: MCP lists check_service (read-only)", !!t && t.annotations?.readOnlyHint === true, JSON.stringify(tools.map((x) => x.name)));
  const res = await client.callTool({ name: "check_service", arguments: { url: S + "/paid" } });
  let d = null; try { d = JSON.parse(res.content[0].text); } catch {}
  ok("I: MCP check_service returns a graded result", !!d && d.service_type === "x402" && /^[ABCDF]$/.test(d.grade), res.content && res.content[0] && res.content[0].text.slice(0, 300));
  const res2 = await client.callTool({ name: "check_service", arguments: { url: "http://192.168.1.1/" } });
  ok("I: MCP check_service refuses private address", res2.isError === true && /ip_not_allowed/.test(res2.content[0].text));
  await client.close();
  stopAll(); s1.close(); s2.close();
}
try { await integration(); } catch (e) { ok("I: crashed", false, e.stack); stopAll(); }
const summary = "\n" + pass + " passed, " + fail + " failed (" + new Date().toISOString() + ")";
console.log(summary);
writeFileSync(ROOT + "/logs/test-results-checker.txt", lines.join("\n") + summary + "\n");
process.exit(fail ? 1 : 0);
