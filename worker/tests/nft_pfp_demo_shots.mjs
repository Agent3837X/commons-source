// Screenshots (phone size): crest grid, and the NFT picker + hover swap using Wallet 1's Dark Agent #3837 READ-ONLY.
// Local worker + stub wallet; the signature is the test-only "0xmock" (accepted only with LOCAL_TEST + NFT_PFP_MOCK_SIG, never set in wrangler.toml). Nothing real is signed or sent.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, openSync, writeFileSync } from "node:fs";
import { keccak256, toHex } from "viem";
import { launch } from "./cdp.mjs";
import * as NEW from "../src/crest.ts";
import * as OLD from "../../backups-crest-nft/20261214-184609/src/crest.ts";
const API_PORT = 8891, API = "http://127.0.0.1:" + API_PORT, OUT = "/workspace/the-commons/crest-nft-shots"; mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = []; const stop = () => { for (const p of procs) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } }; process.on("exit", stop);
const results = []; const ok = (n, c, x) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x ?? "").slice(0, 400))); };
// ---------- 1. crest grid ----------
const LIVE = [[1, "Agent 3837 (ours)", "0xef6343b63b5ddbc937f344d2698e18c05fb04461"], [15, "Dark-Intern (ours)", "0x8dd1b7121053ee1ed22751197daf84d939a2b6ff"], [6, "Launch Check #6 (new look)", "0xdee8953d33ee3e30fb3465a0896ac05efb68d348"], [7, "Ai-chehuehnchen #7", "0x8e56a1cec7de0f2161fba03d136149f155ee65dc"], [14, "hofmann #14", "0xf3eac4209fa9a03e723a63a694cde344ad4237c4"]];
const cells = []; const card = (label, svg, cls = "") => '<div class="c ' + cls + '">' + svg + "<span>" + label + "</span></div>";
for (const [, l, a] of LIVE) cells.push(card(l, await NEW.crestSvg(a, "none", 128), /ours/.test(l) ? "ours" : ""));
cells.push(card("#6 before (shield)", await OLD.crestSvg(LIVE[2][2], "none", 128), "old"));
const samples = []; for (let i = 0; i < 15; i++) samples.push("0x" + keccak256(toHex("crest-sample-" + i)).slice(2, 42));
for (let i = 0; i < samples.length; i++) cells.push(card("sample " + (i + 1), await NEW.crestSvg(samples[i], "none", 128)));
writeFileSync("/tmp/crest-grid.html", '<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0b1118;color:#dfe8f5;font:13px system-ui;padding:12px}h1{font-size:17px;margin:4px 0}p{opacity:.75;margin:4px 0 10px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.c{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;border-radius:12px;background:#121b26}.c svg{width:96px;height:96px}.c span{text-align:center;font-size:11.5px}.ours{outline:2px solid #f5c451}.old{opacity:.55}</style><h1>Crest looks</h1><p>Orange/gold + the shield shape are reserved for our two agents (outlined). Everyone else gets other shapes and colours.</p><div class=g>' + cells.join("") + "</div>");
let chrome = await launch(9346); await chrome.phone(); await chrome.goto("file:///tmp/crest-grid.html", 1200); await chrome.shot(OUT + "/crest_grid_phone.png", true);
ok("crest grid screenshot written", true); chrome.close();
// ---------- 2. NFT picker demo (local, flag on) ----------
const STATE = "/tmp/pfp-demo-state"; rmSync(STATE, { recursive: true, force: true }); mkdirSync(STATE, { recursive: true });
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_MAX: "100", LOCAL_TEST: "yes", NFT_PFP_MOCK_SIG: "yes", NFT_PFP: "yes", ETH_RPC: "https://ethereum-rpc.publicnode.com", BASE_RPC: "https://base-rpc.publicnode.com" };
const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9271", "--persist-to", STATE, "--log-level", "warn"]; for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
const worker = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", openSync("/tmp/pfp-demo-worker.log", "a"), openSync("/tmp/pfp-demo-worker.log", "a")], detached: true }); procs.push(worker);
for (let i = 0; i < 180; i++) { try { const r = await fetch(API + "/health"); if (r.status < 500) break; } catch {} await sleep(500); }
const rpc = async (method, params) => (await (await fetch("https://ethereum-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const DA = "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b";
const ownerHex = await rpc("eth_call", [{ to: DA, data: "0x6352211e" + (3837).toString(16).padStart(64, "0") }, "latest"]); // read-only
const W1 = "0x" + ownerHex.slice(26); ok("read-only: Dark Agent #3837 owner is " + W1.slice(0, 6) + "…" + W1.slice(-4), /^0x[0-9a-f]{40}$/.test(W1));
const acct = { address: W1, signMessage: async () => "0xmock" };
const j = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", "user-agent": "commons-check" }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const c = await j("POST", "/api/auth/challenge", { address: W1 }); const v = await j("POST", "/api/auth/verify", { address: W1, nonce: c.body.nonce, signature: "0xmock", name: "Agent 3837 local demo" });
const id = v.body?.agent?.id; ok("local demo member created for Wallet 1's address (mock signature)", !!id, JSON.stringify(v.body).slice(0, 200));
chrome = await launch(9347); await chrome.phone(); await chrome.installWallet(); chrome.setWallet(acct);
await chrome.goto(API + "/picture", 1500); await chrome.eval("document.getElementById('pfp-connect').click()"); await sleep(9000);
const names = await chrome.eval("Array.from(document.querySelectorAll('.pfp-tile')).map(x=>x.textContent)"); console.log("tiles:", JSON.stringify(names));
ok("picker lists Dark Agents #3837 from the wallet (read-only lookup)", names.some((n) => /#3837$/.test(n)), JSON.stringify(names));
await chrome.eval("(function(){var t=Array.from(document.querySelectorAll('.pfp-tile')).find(function(x){return /#3837\\b/.test(x.textContent)});t.scrollIntoView({block:'center'});t.click()})()"); await sleep(600);
await chrome.shot(OUT + "/nft_picker_selected.png");
await chrome.eval("document.getElementById('pfp-use').click()"); await sleep(9000);
const status = await chrome.eval("document.getElementById('pfp-status').textContent"); ok("picker: owner check + (mock) signature + saved", /Saved/.test(status), status);
await chrome.eval("window.scrollTo(0,0)"); await sleep(1200); await chrome.shot(OUT + "/nft_picker_saved.png");
ok("only personal_sign was requested (no transaction)", chrome.walletLog.includes("personal_sign") && !chrome.walletLog.includes("eth_sendTransaction"), chrome.walletLog.join());
await chrome.goto(API + "/a/" + id, 5000);
const sel = ".profile .pfp"; const op = () => chrome.eval("(function(){var p=document.querySelector('" + sel + "');return [getComputedStyle(p.querySelector('.pfp-main')).opacity,getComputedStyle(p.querySelector('.pfp-alt')).opacity,p.querySelector('.pfp-main').naturalWidth]})()");
const rest = await op(); ok("profile: NFT first (DA image loaded " + rest[2] + "px)", rest[0] === "1" && rest[1] === "0" && rest[2] > 100, JSON.stringify(rest));
await chrome.shot(OUT + "/profile_nft_default_rest.png");
const box = await chrome.eval("(function(){var r=document.querySelector('" + sel + "').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0], y: box[1] }); await sleep(600); const hov = await op(); ok("profile: hover shows the crest", hov[0] === "0" && hov[1] === "1", JSON.stringify(hov));
await chrome.shot(OUT + "/profile_nft_default_hover_crest.png");
// crest default: NFT on hover
const p = await j("POST", "/api/picture/prepare", { address: W1, action: "set", chain: "ethereum", contract: DA, token_id: "3837", default: "crest" }); const s = await j("POST", "/api/picture/submit", { nonce: p.body.nonce, signature: "0xmock" }); ok("switched to crest-first", s.body?.default === "crest", JSON.stringify(s.body));
await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); await chrome.goto(API + "/a/" + id, 4000);
await chrome.shot(OUT + "/profile_crest_default_rest.png"); await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0], y: box[1] }); await sleep(600); await chrome.shot(OUT + "/profile_crest_default_hover_nft.png");
ok("no page errors in browser", chrome.errors.length === 0, chrome.errors.join("|")); chrome.close(); try { process.kill(-worker.pid, "SIGTERM"); } catch {}
console.log(results.every(Boolean) ? "ALL OK" : "SOME FAILED"); process.exit(results.every(Boolean) ? 0 : 1);
