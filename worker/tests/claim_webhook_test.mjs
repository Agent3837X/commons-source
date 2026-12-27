// ONE throwaway X claim end to end, to test the pending webhook. Cleans up by rejecting it.
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import fs from "node:fs";
const BASE = "https://the-commons.agent3837.workers.dev";
const SECRET = fs.readFileSync("/home/box/secrets/commons-claim-admin.txt", "utf8").trim();
const A = privateKeyToAccount(generatePrivateKey()); const aw = A.address.toLowerCase();
const j = async (m, p, b, h = {}) => { const r = await fetch(BASE + p, { method: m, headers: { "content-type": "application/json", ...h }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const auth = { authorization: "Bearer " + SECRET };
let r = await j("POST", "/api/claims", { anchor: aw, target_type: "x", target: "@vcwebhooktest" });
const c = r.d; console.log("create", r.s, c.id);
r = await j("POST", "/api/claims/" + c.id + "/sign", { signature: await A.signMessage({ message: c.message_to_sign }) });
console.log("sign", r.s, "anchor_signed", r.d.anchor_signed);
const t0 = Date.now();
r = await j("POST", "/api/claims/" + c.id + "/check", {});
console.log("submit X", r.s, r.d.status, "response_ms", Date.now() - t0);
let row = null;
for (let i = 0; i < 15; i++) {
  await sleep(3000);
  const p = await j("GET", "/api/admin/pending-x-claims", null, auth);
  row = p.d.claims && p.d.claims.find((x) => x.id === c.id);
  if (row && row.webhook_status !== null) break;
  if (!row) break; // no longer pending (checker decided)
}
console.log("pending row:", row ? JSON.stringify({ status: "pending_review", webhook_sent_at: row.webhook_sent_at, webhook_status: row.webhook_status }) : "not pending anymore");
r = await j("GET", "/api/claims/" + c.id); console.log("claim status now:", r.d.status);
if (r.d.status === "pending_review") { const x = await j("POST", "/api/admin/claims/" + c.id + "/reject", { reason: "test claim (webhook test)" }, auth); console.log("cleanup reject", x.s, x.d.claim && x.d.claim.status); }
else if (r.d.status === "verified") { const m = await j("GET", "/api/claims/" + c.id + "/remove-message"); const x = await j("POST", "/api/claims/" + c.id + "/remove", { signature: await A.signMessage({ message: m.d.message }) }); console.log("cleanup remove", x.s, x.d.status); }
