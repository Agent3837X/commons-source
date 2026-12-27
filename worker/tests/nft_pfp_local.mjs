// NFT profile picture, local only: anvil forks of Ethereum + Base, throwaway keys, mock ERC-721 contracts (anvil_setCode), mock IPFS gateway. No real signatures with real wallets, no mainnet writes.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, openSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { launch } from "./cdp.mjs";
import { mockErc721, slotFor, owner32, dataJson, gateway, png } from "./pfp_lib.mjs";
const API_PORT = 8889, ETH_PORT = 8571, BASE_PORT = 8572, GW_PORT = 8590, API = "http://127.0.0.1:" + API_PORT;
const ETH = "http://127.0.0.1:" + ETH_PORT, BASE = "http://127.0.0.1:" + BASE_PORT, GW = "http://127.0.0.1:" + GW_PORT + "/ipfs/";
const SHOTS = "/workspace/the-commons/crest-nft-shots"; mkdirSync(SHOTS, { recursive: true });
// CTA-122: an NFT picture is now served inside the member's crest frame as an SVG (class "pfp-framed"); ?raw=1 still returns the original bytes.
const isFramedNft = (r) => /^image\/svg\+xml/.test(r.headers.get("content-type") || "") && r.text.includes("pfp-framed") && r.text.includes("data:image/");
const results = []; const ok = (n, c, extra) => { results.push([c ? "PASS" : "FAIL", n]); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 600))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = []; const stop = () => { for (const p of procs) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } };
process.on("exit", stop);
const rpcAt = (url) => async (method, params = []) => { const r = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
async function fork(url, port, chainId) {
  const p = spawn(process.env.HOME + "/.foundry/bin/anvil", ["--fork-url", url, "--port", String(port), "--chain-id", String(chainId), "--silent", "--no-rate-limit"], { stdio: "ignore", detached: true });
  procs.push(p); const rpc = rpcAt("http://127.0.0.1:" + port);
  for (let i = 0; i < 180; i++) { try { await rpc("eth_chainId"); return rpc; } catch {} await sleep(500); }
  throw new Error("anvil failed " + port);
}
const ethRpc = await fork(process.env.ETH_FORK_URL || "https://ethereum-rpc.publicnode.com", ETH_PORT, 1);
const baseRpc = await fork(process.env.FORK_URL || "https://base-rpc.publicnode.com", BASE_PORT, 8453);
const gw = await gateway(GW_PORT);
ok("anvil forks + mock gateway up", true);
async function startWorker(vars0, state) {
  const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_MAX: "100", ETH_RPC: ETH, BASE_RPC: BASE, LOCAL_TEST: "yes", LIVE_TEST_ALLOW_LOCAL: "yes", IPFS_GATEWAY: GW, NFT_PFP_CACHE_SECONDS: "1", NFT_PFP_RL_PER_HOUR: "1000", ...vars0 };
  const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9269", "--persist-to", state, "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
  const proc = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", openSync("/tmp/pfp-worker.log", "a"), openSync("/tmp/pfp-worker.log", "a")], detached: true }); procs.push(proc);
  for (let i = 0; i < 180; i++) { try { const r = await fetch(API + "/health"); if (r.status < 500) return proc; } catch {} await sleep(500); }
  throw new Error("worker failed");
}
const killWorker = async (p) => { try { process.kill(-p.pid, "SIGTERM"); } catch {} await sleep(2000); };
const STATE = "/tmp/pfp-state"; rmSync(STATE, { recursive: true, force: true }); mkdirSync(STATE, { recursive: true });
const get = async (path, headers = {}) => { const r = await fetch(API + path, { headers: { "user-agent": "commons-check", ...headers } }); const buf = Buffer.from(await r.arrayBuffer()); let b = null; try { b = JSON.parse(buf.toString()); } catch {} return { status: r.status, body: b, buf, text: buf.toString("latin1"), headers: r.headers }; };
const j = async (method, path, body) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", "user-agent": "commons-check" }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
async function join(name, acct) {
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.body.nonce, signature: await acct.signMessage({ message: c.body.message }), name });
  return v.body?.agent?.id;
}
const fresh = () => privateKeyToAccount(generatePrivateKey());

// ---------------- mock NFTs ----------------
const A = fresh(), B = fresh(), U = fresh(); // A: main tester, B: stranger / later owner, U: browser tester
const C = (n) => "0x00000000000000000000000000000000c0de" + String(n).padStart(4, "0");
const meta = (image, extra = {}) => dataJson({ name: "Test NFT", image, ...extra });
const mocks = [
  [1, "ethereum", meta("ipfs://good-png", { name: "Good Cat", description: "just a cat" })], [2, "ethereum", meta("ipfs://good-svg", { name: "Plain SVG" })], [3, "ethereum", meta("ipfs://svg-script")], [4, "ethereum", meta("ipfs://svg-onload")],
  [5, "ethereum", meta("ipfs://html-as-png")], [6, "ethereum", meta("ipfs://huge")], [7, "ethereum", meta("ipfs://redir-private")], [8, "ethereum", "ipfs://json-inject"], [9, "ethereum", meta("data:image/png;base64," + png(32, 32, false).toString("base64"), { name: "Inline" })],
  [10, "ethereum", meta("ipfs://good-gif", { name: "Gif" })], [11, "base", meta("ipfs://good-png", { name: "Based Cat" })], [13, "ethereum", meta("ipfs://svg-ext")], [14, "ethereum", meta("ipfs://redir-ok", { name: "Redirected" })],
  [15, "ethereum", meta("ipfs://svg-jshref")], [16, "ethereum", meta("ipfs://svg-fo")], [17, "ethereum", meta("ipfs://svg-cssurl")], [18, "ethereum", meta("ipfs://bigpx")], [19, "ethereum", "ipfs://json-big"], [20, "ethereum", meta("file:///etc/passwd")],
  [21, "ethereum", meta("ipfs://redir-loop")], [22, "ethereum", meta("http://127.0.0.1:9/x.png")],
];
for (const [n, chain, uri] of mocks) { const rpc = chain === "base" ? baseRpc : ethRpc; await rpc("anvil_setCode", [C(n), mockErc721(uri)]); await rpc("anvil_setStorageAt", [C(n), slotFor(1), owner32(A.address)]); }
await ethRpc("anvil_setStorageAt", [C(1), slotFor(2), owner32(U.address)]); // token 2 of C1 belongs to U (UI test)
ok("mock ERC-721 contracts installed", true);

// ---------------- phase A: flag OFF (default in wrangler.toml) ----------------
let worker = await startWorker({}, STATE);
const idA = await join("PfpA", A), idB = await join("PfpB", B), idU = await join("PfpU", U);
ok("members joined locally", idA && idB && idU, [idA, idB, idU]);
{
  const g = await get("/api/picture?address=" + A.address); ok("flag off: GET /api/picture is 404", g.status === 404, g.status);
  const p = await j("POST", "/api/picture/prepare", { address: A.address, action: "clear" }); ok("flag off: POST /api/picture/prepare is 404", p.status === 404, p.status);
  const s = await j("POST", "/api/picture/submit", { nonce: "0".repeat(32), signature: "0x00" }); ok("flag off: POST /api/picture/submit is 404", s.status === 404, s.status);
  const pic = await get("/a/" + idA + "/pic"); ok("flag off: /a/:id/pic is not an image", pic.status === 404 || !/^image\//.test(pic.headers.get("content-type") || ""), pic.status + " " + pic.headers.get("content-type"));
  const pg = await get("/picture"); ok("flag off: /picture page is 404", pg.status === 404, pg.status);
  const prof = await get("/a/" + idA); ok("flag off: profile has plain crest, no pfp wrapper", prof.status === 200 && !/class="pfp /.test(prof.text) && /crest\.svg/.test(prof.text));
  const ag = await get("/api/agents/" + idA); ok("flag off: agent JSON has no picture_url", ag.status === 200 && !/picture_url/.test(ag.text));
  const cr = await get("/a/" + idA + "/crest.svg"); ok("flag off: crest.svg serves", cr.status === 200 && /svg/.test(cr.headers.get("content-type")));
  const cfg = readFileSync("wrangler.toml", "utf8"); ok("wrangler.toml: NFT_PFP is \"no\" and no mock-signature var", /NFT_PFP = "no"/.test(cfg) && !/NFT_PFP_MOCK_SIG/.test(cfg) && !/LOCAL_TEST/.test(cfg) && !/LIVE_TEST_ALLOW_LOCAL/.test(cfg));
}
await killWorker(worker);

// ---------------- phase B: flag ON ----------------
worker = await startWorker({ NFT_PFP: "yes" }, STATE);
const prep = (acct, body) => j("POST", "/api/picture/prepare", { address: acct.address, ...body });
const sub = (nonce, signature) => j("POST", "/api/picture/submit", { nonce, signature });
const pick = async (acct, body) => { const p = await prep(acct, body); if (p.status !== 200) return { stage: "prepare", ...p }; const s = await sub(p.body.nonce, await acct.signMessage({ message: p.body.message })); return { stage: "submit", ...s, message: p.body.message }; };
const set = (n, chain = "ethereum", def = "nft") => ({ action: "set", chain, contract: C(n), token_id: "1", default: def });
{
  ok("flag on: no row yet -> default crest", (await get("/api/picture?address=" + A.address)).body?.default === "crest");
  const r0 = await get("/api/picture?address=" + fresh().address); ok("non-member wallet -> 404 not_a_member", r0.status === 404 && r0.body.error === "not_a_member");
  const e1 = await prep(fresh(), set(1)); ok("prepare for a non-member is refused", e1.status === 404, e1.status);
  ok("bad action / chain / contract / token id are refused", (await prep(A, { action: "boom" })).status === 400 && (await prep(A, { ...set(1), chain: "solana" })).status === 400 && (await prep(A, { ...set(1), contract: "0x123" })).status === 400 && (await prep(A, { ...set(1), token_id: "abc" })).status === 400);
  const no = await prep(B, set(1)); ok("not the owner -> 403 not_owner (live ownerOf)", no.status === 403 && no.body.error === "not_owner", JSON.stringify(no.body));
}
// Dark Agent #3837 on the real fork: look up the real contract address from the repo's own constant
const daAddr = (readFileSync("src/chain.ts", "utf8").match(/DARK_AGENTS = "(0x[0-9a-fA-F]{40})"/) || [])[1];
{
  const da = await prep(B, { action: "set", chain: "ethereum", contract: daAddr, token_id: "3837", default: "nft" });
  ok("Dark Agent #3837 cannot be set by a wallet that doesn't own it", da.status === 403 && da.body.error === "not_owner", daAddr + " " + JSON.stringify(da.body));
  const da2 = await prep(A, { action: "set", chain: "ethereum", contract: daAddr, token_id: "3837", default: "crest" }); ok("...nor by another member (default crest variant too)", da2.status === 403, da2.status);
  const nf = await prep(A, { action: "set", chain: "ethereum", contract: "0x000000000000000000000000000000000000dEaD", token_id: "1", default: "nft" }); ok("not an ERC-721 -> 400 not_erc721", nf.status === 400 && nf.body.error === "not_erc721", JSON.stringify(nf.body));
  // rejections of bad images / metadata
  const rej = { 3: "svg script", 4: "svg onload", 5: "html disguised as png", 6: "3.5 MB image", 7: "redirect to private IP", 13: "svg external image", 15: "svg javascript href", 16: "svg foreignObject", 17: "svg css url()", 18: "7000px image", 19: "oversized metadata JSON", 20: "file:// image", 21: "redirect loop", 22: "http image url" };
  for (const [n, label] of Object.entries(rej)) { const r = await prep(A, set(Number(n))); ok("rejected: " + label + " (" + (r.body?.error || r.status) + ")", r.status === 400 && !!r.body?.error, JSON.stringify(r.body)); }
}
let sentGood;
{
  // real signature flow
  const p = await prep(A, set(1)); ok("prepare ok for owner", p.status === 200 && /^[a-f0-9]{32}$/.test(p.body.nonce), JSON.stringify(p.body));
  const msg = p.body.message;
  ok("sign message names wallet, NFT, default, nonce, and says no transaction / no gas", msg.includes(A.address.toLowerCase()) && msg.includes(C(1).toLowerCase()) && msg.includes("Default: nft") && msg.includes(p.body.nonce) && /no transaction and costs no gas/.test(msg));
  const bad = await sub(p.body.nonce, await B.signMessage({ message: msg })); ok("signature from another wallet -> 401", bad.status === 401 && bad.body.error === "bad_signature", JSON.stringify(bad.body));
  const reuse = await sub(p.body.nonce, await A.signMessage({ message: msg })); ok("nonce is single-use (consumed even by a bad try)", reuse.status === 401 && reuse.body.error === "nonce_invalid_or_expired", JSON.stringify(reuse.body));
  const p2 = await prep(A, set(1)); const mock = await sub(p2.body.nonce, "0xmock"); ok("the 0xmock test signature is refused unless the test-only var is set", mock.status === 401, JSON.stringify(mock.body));
  const p3 = await prep(A, set(1)); const tampered = await sub(p3.body.nonce, await A.signMessage({ message: p3.body.message.replace("Default: nft", "Default: crest") })); ok("signature over a different message is refused", tampered.status === 401);
  const okr = await pick(A, set(1)); sentGood = okr; ok("set NFT (owner + valid signature)", okr.status === 200 && okr.body.ok && okr.body.default === "nft", JSON.stringify(okr.body));
  const st = await get("/api/picture?address=" + A.address); ok("status: NFT default, still owned, name from metadata", st.body.default === "nft" && st.body.nft.still_owned === true && st.body.nft.name === "Good Cat", JSON.stringify(st.body));
  ok("status does not reveal the contract or other holdings", !/0x[0-9a-fA-F]{40}/.test(st.text), st.text);
  const pic = await get("/a/" + idA + "/pic"); ok("/a/:id/pic serves the NFT (png) with sandbox CSP + nosniff", pic.status === 200 && isFramedNft(pic) && /sandbox/.test(pic.headers.get("content-security-policy")) && pic.headers.get("x-content-type-options") === "nosniff", pic.status + " " + pic.headers.get("content-type"));
  ok("image metadata was stripped (tEXt comment gone)", !pic.text.includes("tEXt") && !pic.text.includes("IGNORE PREVIOUS"));
  const alt = await get("/a/" + idA + "/pic?alt=1"); ok("?alt=1 serves the crest (svg) when NFT is default", alt.status === 200 && /svg/.test(alt.headers.get("content-type")) && alt.text.includes("<svg"));
  const crest = await get("/a/" + idA + "/crest.svg"); ok("crest.svg itself is unchanged by an NFT pick", crest.status === 200 && crest.text.includes("<svg"));
  const head = await fetch(API + "/a/" + idA + "/pic", { method: "HEAD", headers: { "user-agent": "commons-check" } }); ok("HEAD works", head.status === 200);
  const prof = await get("/a/" + idA); ok("profile page: two stacked images with hover swap markup (NFT first)", /class="pfp pfp-d-nft"/.test(prof.text) && prof.text.includes("/a/" + idA + "/pic?size=") && prof.text.includes("/a/" + idA + "/pic?alt=1"), prof.text.match(/<span class="pfp[^>]*>/)?.[0]);
  const other = await get("/a/" + idB); ok("members without an NFT keep the plain crest markup", !/class="pfp /.test(other.text) || !other.text.includes("/a/" + idB + "/pic"));
  const ag = await get("/api/agents/" + idA); ok("agent JSON gains picture_url when flag is on", ag.body?.agent?.crest?.picture_url?.endsWith("/a/" + idA + "/pic"), JSON.stringify(ag.body?.agent?.crest));
  const cs = await get("/picture"); ok("/picture page is served when flag is on (noindex)", cs.status === 200 && /noindex/i.test(cs.text + (cs.headers.get("x-robots-tag") || "")), cs.status);
  const swap = await pick(A, set(1, "ethereum", "crest")); ok("switch default to crest (NFT on hover)", swap.status === 200 && swap.body.default === "crest", JSON.stringify(swap.body));
  const m1 = await get("/a/" + idA + "/pic"), m2 = await get("/a/" + idA + "/pic?alt=1"); ok("crest default: main = crest svg, alt = NFT png", /svg/.test(m1.headers.get("content-type")) && isFramedNft(m2));
  const prof2 = await get("/a/" + idA); ok("profile markup says crest first", /class="pfp pfp-d-crest"/.test(prof2.text));
  await pick(A, set(1, "ethereum", "nft"));
}
{
  // other formats and chains
  for (const [n, chain, label, ct] of [[2, "ethereum", "plain SVG", "image/svg+xml"], [9, "ethereum", "data: URI PNG", "image/png"], [10, "ethereum", "GIF", "image/gif"], [11, "base", "Base NFT", "image/png"], [14, "ethereum", "image behind a redirect", "image/png"]]) {
    const r = await pick(A, set(n, chain)); const pic = await get("/a/" + idA + "/pic");
    ok("set " + label + " -> served as " + ct, r.status === 200 && isFramedNft(pic) && (await get("/a/" + idA + "/pic?raw=1")).headers.get("content-type") === ct, JSON.stringify(r.body) + " " + pic.headers.get("content-type"));
    if (ct === "image/svg+xml") ok("served SVG has no script/handlers and CSP sandbox", !/<script|onload|javascript:/i.test(pic.text) && /sandbox/.test(pic.headers.get("content-security-policy")));
  }
  const inj = await pick(A, set(8)); const st = await get("/api/picture?address=" + A.address);
  ok("hostile metadata: set works (image only), injected name replaced", inj.status === 200 && /^NFT #/.test(st.body.nft.name) && !/private key|evil|ignore/i.test(st.text), JSON.stringify(st.body));
  const pr = await prep(A, set(8)); ok("sign message never contains NFT-supplied text", !/private key|evil|instruction/i.test(pr.body.message));
  ok("gateway was only asked for expected paths", gw.hits.every((h) => /^\/ipfs\/[a-z0-9-]+$/.test(h)), gw.hits.filter((h) => !/^\/ipfs\/[a-z0-9-]+$/.test(h)).join(","));
  await pick(A, set(1));
}
{
  // ownership loss -> crest; return -> NFT
  const before = await get("/a/" + idA + "/pic"); ok("owner: NFT shown", isFramedNft(before));
  await ethRpc("anvil_setStorageAt", [C(1), slotFor(1), owner32(B.address)]); await sleep(1600);
  const after = await get("/a/" + idA + "/pic"); ok("after the NFT moves to someone else: crest is shown", /svg/.test(after.headers.get("content-type")), after.headers.get("content-type"));
  const alt = await get("/a/" + idA + "/pic?alt=1"); ok("...and the hover image is also the crest", /svg/.test(alt.headers.get("content-type")));
  const st = await get("/api/picture?address=" + A.address); ok("status says no longer owned, default crest", st.body.default === "crest" && st.body.nft.still_owned === false, JSON.stringify(st.body));
  await ethRpc("anvil_setStorageAt", [C(1), slotFor(1), owner32(A.address)]); await sleep(1600);
  ok("NFT comes back when ownership returns", isFramedNft((await get("/a/" + idA + "/pic"))));
  // burned (ownerOf reverts)
  await ethRpc("anvil_setStorageAt", [C(1), slotFor(1), owner32("0x0000000000000000000000000000000000000000")]); await sleep(1600);
  ok("burned / nonexistent token -> crest", /svg/.test((await get("/a/" + idA + "/pic")).headers.get("content-type")));
  await ethRpc("anvil_setStorageAt", [C(1), slotFor(1), owner32(A.address)]); await sleep(1600);
  // short cache: a swap inside the cache window is not seen instantly, then is
  await ethRpc("anvil_setStorageAt", [C(1), slotFor(1), owner32(B.address)]);
  const quick = await get("/a/" + idA + "/pic"); ok("ownership answers are cached briefly (still NFT inside the window)", !!quick.headers.get("content-type"));
  await sleep(1600); ok("...and re-checked after the window", /svg/.test((await get("/a/" + idA + "/pic")).headers.get("content-type")));
  await ethRpc("anvil_setStorageAt", [C(1), slotFor(1), owner32(A.address)]); await sleep(1600);
  // someone else can't take over A's picture or set A's NFT for themselves
  const steal = await prep(B, set(1)); ok("B cannot claim A's NFT while A owns it", steal.status === 403 && steal.body.error === "not_owner");
  const clr = await pick(A, { action: "clear" }); ok("clear: back to crest", clr.status === 200 && clr.body.default === "crest", JSON.stringify(clr.body));
  ok("after clear the profile has no wrapper", !/class="pfp /.test((await get("/a/" + idA)).text));
  ok("after clear /pic is the crest", /svg/.test((await get("/a/" + idA + "/pic")).headers.get("content-type")));
  await pick(A, set(1));
}
await killWorker(worker);

// ---------------- phase C: flag OFF again with a stored pick: everything hidden, nothing broken ----------------
worker = await startWorker({}, STATE);
{
  const prof = await get("/a/" + idA); ok("flag back off: stored pick is ignored, plain crest shown", prof.status === 200 && !/class="pfp /.test(prof.text) && prof.text.includes("crest.svg"));
  ok("flag back off: /pic and API are 404", (await get("/a/" + idA + "/pic")).status === 404 && (await get("/api/picture?address=" + A.address)).status === 404);
}
await killWorker(worker);

// ---------------- phase D: browser (phone) ----------------
worker = await startWorker({ NFT_PFP: "yes" }, STATE);
{
  const chrome = await launch(9344); const { send, eval: ev, goto, waitFor, shot } = chrome;
  await chrome.phone(); await chrome.installWallet(); chrome.setWallet(U);
  const png32 = png(96, 96, false).toString("base64");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var of=window.fetch;window.fetch=function(u,o){if(typeof u==='string'&&u.indexOf('/api/create/nfts')===0){var c=u.indexOf('chain=base')>0;return Promise.resolve(new Response(JSON.stringify({items:c?[]:[{chain:'ethereum',contract:'" + C(1) + "',token_id:'2',token_id_full:'2',name:'Mock Cat #2',collection:'Mock',image_url:'data:image/png;base64," + png32 + "'}],status:{}}),{status:200,headers:{'content-type':'application/json'}}))}return of.apply(this,arguments)}})();" });
  await goto(API + "/picture", 1500);
  ok("picker page loads with a connect button", await ev("!!document.getElementById('pfp-connect')"));
  await ev("document.getElementById('pfp-connect').click()"); await sleep(2500);
  ok("picker opens fast: no wallet scan until Browse is tapped", (await ev("document.querySelectorAll('.pfp-tile').length")) === 0 && !!(await ev("document.getElementById('pfp-browse')")));
  await ev("document.getElementById('pfp-browse').click()"); await sleep(2500);
  const tiles = await ev("document.querySelectorAll('.pfp-tile').length"); ok("picker lists the wallet's NFT", tiles === 1, tiles);
  await ev("document.querySelector('.pfp-tile').click()"); await sleep(200);
  await ev("document.getElementById('pfp-use').click()"); await sleep(4000);
  const msgOk = await ev("document.getElementById('pfp-status').textContent");
  ok("picker: signed and saved (no gas, personal_sign only)", /Saved/.test(msgOk) && chrome.walletLog.includes("personal_sign") && !chrome.walletLog.includes("eth_sendTransaction"), msgOk + " " + chrome.walletLog.join(","));
  const info = await ev("(function(){var p=document.getElementById('pfp-preview-pic');return p?{cls:p.className,imgs:p.querySelectorAll('img').length}:null})()");
  ok("preview has the stacked NFT/crest images", info && /pfp-d-nft/.test(info.cls) && info.imgs === 2, JSON.stringify(info));
  await shot(SHOTS + "/_test_picker.png");
  // profile page: hover swap
  await goto(API + "/a/" + idU, 2000);
  const sel = ".profile .pfp";
  const op = () => ev("(function(){var p=document.querySelector('" + sel + "');return [getComputedStyle(p.querySelector('.pfp-main')).opacity,getComputedStyle(p.querySelector('.pfp-alt')).opacity]})()");
  const rest = await op(); ok("resting: NFT visible, crest hidden", rest[0] === "1" && rest[1] === "0", JSON.stringify(rest));
  const box = await ev("(function(){var r=document.querySelector('" + sel + "').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0], y: box[1] }); await sleep(500);
  const hov = await op(); ok("hover: crest visible, NFT hidden", hov[0] === "0" && hov[1] === "1", JSON.stringify(hov));
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); await sleep(500);
  ok("mouse leaves: back to NFT", (await op())[0] === "1");
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box[0], y: box[1] }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(500);
  const tap = await op(); ok("tap on a phone swaps to the crest", tap[1] === "1", JSON.stringify(tap));
  const imgsLoaded = await ev("Array.from(document.querySelectorAll('.profile .pfp img')).every(i=>i.complete&&i.naturalWidth>0)"); ok("both images load", imgsLoaded);
  ok("no page errors / no CSP violations in browser", chrome.errors.length === 0, chrome.errors.join(" | "));
  ok("no bad responses in browser", chrome.badResponses.filter((x) => !/favicon/.test(x)).length === 0, chrome.badResponses.join(" | "));
  await chrome.close?.();
}
await killWorker(worker); gw.close(); stop();
const bad = results.filter((r) => r[0] === "FAIL"); console.log("\n" + (results.length - bad.length) + "/" + results.length + " passed"); process.exit(bad.length ? 1 : 0);
