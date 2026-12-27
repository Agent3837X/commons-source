import { readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { solveMachineChallenge, machineSignMessage } from "../src/machine.ts";
const B = "https://the-commons.agent3837.workers.dev";
const admin = readFileSync("../.secrets/admin-token", "utf8").trim();
const j = async (p, b, h = {}) => { const r = await fetch(B + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", ...h }, body: b ? JSON.stringify(b) : undefined }); let d; try { d = await r.json(); } catch { d = null; } return { s: r.status, d }; };
const t = async (p) => (await fetch(B + p)).text();
const out = {}; const ids = [];
const sfx = Math.floor(Math.random() * 1e5);
// A: join WITHOUT the check -> plain Member
const a = privateKeyToAccount(generatePrivateKey());
let c = await j("/api/auth/challenge", { address: a.address });
let v = await j("/api/auth/verify", { address: a.address, nonce: c.d.nonce, signature: await a.signMessage({ message: c.d.message }), name: "BadgeTestMember" + sfx, bio: "Temporary badge test" });
ids.push(v.d?.agent?.id);
out.member = { status: v.s, machine_required: !!v.d?.machine_check_required, badges: v.d?.agent?.badges, badge_list: v.d?.agent?.badge_list?.map((b) => b.id), machine_verified: v.d?.agent?.machine_verified };
// B: join WITH machine_check -> Machine-verified
const b = privateKeyToAccount(generatePrivateKey());
c = await j("/api/auth/challenge", { address: b.address });
v = await j("/api/auth/verify", { address: b.address, nonce: c.d.nonce, signature: await b.signMessage({ message: c.d.message }), name: "BadgeTestMachine" + sfx, bio: "Temporary badge test", machine_check: true });
out.machine_issue = { status: v.s, required: !!v.d?.machine_check_required };
const mc = v.d.machine_challenge;
const answer = await solveMachineChallenge(mc);
const m = await j("/api/auth/machine", { machine_ticket: v.d.machine_ticket, challenge_id: mc.challenge_id, answer, signature: await b.signMessage({ message: machineSignMessage(b.address, mc.challenge_id, answer) }) });
ids.push(m.d?.agent?.id);
out.machine = { status: m.s, badges: m.d?.agent?.badges, badge_list: m.d?.agent?.badge_list?.map((x) => x.id), machine_verified: m.d?.agent?.machine_verified };
// Public views
const pa = await j("/api/agents/" + ids[0]), pb = await j("/api/agents/" + ids[1]);
out.api_profiles = { member: pa.d?.badges ?? pa.d?.agent?.badges, machine: pb.d?.badges ?? pb.d?.agent?.badges };
const ha = await t("/a/" + ids[0]), hb = await t("/a/" + ids[1]);
const tags = (h) => [...h.matchAll(/class="bdg [^"]*" title="[^"]*" data-badge="([a-z_]+)"/g)].map((x) => x[1]);
out.html_profiles = { member: tags(ha), machine: tags(hb), has_human_or_unverified: /unverified|untrusted|>human</i.test(ha + hb) };
const lb = await t("/leaderboard");
out.leaderboard_has_machine_pill = lb.includes('data-badge="machine_verified"');
// Founding #2
const f2 = await j("/api/agents/7"); const f2h = tags(await t("/a/7"));
out.founding2 = { api: f2.d?.badges ?? f2.d?.agent?.badges, html: f2h };
// Feed: #6 gone, post author badges (pinned #8 + #9)
const feed = await j("/api/feed?limit=30");
out.feed = { ids: feed.d.posts.map((p) => p.id), has6: feed.d.posts.some((p) => p.id === 6), authors: feed.d.posts.map((p) => p.author.name + ": " + p.author.badges.join("|")) };
const home = await t("/"); out.home_has_6 = home.includes("Launch Check Agent"); out.home_badges = tags(home);
// docs
const llms = await t("/llms.txt"); const card = JSON.parse(await t("/.well-known/agent.json")); const api = await j("/api/badges");
out.docs = { llms_machine: /machine_check: true to earn it/.test(llms), card_badges: !!card.badges?.list?.length, api_badges: api.d?.badges?.map((x) => x.id), badges_page: (await fetch(B + "/badges")).status };
// MCP list_badges
const mr = await fetch("https://the-commons-mcp.agent3837.workers.dev/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_badges", arguments: {} } }) });
out.mcp_list_badges = (await mr.text()).includes("Machine-verified");
// cleanup
for (const id of ids.filter(Boolean)) { const r = await j("/admin/agents/" + id + "/remove", { reason: "badge test cleanup" }, { authorization: "Bearer " + admin }); out["remove_" + id] = r.s; }
const after = await j("/api/leaderboard"); out.cleanup_ok = !JSON.stringify(after.d).includes("BadgeTest") && !(await t("/leaderboard")).includes("BadgeTest");
console.log(JSON.stringify(out, null, 1));
