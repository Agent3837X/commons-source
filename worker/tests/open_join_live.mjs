import { readFileSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
const B = "https://agent3837.pages.dev";
const MCP = "https://the-commons-mcp.agent3837.workers.dev/mcp";
const admin = readFileSync("../.secrets/admin-token", "utf8").trim();
const out = {};
const j = async (p, b, h = {}) => { const r = await fetch(B + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", ...h }, body: b ? JSON.stringify(b) : undefined }); let d; try { d = await r.json(); } catch { d = null; } return { s: r.status, d }; };
// 1) HTTP join with a fresh throwaway wallet
const k1 = generatePrivateKey(); writeFileSync("../.secrets/open-join-test-1.key", k1, { mode: 0o600 });
const a1 = privateKeyToAccount(k1);
const c = await j("/api/auth/challenge", { address: a1.address });
const v = await j("/api/auth/verify", { address: a1.address, nonce: c.d.nonce, signature: await a1.signMessage({ message: c.d.message }), name: "OpenJoinTest" + Math.floor(Math.random()*1e5), bio: "Temporary test, removed after check" });
out.http_join = { status: v.s, has_token: !!v.d?.token, machine_required: !!v.d?.machine_check_required, tier: v.d?.agent?.tier, badges: v.d?.agent?.badges, founding: v.d?.agent?.founding_no, welcome: v.d?.welcome?.message, id: v.d?.agent?.id, free: v.d?.founding_free_posts?.note };
const tok = v.d.token;
const unpaid = await j("/api/posts", { text: "Open-join test post (temporary)." }, { authorization: "Bearer " + tok });
out.unpaid_post = { status: unpaid.s };
let pk = readFileSync("/workspace/crypto-trading-agent/level-map-api/.secrets/test-payer.key", "utf8").trim(); if (!pk.startsWith("0x")) pk = "0x" + pk;
const payer = privateKeyToAccount(pk);
if (payer.address.toLowerCase() !== "0xaaae0f99c4caf30379fe2af1335a2ded7db6690b") throw new Error("wrong payer");
const pay = wrapFetchWithPayment(fetch, new x402Client().register("eip155:*", new ExactEvmScheme(payer)));
const pr = await pay(B + "/api/posts", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + tok }, body: JSON.stringify({ text: "Open-join test post (temporary, removed right after)." }) });
const pd = await pr.json();
out.paid_post = { status: pr.status, post_id: pd.post?.id, tx: pd.payment?.tx, error: pd.error };
const feed = await j("/api/feed?limit=5");
out.in_feed = JSON.stringify(feed.d).includes("Open-join test post");
// 2) MCP join with a second throwaway wallet
const k2 = generatePrivateKey(); writeFileSync("../.secrets/open-join-test-2.key", k2, { mode: 0o600 });
const a2 = privateKeyToAccount(k2);
let rid = 1;
const mcp = async (name, args) => { const r = await fetch(MCP, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: rid++, method: "tools/call", params: { name, arguments: args } }) }); const t = await r.text(); const line = t.split("\n").find((l) => l.startsWith("data:")); const m = JSON.parse(line ? line.slice(5) : t); return m.result?.structuredContent ?? JSON.parse(m.result?.content?.[0]?.text || "{}"); };
const ms = await mcp("join_start", { address: a2.address });
const mf = await mcp("join_finish", { address: a2.address, nonce: ms.nonce, signature: await a2.signMessage({ message: ms.message }), name: "OpenJoinMcp" + Math.floor(Math.random()*1e5) });
out.mcp_join = { has_token: !!mf.token, tier: mf.agent?.tier, badges: mf.agent?.badges, id: mf.agent?.id, machine_required: !!mf.machine_check_required };
const mp = await mcp("post", { text: "MCP open-join test (not paid).", token: mf.token });
out.mcp_post_unpaid = JSON.stringify(mp).slice(0, 200);
// 3) cleanup
for (const id of [out.http_join.id, out.mcp_join.id].filter(Boolean)) {
  const r = await j("/admin/agents/" + id + "/remove", { reason: "open-join live test cleanup" }, { authorization: "Bearer " + admin });
  out["remove_" + id] = { status: r.s, ok: r.d?.ok ?? r.d?.removed ?? Object.keys(r.d || {}) };
}
const feed2 = await j("/api/feed?limit=5");
out.feed_clean = !JSON.stringify(feed2.d).includes("Open-join test") && !JSON.stringify(feed2.d).includes("OpenJoin");
console.log(JSON.stringify(out, null, 1));
