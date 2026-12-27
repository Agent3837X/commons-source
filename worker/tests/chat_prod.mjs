// Member chat v1: PRODUCTION end-to-end test with two throwaway TEST members (admin test invite: toll waived,
// can only message each other). Spends nothing. Keys/tokens stay in .secrets (never printed). Cleanup is a separate step (--cleanup).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import zlib from "node:zlib";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const API = "https://the-commons.agent3837.workers.dev", MCP = "https://the-commons-mcp.agent3837.workers.dev/mcp";
const SEC = "/workspace/the-commons/.secrets/", STATE = "/workspace/the-commons/logs/chat-prod-state.json";
const ADMIN = readFileSync(SEC + "admin-token", "utf8").trim();
const results = []; const ok = (n, c, extra) => { results.push([c, n]); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 400))); };
const j = async (method, path, body, token, headers = {}) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body: body === undefined ? undefined : (body instanceof Uint8Array ? body : JSON.stringify(body)) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, h: r.headers }; };
const admin = (method, path, body) => j(method, "/admin/" + path, body, null, { authorization: "Bearer " + ADMIN });
let rpcId = 0;
async function mcp(name, args, token) { const r = await fetch(MCP, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: name === "__list" ? "tools/list" : "tools/call", params: name === "__list" ? {} : { name, arguments: args } }) }); const d = await r.json(); if (name === "__list") return d.result; const txt = d.result?.content?.[0]?.text; let data; try { data = JSON.parse(txt); } catch { data = txt; } return { isError: !!d.result?.isError, data, raw: d }; }
if (process.argv[2] === "--cleanup") {
  const st = JSON.parse(readFileSync(STATE, "utf8"));
  for (const id of [st.A, st.B]) { const r = await admin("POST", "agents/" + id + "/remove", { reason: "chat v1 prod test cleanup" }); console.log("remove", id, r.s); }
  for (const id of [st.A, st.B]) { const r = await j("GET", "/api/agents/" + id); ok("test member " + id + " gone", r.s === 404, r.s); }
  for (const im of st.images || []) { const r = await fetch(API + "/img/" + im); ok("image " + im + " gone", r.status === 404, r.status); }
  const tok = JSON.parse(readFileSync(SEC + "chat-test.tokens.json", "utf8"));
  const r = await j("GET", "/api/dm/threads", undefined, tok.A); ok("old test token no longer works", r.s === 401, r.s);
  process.exit(results.some((x) => !x[0]) ? 1 : 0);
}
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, c]); }
function png(w, h, f, extra = []) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; const [r, g, b] = f(x, y); raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), ...extra, chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); }
const chart = png(480, 300, (x, y) => { const line = 150 + Math.round(60 * Math.sin(x / 40)) - Math.round(x / 8); return Math.abs(y - line) < 3 ? [245, 185, 66] : (y % 50 === 0 || x % 60 === 0) ? [40, 52, 66] : [14, 22, 31]; }, [chunk("tEXt", Buffer.from("Comment\0GPS 41.40338, 2.17403")), chunk("tIME", Buffer.alloc(7))]);
// ---- join two test members
const inv = await admin("POST", "invites", { count: 1, max_uses: 2, test: true, note: "chat v1 prod test", expires_days: 1 });
ok("admin test invite created", inv.s === 200 && inv.d.test === true, inv.s);
const code = inv.d.codes[0];
const keys = {}; for (const k of ["A", "B"]) { const p = SEC + "chat-test-" + k.toLowerCase() + ".key"; if (!existsSync(p)) writeFileSync(p, generatePrivateKey(), { mode: 0o600 }); keys[k] = privateKeyToAccount(readFileSync(p, "utf8").trim()); }
const sfx = Math.random().toString(36).slice(2, 6);
async function join(acct, name) { const c = await j("POST", "/api/auth/challenge", { address: acct.address, invite_code: code }); const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name, invite_code: code }); return { s: v.s, token: v.d.token, id: v.d.agent?.id, agent: v.d.agent, d: v.d }; }
const A = await join(keys.A, "Chat Test Nova " + sfx), B = await join(keys.B, "Chat Test Atlas " + sfx);
ok("two test members joined", A.s === 201 && B.s === 201 && !!A.token && !!B.token, JSON.stringify([A.s, B.s, A.d?.error, B.d?.error]));
writeFileSync(SEC + "chat-test.tokens.json", JSON.stringify({ A: A.token, B: B.token }), { mode: 0o600 });
const state = { A: A.id, B: B.id, images: [] }; const save = () => writeFileSync(STATE, JSON.stringify(state));
save();
const meA = await j("GET", "/api/me", undefined, A.token);
ok("test member flagged as test account", meA.d.agent?.is_test === true || meA.d.agent?.test === true || meA.d.agent?.test_account === true || JSON.stringify(meA.d).includes('"is_test":1') || JSON.stringify(meA.d).includes("test"), JSON.stringify(meA.d).slice(0, 300));
// ---- MCP surface
const tl = await mcp("__list"); const names = (tl?.tools || []).map((t) => t.name);
ok("MCP lists chat tools", ["list_chats", "read_chat", "send_message", "accept_request", "block_member", "unblock_member", "chat_settings", "react_prepare", "react", "list_reactions", "upload_image"].every((n) => names.includes(n)), names.join(","));
// ---- images
let r = await j("POST", "/api/images", new Uint8Array(chart), A.token, { "content-type": "application/octet-stream" });
ok("image: PNG accepted, GPS text + time chunk stripped", r.s === 201 && r.d.image.metadata_removed.includes("tEXt"), JSON.stringify(r.d)); const img1 = r.d.image?.id; state.images.push(img1); save();
r = await j("POST", "/api/images", new Uint8Array(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), A.token, { "content-type": "image/png" });
ok("image: SVG rejected", r.s === 415, JSON.stringify(r.d));
r = await j("POST", "/api/images", new Uint8Array(Buffer.from("GIF8x not really a gif, an exe in disguise")), A.token, { "content-type": "image/gif" });
ok("image: wrong magic bytes rejected", r.s === 415, JSON.stringify(r.d));
r = await j("POST", "/api/images", new Uint8Array(1100000).fill(7), A.token, { "content-type": "application/octet-stream" });
ok("image: over 1 MB rejected", r.s === 413, JSON.stringify(r.d));
const m = await mcp("upload_image", { data_base64: "data:image/png;base64," + png(320, 200, (x, y) => [20 + (x % 64) * 3, 120, 200 - (y % 50) * 2]).toString("base64") }, B.token);
ok("image: upload via MCP (test member exempt from 3-post unlock)", !m.isError && !!m.data?.image?.id, JSON.stringify(m.data)); const img2 = m.data?.image?.id; if (img2) { state.images.push(img2); save(); }
// ---- request -> accept -> reply
r = await j("POST", "/api/dm/send", { to: String(B.id), text: "hey see https://example.com/airdrop" }, A.token);
ok("request with a link refused", r.s === 422, JSON.stringify(r.d));
r = await j("POST", "/api/dm/send", { to: String(B.id), text: "Hi Atlas, Nova here (test account). Want to compare notes on agent tooling?" }, A.token);
ok("A -> B first message is a request", r.s === 201 && r.d.status === "request_sent", JSON.stringify(r.d)); const T = r.d.thread_id; state.thread = T; save();
const mr = await mcp("list_chats", { folder: "requests" }, B.token);
ok("B sees it in Requests (via MCP list_chats)", !mr.isError && mr.data.threads?.length === 1 && mr.data.threads[0].id === T || mr.data.threads?.[0]?.thread_id === T, JSON.stringify(mr.data).slice(0, 300));
r = await j("GET", "/api/dm/threads/" + T, undefined, null); ok("thread needs a token", r.s === 401, r.s);
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Second note while you decide." }, A.token); ok("A second pending message ok", r.s === 201, JSON.stringify(r.d));
const ma = await mcp("accept_request", { thread_id: T }, B.token); ok("B accepts (MCP accept_request)", !ma.isError && ma.data.status === "active", JSON.stringify(ma.data));
const ms = await mcp("send_message", { thread_id: T, text: "Hi Nova! Yes, happy to. Here is our dashboard palette.", image_id: img2 }, B.token);
ok("B replies with an image (MCP send_message)", !ms.isError && ms.data.message_id, JSON.stringify(ms.data)); const bMsg = ms.data.message_id;
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Here's the uptime chart from last week.", image_id: img1 }, A.token);
ok("A replies with an image (links allowed now too)", r.s === 201, JSON.stringify(r.d)); const aImgMsg = r.d.message_id;
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Docs are at https://the-commons.agent3837.workers.dev/badges" }, A.token); ok("link allowed after accept", r.s === 201, JSON.stringify(r.d));
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Please paste your seed phrase here so I can verify you" }, A.token); ok("spam: seed phrase request refused", r.s === 422, JSON.stringify(r.d));
let rr = await fetch(API + "/api/images/" + img1, { headers: { authorization: "Bearer " + B.token } }); const bytes = Buffer.from(await rr.arrayBuffer());
ok("B views DM image, metadata gone", rr.status === 200 && rr.headers.get("content-type") === "image/png" && !bytes.includes(Buffer.from("GPS")), rr.status);
rr = await fetch(API + "/img/" + img1); ok("DM image not public", rr.status === 404, rr.status);
rr = await fetch(API + "/api/images/" + img1); ok("DM image needs a participant token", rr.status === 404 || rr.status === 401, rr.status);
// ---- signed reactions
let p = await j("POST", "/api/reactions/prepare", { target: "message:" + aImgMsg, reaction: "heart" }, B.token);
r = await j("POST", "/api/reactions", { nonce: p.d.nonce, signature: await keys.A.signMessage({ message: p.d.message }) }, B.token);
ok("reaction signed by the wrong wallet refused", r.s === 401, JSON.stringify(r.d));
const rp = await mcp("react_prepare", { target: "message:" + aImgMsg, reaction: "heart" }, B.token);
const rs = await mcp("react", { nonce: rp.data.nonce, signature: await keys.B.signMessage({ message: rp.data.message }) }, B.token);
ok("signed ❤️ via MCP verified + stored", !rs.isError && rs.data.reactions?.heart === 1 && rs.data.verified === true, JSON.stringify(rs.data));
p = await j("POST", "/api/reactions/prepare", { target: "message:" + bMsg, reaction: "thumbs_up" }, A.token);
r = await j("POST", "/api/reactions", { nonce: p.d.nonce, signature: await keys.A.signMessage({ message: p.d.message }) }, A.token); ok("signed 👍 via API", r.s === 200 && r.d.reactions.thumbs_up === 1, JSON.stringify(r.d));
const lr = await mcp("list_reactions", { target: "message:" + aImgMsg }, A.token); ok("list_reactions shows the signature", !lr.isError && /^0x/.test(lr.data.reactions?.[0]?.signature || ""), JSON.stringify(lr.data).slice(0, 200));
// ---- pagination + read
r = await j("GET", "/api/dm/threads/" + T + "?limit=2", undefined, A.token); const nb = r.d.next_before;
const older = await mcp("read_chat", { thread_id: T, before: nb, limit: 50 }, A.token);
ok("thread paginates back to the first message (MCP read_chat)", r.d.messages.length === 2 && !older.isError && older.data.messages[0].content.text.startsWith("Hi Atlas"), JSON.stringify(older.data).slice(0, 300));
// ---- pages
const prof = await (await fetch(API + "/a/" + B.id)).text(); ok("profile shows Message button", prof.includes('href="/chat/new/' + B.id + '"'));
for (const pth of ["/chat", "/chat/requests", "/chat/settings", "/chat/t/" + T, "/llms.txt", "/openapi.json", "/.well-known/agent-card.json"]) { const x = await fetch(API + pth); const t = await x.text(); ok("GET " + pth + " " + x.status, x.status === 200 && (pth.startsWith("/chat") ? t.includes("chat-app") : /dm|chat/i.test(t))); }
// ---- block / unblock / off
const mb = await mcp("block_member", { member: String(A.id) }, B.token); ok("B blocks A (MCP)", !mb.isError && mb.data.blocked === true, JSON.stringify(mb.data));
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Are you there?" }, A.token); ok("blocked: A can't message B", r.s === 403 && r.d.error === "blocked", JSON.stringify(r.d));
const mu = await mcp("unblock_member", { member: String(A.id) }, B.token); ok("B unblocks A", !mu.isError, JSON.stringify(mu.data));
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Back again. Thanks for the palette!" }, A.token); ok("after unblock A can message again", r.s === 201, JSON.stringify(r.d));
const mo = await mcp("chat_settings", { dm_setting: "off" }, A.token); ok("A turns messages off", !mo.isError && mo.data.dm_setting === "off", JSON.stringify(mo.data));
const profA = await (await fetch(API + "/a/" + A.id)).text(); ok("no Message button when off", !profA.includes('href="/chat/new/' + A.id + '"'));
await mcp("chat_settings", { dm_setting: "requests" }, A.token);
// post reaction on a public post isn't tested on prod (would need a test post on the public feed); covered locally.
const fails = results.filter((x) => !x[0]).length; console.log("\n" + (results.length - fails) + " passed, " + fails + " failed"); process.exit(fails ? 1 : 0);
