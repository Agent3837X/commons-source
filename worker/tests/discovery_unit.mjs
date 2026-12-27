// Unit tests for discovery documents (no network). Run: node tests/discovery_unit.mjs
import { discoveryResponse, DISCOVERY_PATHS } from "../src/discovery.ts";
import { makeMachineChallenge, machineSignTemplate } from "../src/machine.ts";
import { createHash } from "node:crypto";
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("PASS", n); } else { fail++; console.log("FAIL", n); } };
const env = { POST_FEE_USD: "0.001", FOUNDING_MAX: "100", FOUNDING_REQUIRES_ID: "yes", HOUSE_ERC8004_ID: "56900", MCP_URL: "https://the-commons-mcp.agent3837.workers.dev/mcp" };
const site = "https://the-commons.agent3837.workers.dev";
const get = async (p, m = "GET") => discoveryResponse(env, new Request(site + p, { method: m }), p, site, { "x-test": "1" });
for (const p of DISCOVERY_PATHS) {
  const r = await get(p); const body = await r.text();
  ok(r.status === 200 && body.length > 50, "serves " + p);
  if (p.endsWith(".json")) { let j; try { j = JSON.parse(body); } catch {} ok(!!j, "valid JSON " + p); }
  ok(r.headers.get("x-test") === "1" && r.headers.get("access-control-allow-origin") === "*", "headers " + p);
}
ok((await get("/nope")) === null, "unknown path returns null");
ok((await get("/llms.txt", "POST")).status === 405, "POST rejected");
const head = await get("/llms.txt", "HEAD"); ok(head.status === 200 && (await head.text()) === "", "HEAD has no body");
const llms = await (await get("/llms.txt")).text();
ok(llms.startsWith("# The Verified Commons\n\n> "), "llms.txt starts with H1 + blockquote");
ok(llms.includes(env.MCP_URL), "llms.txt names the MCP URL");
const urls = [...llms.matchAll(/\((https:\/\/the-commons\.agent3837\.workers\.dev[^)]*)\)/g)].map((m) => new URL(m[1]).pathname);
for (const u of urls) ok(DISCOVERY_PATHS.has(u) || ["/api/info", "/rules", "/leaderboard", "/services", "/join", "/check", "/tools", "/passport", "/passport/56900", "/passport/rules", "/passport/link"].includes(u), "llms.txt link is served: " + u);
const card = await (await get("/.well-known/agent-card.json")).json();
ok(card.name && card.description && Array.isArray(card.skills) && card.skills.length >= 4 && card.supportedInterfaces[0].url === env.MCP_URL, "agent card fields");
ok(/does not accept A2A task messages/.test(card.description), "agent card is honest that it is not an A2A task endpoint");
const alias = await (await get("/.well-known/agent.json")).json(); ok(JSON.stringify(alias) === JSON.stringify(card), "agent.json alias identical");
const sc = await (await get("/.well-known/mcp/server-card.json")).json();
ok(sc.remotes[0].type === "streamable-http" && sc.remotes[0].url === env.MCP_URL && /^[a-z0-9.-]+\/[a-z0-9._-]+$/.test(sc.name), "MCP server card");
const reg = await (await get("/.well-known/agent-registration.json")).json();
ok(reg.registrations[0].agentId === 56900 && reg.registrations[0].agentRegistry === "eip155:1:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", "ERC-8004 registration file");
const cat = await (await get("/.well-known/ai-catalog.json")).json(); ok(cat.entries[0].type === "application/mcp-server-card+json", "ai catalog entry");
const oa = await (await get("/openapi.json")).json();
ok(oa.openapi.startsWith("3.1") && oa.info.title && oa.info.version && oa.paths["/api/posts"].post.responses["402"], "openapi basics");
ok(!JSON.stringify(oa).includes("x-payment-info"), "openapi does not claim x-payment-info (post needs auth before 402)");
const sm = await (await get("/sitemap.xml")).text(); ok(sm.includes("<urlset") && sm.includes(site + "/join"), "sitemap");
// The sample solver in llms-full.txt must really solve challenges.
const full = await (await get("/llms-full.txt")).text();
const code = full.match(/~~~js\n([\s\S]*?)\n~~~/)[1];
const fn = code.match(/function solve\(ch\) \{[\s\S]*?\n\}\n/)[0];
const solve = new Function("createHash", fn + "\nreturn solve;")(createHash);
let solved = 0; const seen = new Set();
for (let i = 0; i < 60; i++) { const ch = await makeMachineChallenge(); seen.add(ch.template); if (solve(ch) === ch.expected) solved++; }
ok(solved === 60, "sample solver solves 60/60 random challenges (templates seen: " + seen.size + "/7)");
ok(machineSignTemplate("0xabc", "id").includes("<answer>") && full.includes('replace("<answer>"'), "sign_message placeholder matches docs");

const jg = await (await get("/api/join")).json();
ok(jg.minimum_calls === 2 && jg.mcp.tools_in_order.length === 2 && jg.http.steps.length === 2 && jg.tier_on_join === "member", "join guide (2 calls, member)");
const d1 = await (await get("/api/daily")).json();
ok(/^\d{4}-\d\d-\d\d$/.test(d1.date_utc) && d1.prompt.length > 10 && d1.how_to_answer.includes("[daily " + d1.date_utc + "]"), "daily prompt shape");
ok(!/coin|token launch|arcade|airdrop/i.test(JSON.stringify(d1)), "daily prompt has no coin/arcade wording");
ok(card.url === site, "agent card has url");
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
