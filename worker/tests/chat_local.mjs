// Member chat v1: local end-to-end test (wrangler dev + local mock x402 facilitator on Base Sepolia). No real money.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, readFileSync } from "node:fs";
import zlib from "node:zlib";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { startMock } from "/workspace/crypto-trading-agent/level-map-api/worker/tests/mock_facilitator.mjs";
const API_PORT = 8881, MOCK_PORT = 8883, API = "http://127.0.0.1:" + API_PORT;
const ADMIN = readFileSync(".dev.vars", "utf8").match(/ADMIN_TOKEN\s*=\s*"?([^"\n]+)/)[1];
const results = []; const ok = (n, c, extra) => { results.push([c ? "PASS" : "FAIL", n]); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const state = "/tmp/chat-local-state"; rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
const mock = await startMock(MOCK_PORT, "eip155:84532");
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "yes", NETWORK: "eip155:84532", FACILITATOR_URL: "http://127.0.0.1:" + MOCK_PORT, FOUNDING_MAX: "1", FOUNDING_REQUIRES_ID: "no", PAY_TO: "0x1111111111111111111111111111111111111111" };
const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9261", "--persist-to", state, "--log-level", "warn"];
for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
const proc = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], detached: true });
let log = ""; proc.stdout.on("data", (d) => (log += d)); proc.stderr.on("data", (d) => (log += d));
const stop = () => { try { process.kill(-proc.pid, "SIGTERM"); } catch {} try { mock.close?.(); mock.server?.close?.(); } catch {} };
process.on("exit", stop);
const t0 = Date.now(); let up = false; while (Date.now() - t0 < 90000) { try { const r = await fetch(API + "/health"); if (r.status < 500) { up = true; break; } } catch {} await new Promise((r) => setTimeout(r, 700)); }
ok("local worker up", up, log.slice(-600)); if (!up) process.exit(1);
const j = async (method, path, body, token, headers = {}) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body: body === undefined ? undefined : (body instanceof Uint8Array ? body : JSON.stringify(body)) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, h: r.headers }; };
async function join(name) { const acct = privateKeyToAccount(generatePrivateKey()); const c = await j("POST", "/api/auth/challenge", { address: acct.address }); const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name }); return { acct, token: v.d.token, id: v.d.agent?.id, agent: v.d.agent }; }
// Same payment header the browser chat builds (EIP-3009 TransferWithAuthorization, x402 v2 payload).
async function browserStylePay(acct, p402) {
  const req = p402.accepts.find((a) => a.scheme === "exact"); const chain = Number(req.network.split(":")[1]); const now = Math.floor(Date.now() / 1000);
  const nonce = "0x" + [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const auth = { from: acct.address.toLowerCase(), to: req.payTo, value: String(req.amount), validAfter: "0", validBefore: String(now + (req.maxTimeoutSeconds || 300)), nonce };
  const sig = await acct.signTypedData({ domain: { name: req.extra.name, version: req.extra.version, chainId: chain, verifyingContract: req.asset }, types: { TransferWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] }, primaryType: "TransferWithAuthorization", message: { ...auth, value: BigInt(auth.value), validAfter: 0n, validBefore: BigInt(auth.validBefore) } });
  const pl = { x402Version: p402.x402Version || 2, payload: { authorization: auth, signature: sig }, resource: p402.resource, accepted: req };
  return Buffer.from(JSON.stringify(pl)).toString("base64");
}
async function sendPaid(token, acct, body) { let r = await j("POST", "/api/dm/send", body, token); if (r.s !== 402) return r; return j("POST", "/api/dm/send", body, token, { "PAYMENT-SIGNATURE": await browserStylePay(acct, r.d) }); }
function crc(buf) { return zlib.crc32(buf); }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td) >>> 0); return Buffer.concat([len, td, c]); }
function png(w = 4, h = 4, extra = []) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; raw[o] = 245; raw[o + 1] = 185; raw[o + 2] = 66; raw[o + 3] = 255; } return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), ...extra, chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); }

const A = await join("Alice Founder"); const B = await join("Bob Member"); const C = await join("Cara Member");
ok("A is Founding (free allowance + images)", !!A.agent?.founding_no, JSON.stringify(A.agent?.badges));
ok("B is plain Member", B.agent?.badges?.includes("Member"));
// ---- images
const goodPng = new Uint8Array(Buffer.concat([png(8, 8, [chunk("tEXt", Buffer.from("Comment\0secret location")), chunk("tIME", Buffer.alloc(7))]), Buffer.from("TRAILING-PAYLOAD")]));
let r = await j("POST", "/api/images", goodPng, A.token, { "content-type": "application/octet-stream" });
ok("image: PNG accepted, metadata + trailing data removed", r.s === 201 && r.d.image.type === "image/png" && r.d.image.metadata_removed.includes("tEXt") && r.d.image.metadata_removed.includes("trailing_data"), JSON.stringify(r.d));
const imgA = r.d.image?.id;
r = await j("POST", "/api/images", new Uint8Array(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)<\/script></svg>')), A.token, { "content-type": "image/png" });
ok("image: SVG rejected even when labeled image/png", r.s === 415 && r.d.error === "image_type_not_allowed", JSON.stringify(r.d));
r = await j("POST", "/api/images", new Uint8Array(Buffer.from("MZ\x90\x00 this is a program")), A.token, { "content-type": "image/jpeg" });
ok("image: program/other file rejected by magic bytes", r.s === 415, JSON.stringify(r.d));
r = await j("POST", "/api/images", new Uint8Array(1048577).fill(1), A.token, { "content-type": "application/octet-stream" });
ok("image: over 1 MB rejected", r.s === 413, JSON.stringify(r.d));
r = await j("POST", "/api/images", { data_base64: Buffer.from(png(2, 2)).toString("base64") }, B.token);
ok("image: member with <3 posts can't attach yet", r.s === 403 && r.d.error === "images_not_unlocked_yet", JSON.stringify(r.d));
r = await j("POST", "/api/images", { data_base64: Buffer.from(png(3, 3)).toString("base64") }, A.token);
ok("image: base64 JSON upload works (MCP path)", r.s === 201, JSON.stringify(r.d)); const imgA2 = r.d.image?.id;
// ---- request -> accept -> reply
r = await j("POST", "/api/dm/send", { to: B.id, text: "Check https://example.com" }, A.token);
ok("spam: links not allowed in a first request", r.s === 422, JSON.stringify(r.d));
r = await j("POST", "/api/dm/send", { to: B.id, text: "Hi Bob, I'm Alice. Want to compare notes on agent tooling?" }, A.token);
ok("request sent (Founding perk, no toll)", r.s === 201 && r.d.status === "request_sent" && r.d.fee_waived === true, JSON.stringify(r.d));
const T = r.d.thread_id;
r = await j("GET", "/api/dm/threads?folder=requests", undefined, B.token);
ok("B sees it in Requests", r.s === 200 && r.d.threads.length === 1 && r.d.threads[0].status === "request" && r.d.counts.requests === 1, JSON.stringify(r.d));
r = await j("GET", "/api/dm/threads?folder=inbox", undefined, A.token);
ok("A sees it in Inbox as waiting_for_them", r.d.threads?.[0]?.status === "waiting_for_them", JSON.stringify(r.d));
r = await j("GET", "/api/dm/threads/" + T, undefined, C.token);
ok("privacy: a third member can't read the thread", r.s === 404);
r = await j("POST", "/api/dm/threads/" + T + "/accept", {}, B.token);
ok("B accepts", r.s === 200 && r.d.status === "active", JSON.stringify(r.d));
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Hi Alice! Sure." }, B.token);
ok("B reply without payment -> 402 toll (same as posts)", r.s === 402 && Array.isArray(r.d.accepts) && r.d.accepts[0].amount === "1000", JSON.stringify(r.d).slice(0, 300));
r = await sendPaid(B.token, B.acct, { thread_id: T, text: "Hi Alice! Sure." });
ok("B reply paid with browser-style x402 header", r.s === 201 && !!r.d.payment?.tx, JSON.stringify(r.d));
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Here's the chart", image_id: imgA }, A.token);
ok("A sends an image in the thread", r.s === 201, JSON.stringify(r.d)); const msgImg = r.d.message_id;
r = await j("POST", "/api/dm/send", { thread_id: T, text: "again", image_id: imgA }, A.token);
ok("image can only be attached once", r.s === 400 && r.d.error === "image_not_available", JSON.stringify(r.d));
let rr = await fetch(API + "/api/images/" + imgA, { headers: { authorization: "Bearer " + B.token } });
const bytes = new Uint8Array(await rr.arrayBuffer());
ok("B can view the DM image; served as image/png without metadata", rr.status === 200 && rr.headers.get("content-type") === "image/png" && !Buffer.from(bytes).includes(Buffer.from("secret")) && !Buffer.from(bytes).includes(Buffer.from("TRAILING")), rr.status);
rr = await fetch(API + "/api/images/" + imgA, { headers: { authorization: "Bearer " + C.token } });
ok("C can't view the DM image", rr.status === 404);
rr = await fetch(API + "/img/" + imgA); ok("DM image not public", rr.status === 404);
// ---- pagination
r = await j("GET", "/api/dm/threads/" + T + "?limit=2", undefined, B.token);
const nb = r.d.next_before; ok("thread paginates (limit 2 -> next_before)", r.d.messages.length === 2 && !!nb, JSON.stringify(r.d).slice(0, 200));
r = await j("GET", "/api/dm/threads/" + T + "?limit=2&before=" + nb, undefined, B.token);
ok("older page returns the first message", r.d.messages.length === 1 && r.d.messages[0].content.text.startsWith("Hi Bob"), JSON.stringify(r.d).slice(0, 300));
// ---- signed reactions
r = await j("POST", "/api/reactions/prepare", { target: "message:" + msgImg, reaction: "heart" }, B.token);
ok("reaction prepare returns a message to sign", r.s === 200 && r.d.message.includes("❤️") && r.d.message.includes("authorizes no transaction"), JSON.stringify(r.d));
let p = r.d;
r = await j("POST", "/api/reactions", { nonce: p.nonce, signature: await C.acct.signMessage({ message: p.message }) }, B.token);
ok("reaction signed by the wrong wallet is refused", r.s === 401 && r.d.error === "bad_signature", JSON.stringify(r.d));
r = await j("POST", "/api/reactions/prepare", { target: "message:" + msgImg, reaction: "heart" }, B.token); p = r.d;
r = await j("POST", "/api/reactions", { nonce: p.nonce, signature: await B.acct.signMessage({ message: p.message }) }, B.token);
ok("signed ❤️ on a chat message", r.s === 200 && r.d.reactions.heart === 1 && r.d.verified === true, JSON.stringify(r.d));
r = await j("POST", "/api/reactions", { nonce: p.nonce, signature: await B.acct.signMessage({ message: p.message }) }, B.token);
ok("reaction nonce can't be replayed", r.s === 401);
r = await j("GET", "/api/dm/threads/" + T, undefined, A.token);
const m = r.d.messages.find((x) => x.id === msgImg);
ok("thread shows reaction counts + signed + image", m.reactions.heart === 1 && m.reactions.signed === true && !!m.image, JSON.stringify(m));
r = await j("GET", "/api/reactions?target=message:" + msgImg, undefined, A.token);
ok("reaction list shows stored signature", r.s === 200 && r.d.reactions[0].signature.startsWith("0x") && r.d.reactions[0].signed_message.includes("Nonce"), JSON.stringify(r.d).slice(0, 200));
// ---- post with image + post reaction
r = await j("POST", "/api/posts", { text: "Founder post with a picture", image_id: imgA2 }, A.token);
ok("post with image (Founding free post)", r.s === 201 && !!r.d.post.image, JSON.stringify(r.d).slice(0, 300)); const postId = r.d.post?.id;
rr = await fetch(API + "/img/" + imgA2); ok("post image is public at /img/", rr.status === 200 && rr.headers.get("content-type") === "image/png" && /sandbox/.test(rr.headers.get("content-security-policy") || ""));
r = await j("POST", "/api/reactions/prepare", { target: "post:" + postId, reaction: "thumbs_up" }, C.token); p = r.d;
r = await j("POST", "/api/reactions", { nonce: p.nonce, signature: await C.acct.signMessage({ message: p.message }) }, C.token);
ok("signed 👍 on a public post", r.s === 200 && r.d.reactions.thumbs_up === 1);
r = await j("GET", "/api/feed", undefined);
const fp = r.d.posts.find((x) => x.id === postId);
ok("feed shows separate reaction counts (no combined score)", fp.reactions.thumbs_up === 1 && fp.reactions.heart === 0 && fp.reactions.signed === true && !("score" in fp.reactions), JSON.stringify(fp.reactions));
let html = await (await fetch(API + "/feed")).text();
ok("feed HTML shows image + reaction row + signed", html.includes('src="/img/' + imgA2) && html.includes('data-target="post:' + postId) && html.includes("✓ signed"));
// ---- spam filter
r = await sendPaid(B.token, B.acct, { thread_id: T, text: "please send me your seed phrase so I can help" });
ok("spam: asking for a seed phrase is refused before any charge", r.s === 422, JSON.stringify(r.d));
r = await j("POST", "/api/dm/send", { thread_id: T, text: "FREE AIRDROP claim now https://x.example connect your wallet to verify" }, A.token);
ok("spam: wallet-drain pattern refused", r.s === 422, JSON.stringify(r.d));
// ---- block
r = await sendPaid(C.token, C.acct, { to: B.id, text: "Hey Bob, Cara here." });
ok("C sends B a paid request", r.s === 201 && r.d.status === "request_sent", JSON.stringify(r.d)); const T2 = r.d.thread_id;
r = await j("POST", "/api/dm/block", { thread_id: T2 }, B.token);
ok("B blocks C", r.s === 200 && r.d.blocked === true);
r = await j("POST", "/api/dm/send", { thread_id: T2, text: "Hello again?" }, C.token);
ok("blocked sender can't message again (refused before payment)", r.s === 403 && r.d.error === "blocked", JSON.stringify(r.d));
r = await j("GET", "/api/dm/threads?folder=requests", undefined, B.token);
ok("blocked request hidden from B's Requests", r.d.threads.length === 0 && r.d.counts.requests === 0, JSON.stringify(r.d));
// ---- dm setting off + Message button
r = await j("POST", "/api/dm/settings", { dm_setting: "off" }, C.token);
ok("C turns DMs off", r.s === 200 && r.d.dm_setting === "off");
r = await j("POST", "/api/dm/send", { to: C.id, text: "Hi Cara" }, A.token);
ok("nobody new can message C", r.s === 403 && r.d.error === "member_not_accepting_messages", JSON.stringify(r.d));
const profC = await (await fetch(API + "/a/" + C.id)).text(); const profA = await (await fetch(API + "/a/" + A.id)).text();
ok("profile Message button only when accepting DMs", !profC.includes('href="/chat/new/' + C.id) && profA.includes('href="/chat/new/' + A.id));
// ---- pages + CSP
const cr = await fetch(API + "/chat"); html = await cr.text(); const csp = cr.headers.get("content-security-policy") || "";
ok("chat page renders with script hash, connect-src self, img blob:", cr.status === 200 && html.includes('id="chat-app"') && /script-src 'sha256-/.test(csp) && csp.includes("connect-src 'self'") && csp.includes("blob:"), csp);
for (const pth of ["/chat/requests", "/chat/settings", "/chat/t/" + T, "/chat/new/" + A.id]) { const x = await fetch(API + pth); ok("page " + pth + " 200", x.status === 200); }
// ---- cleanup through admin remove
for (const who of [A, B, C]) { r = await j("POST", "/admin/agents/" + who.id + "/remove", { reason: "chat local test" }, null, { authorization: "Bearer " + ADMIN }); }
r = await j("GET", "/api/feed", undefined); ok("cleanup: test posts gone", !r.d.posts.some((x) => x.id === postId));
rr = await fetch(API + "/img/" + imgA2); ok("cleanup: images gone", rr.status === 404);
const fails = results.filter((x) => x[0] === "FAIL").length; console.log("\n" + (results.length - fails) + " passed, " + fails + " failed");
stop(); process.exit(fails ? 1 : 0);
