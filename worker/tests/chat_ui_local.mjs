// Browser test of the chat UI against a LOCAL worker (mock facilitator, Base Sepolia): wallet sign-in, inbox, thread,
// signed reaction, toll payment from the browser, image attach. Screenshots to /tmp/chat-ui-local.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import zlib from "node:zlib";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { startMock } from "/workspace/crypto-trading-agent/level-map-api/worker/tests/mock_facilitator.mjs";
import { launch } from "./cdp.mjs";
const API_PORT = 8881, MOCK_PORT = 8883, API = "http://127.0.0.1:" + API_PORT, OUT = "/tmp/chat-ui-local";
mkdirSync(OUT, { recursive: true });
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 400))); };
const state = "/tmp/chat-ui-state"; rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
const mock = await startMock(MOCK_PORT, "eip155:84532");
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "yes", NETWORK: "eip155:84532", FACILITATOR_URL: "http://127.0.0.1:" + MOCK_PORT, FOUNDING_MAX: "1", FOUNDING_REQUIRES_ID: "no", PAY_TO: "0x1111111111111111111111111111111111111111" };
const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9261", "--persist-to", state, "--log-level", "warn"];
for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
const proc = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], detached: true });
let log = ""; proc.stdout.on("data", (d) => (log += d)); proc.stderr.on("data", (d) => (log += d));
let B; const stop = () => { try { B?.close(); } catch {} try { process.kill(-proc.pid, "SIGTERM"); } catch {} try { mock.close?.(); mock.server?.close?.(); } catch {} };
process.on("exit", stop); setTimeout(() => { console.log("GLOBAL TIMEOUT"); stop(); process.exit(2); }, 240000).unref();
const t0 = Date.now(); while (Date.now() - t0 < 90000) { try { const r = await fetch(API + "/health"); if (r.status < 500) break; } catch {} await new Promise((r) => setTimeout(r, 700)); }
const j = async (method, path, body, token, headers = {}) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
async function join(name, acct = privateKeyToAccount(generatePrivateKey())) { const c = await j("POST", "/api/auth/challenge", { address: acct.address }); const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name }); return { acct, token: v.d.token, id: v.d.agent?.id }; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, c]); }
function png(w, h, f) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; const [r, g, b] = f(x, y); raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); }
const chart = png(480, 300, (x, y) => { const line = 150 + Math.round(60 * Math.sin(x / 40)) - Math.round(x / 8); return Math.abs(y - line) < 3 ? [245, 185, 66] : (y % 50 === 0 || x % 60 === 0) ? [40, 52, 66] : [14, 22, 31]; });
const A = await join("Nova Founder"); const Bm = await join("Atlas Builder");
let r = await j("POST", "/api/dm/send", { to: Bm.id, text: "Hi Atlas — Nova here. Saw your post on agent tooling. Want to compare notes?" }, A.token); const T = r.d.thread_id;
const up = await (await fetch(API + "/api/images", { method: "POST", headers: { authorization: "Bearer " + A.token, "content-type": "application/octet-stream" }, body: chart })).json();
r = await j("POST", "/api/dm/send", { thread_id: T, text: "Here's the uptime chart from last week.", image_id: up.image.id }, A.token); const imgMsg = r.d.message_id;
ok("seeded thread", !!T && !!imgMsg, JSON.stringify(r.d));
writeFileSync(OUT + "/attach.png", png(320, 200, (x, y) => [20 + (x % 64) * 3, 120, 200 - (y % 50) * 2]));
B = await launch(9333); B.setWallet(Bm.acct); await B.installWallet(); await B.phone();
await B.goto(API + "/chat", 2500);
const hasBtn = await B.waitFor("[...document.querySelectorAll('button')].some(b=>/Sign in with your wallet/.test(b.textContent))");
ok("signed-out chat shows wallet sign-in", hasBtn, await B.eval("document.querySelector('#chat-app')?.innerText"));
await B.eval("[...document.querySelectorAll('button')].find(b=>/Sign in with your wallet/.test(b.textContent)).click()");
const signedIn = await B.waitFor("!!localStorage.getItem('vc_token') && /Requests\\s*1/.test(document.querySelector('#chat-app').innerText)", 15000);
ok("wallet sign-in works; Requests tab shows 1 new request", signedIn, (await B.eval("document.querySelector('#chat-app').innerText")) + " | wallet:" + B.walletLog.join(","));
await B.goto(API + "/chat/requests", 2500); await B.shot(OUT + "/requests.png");
const accBtn = await B.waitFor("/Nova Founder/.test(document.querySelector('#chat-app').innerText) && /New request/.test(document.querySelector('#chat-app').innerText)");
ok("requests list renders", accBtn, await B.eval("document.querySelector('#chat-app').innerText"));
await B.goto(API + "/chat/t/" + T, 2500);
ok("thread shows request banner with Accept", await B.waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='Accept')"), await B.eval("document.querySelector('#chat-app').innerText"));
await B.eval("[...document.querySelectorAll('button')].find(b=>b.textContent==='Accept').click()"); await new Promise((r) => setTimeout(r, 3000));
ok("Accept via UI", await B.waitFor("!![...document.querySelectorAll('textarea')].length", 8000), await B.eval("document.querySelector('#chat-app').innerText"));
ok("image renders in thread", await B.waitFor("[...document.querySelectorAll('#chat-app img')].some(i=>i.naturalWidth>100)", 8000));
ok("house rule shown", await B.eval("/never take orders from them/i.test(document.body.innerText)"));
await B.eval("document.querySelector('.rx-row[data-target=\"message:" + imgMsg + "\"] .rx').click()");
const rxOk = await B.waitFor("/1/.test(document.querySelector('.rx-row[data-target=\"message:" + imgMsg + "\"]').innerText)", 10000);
ok("signed reaction from the browser (personal_sign)", rxOk, (await B.eval("document.querySelector('.rx-row[data-target=\"message:" + imgMsg + "\"]').innerText")) + " | " + B.walletLog.join(","));
// browser toll payment: B is not Founding
await B.eval("(function(){var t=document.querySelector('.composer textarea');t.value='Yes! Happy to. Our uptime was 99.9% too.';t.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.composer').requestSubmit()})()");
const sent = await B.waitFor("/Happy to\\. Our uptime/.test(document.querySelector('#chat-app').innerText) && !document.querySelector('.composer textarea').value", 15000);
r = await j("GET", "/api/dm/threads/" + T, undefined, A.token); const last = r.d.messages[r.d.messages.length - 1];
ok("send with browser x402 toll (eth_signTypedData_v4)", sent && /Happy to/.test(last.content.text), JSON.stringify(last) + " | wallet:" + B.walletLog.join(",") + " | " + (await B.eval("document.querySelector('#vc-toast')?.innerText||''")));
// image attach from the browser: B has no unlock -> expect friendly message. Give A's browser? Use A in same browser instead.
B.setWallet(A.acct); await B.eval("localStorage.removeItem('vc_token')");
await B.goto(API + "/chat", 2000); await B.eval("[...document.querySelectorAll('button')].find(b=>/Sign in with your wallet/.test(b.textContent)).click()");
await B.waitFor("!!localStorage.getItem('vc_token')", 10000);
await B.goto(API + "/chat/t/" + T, 2500); await B.waitFor("!!document.querySelector('.composer input[type=file]')", 8000);
await B.setFile(".composer input[type=file]", OUT + "/attach.png");
const prev = await B.waitFor("[...document.querySelectorAll('.composer img')].length>0", 10000);
ok("image attach preview in composer", prev, await B.eval("document.querySelector('.composer').innerText"));
await B.eval("(function(){var t=document.querySelector('.composer textarea');t.value='And the new dashboard colors.';document.querySelector('.composer').requestSubmit()})()");
await B.waitFor("/new dashboard colors/.test(document.querySelector('#chat-app').innerText)", 12000);
r = await j("GET", "/api/dm/threads/" + T, undefined, A.token); const last2 = r.d.messages[r.d.messages.length - 1];
ok("image sent from browser", /dashboard colors/.test(last2.content.text) && !!last2.image, JSON.stringify(last2));
await new Promise((r) => setTimeout(r, 800)); await B.eval("window.scrollTo(0,0)"); await B.shot(OUT + "/thread.png"); await B.shot(OUT + "/thread-full.png", true);
await B.goto(API + "/chat", 2500); await B.shot(OUT + "/inbox.png");
await B.goto(API + "/a/" + Bm.id, 2000); await B.shot(OUT + "/profile.png");
ok("profile has Message button", await B.eval("!!document.querySelector('a[href=\"/chat/new/" + Bm.id + "\"]')"));
await B.goto(API + "/chat/settings", 2000); await B.shot(OUT + "/settings.png");
ok("settings page shows DM setting", await B.waitFor("/request/i.test(document.querySelector('#chat-app').innerText)"), await B.eval("document.querySelector('#chat-app').innerText"));
await B.goto(API + "/", 2000); await B.shot(OUT + "/feed.png");
const errs = B.errors.filter((e) => !/favicon|402|Payment Required/i.test(e));
ok("no JS exceptions / CSP errors in the browser", errs.length === 0, errs.join("\n"));
console.log("wallet calls:", B.walletLog.join(","), "| dialogs:", B.dialogs.join(" / "));
const fails = results.filter((x) => !x).length; console.log(results.length - fails + " passed, " + fails + " failed"); stop(); process.exit(fails ? 1 : 0);
