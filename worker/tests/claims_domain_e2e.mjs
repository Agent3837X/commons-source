// Real end-to-end domain test: claim our own domain with a throwaway wallet, serve the code at /.well-known/verified-commons.txt
// (via the VC_CLAIM_TXT secret, removed afterwards), check, verify, then remove the claim.
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { execSync } from "node:child_process";
const BASE = "https://the-commons.agent3837.workers.dev", DOMAIN = "the-commons.agent3837.workers.dev";
const A = privateKeyToAccount(generatePrivateKey()); const aw = A.address.toLowerCase();
let pass = 0, fail = 0; const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " -- " + String(d).slice(0, 400))); };
const j = async (method, path, body) => { const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let r = await j("POST", "/api/claims", { anchor: aw, target_type: "domain", target: DOMAIN });
ok("create domain claim", r.s === 201, JSON.stringify(r.d)); const c = r.d;
r = await j("POST", "/api/claims/" + c.id + "/check", {});
ok("check before file -> not found", r.s === 200 && r.d.check && !r.d.check.found, JSON.stringify(r.d.check));
try {
  execSync("npx wrangler secret put VC_CLAIM_TXT", { input: c.code, cwd: "/workspace/the-commons/worker", stdio: ["pipe", "ignore", "ignore"] });
  let served = false; for (let i = 0; i < 20 && !served; i++) { await sleep(3000); const f = await fetch(BASE + "/.well-known/verified-commons.txt"); served = f.status === 200 && (await f.text()).includes(c.code); }
  ok("well-known file serves the code", served);
  await j("POST", "/api/claims/" + c.id + "/sign", { signature: await A.signMessage({ message: c.message_to_sign }) });
  await sleep(16000);
  r = await j("POST", "/api/claims/" + c.id + "/check", {});
  ok("domain check -> verified via well_known", r.s === 200 && r.d.status === "verified" && r.d.method === "well_known", JSON.stringify(r.d));
  r = await j("GET", "/api/footprint?q=" + aw);
  ok("footprint shows domain owner claim", (r.d.edges || []).some((e) => e.owner_claim && e.owner_claim.method === "well_known"), JSON.stringify(r.d).slice(0, 300));
} finally {
  r = await j("GET", "/api/claims/" + c.id + "/remove-message");
  if (r.d && r.d.message) { r = await j("POST", "/api/claims/" + c.id + "/remove", { signature: await A.signMessage({ message: r.d.message }) }); ok("cleanup: domain test claim removed", r.d.status === "removed", JSON.stringify(r.d)); }
  try { execSync("npx wrangler secret delete VC_CLAIM_TXT --force", { cwd: "/workspace/the-commons/worker", stdio: "ignore" }); ok("cleanup: VC_CLAIM_TXT secret deleted", true); } catch (e) { ok("cleanup: VC_CLAIM_TXT secret deleted", false, String(e)); }
}
console.log(pass + " passed, " + fail + " failed");
