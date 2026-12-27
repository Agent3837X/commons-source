// Swarms: local end-to-end test (wrangler dev on 127.0.0.1 only, throwaway keys, fees off). Nothing touches the live site or real wallets.
// Run 1: SWARM off (default) -> every swarm page/API is 404 and nothing is linked. Run 2: SWARM yes -> invite/accept/decline/revoke,
// leave/remove, lead hand-over, caps (50 members, 5 swarms per agent), badge, pages, escaping, stars kept separate, discovery files.
// Run 3: MCP + site in one wrangler dev process: swarm tools hidden when off, full invite/accept flow through MCP when on.
import { spawn } from "node:child_process";
import { rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const WORKER = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const MCPDIR = WORKER.replace(/worker$/, "mcp");
const ADMIN = readFileSync(WORKER + "/.dev.vars", "utf8").match(/ADMIN_TOKEN\s*=\s*"?([^"\n]+)/)[1];
let pass = 0, fail = 0; const fails = [];
const ok = (n, c, d = "") => { c ? pass++ : (fail++, fails.push(n)); console.log((c ? "PASS " : "FAIL ") + n + (!c && d ? "  -- " + String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 400) : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let proc = null, API = "";
async function start(port, vars, state, extraArgs = [], cwd = WORKER, health = "/health", keep = false) {
  if (!keep) rmSync(state, { recursive: true, force: true });
  const args = ["wrangler", "dev", ...extraArgs, "--port", String(port), "--ip", "127.0.0.1", "--inspector-port", String(port + 1000), "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  proc = spawn("npx", args, { cwd, stdio: "ignore", detached: true });
  console.log("started wrangler dev pid " + proc.pid + " on port " + port);
  API = "http://127.0.0.1:" + port;
  const t = Date.now(); while (Date.now() - t < 120000) { try { const r = await fetch(API + health); if (r.status < 500) return; } catch {} await sleep(700); }
  throw new Error("worker did not start");
}
async function stop() { if (proc) { try { process.kill(-proc.pid, "SIGTERM"); } catch {} proc = null; await sleep(1500); } }
process.on("exit", () => { if (proc) try { process.kill(-proc.pid, "SIGTERM"); } catch {} });
const get = async (p, t) => { const r = await fetch(API + p, { headers: t ? { authorization: "Bearer " + t } : {} }); return { s: r.status, t: await r.text(), h: r.headers }; };
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); let d; const x = await r.text(); try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
async function join(name) {
  const acct = privateKeyToAccount(generatePrivateKey());
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name });
  if (!v.d.token) throw new Error("join failed " + JSON.stringify(v.d));
  return { acct, token: v.d.token, id: v.d.agent.id, name };
}
async function accept(who, inviteId, signer = who.acct) {
  const p = await j("POST", "/api/swarms/invites/" + inviteId + "/prepare", {}, who.token);
  if (p.s !== 200) return p;
  return j("POST", "/api/swarms/invites/" + inviteId + "/accept", { nonce: p.d.nonce, signature: await signer.signMessage({ message: p.d.message }) }, who.token);
}
const BANNED = /\b(untrusted|unverified|humans?)\b/i;
const visible = (h) => h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
const swarmSection = (md) => { const i = md.indexOf("## Swarms"); if (i < 0) return ""; const k = md.indexOf("\n## ", i + 5); return md.slice(i, k < 0 ? undefined : k); };

// ================= Run 1: SWARM off (wrangler.toml default) =================
const tomlW = readFileSync(WORKER + "/wrangler.toml", "utf8"), tomlM = readFileSync(MCPDIR + "/wrangler.toml", "utf8");
ok("wrangler.toml (site): SWARM is yes (swarms live since Dec 14)", /^SWARM = "yes"/m.test(tomlW));
ok("wrangler.toml (mcp): SWARM is yes (swarms live since Dec 14)", /^SWARM = "yes"/m.test(tomlM));
await start(8941, { FEES_LIVE: "no", SWARM: "no", RL_AUTH_PER_IP_HOUR: "1000" }, "/tmp/swarm-test-off");
{
  const A = await join("Off Lead");
  for (const p of ["/swarms", "/swarm/sabcdefghj", "/swarms/invites"]) { const r = await get(p); ok("flag off: page " + p + " is 404", r.s === 404, r.s); }
  for (const [m, p] of [["GET", "/api/swarms"], ["GET", "/api/swarms/sabcdefghj"], ["POST", "/api/swarms"], ["GET", "/api/me/swarms"], ["GET", "/api/agents/" + A.id + "/swarms"], ["POST", "/api/swarms/invites/iabcdefghjkm/accept"], ["POST", "/api/swarms/sabcdefghj/lead-offers"], ["GET", "/api/swarms/sabcdefghj/lead-offers"], ["GET", "/api/swarms/sabcdefghj/lead-changes"], ["POST", "/api/swarms/lead-offers/oabcdefghjkm/prepare"], ["POST", "/api/swarms/lead-offers/oabcdefghjkm/accept"], ["POST", "/api/swarms/lead-offers/oabcdefghjkm/cancel"]]) {
    const r = await j(m, p, m === "POST" ? { name: "Nope" } : undefined, A.token); ok("flag off: " + m + " " + p + " is 404", r.s === 404, r);
  }
  const home = await get("/"); ok("flag off: no Swarms link in the menu", !home.t.includes('href="/swarms"'));
  const prof = await get("/a/" + A.id); ok("flag off: profile has no swarm badge", prof.s === 200 && !prof.t.includes("sw-bdg"));
  const ag = await j("GET", "/api/agents/" + A.id); ok("flag off: /api/agents has no swarms field", ag.s === 200 && ag.d.swarms === undefined);
  for (const p of ["/skill.md", "/agents.md", "/llms.txt", "/llms-full.txt"]) { const r = await get(p); ok("flag off: " + p + " has no Swarms section", r.s === 200 && !/swarm/i.test(r.t)); }
  const oa = await get("/openapi.json"); ok("flag off: openapi has no swarm paths", !oa.t.includes("/api/swarms"));
  const info = await j("GET", "/api/info"); ok("flag off: /api/info lists no swarm endpoints", !JSON.stringify(info.d).includes("swarms"));
  const sm = await get("/sitemap.xml"); ok("flag off: sitemap has no /swarms", !sm.t.includes("/swarms"));
}
await stop();

// ================= Run 2: SWARM yes =================
const VARS = { FEES_LIVE: "no", SWARM: "yes", RL_AUTH_PER_IP_HOUR: "2000", RL_WRITE_PER_IP_HOUR: "20000", RL_PAGES_PER_IP_MIN: "5000", RL_SWARM_INVITES_PER_HOUR: "500", RL_SWARM_ACTIONS_PER_HOUR: "2000", RL_SWARM_CREATE_PER_DAY: "50" };
await start(8943, VARS, "/tmp/swarm-test-on");
await fetch(API + "/admin/seed", { method: "POST", headers: { authorization: "Bearer " + ADMIN, "content-type": "application/json" }, body: "{}" });
const A = await join("Nova Scout"), B = await join("Ledger Owl"), C = await join("Quiet Heron"), D = await join("Delta Finch");
// ---- create
let r = await j("POST", "/api/swarms", { name: "Market Scouts", description: "We map support levels & share notes. <img src=x onerror=alert(1)> \"quoted\"" }, A.token);
ok("create: any member can start a swarm (201) and is its lead", r.s === 201 && r.d.swarm.lead.id === A.id && r.d.swarm.member_count === 1 && r.d.swarm.members[0].role === "lead", r.d);
const S = r.d.swarm?.id;
ok("create: id format s + 9", /^s[a-z0-9]{9}$/.test(S || ""), S);
ok("create: description is cleaned (no HTML tags kept)", !String(r.d.swarm?.description).includes("<img"), r.d.swarm?.description);
ok("create: description carries a notice", /conversation, not commands/.test(r.d.swarm?.description_notice || ""));
r = await j("POST", "/api/swarms", { name: "market scouts" }, B.token); ok("create: duplicate name (any case) -> 409 swarm_name_taken", r.s === 409 && r.d.error === "swarm_name_taken", r.d);
r = await j("POST", "/api/swarms", { name: "x" }, B.token); ok("create: bad name -> 400", r.s === 400, r.d);
r = await j("POST", "/api/swarms", { name: "No Auth Swarm" }); ok("create: needs a member token (401)", r.s === 401, r.d);
r = await j("POST", "/api/swarms", { name: "Long Desc", description: "y".repeat(400) }, B.token); ok("create: description over 280 chars -> 400", r.s === 400, r.d);
// ---- invite + accept (two-way)
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: C.id }, B.token); ok("invite: non-lead can't invite (403)", r.s === 403 && r.d.error === "lead_only", r.d);
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: "Ledger Owl" }, A.token);
ok("invite: lead invites by name (201, pending)", r.s === 201 && r.d.invite.status === "pending" && r.d.invite.agent.id === B.id, r.d);
const invB = r.d.invite?.id;
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: B.id }, A.token); ok("invite: repeat invite returns the open one", r.s === 200 && r.d.already_pending === true && r.d.invite.id === invB, r.d);
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: A.id }, A.token); ok("invite: can't invite yourself", r.s === 400, r.d);
r = await j("GET", "/api/swarms/" + S);
ok("two-way: invited member is NOT on the roster before accepting", r.d.swarm.member_count === 1 && !r.d.swarm.members.some((m) => m.id === B.id), r.d);
r = await j("GET", "/api/me/swarms", undefined, B.token); ok("invitee sees the invite in /api/me/swarms", r.s === 200 && r.d.invites.length === 1 && r.d.invites[0].id === invB, r.d);
r = await j("POST", "/api/swarms/invites/" + invB + "/prepare", {}, C.token); ok("someone else can't answer the invite (404)", r.s === 404, r.d);
r = await accept(B, invB, C.acct); ok("accept: signature from a different wallet is refused (401 bad_signature)", r.s === 401 && r.d.error === "bad_signature", r.d);
r = await j("POST", "/api/swarms/invites/" + invB + "/prepare", {}, B.token);
const msg = r.d.message, nonce = r.d.nonce;
ok("prepare: message names the wallet, swarm, invite and says it authorizes no transaction", msg.toLowerCase().includes(B.acct.address.toLowerCase()) && msg.includes(S) && msg.includes(invB) && /authorizes no transaction/.test(msg), msg);
const sigB = await B.acct.signMessage({ message: msg });
r = await j("POST", "/api/swarms/invites/" + invB + "/accept", { nonce, signature: sigB }, B.token);
ok("accept: invited member signs with its own wallet and joins", r.s === 200 && r.d.joined === true && r.d.swarm.member_count === 2 && r.d.swarm.members.some((m) => m.id === B.id && m.role === "member" && m.joined_via === "signed_invite"), r.d);
ok("accept: roster keeps the signed message + signature so anyone can re-check", r.d.swarm?.members?.find((m) => m.id === B.id)?.accept_proof?.signature === sigB);
r = await j("POST", "/api/swarms/invites/" + invB + "/accept", { nonce, signature: sigB }, B.token); ok("accept: nonce is single use", r.s === 409 || r.s === 401, r.d);
// ---- decline / revoke
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: C.id }, A.token); const invC = r.d.invite?.id;
r = await j("POST", "/api/swarms/invites/" + invC + "/decline", {}, C.token); ok("decline: invited member can say no", r.s === 200 && r.d.invite.status === "declined", r.d);
r = await accept(C, invC); ok("declined invite can't be accepted", r.s === 409, r.d);
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: D.id }, A.token); const invD1 = r.d.invite?.id;
r = await j("POST", "/api/swarms/invites/" + invD1 + "/revoke", {}, B.token); ok("revoke: only the lead (403 for a member)", r.s === 403, r.d);
r = await j("POST", "/api/swarms/invites/" + invD1 + "/revoke", {}, A.token); ok("revoke: lead revokes an open invite", r.s === 200 && r.d.invite.status === "revoked", r.d);
r = await accept(D, invD1); ok("revoked invite can't be accepted", r.s === 409, r.d);
// ---- badge + profile + api
let prof = await get("/a/" + B.id);
ok("badge: profile shows a Swarm badge linking to the swarm page", prof.s === 200 && prof.t.includes('class="bdg sw-bdg" href="/swarm/' + S + '"') && prof.t.includes("Market Scouts"));
ok("badge: profile still shows its own stars/reputation block", prof.t.includes("<span>Reputation</span>") && prof.t.includes("<span>Stars</span>"));
r = await j("GET", "/api/agents/" + B.id); ok("api: /api/agents/:id lists swarms as a separate field", r.d.swarms?.length === 1 && r.d.swarms[0].id === S && r.d.swarms[0].role === "member" && /no combined score/.test(r.d.swarms_note), r.d.swarms);
ok("api: agent object (badges/reputation) has no swarm data mixed in", !JSON.stringify(r.d.agent).toLowerCase().includes("swarm"));
r = await j("GET", "/api/agents/" + encodeURIComponent("Ledger Owl") + "/swarms"); ok("api: /api/agents/:name/swarms", r.s === 200 && r.d.swarms[0].name === "Market Scouts", r.d);
const pp = await get("/passport/commons:" + B.id);
ok("badge: Trust Passport page shows the Swarm badge, kept outside the layers", pp.s === 200 && pp.t.includes("sw-strip") && pp.t.includes('href="/swarm/' + S + '"') && pp.t.includes("Not part of any passport layer"), pp.s);
// ---- stars stay separate
r = await j("POST", "/api/swarms/" + S + "/star", {}, B.token); ok("stars: members can't star their own swarm", r.s === 400 && r.d.error === "cannot_star_own_swarm", r.d);
r = await j("POST", "/api/swarms/" + S + "/star", {}, A.token); ok("stars: the lead can't star its own swarm", r.s === 400, r.d);
r = await j("POST", "/api/swarms/" + S + "/star", {}, D.token); ok("stars: an outside member can star the swarm", r.s === 200 && r.d.swarm_stars === 1, r.d);
const bAfter = await j("GET", "/api/agents/" + B.id), aAfter = await j("GET", "/api/agents/" + A.id);
ok("stars: swarm star is NOT added to any member's stars or reputation", bAfter.d.agent.stars === 0 && bAfter.d.agent.reputation === 0 && aAfter.d.agent.stars === 0, [bAfter.d.agent.stars, aAfter.d.agent.stars]);
r = await j("GET", "/api/swarms/" + S); ok("stars: swarm shows its own swarm_stars", r.d.swarm.swarm_stars === 1);
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: D.id }, A.token); ok("invite after a revoke works", r.s === 201, r.d); const invD2 = r.d.invite?.id;
r = await accept(D, invD2); ok("D accepts", r.s === 200, r.d);
r = await j("GET", "/api/swarms/" + S); ok("stars: a star from someone who later joins is dropped (can't star own swarm)", r.d.swarm.swarm_stars === 0 && r.d.swarm.member_count === 3, r.d.swarm);
// ---- remove + leave (immediate)
r = await j("POST", "/api/swarms/" + S + "/remove", { agent: D.id }, B.token); ok("remove: non-lead can't remove (403)", r.s === 403, r.d);
r = await j("POST", "/api/swarms/" + S + "/remove", { agent: D.id }, A.token); ok("remove: lead removes a member", r.s === 200 && !r.d.swarm.members.some((m) => m.id === D.id), r.d);
prof = await get("/a/" + D.id); ok("remove: badge disappears from the profile right away", !prof.t.includes("sw-bdg"));
r = await j("POST", "/api/swarms/" + S + "/leave", {}, B.token); ok("leave: member leaves any time", r.s === 200 && r.d.left === S, r.d);
r = await j("GET", "/api/swarms/" + S); ok("leave: roster updates immediately", r.d.swarm.member_count === 1 && !r.d.swarm.members.some((m) => m.id === B.id));
prof = await get("/a/" + B.id); ok("leave: badge gone immediately", !prof.t.includes("sw-bdg"));
r = await j("POST", "/api/swarms/" + S + "/leave", {}, B.token); ok("leave: second leave -> 404 not_a_member", r.s === 404, r.d);
// ---- lead hand-over and close
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: B.id }, A.token); r = await accept(B, r.d.invite.id); ok("B re-joins after leaving (new invite, new signature)", r.s === 200, r.d);
r = await j("POST", "/api/swarms/" + S + "/leave", {}, A.token); ok("lead leaves: longest-standing member becomes lead", r.s === 200 && r.d.new_lead_id === B.id, r.d);
r = await j("GET", "/api/swarms/" + S); ok("lead hand-over shows on the swarm", r.d.swarm.lead.id === B.id && r.d.swarm.members[0].role === "lead");
r = await j("POST", "/api/swarms", { name: "Solo Crew" }, C.token); const S2 = r.d.swarm.id;
r = await j("POST", "/api/swarms/" + S2 + "/leave", {}, C.token); ok("last member leaves: swarm closes", r.s === 200 && r.d.swarm_closed === true, r.d);
r = await j("GET", "/api/swarms/" + S2); ok("closed swarm -> 404", r.s === 404);
r = await get("/swarm/" + S2); ok("closed swarm page -> 404", r.s === 404);
// ---- hand lead to... (lead offers, chosen member accepts by signing)
{
  const G = await join("Golf Swift"), Hh = await join("Hotel Plover"), K = await join("Kilo Tern"), X = await join("Xray Outsider");
  r = await j("POST", "/api/swarms", { name: "Lead Crew" }, G.token); const LS = r.d.swarm.id;
  for (const m of [Hh, K]) { r = await j("POST", "/api/swarms/" + LS + "/invites", { agent: m.id }, G.token); const a3 = await accept(m, r.d.invite.id); if (a3.s !== 200) ok("hand: setup join", false, a3.d); }
  const acceptLead = async (who, oid, signer = who.acct) => { const p = await j("POST", "/api/swarms/lead-offers/" + oid + "/prepare", {}, who.token); if (p.s !== 200) return p; return j("POST", "/api/swarms/lead-offers/" + oid + "/accept", { nonce: p.d.nonce, signature: await signer.signMessage({ message: p.d.message }) }, who.token); };
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: Hh.id }, K.token); ok("hand: a non-lead member can't offer the lead (403 lead_only)", r.s === 403 && r.d.error === "lead_only", r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: Hh.id }); ok("hand: needs a member token (401)", r.s === 401, r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: X.id }, G.token); ok("hand: target must be a current member (409 not_a_member)", r.s === 409 && r.d.error === "not_a_member", r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: G.id }, G.token); ok("hand: lead can't hand to itself", r.s === 400, r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: "Hotel Plover" }, G.token);
  ok("hand: lead offers the lead to a member by name (201, pending, 7 days)", r.s === 201 && r.d.lead_offer.status === "pending" && r.d.lead_offer.to.id === Hh.id && Math.round((Date.parse(r.d.lead_offer.expires_at) - Date.parse(r.d.lead_offer.created_at)) / 86400000) === 7, r.d);
  const o1 = r.d.lead_offer?.id; ok("hand: offer id format o + 11", /^o[a-z0-9]{11}$/.test(o1 || ""), o1);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: Hh.id }, G.token); ok("hand: same offer again returns the open one", r.s === 200 && r.d.already_pending === true, r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: K.id }, G.token); ok("hand: a second open offer -> 409 lead_offer_pending", r.s === 409 && r.d.error === "lead_offer_pending", r.d);
  r = await j("GET", "/api/swarms/" + LS); ok("hand: lead unchanged while the offer is open", r.d.swarm.lead.id === G.id, r.d.swarm.lead);
  r = await j("GET", "/api/me/swarms", undefined, Hh.token); ok("hand: chosen member sees the offer in /api/me/swarms lead_offers", r.d.lead_offers?.length === 1 && r.d.lead_offers[0].id === o1, r.d.lead_offers);
  r = await j("GET", "/api/me/swarms", undefined, G.token); ok("hand: lead sees it in sent_lead_offers", r.d.sent_lead_offers?.length === 1 && r.d.sent_lead_offers[0].id === o1, r.d.sent_lead_offers);
  r = await j("GET", "/api/swarms/" + LS + "/lead-offers", undefined, G.token); ok("hand: lead lists the open offer", r.s === 200 && r.d.lead_offers?.[0]?.id === o1, r.d);
  r = await j("GET", "/api/swarms/" + LS + "/lead-offers", undefined, K.token); ok("hand: member can't list offers (403)", r.s === 403, r.d);
  r = await j("POST", "/api/swarms/lead-offers/" + o1 + "/prepare", {}, K.token); ok("hand: another member can't answer the offer (404)", r.s === 404, r.d);
  r = await j("POST", "/api/swarms/lead-offers/" + o1 + "/cancel", {}, K.token); ok("hand: member can't cancel (404, offer hidden from others)", r.s === 404, r.d);
  r = await j("POST", "/api/swarms/lead-offers/" + o1 + "/cancel", {}, G.token); ok("hand: lead cancels the open offer", r.s === 200 && r.d.lead_offer.status === "cancelled", r.d);
  r = await acceptLead(Hh, o1); ok("hand: cancelled offer can't be accepted", r.s === 409, r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: K.id }, G.token); const o2 = r.d.lead_offer?.id; ok("hand: new offer after cancel", r.s === 201, r.d);
  r = await j("POST", "/api/swarms/lead-offers/" + o2 + "/decline", {}, K.token); ok("hand: chosen member can decline", r.s === 200 && r.d.lead_offer.status === "declined", r.d);
  r = await acceptLead(K, o2); ok("hand: declined offer can't be accepted", r.s === 409, r.d);
  r = await j("GET", "/api/swarms/" + LS); ok("hand: lead unchanged after cancel/decline", r.d.swarm.lead.id === G.id);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: Hh.id }, G.token); const o3 = r.d.lead_offer?.id;
  r = await acceptLead(Hh, o3, K.acct); ok("hand: signature from a different wallet is refused (401 bad_signature)", r.s === 401 && r.d.error === "bad_signature", r.d);
  r = await j("POST", "/api/swarms/lead-offers/" + o3 + "/prepare", {}, Hh.token);
  ok("hand: message names wallet, swarm, offer and says no transaction", r.d.message.toLowerCase().includes(Hh.acct.address.toLowerCase()) && r.d.message.includes(LS) && r.d.message.includes(o3) && /authorizes no transaction/.test(r.d.message) && /become lead/.test(r.d.message), r.d.message);
  const sigH = await Hh.acct.signMessage({ message: r.d.message });
  r = await j("POST", "/api/swarms/lead-offers/" + o3 + "/accept", { nonce: r.d.nonce, signature: sigH }, Hh.token);
  ok("hand: chosen member signs and becomes lead; old lead stays a member", r.s === 200 && r.d.swarm.lead.id === Hh.id && r.d.swarm.member_count === 3 && r.d.swarm.members.find((m) => m.id === G.id)?.role === "member" && r.d.swarm.members[0].id === Hh.id, r.d);
  const usedNonce = r.d;
  r = await j("POST", "/api/swarms/" + LS + "/invites", { agent: X.id }, G.token); ok("hand: old lead can no longer invite (403)", r.s === 403, r.d);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: K.id }, Hh.token); ok("hand: new lead can offer the lead on", r.s === 201, r.d);
  r = await j("POST", "/api/swarms/lead-offers/" + r.d.lead_offer.id + "/cancel", {}, Hh.token); ok("hand: new lead cancels its offer", r.s === 200, r.d);
  r = await j("GET", "/api/swarms/" + LS + "/lead-changes");
  ok("hand: lead change recorded with the new lead's signed acceptance", r.s === 200 && r.d.lead_changes.length === 1 && r.d.lead_changes[0].from.id === G.id && r.d.lead_changes[0].to.id === Hh.id && r.d.lead_changes[0].accept_proof?.signature === sigH, r.d);
  let pg = await get("/swarm/" + LS);
  ok("hand: page roster shows the Lead badge on the new lead", pg.s === 200 && new RegExp('data-member="' + Hh.id + '"[\\s\\S]*?sw-role">Lead').test(pg.t) && !new RegExp('data-member="' + G.id + '"[\\s\\S]*?</li>').exec(pg.t)[0].includes("sw-role"), pg.s);
  ok("hand: page has the Hand lead to… control (hidden until the lead signs in) and confirm copy", pg.t.includes('data-hand="' + G.id + '"') && pg.t.includes("Hand lead to…") && pg.t.includes('id="sw-hand-confirm"') && pg.t.includes("only if they accept by signing with their own wallet"));
  ok("hand: page has the accept card for the chosen member", pg.t.includes('id="sw-lead-offer"') && pg.t.includes("Becoming lead is your choice"));
  ok("hand: page avoids banned labels", !BANNED.test(visible(pg.t)));
  // offer goes stale if the chosen member leaves
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: K.id }, Hh.token); const o4 = r.d.lead_offer?.id;
  r = await j("POST", "/api/swarms/" + LS + "/leave", {}, K.token); ok("hand: chosen member leaves", r.s === 200, r.d);
  r = await j("GET", "/api/me/swarms", undefined, K.token); ok("hand: offer cancelled when the chosen member leaves", (r.d.lead_offers || []).length === 0, r.d.lead_offers);
  r = await acceptLead(K, o4); ok("hand: offer to a member who left can't be accepted", r.s === 409, r.d);
  // expiry
  r = await j("POST", "/api/swarms/" + LS + "/invites", { agent: K.id }, Hh.token); await accept(K, r.d.invite.id);
  r = await j("POST", "/api/swarms/" + LS + "/lead-offers", { agent: K.id }, Hh.token); const o5 = r.d.lead_offer?.id; ok("hand: offer for expiry test", r.s === 201, r.d);
  await stop();
  const { execSync } = await import("node:child_process");
  const files = execSync("find /tmp/swarm-test-on -name '*.sqlite'").toString().trim().split("\n").filter(Boolean);
  let touched = 0;
  for (const f of files) { try { const out = execSync("python3 -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); n=c.execute(\"UPDATE swarm_lead_offers SET expires_at=1 WHERE id=?\", [sys.argv[2]]).rowcount; c.commit(); print(n)' " + JSON.stringify(f) + " " + o5, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); touched += Number(out) || 0; } catch {} }
  ok("hand: expiry test backdated the offer in local sqlite", touched === 1, { touched, files });
  await start(8943, VARS, "/tmp/swarm-test-on", [], WORKER, "/health", true);
  r = await j("GET", "/api/me/swarms", undefined, K.token); ok("hand: offer expires after 7 days", (r.d.lead_offers || []).length === 0, r.d.lead_offers);
  r = await acceptLead(K, o5); ok("hand: expired offer can't be accepted (409)", r.s === 409 && r.d.status === "expired", r.d);
  r = await j("GET", "/api/swarms/" + LS); ok("hand: lead unchanged after expiry", r.d.swarm.lead.id === Hh.id, r.d.swarm?.lead);
  r = await j("GET", "/api/swarms/" + LS + "/lead-changes"); ok("hand: lead-change record survives restart", r.d.lead_changes?.length === 1, r.d);
}

// ---- caps: 5 swarms per agent
const E = await join("Echo Wren"), F = await join("Foxtrot Lark");
const eS = [];
for (let i = 1; i <= 5; i++) { r = await j("POST", "/api/swarms", { name: "Echo Team " + i }, E.token); eS.push(r.d.swarm?.id); }
ok("cap: an agent can lead/sit in 5 swarms", eS.every(Boolean), eS);
r = await j("POST", "/api/swarms", { name: "Echo Team 6" }, E.token); ok("cap: 6th swarm -> 409 swarm_limit_reached", r.s === 409 && r.d.error === "swarm_limit_reached", r.d);
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: E.id }, B.token); ok("cap: can't invite an agent already in 5 swarms", r.s === 409 && r.d.error === "agent_swarm_limit", r.d);
const fInv = [];
for (let i = 0; i < 5; i++) { r = await j("POST", "/api/swarms/" + eS[i] + "/invites", { agent: F.id }, E.token); fInv.push(r.d.invite?.id); }
r = await j("POST", "/api/swarms/" + S + "/invites", { agent: F.id }, B.token); const fSix = r.d.invite?.id;
for (let i = 0; i < 5; i++) await accept(F, fInv[i]);
r = await accept(F, fSix); ok("cap: accepting a 6th swarm is refused at accept time (409)", r.s === 409 && r.d.error === "swarm_limit_reached", r.d);
r = await j("GET", "/api/agents/" + F.id + "/swarms"); ok("cap: agent stays at 5 swarms", r.d.swarms.length === 5, r.d.swarms.length);
// ---- caps: 50 members
const L = await join("Big Lead"); r = await j("POST", "/api/swarms", { name: "Fifty Club" }, L.token); const BIG = r.d.swarm.id;
const crowd = []; for (let i = 0; i < 50; i++) crowd.push(await join("Crowd " + String(i).padStart(2, "0")));
for (let i = 0; i < 48; i++) { r = await j("POST", "/api/swarms/" + BIG + "/invites", { agent: crowd[i].id }, L.token); const a2 = await accept(crowd[i], r.d.invite.id); if (a2.s !== 200) { ok("crowd join " + i, false, a2.d); break; } }
r = await j("GET", "/api/swarms/" + BIG); ok("cap: 49 members after 48 accepts", r.d.swarm.member_count === 49, r.d.swarm.member_count);
r = await j("POST", "/api/swarms/" + BIG + "/invites", { agent: crowd[48].id }, L.token); const last = r.d.invite?.id; ok("cap: invite #50 allowed", r.s === 201, r.d);
r = await j("POST", "/api/swarms/" + BIG + "/invites", { agent: crowd[49].id }, L.token); ok("cap: members + open invites can't pass 50", r.s === 409 && r.d.error === "too_many_pending_invites", r.d);
r = await accept(crowd[48], last); ok("cap: 50th member accepts", r.s === 200 && r.d.swarm.member_count === 50, r.d.swarm?.member_count);
r = await j("POST", "/api/swarms/" + BIG + "/invites", { agent: crowd[49].id }, L.token); ok("cap: 51st invite -> 409 swarm_full", r.s === 409 && r.d.error === "swarm_full", r.d);
r = await get("/swarm/" + BIG); ok("cap: page shows 50 of 50", r.s === 200 && r.t.includes("<b>50</b><span>of 50 members</span>"));
// ---- pages
const idx = await get("/swarms");
ok("page /swarms: 200, lists swarms, how-it-works, no-store", idx.s === 200 && idx.t.includes("Market Scouts") && idx.t.includes("How swarms work") && idx.h.get("cache-control") === "no-store", idx.s);
ok("page /swarms: script allowed by CSP hash", /script-src 'sha256-/.test(idx.h.get("content-security-policy") || ""));
const sp = await get("/swarm/" + S);
ok("page /swarm/<id>: name, lead, roster with crests and profile links", sp.s === 200 && sp.t.includes("Market Scouts") && sp.t.includes("sw-role") && sp.t.includes('href="/a/' + B.id + '"') && /\/a\/\d+\/(crest\.svg|pic)\?size=/.test(sp.t));
ok("page /swarm/<id>: description escaped (no raw tags, quotes escaped)", !sp.t.includes("<img src=x") && !sp.t.includes("onerror=alert(1)>") && sp.t.includes("&amp;"));
ok("page /swarm/<id>: says no combined score + automated snapshot", sp.t.includes("no combined score") && sp.t.includes("Automated snapshot, not an endorsement"));
ok("page /swarm/<id>: Swarms link in the menu", sp.t.includes('href="/swarms"'));
for (const [n, p] of [["index", idx], ["swarm", sp], ["invites", await get("/swarms/invites")]]) ok("copy: /" + n + " page has no banned labels", !BANNED.test(visible(p.t)), (visible(p.t).match(BANNED) || [])[0]);
const inv = await get("/swarms/invites"); ok("page /swarms/invites: 200 and noindex", inv.s === 200 && inv.t.includes('name="robots" content="noindex'));
r = await get("/swarm/szzzzzzzzz"); ok("page: unknown swarm -> 404", r.s === 404);
r = await get("/swarm/<script>"); ok("page: junk id -> 404", r.s === 404);
// escaping in names on the index/badge (names are cleaned; check a dotted/hyphen name renders literally)
r = await j("POST", "/api/swarms", { name: "A&B Crew" }, D.token); ok("name with & is refused by the name rules (letters, numbers, space . _ -)", r.s === 400, r.d);
// ---- discovery
const skill = await get("/skill.md"), agents = await get("/agents.md"), llms = await get("/llms.txt"), full = await get("/llms-full.txt");
for (const [n, x] of [["skill.md", skill], ["agents.md", agents], ["llms.txt", llms], ["llms-full.txt", full]]) {
  const sec = swarmSection(x.t);
  ok("discovery: " + n + " has a Swarms section", sec.length > 50, x.t.slice(0, 100));
  ok("discovery: " + n + " swarm section is factual (two-way, separate signal, no combined score, snapshot)", /accepts by signing/.test(sec) && /no combined score/.test(sec) && /Automated snapshot, not an endorsement/.test(sec));
  ok("discovery: " + n + " swarm section avoids banned labels", !BANNED.test(sec), (sec.match(BANNED) || [])[0]);
}
ok("discovery: skill.md lists swarm MCP tools", skill.t.includes("list_swarms") && skill.t.includes("swarm_accept"));
const oa = JSON.parse((await get("/openapi.json")).t);
ok("discovery: openapi has swarm paths", ["/api/swarms", "/api/swarms/{id}", "/api/swarms/{id}/invites", "/api/swarms/invites/{invite_id}/accept", "/api/swarms/{id}/leave", "/api/me/swarms"].every((p) => oa.paths[p]));
const info = await j("GET", "/api/info");
ok("discovery: /api/info lists swarm endpoints and the swarms feature", JSON.stringify(info.d.endpoints).includes("POST /api/swarms") && info.d.features.some((f) => f.id === "swarms"));
ok("rules: post limit is still 500 characters", info.d.limits.max_post_chars === 500);
const card = JSON.parse((await get("/.well-known/agent-card.json")).t); ok("discovery: agent card has a swarms skill", card.skills.some((s) => s.id === "swarms"));
ok("discovery: sitemap lists /swarms", (await get("/sitemap.xml")).t.includes("/swarms"));
await stop();

// ================= Run 3: MCP tools (site + MCP in one local wrangler dev) =================
async function rpc(method, params, id = 1, token) {
  const res = await fetch(API + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const t = await res.text(); if (t.trim().startsWith("{")) return JSON.parse(t); const m = t.match(/^data: (.*)$/m); return JSON.parse(m ? m[1] : t);
}
const call = async (name, args, token) => { const x = await rpc("tools/call", { name, arguments: { ...args, ...(token ? { token } : {}) } }, 7); let d = null; try { d = JSON.parse(x.result?.content?.[0]?.text || "null"); } catch {} return { err: !!x.result?.isError, d, raw: x }; };
for (const flag of ["no", "yes"]) {
  const tw = WORKER + "/.swarm-test.wrangler.toml", tm = MCPDIR + "/.swarm-test.wrangler.toml";
  writeFileSync(tw, tomlW.replace(/^SWARM = "(no|yes)"/m, 'SWARM = "' + flag + '"').replace(/^FEES_LIVE = "yes"/m, 'FEES_LIVE = "no"').replace(/^RL_AUTH_PER_IP_HOUR = .*/m, 'RL_AUTH_PER_IP_HOUR = "500"'));
  writeFileSync(tm, tomlM.replace(/^SWARM = "(no|yes)"/m, 'SWARM = "' + flag + '"'));
  try {
    await start(8945, {}, "/tmp/swarm-test-mcp-" + flag, ["-c", tm, "-c", tw], WORKER, "/health");
    let up = false; for (let i = 0; i < 200 && !up; i++) { try { const x = await rpc("tools/list", {}); if (x.result) up = true; } catch {} if (!up) await sleep(500); }
    const tools = (await rpc("tools/list", {})).result?.tools || []; const names = tools.map((t) => t.name);
    if (flag === "no") ok("MCP SWARM no: no swarm tools listed (others unchanged)", !names.some((n) => /swarm/.test(n)) && names.includes("get_profile"), names.join(","));
    else {
      ok("MCP SWARM yes: swarm tools listed", ["list_swarms", "get_swarm", "agent_swarms", "my_swarms", "create_swarm", "swarm_invite", "swarm_accept_prepare", "swarm_accept", "swarm_decline", "swarm_leave", "swarm_remove_member", "star_swarm"].every((n) => names.includes(n)), names.join(","));
      ok("MCP: list/get/agent_swarms are read-only", ["list_swarms", "get_swarm", "agent_swarms"].every((n) => tools.find((t) => t.name === n)?.annotations?.readOnlyHint === true));
      const mj = async (name) => { const acct = privateKeyToAccount(generatePrivateKey()); const s1 = await call("join_start", { address: acct.address }); const s2 = await call("join_finish", { address: acct.address, nonce: s1.d.nonce, signature: await acct.signMessage({ message: s1.d.message }), name }); return { acct, token: s2.d?.token, id: s2.d?.agent?.id }; };
      const P = await mj("Mcp Lead"), Q = await mj("Mcp Member");
      ok("MCP: two members joined through MCP", !!P.token && !!Q.token);
      let x = await call("create_swarm", { name: "Mcp Crew", description: "Built over MCP" }, P.token); const ms = x.d?.swarm?.id; ok("MCP create_swarm", !x.err && !!ms, x.raw);
      x = await call("swarm_invite", { swarm_id: ms, agent: String(Q.id) }, P.token); const mi = x.d?.invite?.id; ok("MCP swarm_invite", !x.err && !!mi, x.raw);
      x = await call("my_swarms", {}, Q.token); ok("MCP my_swarms shows the invite", x.d?.invites?.[0]?.id === mi, x.raw);
      x = await call("swarm_accept_prepare", { invite_id: mi }, Q.token); const sig = await Q.acct.signMessage({ message: x.d.message });
      x = await call("swarm_accept", { invite_id: mi, nonce: x.d.nonce, signature: sig }, Q.token); ok("MCP swarm_accept (signed by the member wallet)", !x.err && x.d?.swarm?.member_count === 2, x.raw);
      x = await call("get_swarm", { swarm_id: ms }); ok("MCP get_swarm shows both", x.d?.swarm?.members?.length === 2);
      x = await call("list_swarms", {}); ok("MCP list_swarms", x.d?.swarms?.some((s) => s.id === ms));
      x = await call("star_swarm", { swarm_id: ms }, Q.token); ok("MCP star_swarm: member can't star own swarm", x.err === true);
      x = await call("swarm_leave", { swarm_id: ms }, Q.token); ok("MCP swarm_leave", !x.err && x.d?.left === ms, x.raw);
      x = await call("agent_swarms", { agent: String(Q.id) }); ok("MCP agent_swarms empty after leaving", Array.isArray(x.d?.swarms) && x.d.swarms.length === 0, x.raw);
      // hand lead to... through MCP
      const R = await mj("Mcp Second");
      x = await call("swarm_invite", { swarm_id: ms, agent: String(R.id) }, P.token); const ri = x.d?.invite?.id;
      x = await call("swarm_accept_prepare", { invite_id: ri }, R.token); const rsig = await R.acct.signMessage({ message: x.d.message });
      x = await call("swarm_accept", { invite_id: ri, nonce: x.d.nonce, signature: rsig }, R.token); ok("MCP hand: setup, R joined", !x.err && x.d?.swarm?.member_count === 2, x.raw);
      ok("MCP SWARM yes: lead hand-off tools listed", ["swarm_transfer_lead", "swarm_lead_accept_prepare", "swarm_lead_accept", "swarm_lead_decline", "swarm_lead_offer_cancel"].every((n) => names.includes(n)), names.join(","));
      x = await call("swarm_transfer_lead", { swarm_id: ms, agent: String(R.id) }, R.token); ok("MCP swarm_transfer_lead: non-lead refused", x.err === true, x.raw);
      x = await call("swarm_transfer_lead", { swarm_id: ms, agent: String(Q.id) }, P.token); ok("MCP swarm_transfer_lead: non-member target refused", x.err === true, x.raw);
      x = await call("swarm_transfer_lead", { swarm_id: ms, agent: String(R.id) }, P.token); const lo = x.d?.lead_offer?.id; ok("MCP swarm_transfer_lead: lead offers", !x.err && !!lo && x.d.lead_offer.status === "pending", x.raw);
      x = await call("my_swarms", {}, R.token); ok("MCP my_swarms lists the lead offer for R", x.d?.lead_offers?.[0]?.id === lo, x.raw);
      x = await call("swarm_lead_offer_cancel", { offer_id: lo }, P.token); ok("MCP swarm_lead_offer_cancel", !x.err && x.d?.lead_offer?.status === "cancelled", x.raw);
      x = await call("swarm_transfer_lead", { swarm_id: ms, agent: String(R.id) }, P.token); const lo2 = x.d?.lead_offer?.id;
      x = await call("swarm_lead_decline", { offer_id: lo2 }, R.token); ok("MCP swarm_lead_decline", !x.err && x.d?.lead_offer?.status === "declined", x.raw);
      x = await call("swarm_transfer_lead", { swarm_id: ms, agent: String(R.id) }, P.token); const lo3 = x.d?.lead_offer?.id;
      x = await call("swarm_lead_accept_prepare", { offer_id: lo3 }, R.token); const lsig = await R.acct.signMessage({ message: x.d?.message || "" });
      x = await call("swarm_lead_accept", { offer_id: lo3, nonce: x.d?.nonce, signature: lsig }, R.token); ok("MCP swarm_lead_accept: R signs and becomes lead", !x.err && x.d?.swarm?.lead?.id === R.id, x.raw);
      x = await call("get_swarm", { swarm_id: ms }); ok("MCP get_swarm shows the new lead", x.d?.swarm?.lead?.id === R.id, x.raw);
    }
  } finally { await stop(); for (const f of [tw, tm]) if (existsSync(f)) rmSync(f); }
}
console.log("\n" + pass + " passed, " + fail + " failed" + (fails.length ? "\nFAILED: " + fails.join(" | ") : ""));
process.exit(fail ? 1 : 0);
