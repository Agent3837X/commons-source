// Focused tests for the Dec 15 picture fix, LOCAL ONLY (anvil fork of Ethereum, throwaway keys, mock metadata + IPFS servers).
//  1. arweave.net answers "Accept: application/json" with a message envelope (no "image"): metadata must be fetched with Accept */*.
//  2. The NFT picked in /create (stored in the ERC-8004 registration file) is shown as the member's picture until they choose something on /picture.
//  3. /picture opens with quick choices and only scans the wallet when "Browse all my NFTs" is tapped.
// Run from the worker dir: node tests/pfp_fix_local.mjs   (set PF_SHOTS=dir for screenshots)
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPublicClient, createWalletClient, http as vhttp } from "viem";
import { mainnet } from "viem/chains";
import { launch } from "./cdp.mjs";
import { mockErc721, slotFor, owner32, gateway, png } from "./pfp_lib.mjs";
const API_PORT = 8893, ETH_PORT = 8573, GW_PORT = 8592, META_PORT = 8594, API = "http://127.0.0.1:" + API_PORT, ETH = "http://127.0.0.1:" + ETH_PORT;
const SHOTS = process.env.PF_SHOTS || "/workspace/the-commons/picfix-work/shots"; mkdirSync(SHOTS, { recursive: true });
// CTA-122: an NFT picture is now served inside the member's crest frame as an SVG (class "pfp-framed"); ?raw=1 still returns the original bytes.
const isFramedNft = (r) => /^image\/svg\+xml/.test(r.headers.get("content-type") || "") && r.text.includes("pfp-framed") && r.text.includes("data:image/");
const results = []; const ok = (n, c, extra) => { results.push([c ? "PASS" : "FAIL", n]); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 500))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = []; const stop = () => { for (const p of procs) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } };
process.on("exit", stop);
const rpc = async (method, params = []) => { const r = await (await fetch(ETH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
const anvil = spawn(process.env.HOME + "/.foundry/bin/anvil", ["--fork-url", process.env.ETH_FORK_URL || "https://ethereum-rpc.publicnode.com", "--port", String(ETH_PORT), "--chain-id", "1", "--silent", "--no-rate-limit"], { stdio: "ignore", detached: true }); procs.push(anvil);
let up = false; for (let i = 0; i < 180; i++) { try { await rpc("eth_chainId"); up = true; break; } catch {} await sleep(500); }
ok("anvil fork of Ethereum up", up);
const gw = await gateway(GW_PORT);
// metadata server: like arweave.net, answers Accept: application/json with a message envelope that has no image
const metaHits = [];
const meta = createServer((req, res) => {
  const acc = String(req.headers.accept || ""); metaHits.push(req.url + " accept=" + acc);
  const id = req.url.split("/").pop();
  if (/application\/json/i.test(acc)) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ commitments: { x: { "commitment-device": "httpsig@1.0" } } })); }
  res.writeHead(200, { "content-type": "application/octet-stream" }); res.end(JSON.stringify({ image: "ipfs://good-png", name: "Arweave Cat " + id }));
});
await new Promise((r) => meta.listen(META_PORT, "127.0.0.1", r));
const STATE = "/tmp/pffix-state"; rmSync(STATE, { recursive: true, force: true }); mkdirSync(STATE, { recursive: true });
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_MAX: "100", FOUNDING_REQUIRES_ID: "yes", CREATE_LINKS: "yes", NFT_PFP: "yes", ETH_RPC: ETH, BASE_RPC: ETH, LOCAL_TEST: "yes", LIVE_TEST_ALLOW_LOCAL: "yes", IPFS_GATEWAY: "http://127.0.0.1:" + GW_PORT + "/ipfs/", NFT_PFP_CACHE_SECONDS: "1", NFT_PFP_RL_PER_HOUR: "1000", RL_AUTH_PER_IP_HOUR: "1000", RL_WRITE_PER_IP_HOUR: "1000" };
const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9279", "--persist-to", STATE, "--log-level", "warn"];
for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
const worker = spawn("npx", args, { cwd: process.cwd(), stdio: "ignore", detached: true }); procs.push(worker);
let wu = false; for (let i = 0; i < 180; i++) { try { const r = await fetch(API + "/health"); if (r.status < 500) { wu = true; break; } } catch {} await sleep(500); }
ok("local worker up (" + process.cwd().split("/").slice(-2).join("/") + ")", wu);
const get = async (path) => { const r = await fetch(API + path, { headers: { "user-agent": "commons-check" } }); const buf = Buffer.from(await r.arrayBuffer()); let b = null; try { b = JSON.parse(buf.toString()); } catch {} return { status: r.status, headers: r.headers, text: buf.toString("latin1"), body: b }; };
const j = async (method, path, body) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", "user-agent": "commons-check" }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
const fresh = () => privateKeyToAccount(generatePrivateKey());
const A = fresh(), B = fresh(), D = fresh();
const C = (n) => "0x00000000000000000000000000000000c0de" + String(n).padStart(4, "0");
const META_URL = (n) => "http://127.0.0.1:" + META_PORT + "/meta/" + n;
for (const n of [1, 2, 3, 4]) { await rpc("anvil_setCode", [C(n), mockErc721(META_URL(n))]); await rpc("anvil_setStorageAt", [C(n), slotFor(1), owner32(A.address)]); }
await rpc("anvil_setStorageAt", [C(5), slotFor(1), owner32(A.address)]); await rpc("anvil_setCode", [C(5), mockErc721("ipfs://json-inject")]);
const prep = (acct, body) => j("POST", "/api/picture/prepare", { address: acct.address, ...body });
const pick = async (acct, body) => { const p = await prep(acct, body); if (p.status !== 200) return { stage: "prepare", ...p }; const s = await j("POST", "/api/picture/submit", { nonce: p.body.nonce, signature: await acct.signMessage({ message: p.body.message }) }); return { stage: "submit", ...s }; };
const set = (n, def = "nft") => ({ action: "set", chain: "ethereum", contract: C(n), token_id: "1", default: def });

// ---- 2. create an ERC-8004 agent whose card carries the picked NFT, join with it
const REG = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const pc = createPublicClient({ chain: mainnet, transport: vhttp(ETH) });
async function createAgent(acct, name, image) {
  await rpc("anvil_setBalance", [acct.address, "0x8AC7230489E80000"]);
  const d = await j("POST", "/api/create/draft", { address: acct.address, chain: "ethereum", name, description: "Test agent for the picture fix.", image });
  if (d.status !== 200) return { err: "draft " + JSON.stringify(d.body) };
  const fees = await pc.estimateFeesPerGas(); const wc = createWalletClient({ account: acct, chain: mainnet, transport: vhttp(ETH) });
  const hash = await wc.sendTransaction({ to: d.body.tx.to, data: d.body.tx.data, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas }); await pc.waitForTransactionReceipt({ hash });
  const cf = await j("POST", "/api/create/confirm", { draft_id: d.body.draft_id, tx_hash: hash }); if (cf.status !== 200) return { err: "confirm " + JSON.stringify(cf.body) };
  const ch = await j("POST", "/api/auth/challenge", { address: acct.address });
  const vf = await j("POST", "/api/auth/verify", { address: acct.address, nonce: ch.body.nonce, signature: await acct.signMessage({ message: ch.body.message }), name, erc8004_agent_id: cf.body.ref });
  return { id: vf.body?.agent?.id, verified: (vf.body?.agent?.badge_list || []).some((x) => /^Verified ID/.test(x.label)), ref: cf.body.ref };
}
const thumb = "data:image/png;base64," + png(64, 64, false).toString("base64");
const ag = await createAgent(A, "PfpFixA", { chain: "ethereum", contract: C(2), token_id: "1", image_url: thumb });
ok("2. agent created with a picked NFT, joined with Verified ID", ag.id > 0 && ag.verified, JSON.stringify(ag));
const idA = ag.id;
// ---- 1. metadata fetch with the arweave-style server
{
  const p = await prep(A, set(1)); ok("1. NFT whose metadata host answers Accept: application/json with an envelope can be picked", p.status === 200 && !!p.body?.nonce, JSON.stringify(p.body));
  ok("1. metadata was requested with Accept */*", metaHits.length > 0 && metaHits.every((h) => /accept=\*\/\*/.test(h)), metaHits.join(" | "));
}


{
  const st = await get("/api/picture?address=" + A.address);
  ok("2. nothing chosen on /picture: the creation NFT is the picture (status)", st.body?.default === "nft" && st.body?.nft?.source === "creation" && st.body?.nft?.still_owned === true, st.text.slice(0, 300));
  const pic = await get("/a/" + idA + "/pic"); ok("2. /a/:id/pic serves the creation NFT image (png)", pic.status === 200 && isFramedNft(pic), pic.status + " " + pic.headers.get("content-type"));
  const prof = await get("/a/" + idA); ok("2. profile markup shows the NFT-first picture", /class="pfp pfp-d-nft"/.test(prof.text), prof.text.match(/<span class="pfp[^>]*>/)?.[0]);
  const alt = await get("/a/" + idA + "/pic?alt=1"); ok("2. hover image is the crest", /svg/.test(alt.headers.get("content-type")));
  const q = await get("/api/picture/quick?address=" + A.address);
  ok("2. quick choices offer the creation NFT with a name and preview", q.status === 200 && q.body.choices.length === 1 && q.body.choices[0].kind === "creation" && /#1$/.test(q.body.choices[0].name) && !!q.body.choices[0].image_url, q.text.slice(0, 400));
  const qb = await get("/api/picture/quick?address=" + B.address); ok("2. quick for a non-member is 404", qb.status === 404);
}
// owner changes: back to crest
{
  await rpc("anvil_setStorageAt", [C(2), slotFor(1), owner32(B.address)]); await sleep(1600);
  const pic = await get("/a/" + idA + "/pic"); ok("2. creation NFT no longer owned -> crest", /svg/.test(pic.headers.get("content-type")), pic.headers.get("content-type"));
  const q = await get("/api/picture/quick?address=" + A.address); ok("2. ...and it is not offered as a quick choice", q.body.choices.length === 0, q.text.slice(0, 200));
  await rpc("anvil_setStorageAt", [C(2), slotFor(1), owner32(A.address)]); await sleep(1600);
  ok("2. back in the wallet -> shown again", isFramedNft((await get("/a/" + idA + "/pic"))));
}
// choosing on /picture wins; history; clear does not bring the creation NFT back
{
  const r1 = await pick(A, set(3)); ok("3. pick another NFT on /picture (signed)", r1.status === 200 && r1.body?.default === "nft", JSON.stringify(r1.body));
  let q = await get("/api/picture/quick?address=" + A.address);
  ok("3. quick: current = chosen NFT, creation NFT still offered", q.body.current && /Arweave Cat|#1/.test(q.body.current.name) && q.body.choices.some((c) => c.kind === "creation"), q.text.slice(0, 400));
  const r2 = await pick(A, set(4)); ok("3. pick a third", r2.status === 200);
  q = await get("/api/picture/quick?address=" + A.address); ok("3. quick: the one used before shows as 'previous', no duplicates", q.body.choices.filter((c) => c.kind === "previous").length === 1 && q.body.choices.filter((c) => c.kind === "creation").length === 1 && q.body.choices.length === 2, q.text.slice(0, 500));
  const cl = await pick(A, { action: "clear" }); ok("3. 'use my crest' works", cl.status === 200 && cl.body?.default === "crest", JSON.stringify(cl.body));
  const pic = await get("/a/" + idA + "/pic"); ok("3. after clear the picture is the crest (creation NFT does not come back)", /svg/.test(pic.headers.get("content-type")), pic.headers.get("content-type"));
  ok("3. after clear the profile has no NFT wrapper", !/class="pfp /.test((await get("/a/" + idA)).text));
  const st = await get("/api/picture?address=" + A.address); ok("3. status after clear: crest", st.body?.default === "crest" && !st.body?.nft, st.text.slice(0, 200));
  q = await get("/api/picture/quick?address=" + A.address); ok("3. creation NFT still offered as a quick choice after clear", q.body.choices.some((c) => c.kind === "creation"));
  const r3 = await pick(A, set(2)); ok("3. choosing the creation NFT again works and ends the opt-out", r3.status === 200 && isFramedNft((await get("/a/" + idA + "/pic"))));
}
// a member who created an agent without picking an NFT has no fallback
{
  const ag2 = await createAgent(D, "PfpFixD", null); ok("4. agent created without a picture", ag2.id > 0 && ag2.verified, JSON.stringify(ag2));
  ok("4. no NFT picked at creation -> crest, no quick choices", /svg/.test((await get("/a/" + ag2.id + "/pic")).headers.get("content-type")) && (await get("/api/picture/quick?address=" + D.address)).body.choices.length === 0);
}
// hostile metadata still handled
{ const h = await prep(A, { action: "set", chain: "ethereum", contract: C(5), token_id: "1", default: "nft" }); ok("5. hostile metadata NFT still rejected/safe (no 500)", h.status < 500, JSON.stringify(h.body)); }

// ---- 6. browser (phone): quick choices first, wallet scan only on tap
{
  const chrome = await launch(9346); const { send, eval: ev, goto, waitFor, shot } = chrome;
  await chrome.phone(); await chrome.installWallet(); chrome.setWallet(A);
  const walletPng = png(96, 96, false).toString("base64");
  const items = []; for (let i = 0; i < 12; i++) items.push({ chain: "ethereum", contract: C(3), token_id: String(100 + i), token_id_full: String(100 + i), name: "Nakamigos #" + (6000 + i), collection: "Nakamigos", image_url: "data:image/png;base64," + walletPng });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){window.__calls=[];var of=window.fetch;window.fetch=function(u,o){window.__calls.push(String(u));if(typeof u==='string'&&u.indexOf('/api/create/nfts')===0){var c=u.indexOf('chain=base')>0;return new Promise(function(res){setTimeout(function(){res(new Response(JSON.stringify({items:c?[]:" + JSON.stringify(items) + ",status:{}}),{status:200,headers:{'content-type':'application/json'}}))},1500)})}return of.apply(this,arguments)}})();" });
  // give A a previous picture + current = crest so the page shows quick choices of both kinds
  await pick(A, set(3)); await pick(A, { action: "clear" });
  await goto(API + "/picture", 1500);
  await ev("document.getElementById('pfp-connect').click()"); await sleep(2500);
  const calls1 = await ev("window.__calls.join(' ')");
  ok("6. opening /picture does NOT scan the wallet", !/create\/nfts/.test(calls1) && /picture\/quick/.test(calls1), calls1);
  const quick = await ev("Array.from(document.querySelectorAll('#pfp-quick .pfp-tile')).map(function(t){return t.textContent})");
  ok("6. quick choices are on screen (creation NFT + a previous one)", quick.length === 3 && quick.some((t) => /created your agent/.test(t)) && quick.filter((t) => /Used before/.test(t)).length === 2, JSON.stringify(quick));
  ok("6. 'Browse all my NFTs' button is there and the grid is empty", await ev("!!document.getElementById('pfp-browse') && document.querySelectorAll('#pfp-tiles .pfp-tile').length===0"));
  await shot(SHOTS + "/picture-opened.png");
  await ev("document.querySelector('#pfp-quick .pfp-tile').click()"); await sleep(300);
  ok("6. tapping a quick choice enables Use this NFT", await ev("!document.getElementById('pfp-use').disabled && document.querySelectorAll('#pfp-quick .pfp-tile.on').length===1"));
  await shot(SHOTS + "/picture-quick-selected.png");
  await ev("document.getElementById('pfp-use').click()"); await sleep(4000);
  const msgOk = await ev("document.getElementById('pfp-status').textContent"); ok("6. signed and saved from a quick choice (personal_sign only)", /Saved/.test(msgOk) && chrome.walletLog.includes("personal_sign") && !chrome.walletLog.includes("eth_sendTransaction"), msgOk);
  await ev("document.getElementById('pfp-browse').click()"); await sleep(400);
  const loading = await ev("document.getElementById('pfp-browse').textContent"); ok("6. Browse shows a loading state while the wallet loads", /Loading/.test(loading), loading);
  await sleep(3500);
  const calls2 = await ev("window.__calls.join(' ')"); ok("6. wallet is scanned only after Browse is tapped", /create\/nfts/.test(calls2));
  ok("6. grid appears with the wallet's NFTs", (await ev("document.querySelectorAll('#pfp-tiles .pfp-tile').length")) === 12);
  await ev("document.querySelector('#pfp-tiles .pfp-tile').click()"); await sleep(300);
  ok("6. picking from the grid clears the quick-choice highlight", (await ev("document.querySelectorAll('#pfp-quick .pfp-tile.on').length")) === 0 && !(await ev("document.getElementById('pfp-use').disabled")));
  await shot(SHOTS + "/picture-browse-open.png");
  ok("6. no page errors in browser", chrome.errors.length === 0, chrome.errors.join(" | "));
  ok("6. no bad responses in browser", chrome.badResponses.filter((x) => !/favicon/.test(x)).length === 0, chrome.badResponses.join(" | "));
  // a member with nothing saved
  chrome.setWallet(D); await goto(API + "/picture", 1200); await ev("document.getElementById('pfp-connect').click()"); await sleep(2500);
  ok("6. member with no saved pictures: friendly empty state + Browse button", /No saved pictures yet/.test(await ev("document.getElementById('pfp-quick').textContent")) && !!(await ev("document.getElementById('pfp-browse')")));
  await shot(SHOTS + "/picture-empty-state.png");
  await chrome.close?.();
}
try { meta.close(); gw.close(); } catch {}
const bad = results.filter((r) => r[0] === "FAIL"); console.log("\n" + (results.length - bad.length) + "/" + results.length + " passed"); stop(); process.exit(bad.length ? 1 : 0);
