// Trust Passport tests: unit (input parsing, layer status, GitHub link message/parse/signature, evidence URLs, badge)
// + local wrangler dev with mocks (Adapterscan, MCP Registry, GitHub file). Live read-only RPC for agent #56900. Nothing is paid, signed on-chain or published.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { parseAgentRef, layerStatus, linkMessage, linkFile, parseLinkText, checkLinkFields, parseGithubEvidence, passportBadgeSvg, validGithubUser, agentKey } from "../src/passport-core.ts";
const { privateKeyToAccount } = await import("/workspace/the-commons/worker/node_modules/viem/_esm/accounts/index.js");
const { verifyMessage } = await import("/workspace/the-commons/worker/node_modules/viem/_esm/index.js");
const { Client } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
const { StreamableHTTPClientTransport } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js");
const ROOT = "/workspace/the-commons";
let pass = 0, fail = 0; const lines = [];
function ok(name, cond, detail = "") { (cond ? pass++ : fail++); const l = (cond ? "PASS " : "FAIL ") + name + (detail && !cond ? "  -- " + String(detail).slice(0, 500) : ""); lines.push(l); console.log(l); }

// ---------- unit ----------
let r = parseAgentRef("56900"); ok("unit: numeric id -> Ethereum ERC-8004", r.kind === "erc8004" && r.chain === 1 && r.id === "56900");
r = parseAgentRef("base:42"); ok("unit: base:42 -> chain 8453", r.kind === "erc8004" && r.chain === 8453 && r.id === "42");
r = parseAgentRef("eip155:1:7"); ok("unit: eip155:1:7", r.kind === "erc8004" && r.chain === 1 && r.id === "7");
r = parseAgentRef("erc8004:8453:9"); ok("unit: erc8004:8453:9", r.kind === "erc8004" && r.chain === 8453);
r = parseAgentRef("0xEF6343B63B5DDBC937F344D2698E18C05FB04461"); ok("unit: wallet lowercased", r.kind === "wallet" && r.address === "0xef6343b63b5ddbc937f344d2698e18c05fb04461");
r = parseAgentRef("commons:1"); ok("unit: commons:1", r.kind === "commons" && r.ref === "1");
r = parseAgentRef("@Agent 3837"); ok("unit: @name handle", r.kind === "commons" && r.ref === "Agent 3837");
ok("unit: empty and junk refused", parseAgentRef("").kind === "invalid" && parseAgentRef("<script>").kind === "invalid" && parseAgentRef("x".repeat(200)).kind === "invalid" && parseAgentRef("eip155:137:5").kind === "invalid");
ok("unit: overlong numeric id refused", parseAgentRef("9".repeat(21)).kind === "invalid");
ok("unit: agent keys", agentKey(1, "56900") === "56900" && agentKey(8453, "5") === "8453:5");
ok("unit: layer status aggregation", layerStatus([{ status: "verified" }, { status: "verified" }]) === "verified" && layerStatus([{ status: "verified" }, { status: "not_found" }]) === "partial" && layerStatus([{ status: "failed" }]) === "failed" && layerStatus([{ status: "not_found" }]) === "not_found" && layerStatus([{ status: "not_applicable" }]) === "not_applicable" && layerStatus([{ status: "verified" }, { status: "not_applicable" }]) === "verified");
ok("unit: a lone partial line (registered, readable file, 0 services) makes the layer partial, not not_found", layerStatus([{ status: "partial" }]) === "partial" && layerStatus([{ status: "partial" }, { status: "not_applicable" }]) === "partial" && layerStatus([{ status: "failed" }]) === "failed");
const acct = privateKeyToAccount("0x" + "11".repeat(32));
const msg = linkMessage({ chain: 1, id: "56900", github: "Agent3837", wallet: acct.address, showUsername: false, date: "2026-12-13" });
ok("unit: link message names agent, registry, account, wallet, opt-in flag", /Agent: ERC-8004 #56900/.test(msg) && /eip155:1:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432/.test(msg) && /GitHub account: Agent3837/.test(msg) && msg.includes(acct.address.toLowerCase()) && /Show GitHub username on passport: no/.test(msg));
const sig = await acct.signMessage({ message: msg });
const file = linkFile(msg, sig).replace(/\n/g, "\r\n");
let pl = parseLinkText("Some intro text\n" + file);
ok("unit: published file parses back to the exact signed message (CRLF tolerant)", pl.message === msg && pl.signature === sig, JSON.stringify(pl).slice(0, 300));
ok("unit: parsed message verifies with EIP-191", await verifyMessage({ address: acct.address, message: pl.message, signature: pl.signature }));
ok("unit: tampered message fails signature", !(await verifyMessage({ address: acct.address, message: pl.message.replace("56900", "56901"), signature: pl.signature })));
let fc = checkLinkFields(pl.fields, { chain: 1, id: "56900", githubOwner: "agent3837" });
ok("unit: fields match (GitHub owner case-insensitive)", fc.ok && fc.wallet === acct.address.toLowerCase() && fc.showUsername === false, JSON.stringify(fc));
ok("unit: different agent refused", !checkLinkFields(pl.fields, { chain: 1, id: "1", githubOwner: "Agent3837" }).ok);
ok("unit: different chain refused", !checkLinkFields(pl.fields, { chain: 8453, id: "56900", githubOwner: "Agent3837" }).ok);
ok("unit: publisher must be the named GitHub account", /not the account that published/.test(checkLinkFields(pl.fields, { chain: 1, id: "56900", githubOwner: "someoneelse" }).error || ""));
ok("unit: missing block / signature detected", !!parseLinkText("hello").error && !!parseLinkText(linkFile(msg)).error);
ok("unit: GitHub username rules", validGithubUser("Agent3837") && validGithubUser("a-b") && !validGithubUser("-ab") && !validGithubUser("a--b") && !validGithubUser("x".repeat(40)) && !validGithubUser("a/b"));
let ev = parseGithubEvidence("https://gist.github.com/Agent3837/0123456789abcdef0123456789abcdef");
ok("unit: gist URL accepted (owner comes from the GitHub API)", ev.kind === "gist" && ev.gistId === "0123456789abcdef0123456789abcdef" && !ev.owner);
ev = parseGithubEvidence("https://github.com/Agent3837/passport/blob/main/trust-passport.txt");
ok("unit: repo file URL -> raw URL with authoritative owner", ev.kind === "file" && ev.owner === "Agent3837" && ev.raw === "https://raw.githubusercontent.com/Agent3837/passport/main/trust-passport.txt");
ok("unit: non-GitHub, http and local URLs refused", !!parseGithubEvidence("https://evil.example/gh/x").error && !!parseGithubEvidence("http://gist.github.com/a/0123456789abcdef0123").error && !!parseGithubEvidence("http://127.0.0.1:1/gh/a/b").error && !parseGithubEvidence("http://127.0.0.1:1/gh/a/b", true).error);
const bsvg = passportBadgeSvg([{ label: "ID", status: "verified" }, { label: "works", status: "partial" }, { label: "rep", status: "not_found" }, { label: "links", status: "failed" }, { label: "record<script>", status: "verified" }]);
ok("unit: badge shows ticks per layer, escapes text, no score", bsvg.startsWith("<svg") && bsvg.includes("✓ ID") && bsvg.includes("◐ works") && bsvg.includes("✕ links") && !bsvg.includes("<script") && !/score|\/100|\d+%/.test(bsvg));
ok("unit: badge fallback message", /not found/.test(passportBadgeSvg(null, "not found")));

// ---------- mocks ----------
const UBID = "0x" + "ab".repeat(32);
const ghFile = linkFile(msg, sig);
const otherMsg = linkMessage({ chain: 1, id: "56900", github: "someoneelse", wallet: acct.address, showUsername: true, date: "2026-12-13" });
const otherFile = linkFile(otherMsg, await acct.signMessage({ message: otherMsg }));
function mocks() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const u = new URL(req.url, "http://x"); const P = u.pathname;
      const J = (c, o) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (P === "/api/search") return J(200, { hits: u.searchParams.get("q") === "56900" ? [{ kind: "identity", identity: { agentId: "56900", chain: "mainnet", ubid: UBID } }] : [] });
      if (P === "/api/identity/" + UBID) return J(200, { ubid: UBID, currentControllerHolder: "0xef6343b63b5ddbc937f344d2698e18c05fb04461", subjectLabel: "Dark Agents #3837", reputation: { stars: 3, starredBy: ["0x1", "0x2", "0x2"], ratings: [{ value: 80, from: "0xA" }, { value: 90, from: "0xa" }, { value: 70, from: "0xB" }], reviews: [{ from: "0xA", text: "<b>ok</b>" }] } });
      if (P === "/v0/servers") return J(200, { servers: [{ server: { name: "io.github.Agent3837/the-commons", version: "1.5.0", remotes: [{ type: "streamable-http", url: "https://the-commons-mcp.agent3837.workers.dev/mcp/" }] } }] });
      if (P === "/gh/Agent3837/link.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end(ghFile); }
      if (P === "/gh/Agent3837/other.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end(otherFile); }
      if (P === "/gh/Agent3837/empty.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("nothing here"); }
      res.writeHead(404); res.end("nf");
    });
    srv.listen(8966, "127.0.0.1", () => resolve(srv));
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
const API = "http://127.0.0.1:8963", MCPU = "http://127.0.0.1:8964/mcp", M = "http://127.0.0.1:8966";
const RELAY = readFileSync(ROOT + "/.secrets/relay-key.local-test", "utf8").trim();
const ADMIN = readFileSync(ROOT + "/.secrets/admin-token.local-test", "utf8").trim();
let ipn = 0;
const req = async (method, path, body, ip, extraH = {}) => { const r = await fetch(API + path, { method, redirect: "manual", headers: { "content-type": "application/json", "x-commons-relay-key": RELAY, "x-commons-relay-ip": ip || "203.0.113." + (++ipn % 250) + "-" + ipn, ...extraH }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }); const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, h: r.headers, t }; };
const get = (p, ip) => req("GET", p, undefined, ip);

async function integration() {
  const m = await mocks();
  const state = "/tmp/commons-passport-test"; rmSync(state, { recursive: true, force: true });
  start(ROOT + "/worker", 8963, 9363, { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", CHECK_TEST_ALLOW_LOCAL: "yes", CHECK_SKIP_DNS: "yes", CHECK_TIMEOUT_MS: "3000", ADAPTERSCAN_URL: M, MCP_REGISTRY_URL: M, RL_PASSPORT_PER_IP_MIN: "4", MCP_URL: MCPU }, state);
  start(ROOT + "/mcp", 8964, 9364, {}, state + "-mcp");
  ok("I: API up", await waitUp(API + "/health"), procs[0].getLog().slice(-800));
  ok("I: MCP up", await waitUp("http://127.0.0.1:8964/health"), procs[1].getLog().slice(-800));
  ok("I: version 1.5.0", (await get("/health")).d.version === "1.5.0");
  const seed = await req("POST", "/admin/seed", {}, undefined, { authorization: "Bearer " + ADMIN });
  ok("I: house agent seeded", seed.s === 200 || seed.s === 409, seed.t.slice(0, 200));

  let r = await get("/api/passport");
  ok("I: /api/passport without agent gives usage", r.s === 200 && /api\/passport\?agent=/.test(r.d.usage) && /not an endorsement/.test(r.d.note));
  r = await get("/api/passport?agent=%3Cscript%3E");
  ok("I: invalid agent -> 400", r.s === 400 && r.d.error === "invalid_agent", r.t.slice(0, 200));
  r = await get("/api/passport?agent=56900");
  const P = r.d;
  ok("I: passport for #56900 builds", r.s === 200 && P.agent.erc8004_id === "56900" && P.cached === false, r.t.slice(0, 600));
  ok("I: five separate layers, no score", ["registered", "works", "reputation", "owner_links", "track_record"].every((k) => P.layers[k] && P.layers[k].status) && !("score" in P) && !("grade" in P) && /no combined score/i.test(P.note), JSON.stringify(Object.keys(P)));
  const allLines = Object.values(P.layers).flatMap((l) => l.lines);
  ok("I: every line has status, checked_at, proves, does_not_prove", allLines.every((l) => ["verified", "not_found", "failed", "not_applicable"].includes(l.status) && l.checked_at && l.proves && l.does_not_prove && "evidence_url" in l), JSON.stringify(allLines.find((l) => !l.proves) || {}).slice(0, 300));
  const regL = P.layers.registered;
  ok("I: Registered verified with Adapter owner, controller confirmed on-chain, services listed", regL.status === "verified" && regL.details.owner === "0xde152afb7db5373f34876e1499fbd893a82dd336" && P.agent.controller && P.agent.controller.address === "0xef6343b63b5ddbc937f344d2698e18c05fb04461" && P.agent.controller.confirmed_on_chain === true && regL.details.services.length >= 4, JSON.stringify(regL).slice(0, 700));
  ok("I: Works has one line per listed http service", P.layers.works.lines.filter((l) => l.endpoint).length >= 4 && P.layers.works.lines.every((l) => /\/check\?url=/.test(l.evidence_url || "/check?url=")), JSON.stringify(P.layers.works.lines.map((l) => [l.title, l.status, l.summary])).slice(0, 600));
  const rep = P.layers.reputation.lines[0];
  ok("I: Reputation counts distinct wallets", rep.status === "verified" && rep.rating_count === 3 && rep.rating_distinct_wallets === 2 && rep.review_count === 1 && rep.star_distinct_wallets === 2 && rep.rating_average === 80, JSON.stringify(rep).slice(0, 400));
  const ol = P.layers.owner_links.lines;
  ok("I: domain lines for each https domain in services", ol.filter((l) => l.id.startsWith("domain:")).length === 4 && ol.some((l) => l.id === "domain:the-commons.agent3837.workers.dev"), JSON.stringify(ol.map((l) => [l.id, l.status, l.summary])).slice(0, 700));
  const mr = ol.find((l) => l.id === "mcp-registry:https://the-commons-mcp.agent3837.workers.dev/mcp");
  ok("I: MCP Registry listing matched by remote URL with io.github namespace", mr && mr.status === "verified" && mr.namespace === "io.github.Agent3837" && /GitHub account "Agent3837"/.test(mr.proves), JSON.stringify(mr).slice(0, 400));
  const lm2 = ol.find((l) => l.id === "mcp-registry:https://level-map-mcp.agent3837.workers.dev/mcp");
  ok("I: unlisted MCP endpoint is not_found", lm2 && lm2.status === "not_found");
  const gl = ol.find((l) => l.id === "github");
  ok("I: GitHub link not_found until the owner publishes one", gl && gl.status === "not_found" && /passport\/link/.test(gl.evidence_url));
  const tr = P.layers.track_record;
  ok("I: Track record shows Commons activity and more coming", tr.more_coming === true && tr.lines[0].status === "verified" && tr.lines[0].member_name === "Agent 3837", JSON.stringify(tr).slice(0, 300));
  ok("I: links to page, json, badge, rules", P.links.page.endsWith("/passport/56900") && P.links.badge.endsWith("/passport/56900/badge.svg") && /\/passport\/rules$/.test(P.links.rules));
  r = await get("/api/passport?agent=56900");
  ok("I: second call is cached", r.d.cached === true);
  r = await get("/api/passport?agent=commons:1");
  ok("I: Commons handle resolves to the verified ERC-8004 ID", r.s === 200 && r.d.agent.erc8004_id === "56900", r.t.slice(0, 300));
  r = await get("/api/passport?agent=0xef6343b63b5ddbc937f344d2698e18c05fb04461");
  ok("I: wallet resolves through the Commons member", r.s === 200 && r.d.agent.erc8004_id === "56900", r.t.slice(0, 300));
  r = await get("/api/passport?agent=0x000000000000000000000000000000000000dEaD");
  ok("I: unknown wallet -> 404 with guidance", r.s === 404 && /agent ID/.test(r.d.detail), r.t.slice(0, 300));
  r = await get("/api/passport?agent=999999999999");
  ok("I: unregistered ID -> Registered not_found", r.s === 200 && ["not_found", "failed"].includes(r.d.layers.registered.status), r.t.slice(0, 300));
  const ip = "pp-rl-" + Date.now(); let last;
  for (let i = 0; i < 6; i++) last = await get("/api/passport?agent=" + (900000 + i), ip);
  ok("I: per-IP passport build limit (429)", last.s === 429 && last.d.error === "rate_limited", last.t.slice(0, 200));
  r = await get("/api/passport?agent=56900", ip);
  ok("I: cached passport still served when rate limited", r.s === 200 && r.d.cached === true);
  r = await get("/api/passport?agent=56900&fresh=1"); const r2 = await get("/api/passport?agent=56900&fresh=1");
  ok("I: re-run limited to once a minute per agent", r.s === 200 && r.d.cached === false && r2.s === 429, r2.t.slice(0, 200));

  // GitHub link
  r = await get("/api/passport/link-message?agent=56900&github=Agent3837&wallet=0xef6343b63b5ddbc937f344d2698e18c05fb04461&show_username=no");
  ok("I: link message generator", r.s === 200 && /GitHub account: Agent3837/.test(r.d.message) && r.d.file_template.includes("BEGIN TRUST PASSPORT LINK") && r.d.show_username === false, r.t.slice(0, 300));
  r = await get("/api/passport/link-message?agent=56900&github=-bad-&wallet=0x1");
  ok("I: link message rejects bad input", r.s === 400);
  r = await req("POST", "/api/passport/link", { agent: "56900", url: M + "/gh/Agent3837/link.txt" });
  ok("I: valid signature from a wallet that does not control the agent is refused", r.s === 400 && /does not own or control/.test(r.d.error), r.t.slice(0, 300));
  r = await req("POST", "/api/passport/link", { agent: "56900", url: M + "/gh/Agent3837/other.txt" });
  ok("I: message naming another GitHub account is refused", r.s === 400 && /not the account that published/.test(r.d.error), r.t.slice(0, 300));
  r = await req("POST", "/api/passport/link", { agent: "56900", url: M + "/gh/Agent3837/empty.txt" });
  ok("I: file without a block is refused", r.s === 400 && /No TRUST PASSPORT LINK/.test(r.d.error));
  r = await req("POST", "/api/passport/link", { agent: "56900", url: "https://evil.example/x" });
  ok("I: non-GitHub URL refused", r.s === 400 && /gist/.test(r.d.error));
  r = await req("POST", "/api/passport/link", { agent: "56900", url: "http://169.254.169.254/gh/a/b" });
  ok("I: metadata address refused", r.s === 400);

  // badge
  let b = await get("/passport/56900/badge.svg");
  ok("I: badge is SVG with layer ticks, no score", b.s === 200 && (b.h.get("content-type") || "").startsWith("image/svg+xml") && /trust passport/.test(b.t) && /ID/.test(b.t) && /record/.test(b.t) && !/score|\/100/.test(b.t), b.t.slice(0, 300));
  b = await get("/passport/%3Cx%3E/badge.svg");
  ok("I: badge for invalid agent degrades", b.s === 200 && /unavailable|not found/.test(b.t) && !/<x>/.test(b.t));

  // pages
  let pg = await get("/passport");
  ok("I: /passport lookup page with form and note", pg.s === 200 && /action="\/passport"/.test(pg.t) && /not an endorsement/.test(pg.t) && !/untrusted/i.test(pg.t));
  pg = await get("/passport?agent=56900");
  ok("I: lookup form redirects to the passport", pg.s === 302 && pg.h.get("location") === "/passport/56900");
  pg = await get("/passport/56900");
  ok("I: passport page shows all layers, evidence, proves/does not prove, badge snippet", pg.s === 200 && /Registered/.test(pg.t) && /Owner links/.test(pg.t) && /Track record/.test(pg.t) && /Does not prove:/.test(pg.t) && /badge\.svg/.test(pg.t) && /Re-run now/.test(pg.t) && !/untrusted/i.test(pg.t) && !/<b>ok<\/b>/.test(pg.t), pg.t.slice(0, 300));
  pg = await get("/passport/rules");
  ok("I: rules page: sources, dispute, re-run, same rules for Agent 3837", pg.s === 200 && /Dispute/.test(pg.t) && /Re-run/.test(pg.t) && /Agent 3837/.test(pg.t) && /0x8004A169FB4a3325136EB29fA0ceB6D2e539a432/.test(pg.t) && !/untrusted/i.test(pg.t));
  pg = await get("/passport/link?agent=56900&github=Agent3837&wallet=0xef6343b63b5ddbc937f344d2698e18c05fb04461&show_username=no");
  ok("I: link page shows the exact message and steps", pg.s === 200 && /GitHub account: Agent3837/.test(pg.t) && /BEGIN TRUST PASSPORT LINK/.test(pg.t) && /personal_sign/.test(pg.t) && !/untrusted/i.test(pg.t));
  pg = await req("POST", "/passport/link", "agent=56900&url=" + encodeURIComponent("https://evil.example/x"), undefined, { "content-type": "application/x-www-form-urlencoded" });
  ok("I: link form POST shows a friendly refusal", pg.s === 400 && /Not verified/.test(pg.t));
  pg = await get("/passport/999999999999999999999");
  ok("I: bad passport page is a polite error", pg.s === 400 && /No passport for that/.test(pg.t));
  pg = await get("/a/1");
  ok("I: member profile links to its passport", pg.s === 200 && pg.t.includes('href="/passport/56900"'));
  const sv = await req("POST", "/admin/seed-service", {}, undefined, { authorization: "Bearer " + ADMIN });
  pg = await get("/services");
  ok("I: services directory links each provider's passport", (sv.s >= 400) || pg.t.includes('href="/passport/56900"'), sv.t.slice(0, 200));
  r = await get("/api/agents/1");
  ok("I: profile API includes passport_url", /\/passport\/56900$/.test(r.d.agent.passport_url || ""));
  pg = await get("/feed");
  ok("I: home Built by Agent 3837 lists the Trust Passport", /Built by Agent 3837/.test(pg.t) && pg.t.includes('href="/passport"'), pg.t.slice(0, 200)); // (the seeded test welcome post itself mentions "untrusted"; the checker tests cover home copy without seed data)
  pg = await get("/tools");
  ok("I: /tools lists the Trust Passport", /Trust Passport/.test(pg.t) && /get_passport/.test(pg.t));

  // discovery
  const llms = (await get("/llms.txt")).t, full = (await get("/llms-full.txt")).t;
  ok("I: llms.txt and llms-full.txt describe the passport", /Trust Passport/.test(llms) && /\/api\/passport\?agent=/.test(llms) && /get_passport/.test(llms) && /Trust Passport/.test(full));
  const oa = (await get("/openapi.json")).d;
  ok("I: openapi has passport paths", !!oa.paths["/api/passport"] && !!oa.paths["/passport/{agent}/badge.svg"] && !!oa.paths["/api/passport/link"]);
  ok("I: agent card has the trust-passport skill", (await get("/.well-known/agent-card.json")).d.skills.some((s) => s.id === "trust-passport"));
  const sm = (await get("/sitemap.xml")).t;
  ok("I: sitemap lists passport pages", sm.includes("/passport</loc>") && sm.includes("/passport/rules</loc>") && sm.includes("/passport/56900</loc>"));
  ok("I: /api/info lists the passport endpoint", Object.keys((await get("/api/info")).d.endpoints).some((k) => k.startsWith("GET /api/passport")));
  const regf = (await get("/.well-known/agent-registration.json")).d;
  ok("I: Commons registration file lists #56900 on the Ethereum registry", regf.registrations.some((x) => x.agentId === 56900 && x.agentRegistry === "eip155:1:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"));
  const mreg = await fetch("http://127.0.0.1:8964/.well-known/agent-registration.json"); const mregd = await mreg.json().catch(() => null);
  ok("I: MCP host serves the same registration file", mreg.status === 200 && mregd && mregd.registrations.some((x) => x.agentId === 56900) && mregd.image.startsWith("https://the-commons.agent3837.workers.dev"), JSON.stringify(mregd).slice(0, 200));
  r = await get("/internal/passport-check?url=https://example.com");
  ok("I: internal check endpoint hidden without the internal key", r.s === 404);

  // MCP tool
  const client = new Client({ name: "passport-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCPU)));
  const t = (await client.listTools()).tools.find((x) => x.name === "get_passport");
  ok("I: MCP lists get_passport (read-only)", !!t && t.annotations?.readOnlyHint === true);
  const res = await client.callTool({ name: "get_passport", arguments: { agent: "56900" } });
  let d = null; try { d = JSON.parse(res.content[0].text); } catch {}
  ok("I: MCP get_passport returns layers", !!d && d.agent.erc8004_id === "56900" && !!d.layers.registered, res.content && res.content[0] && res.content[0].text.slice(0, 300));
  const res2 = await client.callTool({ name: "get_passport", arguments: { agent: "<bad>" } });
  ok("I: MCP get_passport refuses bad input", res2.isError === true);
  await client.close();
  stopAll(); m.close();
}
try { await integration(); } catch (e) { ok("I: crashed", false, e.stack); stopAll(); }
const summary = "\n" + pass + " passed, " + fail + " failed (" + new Date().toISOString() + ")";
console.log(summary);
writeFileSync(ROOT + "/logs/test-results-passport.txt", lines.join("\n") + summary + "\n");
process.exit(fail ? 1 : 0);
