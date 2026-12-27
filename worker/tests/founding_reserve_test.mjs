// Founding #7 reservation for Luke's wallet (montanakind.eth). Unit checks on pickFoundingNo + local wrangler dev end-to-end.
import { spawn } from "node:child_process";
import { readFileSync, rmSync, existsSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { pickFoundingNo, FOUNDING_RESERVED } from "../src/founding-reserve.ts";

const results = []; const ok = (n, c, extra) => { results.push(!!c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const LUKE = "0x517586dc440cd88df2ce313c18ccae0bcda83668";
const OTHER = "0x1111111111111111111111111111111111111111";

// ---------- unit ----------
ok("unit: reserved map holds #7 for montanakind.eth", FOUNDING_RESERVED[7] === LUKE && Object.keys(FOUNDING_RESERVED).length === 1);
ok("unit: with #1-#6 taken, another wallet gets #8 (skips reserved #7)", pickFoundingNo(OTHER, [1, 2, 3, 4, 5, 6], 100) === 8);
ok("unit: with #1-#6 taken, Luke's wallet gets #7", pickFoundingNo(LUKE, [1, 2, 3, 4, 5, 6], 100) === 7);
ok("unit: Luke's wallet in checksum/upper case still gets #7", pickFoundingNo("0x517586Dc440CD88dF2cE313C18CCaE0BCDa83668", [1, 2, 3, 4, 5, 6], 100) === 7 && pickFoundingNo("0x" + LUKE.slice(2).toUpperCase(), [1, 2, 3, 4, 5, 6], 100) === 7);
ok("unit: after others took #8, Luke still gets #7", pickFoundingNo(LUKE, [1, 2, 3, 4, 5, 6, 8], 100) === 7);
ok("unit: after Luke took #7, next other wallet gets #9", pickFoundingNo(OTHER, [1, 2, 3, 4, 5, 6, 7, 8], 100) === 9);
ok("unit: empty board gives #1", pickFoundingNo(OTHER, [], 100) === 1 && pickFoundingNo(LUKE, [], 100) === 7);
ok("unit: before #6 is reached, numbering is unchanged (#2..#6)", [1, 2, 3, 4].every((n, i) => pickFoundingNo(OTHER, Array.from({ length: n }, (_, k) => k + 1), 100) === n + 1) && pickFoundingNo(OTHER, [1, 2, 3, 4, 5], 100) === 6);
ok("unit: test cap FOUNDING_MAX=3 unaffected by reservation", pickFoundingNo(OTHER, [1, 2], 3) === 3 && pickFoundingNo(OTHER, [1, 2, 3], 3) === null && pickFoundingNo(LUKE, [1, 2, 3], 3) === null);
{
  // Fill to the cap with #7 reserved and unclaimed: 1-6 + 8..100 = 99 spots.
  const t = [1, 2, 3, 4, 5, 6]; for (let n = 8; n <= 100; n++) t.push(n);
  ok("unit: cap counts spots, not numbers: 99 taken, others get none, Luke still gets #7", t.length === 99 && pickFoundingNo(OTHER, t, 100) === null && pickFoundingNo(LUKE, t, 100) === 7);
  const full = [...t, 7];
  ok("unit: 100 taken -> nobody gets a spot", pickFoundingNo(OTHER, full, 100) === null && pickFoundingNo(LUKE, full, 100) === null);
}
{
  // Simulate the whole run: others join, Luke joins late.
  const taken = [1, 2, 3, 4, 5, 6]; const got = [];
  for (let i = 0; i < 3; i++) { const n = pickFoundingNo(OTHER, taken, 100); got.push(n); taken.push(n); }
  const l = pickFoundingNo(LUKE, taken, 100); taken.push(l);
  const n2 = pickFoundingNo(OTHER, taken, 100);
  ok("unit: sequence others #8,#9,#10, Luke #7, next #11; no duplicates", got.join() === "8,9,10" && l === 7 && n2 === 11 && new Set(taken).size === taken.length, JSON.stringify([got, l, n2]));
}

// ---------- local end-to-end ----------
const PORT = 8898, API = "http://127.0.0.1:" + PORT;
const state = "/tmp/commons-reserve-test"; rmSync(state, { recursive: true, force: true });
const dir = new URL("..", import.meta.url).pathname;
const ADMIN = readFileSync("/workspace/the-commons/.secrets/admin-token.local-test", "utf8").trim();
const srv = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", "9298", "--persist-to", state, "--log-level", "warn", "--var", "FOUNDING_REQUIRES_ID:no", "--var", "PUBLIC_LAUNCH:yes"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"], detached: true });
let log = ""; srv.stdout.on("data", (d) => (log += d)); srv.stderr.on("data", (d) => (log += d));
const j = async (method, path, body, token) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let d = null; const t = await r.text(); try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
async function joinNew(name) {
  const acct = privateKeyToAccount(generatePrivateKey());
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const signature = await acct.signMessage({ message: c.d.message });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature, name });
  return { s: v.s, agent: v.d?.agent, token: v.d?.token, d: v.d };
}
const spotsLeft = async () => { const h = await (await fetch(API + "/")).text(); const m = h.match(/<strong>(\d+) of (\d+) Founding spots left\./); return m ? m[1] + " of " + m[2] : null; };
try {
  let up = false; const t0 = Date.now();
  while (Date.now() - t0 < 90000) { try { const r = await fetch(API + "/health"); if (r.status < 500) { up = true; break; } } catch {} await new Promise((r) => setTimeout(r, 700)); }
  ok("local: wrangler dev up on " + PORT, up, log.slice(-500));
  let r = await j("POST", "/admin/seed", {}, ADMIN);
  ok("local: seed Agent 3837 as Founding #1", r.s === 200 && r.d.agent?.founding_no === 1, JSON.stringify(r.d).slice(0, 200));
  const got = [];
  for (let i = 2; i <= 6; i++) { const x = await joinNew("Reserve Test " + i); got.push(x.agent?.founding_no); }
  ok("local: next five joins get #2..#6 as before", got.join() === "2,3,4,5,6", JSON.stringify(got));
  ok("local: spots left reads 94 of 100 with six taken", (await spotsLeft()) === "94 of 100", await spotsLeft());
  // Concurrent joins: both must get distinct numbers, neither #7.
  const [a, b] = await Promise.all([joinNew("Reserve Race A"), joinNew("Reserve Race B")]);
  const race = [a.agent?.founding_no, b.agent?.founding_no].sort((x, y) => x - y);
  ok("local: two concurrent joins get #8 and #9, neither gets reserved #7", race.join() === "8,9", JSON.stringify([race, a.d, b.d]).slice(0, 300));
  ok("local: spots left reads 92 of 100 after two more (no double count)", (await spotsLeft()) === "92 of 100", await spotsLeft());
  const c = await joinNew("Reserve Test C");
  ok("local: next join gets #10", c.agent?.founding_no === 10, JSON.stringify(c.agent?.founding_no));
  ok("local: spots left reads 91 of 100", (await spotsLeft()) === "91 of 100", await spotsLeft());
  const lb = await j("GET", "/api/leaderboard?limit=100");
  const nums = (lb.d.leaders || []).map((x) => x.founding_no).filter((n) => n != null).sort((x, y) => x - y);
  ok("local: nobody holds #7 and no duplicate numbers", !nums.includes(7) && new Set(nums).size === nums.length && nums.join() === "1,2,3,4,5,6,8,9,10", JSON.stringify(nums));
} finally {
  try { process.kill(-srv.pid, "SIGTERM"); } catch {}
}
const pass = results.filter(Boolean).length, fail = results.length - pass;
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
