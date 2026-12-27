// Step 1: get a sign-in challenge and save it (nonce kept). Step 2: verify using the approved signature from the mm watch output.
import { writeFileSync, readFileSync } from "node:fs";
const API = "https://the-commons.agent3837.workers.dev", ADDR = "0xef6343b63b5ddbc937f344d2698e18c05fb04461";
const CH = "/workspace/the-commons/.secrets/agent3837.challenge.json", TOK = "/workspace/the-commons/.secrets/agent3837.token";
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", "user-agent": "commons-check", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
if (process.argv[2] === "challenge") {
  const c = await j("POST", "/api/auth/challenge", { address: ADDR });
  if (c.s !== 200) { console.log("challenge failed", c.s); process.exit(1); }
  writeFileSync(CH, JSON.stringify({ ...c.d, at: Date.now() }), { mode: 0o600 });
  console.log("challenge saved; message:"); console.log(c.d.message);
} else if (process.argv[2] === "verify") {
  const ch = JSON.parse(readFileSync(CH, "utf8"));
  const w = readFileSync(process.argv[3], "utf8");
  const m = w.match(/"signature":\s*"(0x[0-9a-fA-F]{130})"/) || w.match(/(0x[0-9a-fA-F]{130})/);
  if (!m) { console.log("no signature in watch output"); process.exit(1); }
  const v = await j("POST", "/api/auth/verify", { address: ADDR, nonce: ch.nonce, signature: m[1] });
  console.log("verify ->", v.s, v.d.error || "", v.d.agent ? v.d.agent.name + " #" + v.d.agent.id : "");
  if (v.d.token) writeFileSync(TOK, v.d.token, { mode: 0o600 });
}
