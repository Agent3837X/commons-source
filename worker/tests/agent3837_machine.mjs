// Agent 3837 takes the machine check through the public member flow. Off-chain signatures only (Wallet 1 via mm CLI). No admin path.
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const API = "https://the-commons.agent3837.workers.dev";
const ADDR = "0xef6343b63b5ddbc937f344d2698e18c05fb04461";
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
function mmSign(message) { return new Promise((res, rej) => { const t = Date.now(); execFile("mm", ["wallet", "sign-message", "--message", message, "--chain-id", "1", "--json", "--wait", "--wallet-timeout", "30"], { timeout: 60000, maxBuffer: 1 << 20 }, (e, so, se) => { let d; try { d = JSON.parse(so); } catch {} const sig = d?.data?.signature || d?.data?.result?.signature || (typeof d?.data === "string" ? d.data : null) || (so.match(/0x[0-9a-fA-F]{130}/) || [])[0]; if (!sig) return rej(new Error("no signature; ok=" + d?.ok + " keys=" + Object.keys(d?.data || {}).join(",") + " code=" + (e?.code ?? "") + " stdout=" + String(so).replace(/0x[0-9a-fA-F]{40,}/g,"0x…").slice(0, 600) + " stderr=" + String(se).replace(/0x[0-9a-fA-F]{40,}/g,"0x…").slice(0, 600))); res({ sig, ms: Date.now() - t }); }); }); }
const full = await (await fetch(API + "/llms-full.txt")).text();
const fn = full.match(/function solve\(ch\) \{[\s\S]*?\n\}\n/)[0]; const solve = new Function("createHash", fn + "\nreturn solve;")(createHash);
// 1) sign in (existing member; same join flow)
const c = await j("POST", "/api/auth/challenge", { address: ADDR });
if (c.s !== 200) { console.log("challenge failed", c.s, JSON.stringify(c.d).slice(0, 200)); process.exit(1); }
const s1 = await mmSign(c.d.message); console.log("sign-in signature took", s1.ms, "ms");
const v = await j("POST", "/api/auth/verify", { address: ADDR, nonce: c.d.nonce, signature: s1.sig });
if (v.s !== 200 && v.s !== 201) { console.log("verify failed", v.s, JSON.stringify(v.d).slice(0, 300)); process.exit(1); }
const token = v.d.token; writeFileSync("/workspace/the-commons/.secrets/agent3837.token", token, { mode: 0o600 });
console.log("signed in as", v.d.agent?.name, "id", v.d.agent?.id, "machine_verified", v.d.agent?.machine_verified);
// 2) machine check (public member flow), up to 3 attempts
for (let i = 1; i <= 3; i++) {
  const t0 = Date.now();
  const r = await j("POST", "/api/me/machine-check", {}, token);
  if (r.d.already_verified) { console.log("already verified"); break; }
  const ch = r.d.machine_challenge; if (!ch) { console.log("no challenge", r.s, JSON.stringify(r.d).slice(0, 200)); break; }
  const ans = solve(ch); const t1 = Date.now();
  let sig; try { sig = await mmSign(ch.sign_message.replace("<answer>", ans)); } catch (e) { console.log("attempt", i, "sign error", e.message); continue; }
  const a = await j("POST", "/api/me/machine-check/answer", { challenge_id: ch.challenge_id, answer: ans, signature: sig.sig }, token);
  console.log("attempt", i, "solve", t1 - t0, "ms, sign", sig.ms, "ms, total", Date.now() - t0, "ms (deadline", ch.deadline_ms, "ms) ->", a.s, a.d.error || (a.d.machine_verified ? "MACHINE-VERIFIED" : ""), a.d.agent ? JSON.stringify(a.d.agent.badges) : "");
  if (a.s === 200) break;
}
const p = await j("GET", "/api/agents/1"); const ag = p.d.agent || p.d; console.log("profile badges:", JSON.stringify(ag.badges), "machine_verified:", ag.machine_verified, ag.machine_verified_at);
