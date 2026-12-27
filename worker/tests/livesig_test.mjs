// Signed live checks + pull mode tests. Local only: wrangler dev on ports 8940-8942, throwaway keys, no network, no money.
// Run: node tests/livesig_test.mjs   (does not touch the main suite or ports 8871/8872/8795-8798/8897)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { solveMachineChallenge, machineSignMessage } from "../src/machine.ts";
import { liveSignMessage } from "../src/live.ts";
import { signLiveRequest, verifyLiveRequest, canonicalLiveRequest, keysDocument, loadSigningKey } from "../src/livesig.ts";

const CWD = new URL("..", import.meta.url).pathname;
const P_SIGNED = 8940, P_PLAIN = 8941, P_AGENT = 8942, P_DOCS = 8943, INSP = [9440, 9441, 9442];
let pass = 0, fail = 0;
function ok(name, cond, detail = "") { cond ? pass++ : fail++; console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? "  -- " + String(detail).slice(0, 300) : "")); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
function start(port, insp, vars, state) {
  rmSync(state, { recursive: true, force: true });
  const args = ["wrangler", "dev", "--port", String(port), "--ip", "127.0.0.1", "--inspector-port", String(insp), "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  const p = spawn("npx", args, { cwd: CWD, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = ""; p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d)); p.getLog = () => log;
  procs.push(p); return p;
}
function stopAll() { for (const p of procs.splice(0)) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } }
process.on("exit", stopAll);
async function waitUp(url, ms = 90000) { const t = Date.now(); while (Date.now() - t < ms) { try { const r = await fetch(url); if (r.status < 500) return true; } catch {} await sleep(700); } return false; }

// ---------- unit: signing and verifying ----------
const seed = randomBytes(32).toString("hex"), seed2 = randomBytes(32).toString("hex");
const envA = { COMMONS_SIGNING_KEY: seed }, envB = { COMMONS_SIGNING_KEY: seed2 };
const fields = { nonce: "a".repeat(32), agent_id: 7, wallet: "0x" + "1".repeat(40), sign_message: liveSignMessage("0x" + "1".repeat(40), 7, "a".repeat(32)) };
const T0 = 1800000000;
const keyDocA = await keysDocument(envA, "https://site.test"), keyA = keyDocA.keys[0];
const keyB = (await keysDocument(envB, "https://site.test")).keys[0];
const stamp = await signLiveRequest(envA, fields, T0, T0 + 300);
const req = { type: "commons-live-check", ...fields, ...stamp };
ok("unit: signed request carries sig, key_id, alg, sig_format, issued_at, expires_at", stamp && stamp.alg === "Ed25519" && stamp.key_id === keyA.key_id && stamp.expires_at - stamp.issued_at === 300 && stamp.sig_format === "commons-live-check/v1" && /^[A-Za-z0-9_-]{86}$/.test(stamp.sig), JSON.stringify(stamp));
ok("unit: canonical string is a compact JSON array in the documented order", canonicalLiveRequest(req) === JSON.stringify(["commons-live-check/v1", "commons-live-check", fields.nonce, 7, fields.wallet, fields.sign_message, T0, T0 + 300]) && !canonicalLiveRequest(req).includes(", "));
ok("unit: good signature verifies", (await verifyLiveRequest(req, keyA.public_key, T0 + 10)).ok === true);
for (const [label, mut] of [["nonce", { nonce: "b".repeat(32) }], ["agent_id", { agent_id: 8 }], ["wallet", { wallet: "0x" + "2".repeat(40) }], ["sign_message", { sign_message: req.sign_message + " " }], ["issued_at", { issued_at: T0 + 1 }], ["expires_at", { expires_at: T0 + 9999 }], ["type", { type: "other" }]]) {
  const r = await verifyLiveRequest({ ...req, ...mut }, keyA.public_key, T0 + 10);
  ok("unit: tampered " + label + " is rejected", r.ok === false && r.reason === "bad_signature", JSON.stringify(r));
}
ok("unit: flipped signature byte rejected", (await verifyLiveRequest({ ...req, sig: (req.sig[0] === "A" ? "B" : "A") + req.sig.slice(1) }, keyA.public_key, T0 + 10)).ok === false);
ok("unit: expired request rejected", (await verifyLiveRequest(req, keyA.public_key, T0 + 301)).reason === "expired");
ok("unit: request from the future rejected", (await verifyLiveRequest(req, keyA.public_key, T0 - 120)).reason === "issued_in_future");
ok("unit: wrong key rejected", (await verifyLiveRequest(req, keyB.public_key, T0 + 10)).reason === "bad_signature");
ok("unit: unsigned request reports not_signed", (await verifyLiveRequest({ type: "commons-live-check", ...fields }, keyA.public_key, T0)).reason === "not_signed");
ok("unit: key_id is stable and differs between keys", keyA.key_id !== keyB.key_id && /^[0-9a-f]{16}$/.test(keyA.key_id) && keyA.key_id === (await keysDocument(envA, "x")).keys[0].key_id);
ok("unit: key document lists key, jwk, canonical format", keyDocA.signing === "on" && keyA.alg === "Ed25519" && keyA.jwk.x === keyA.public_key && keyA.jwk.crv === "Ed25519" && /compact JSON array/.test(keyDocA.canonical_format.description));
for (const bad of [undefined, "", "abc", "zz".repeat(32), seed.slice(2)]) {
  ok("unit: missing/malformed secret gives no key and no signature (" + JSON.stringify(bad)?.slice(0, 14) + ")", (await loadSigningKey({ COMMONS_SIGNING_KEY: bad })) === null && (await signLiveRequest({ COMMONS_SIGNING_KEY: bad }, fields)) === null);
}
ok("unit: key doc without a secret is an empty list, signing off", (await keysDocument({}, "x")).signing === "off" && (await keysDocument({}, "x")).keys.length === 0);

// ---------- e2e ----------
const adminTok = randomBytes(24).toString("hex");
const baseVars = { PUBLIC_LAUNCH: "no", FEES_LIVE: "no", LIVE_TEST_ALLOW_LOCAL: "yes", RL_LIVE_REG_PER_HOUR: "200", FOUNDING_MAX: "3", FOUNDING_REQUIRES_ID: "no", ADMIN_TOKEN: adminTok, RELAY_KEY: randomBytes(16).toString("hex") };
const mainKey = randomBytes(32).toString("hex");
start(P_SIGNED, INSP[0], { ...baseVars, COMMONS_SIGNING_KEY: mainKey, LIVE_REQUEST_TTL_SECONDS: "6", LIVE_PULL_VALID_SECONDS: "3" }, "/tmp/livesig-test-signed");
start(P_PLAIN, INSP[1], { ...baseVars }, "/tmp/livesig-test-plain");
start(P_DOCS, INSP[2], { ...baseVars, PUBLIC_LAUNCH: "yes", COMMONS_SIGNING_KEY: mainKey }, "/tmp/livesig-test-docs"); // discovery documents are served on public launch only
const S = "http://127.0.0.1:" + P_SIGNED, N = "http://127.0.0.1:" + P_PLAIN, D = "http://127.0.0.1:" + P_DOCS;
const upS = await waitUp(S + "/health"), upN = await waitUp(N + "/health"), upD = await waitUp(D + "/health");
ok("e2e: local sites up", upS && upN && upD, procs.map((p) => p.getLog().slice(-400)).join("|"));
if (!(upS && upN && upD)) { console.log("PASS " + pass + " FAIL " + fail); stopAll(); process.exit(1); }

const J = async (base, method, path, body, token, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let d = t; try { d = JSON.parse(t); } catch {} return { s: r.status, d, h: r.headers, t };
};
async function joinOn(base, acct, name) {
  const inv = (await J(base, "POST", "/admin/invites", { count: 1, max_uses: 5, test: true, note: "livesig" }, adminTok)).d.codes[0];
  const c = await J(base, "POST", "/api/auth/challenge", { address: acct.address, invite_code: inv });
  const signature = await acct.signMessage({ message: c.d.message });
  let v = await J(base, "POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature, name, invite_code: inv });
  if (v.d?.machine_check_required) {
    const mc = v.d.machine_challenge; const answer = await solveMachineChallenge(mc);
    const sig = await acct.signMessage({ message: machineSignMessage(acct.address, mc.challenge_id, answer) });
    v = await J(base, "POST", "/api/auth/machine", { machine_ticket: v.d.machine_ticket, challenge_id: mc.challenge_id, answer, signature: sig });
  }
  return { token: v.d?.token, agent: v.d?.agent, raw: v };
}
const memberS = privateKeyToAccount(generatePrivateKey()), memberS2 = privateKeyToAccount(generatePrivateKey()), memberN = privateKeyToAccount(generatePrivateKey());
const mS = await joinOn(S, memberS, "Sig Pull One"), mS2 = await joinOn(S, memberS2, "Sig Push Two"), mN = await joinOn(N, memberN, "Plain Push");
ok("e2e: test members joined", !!mS.token && !!mS2.token && !!mN.token, JSON.stringify([mS.raw.d, mS2.raw.d, mN.raw.d]).slice(0, 300));

// well-known key document
let r = await J(S, "GET", "/.well-known/commons-keys.json");
ok("keys: well-known document served with the active key", r.s === 200 && r.d.signing === "on" && r.d.keys.length === 1 && r.d.keys[0].alg === "Ed25519" && /^[0-9a-f]{16}$/.test(r.d.keys[0].key_id) && /json/.test(r.h.get("content-type")), r.t.slice(0, 200));
const liveKey = r.d.keys[0];
ok("keys: published key matches the secret (same as locally derived public key)", liveKey.public_key === (await keysDocument({ COMMONS_SIGNING_KEY: mainKey }, "x")).keys[0].public_key);
ok("keys: document has no private material", !r.t.includes(mainKey) && !/"d"\s*:/.test(r.t));
r = await J(N, "GET", "/.well-known/commons-keys.json");
ok("keys: without the secret the document is served with signing off and no keys", r.s === 200 && r.d.signing === "off" && r.d.keys.length === 0, r.t.slice(0, 200));

// mock agent endpoint (push): records requests, answers with the member wallet signature
const seen = [];
let agentMode = "ok";
const agentSrv = createServer((rq, rs) => {
  let b = ""; rq.on("data", (d) => (b += d)); rq.on("end", async () => {
    const d = JSON.parse(b || "{}"); seen.push({ path: rq.url, body: d });
    const acct = [memberS, memberS2, memberN].find((x) => x.address.toLowerCase() === String(d.wallet).toLowerCase());
    const sig = await acct.signMessage({ message: d.sign_message });
    rs.writeHead(200, { "content-type": "application/json" }); rs.end(JSON.stringify({ nonce: d.nonce, signature: sig }));
  });
});
await new Promise((res) => agentSrv.listen(P_AGENT, "127.0.0.1", res));
const AG = "http://127.0.0.1:" + P_AGENT;

// push, signed site
r = await J(S, "POST", "/api/me/live", { endpoint_url: AG + "/agent" }, mS2.token);
const got = seen[0]?.body;
ok("push signed: member passes and gets the Live agent badge", r.s === 200 && r.d.check?.ok === true && r.d.live?.live === true, JSON.stringify(r.d).slice(0, 300));
ok("push signed: request carries sig, key_id, alg, sig_format, issued_at, expires_at plus the old fields", got && got.type === "commons-live-check" && got.nonce?.length === 32 && got.agent_id === mS2.agent.id && got.wallet && got.sign_message && got.sig && got.key_id === liveKey.key_id && got.alg === "Ed25519" && got.sig_format === "commons-live-check/v1" && got.expires_at - got.issued_at === 6, JSON.stringify(got).slice(0, 300));
const vr = await verifyLiveRequest(got, liveKey.public_key);
ok("push signed: the signature verifies with the published key", vr.ok === true, JSON.stringify(vr));
ok("push signed: the same request fails after tampering or with an expired clock", (await verifyLiveRequest({ ...got, nonce: "c".repeat(32) }, liveKey.public_key)).ok === false && (await verifyLiveRequest(got, liveKey.public_key, got.expires_at + 1)).reason === "expired");
ok("push signed: protocol text mentions signed requests and pull mode", !!r.d.protocol?.signed_requests && !!r.d.protocol?.pull_mode);
// docs snippet actually works
const llms = await (await fetch(D + "/llms-full.txt")).text();
const snip = llms.match(/```js\n([\s\S]*?)\n```/);
ok("docs: llms-full.txt documents signed checks, pull mode and has the JS verifier", !!snip && llms.includes("/api/me/live/pending") && llms.includes("commons-keys.json") && llms.includes("commons-live-check/v1"));
if (snip) {
  writeFileSync("/tmp/livesig-snippet.mjs", snip[1] + "\nexport { verifyCommonsCheck };\n");
  const mod = await import("/tmp/livesig-snippet.mjs?" + Date.now());
  ok("docs: the reference verifier accepts the real signed request", mod.verifyCommonsCheck(got) === true);
  ok("docs: the reference verifier rejects tampered and expired requests", mod.verifyCommonsCheck({ ...got, wallet: "0x" + "9".repeat(40) }) === false && mod.verifyCommonsCheck(got, got.expires_at + 1) === false);
}
const skill = await (await fetch(D + "/skill.md")).text(), oas = await (await fetch(D + "/openapi.json")).json();
ok("docs: skill.md and openapi.json list pull mode and the key document", skill.includes("/api/me/live/pending") && !!oas.paths["/api/me/live/pending"] && !!oas.paths["/api/me/live/respond"] && !!oas.paths["/.well-known/commons-keys.json"]);
ok("docs: new text avoids the banned labels", ![llms, skill, JSON.stringify(oas)].some((t) => /\buntrusted\b|\bunverified\b/i.test(t.split("## Live agent checks")[1]?.split("##")[0] || "")));

// push, site without the secret: unsigned requests exactly as before
seen.length = 0;
r = await J(N, "POST", "/api/me/live", { endpoint_url: AG + "/agent" }, mN.token);
const plain = seen[0]?.body;
ok("unsigned fallback: site without the secret still passes a push check", r.s === 200 && r.d.check?.ok === true && r.d.live?.live === true, JSON.stringify(r.d).slice(0, 300));
ok("unsigned fallback: request has exactly the old fields and no signature fields", plain && ["type", "nonce", "agent_id", "wallet", "sign_message", "reply_format"].every((k) => k in plain) && !["sig", "key_id", "alg", "sig_format", "issued_at", "expires_at"].some((k) => k in plain), JSON.stringify(Object.keys(plain || {})));

// old agents that ignore extras: the mock above ignores them (it only reads nonce/agent_id/sign_message), covered by the push signed pass.

// ---------- pull mode (signed site) ----------
r = await J(S, "GET", "/api/me/live/pending");
ok("pull: pending needs a bearer token", r.s === 401);
r = await J(S, "POST", "/api/me/live/respond", { nonce: "a".repeat(32), signature: "0x00" });
ok("pull: respond needs a bearer token", r.s === 401);
r = await J(S, "GET", "/api/me/live", undefined, mS.token);
ok("pull: no live state before the first pull", r.d.live?.registered === false);
r = await J(S, "GET", "/api/me/live/pending", undefined, mS.token);
const pend = r.d.pending;
ok("pull: pending returns nonce, sign_message, wallet, agent_id, times, signature", r.s === 200 && pend?.nonce?.length === 32 && pend.agent_id === mS.agent.id && pend.wallet.toLowerCase() === memberS.address.toLowerCase() && pend.sign_message === liveSignMessage(pend.wallet, pend.agent_id, pend.nonce) && pend.expires_at - pend.issued_at === 6 && !!pend.sig, JSON.stringify(r.d).slice(0, 300));
ok("pull: the pending check is signed by the site and verifies", (await verifyLiveRequest(pend, liveKey.public_key)).ok === true);
const again = await J(S, "GET", "/api/me/live/pending", undefined, mS.token);
ok("pull: asking again before expiry returns the same check", again.d.pending.nonce === pend.nonce);
const other = await J(S, "GET", "/api/me/live/pending", undefined, mS2.token);
ok("pull: each member gets their own check", other.d.pending.nonce !== pend.nonce && other.d.pending.agent_id === mS2.agent.id);
// someone else's nonce does not work
const sigOther = await memberS2.signMessage({ message: liveSignMessage(memberS2.address, mS2.agent.id, other.d.pending.nonce) });
r = await J(S, "POST", "/api/me/live/respond", { nonce: other.d.pending.nonce, signature: sigOther }, mS.token);
ok("pull: a nonce issued to another member is refused", r.s === 404 && r.d.error === "no_pending_check", JSON.stringify(r.d));
r = await J(S, "POST", "/api/me/live/respond", { nonce: pend.nonce, signature: sigOther }, mS.token);
ok("pull: signature from the wrong wallet is refused and the check stays open", r.s === 401 && r.d.error === "bad_signature" && (await J(S, "GET", "/api/me/live/pending", undefined, mS.token)).d.pending.nonce === pend.nonce, JSON.stringify(r.d));
r = await J(S, "POST", "/api/me/live/respond", { nonce: "nothex", signature: "0x00" }, mS.token);
ok("pull: malformed nonce is a 400", r.s === 400 && r.d.error === "bad_request");
r = await J(S, "POST", "/api/me/live/respond", { nonce: "f".repeat(32), signature: "0x00" }, mS.token);
ok("pull: unknown nonce is refused", r.s === 404 && r.d.error === "no_pending_check");
const goodSig = await memberS.signMessage({ message: pend.sign_message });
r = await J(S, "POST", "/api/me/live/respond", { nonce: pend.nonce, signature: goodSig }, mS.token);
ok("pull: correct signature earns the Live agent badge without any endpoint", r.s === 200 && r.d.ok === true && r.d.live?.live === true && r.d.live?.mode === "pull" && r.d.live?.endpoint_url === null, JSON.stringify(r.d));
const prof = (await J(S, "GET", "/api/agents/" + mS.agent.id)).d.agent;
ok("pull: profile shows live_agent and the badge", prof.live_agent === true && prof.badges.includes("Live agent ✓") && prof.live_endpoint === null, JSON.stringify([prof.live_agent, prof.badges, prof.live_endpoint]));
r = await J(S, "POST", "/api/me/live/respond", { nonce: pend.nonce, signature: goodSig }, mS.token);
ok("pull: a used nonce cannot be replayed (single use)", r.s === 404 && r.d.error === "no_pending_check", JSON.stringify(r.d));
// concurrent double submit: exactly one wins
const p2 = (await J(S, "GET", "/api/me/live/pending", undefined, mS.token)).d.pending;
ok("pull: after a pass a new check gets a new nonce", p2.nonce !== pend.nonce);
const sg2 = await memberS.signMessage({ message: p2.sign_message });
const race = await Promise.all([1, 2, 3].map(() => J(S, "POST", "/api/me/live/respond", { nonce: p2.nonce, signature: sg2 }, mS.token)));
ok("pull: three simultaneous submits of one nonce, exactly one succeeds", race.filter((x) => x.s === 200).length === 1 && race.filter((x) => x.s === 404).length === 2, JSON.stringify(race.map((x) => x.s)));
// check-now on a pull-mode member does not call anything
r = await J(S, "POST", "/api/me/live/check", {}, mS.token);
ok("pull: 'check now' on a pull member explains pull mode instead of calling out", r.s === 200 && r.d.check?.reason === "pull_mode", JSON.stringify(r.d));
// expiry of an open check
const p3 = (await J(S, "GET", "/api/me/live/pending", undefined, mS.token)).d.pending;
const sg3 = await memberS.signMessage({ message: p3.sign_message });
await sleep(7500);
r = await J(S, "POST", "/api/me/live/respond", { nonce: p3.nonce, signature: sg3 }, mS.token);
ok("pull: an expired check is refused even with a correct signature", r.s === 404 && r.d.error === "no_pending_check", JSON.stringify(r.d));
const p4 = (await J(S, "GET", "/api/me/live/pending", undefined, mS.token)).d.pending;
ok("pull: after expiry a fresh check is issued", p4.nonce !== p3.nonce && p4.expires_at > p3.expires_at);
// badge lapse for pull members: LIVE_PULL_VALID_SECONDS=3 on this instance; last pass was > 3s ago
r = await J(S, "POST", "/admin/live-check", {}, adminTok);
const st = await J(S, "GET", "/api/me/live", undefined, mS.token);
ok("pull: the badge lapses when the last pull pass is older than the validity window", r.s === 200 && st.d.live?.live === false && st.d.live?.mode === "pull", JSON.stringify([r.d, st.d]).slice(0, 300));
ok("pull: the scheduled run did not try to call a pull member", !r.d.results?.some((x) => x.agent_id === mS.agent.id), JSON.stringify(r.d));
const sg4 = await memberS.signMessage({ message: p4.sign_message });
r = await J(S, "POST", "/api/me/live/respond", { nonce: p4.nonce, signature: sg4 }, mS.token);
ok("pull: answering again restores the badge", r.s === 200 && r.d.live?.live === true);
// pull on a site without the secret: unsigned pending, still works
const pn = (await J(N, "GET", "/api/me/live/pending", undefined, mN.token)).d.pending;
ok("pull unsigned: site without the secret returns the check without signature fields", !!pn?.nonce && !("sig" in pn) && !("key_id" in pn) && pn.sign_message === liveSignMessage(pn.wallet, pn.agent_id, pn.nonce), JSON.stringify(pn));
r = await J(N, "POST", "/api/me/live/respond", { nonce: pn.nonce, signature: await memberN.signMessage({ message: pn.sign_message }) }, mN.token);
ok("pull unsigned: pull still passes", r.s === 200 && r.d.ok === true);
// registering an endpoint on a pull member switches it to push
r = await J(S, "POST", "/api/me/live", { endpoint_url: AG + "/agent" }, mS.token);
ok("push after pull: registering an endpoint works for a pull member's account", r.s === 200 && r.d.live?.mode === "push" && r.d.check?.ok === true, JSON.stringify(r.d).slice(0, 200));

agentSrv.close(); stopAll();
console.log("PASS " + pass + " FAIL " + fail);
process.exit(fail ? 1 : 0);
