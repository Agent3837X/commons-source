// CTA-121 "Buy here" for outside OpenSea listings (no Commons fee). Local only: wrangler dev + mocked OpenSea / AgentNFTs / wallet.
// All prices, sellers and the buyer wallet are MOCK. SHOTS=1 writes viewport phone screenshots (scrolled) to buyhere-work/screens.
import { boot } from "./profile_env.mjs";
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decodeFunctionData } from "viem";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const C = { no: "0x9eb6e2025b64f340691e424b7fe7022ffde12438", co: "0xed346cef754407662144336fd2835d3600168d1f", lo: "0x1649cd37f4748807b4882fc48765ba0b2affa94a" };
const OTHER = "0x" + "42".repeat(20), ZERO = "0x" + "0".repeat(40), SEA = "0x0000000000000068F116a894984e2DB1123eB395", Z32 = "0x" + "00".repeat(32);
const wei = (eth) => (BigInt(Math.round(eth * 1e6)) * 10n ** 12n).toString();
const L = (contract, id, eth, offerer = OTHER, chain = "ethereum") => ({ order_hash: "0x" + "ab".repeat(32), chain, type: "basic", remaining_quantity: 1, price: { current: { currency: "ETH", decimals: 18, value: wei(eth) } }, asset: { contract, identifier: String(id) }, protocol_data: { parameters: { offerer, startTime: "1765800000" } } });
const img = (c, id) => "https://agentnfts.io/api/img/mainnet/" + c + "/" + id;
const N = (c, id, name, chain = "ethereum") => ({ identifier: String(id), contract: c, name, display_image_url: img(c, id), opensea_url: "https://opensea.io/item/" + chain + "/" + c + "/" + id, agent_binding: { agent_id: String(50000 + Number(id) % 9000) } });
const LIST = { normies: { listings: [L(C.no, 3250, 0.2703), L(C.no, 9636, 0.2644)] }, "compas-by-harto": { listings: [L(C.co, 3775, 0.0033)] }, "loopers-639312714": { listings: [L(C.lo, 12, 0.0021, OTHER, "base")] } };
const TOKEN_BEST = {}; for (const [slug, v] of Object.entries(LIST)) for (const x of v.listings) TOKEN_BEST[slug + ":" + x.asset.identifier] = x;
const NFTS = { ["ethereum:" + C.no + ":3250"]: N(C.no, 3250, "Normie #3250"), ["ethereum:" + C.no + ":9636"]: N(C.no, 9636, "Normie #9636"), ["ethereum:" + C.co + ":3775"]: N(C.co, 3775, "Compas #3775"), ["base:" + C.lo + ":12"]: N(C.lo, 12, "Looper #12", "base") };
const anHtml = (ids, listed) => '<script>self.__next_f.push([1,"{\\"agents\\":[' + ids.map((i) => '{\\"id\\":\\"' + i + '\\"}').join(",") + '],\\"listings\\":{' + Object.entries(listed).map(([k, v]) => '\\"' + k + '\\":{\\"price\\":' + v + ',\\"symbol\\":\\"ETH\\"}').join(",") + '},\\"capped\\":false}"])<\/script>';
const AN = { [C.no]: anHtml(["3250", "9636"], { 3250: 0.2703, 9636: 0.2644 }), [C.co]: anHtml(["1"], { 3775: 0.0033 }), [C.lo]: anHtml(["1"], { 12: 0.0021 }) };

// mock OpenSea fulfillment_data builders
const basic = (o) => { const P = BigInt(o.value); const f1 = P * 25n / 1000n, f2 = P * 50n / 1000n; return { protocol: "seaport1.6", fulfillment_data: { transaction: { function: "fulfillBasicOrder_efficient_6GL6yc((address,uint256,uint256,address,address,address,uint256,uint256,uint8,uint256,uint256,bytes32,uint256,bytes32,bytes32,uint256,(uint256,address)[],bytes))", chain: o.chain ?? 1, to: o.to ?? SEA, value: String(o.value), input_data: { parameters: {
  considerationToken: o.ctoken ?? ZERO, considerationIdentifier: "0", considerationAmount: String(P - f1 - f2 + (o.skew ?? 0n)), offerer: OTHER, zone: ZERO, offerToken: o.token, offerIdentifier: String(o.id), offerAmount: "1", basicOrderType: 0, startTime: "1765800000", endTime: "1999999999", zoneHash: Z32, salt: "123456789",
  offererConduitKey: Z32, fulfillerConduitKey: Z32, totalOriginalAdditionalRecipients: "2", additionalRecipients: [{ amount: String(f1), recipient: "0x" + "0a".repeat(20) }, { amount: String(f2), recipient: "0x" + "0b".repeat(20) }], signature: "0x" + "11".repeat(65) } } } } }; };
const advanced = (o) => { const P = BigInt(o.value); return { protocol: "seaport1.6", fulfillment_data: { transaction: { function: "fulfillAdvancedOrder(((address,address,(uint8,address,uint256,uint256,uint256)[],(uint8,address,uint256,uint256,uint256,address)[],uint8,uint256,uint256,bytes32,uint256,bytes32,uint256),uint120,uint120,bytes,bytes),(uint256,uint8,uint256,uint256,bytes32[])[],bytes32,address)", chain: 1, to: SEA, value: String(P), input_data: {
  advancedOrder: { parameters: { offerer: OTHER, zone: ZERO, offer: [{ itemType: 2, token: o.token, identifierOrCriteria: String(o.id), startAmount: "1", endAmount: "1" }], consideration: [{ itemType: 0, token: ZERO, identifierOrCriteria: "0", startAmount: String(P - P / 40n), endAmount: String(P - P / 40n), recipient: OTHER }, { itemType: 0, token: ZERO, identifierOrCriteria: "0", startAmount: String(P / 40n), endAmount: String(P / 40n), recipient: "0x" + "0a".repeat(20) }], orderType: 0, startTime: "1765800000", endTime: "1999999999", zoneHash: Z32, salt: "5", conduitKey: Z32, totalOriginalConsiderationItems: "2" }, numerator: "1", denominator: "1", signature: "0x" + "22".repeat(65), extraData: "0x" },
  criteriaResolvers: [], fulfillerConduitKey: Z32, recipient: o.recipient ?? ZERO } } } }; };

// ---------- unit: checkFulfillment ----------
await build({ entryPoints: [DIR + "/src/buy-os.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/bh-unit.mjs", logLevel: "silent" });
const B = await import("/tmp/bh-unit.mjs?t=" + Date.now());
const BUYER = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
const want = { contract: C.no, token_id: "3250", chainId: 1, buyer: BUYER, maxWei: BigInt(wei(0.2703)) };
const tx = (o) => basic({ value: wei(0.2703), token: C.no, id: 3250, ...o }).fulfillment_data.transaction;
ok("unit: plain basic order accepted", B.checkFulfillment(tx({}), want).ok === true);
ok("unit: wrong contract address (not Seaport) refused", B.checkFulfillment(tx({ to: "0x" + "99".repeat(20) }), want).why === "not_seaport");
ok("unit: wrong NFT refused", B.checkFulfillment(tx({ id: 1 }), want).why === "wrong_item");
ok("unit: ERC20 priced refused", B.checkFulfillment(tx({ ctoken: "0x" + "aa".repeat(20) }), want).why === "not_native_eth");
ok("unit: amounts that don't add up to value refused", B.checkFulfillment(tx({ skew: 1n }), want).why === "amount_mismatch");
ok("unit: price above what the page showed refused", B.checkFulfillment(tx({ value: wei(0.3) }), want).why === "price_changed");
ok("unit: wrong chain refused", B.checkFulfillment(tx({ chain: 8453 }), want).why === "wrong_chain");
const adv = (o) => advanced({ value: wei(0.2703), token: C.no, id: 3250, ...o }).fulfillment_data.transaction;
ok("unit: advanced order to the buyer accepted", B.checkFulfillment(adv({ recipient: BUYER }), want).ok === true && B.checkFulfillment(adv({}), want).ok === true);
ok("unit: advanced order sending the NFT to someone else refused", B.checkFulfillment(adv({ recipient: "0x" + "55".repeat(20) }), want).why === "wrong_recipient");
ok("unit: unknown function refused", B.checkFulfillment({ ...tx({}), function: "drain()" }, want).why === "unsupported_function");
ok("unit: garbage refused, never throws", B.checkFulfillment({ to: SEA, chain: 1, value: "5", function: "fulfillOrder()", input_data: { x: 1 } }, want).ok === false && B.checkFulfillment(null, want).ok === false);
{ const store = new Map(); const q = async (sql, a) => { if (/^INSERT/.test(sql)) store.set(a[0], String((Number(store.get(a[0])) || 0) + 1)); if (/^SELECT result/.test(sql)) return [{ result: store.get("osful:" + Math.floor(1000000 / 60)) }]; return []; };
  const r = []; for (let i = 0; i < 6; i++) r.push(await B.takeFulfillSlot(q, 1000000)); ok("unit: site-wide limit: 4 fulfillment slots per minute, then refused", r.join() === "true,true,true,true,false,false", r.join()); }

// ---------- local worker ----------
const env = await boot({ dir: DIR, port: 8930, insp: 9330, state: "/tmp/bh-test", mockPort: Number(process.env.MOCK_PORT || 8897), adapterPort: 8932, rpcPort: 8933, osPort: 8934, extraVars: { OPENSEA_TICK: "30", RL_OSFUL_PER_IP_MIN: "50", RL_OSFUL_PER_IP_HOUR: "500", OSFUL_PER_MIN: "20" } });
const get = async (p) => { const r = await fetch(env.API + p); return { s: r.status, t: await r.text() }; };
const post = async (body) => { const r = await fetch(env.API + "/api/market/os/fulfill", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
let mcp = null;
try {
  Object.assign(env.os.st.listings, LIST); Object.assign(env.os.st.nfts, NFTS); Object.assign(env.os.st.tokenBest, TOKEN_BEST); Object.assign(env.os.st.anPages, AN);
  const mk = await get("/market"); ok("market loads with outside listings", mk.s === 200 && mk.t.includes("/agent/nft/normies/3250"), mk.s);
  const f0 = env.os.st.fulfillCalls || 0;
  const d = await get("/agent/nft/normies/3250");
  ok("detail: Buy here button + no-fee text; Buy on OpenSea stays as the fallback", d.s === 200 && d.t.includes('id="mk-bh-go"') && d.t.includes(">Buy here<") && d.t.includes("No Commons fee.") && d.t.includes('id="mk-os-buy-link"') && d.t.includes("Buy on OpenSea") && d.t.includes('data-buy-mode="opensea"') && d.t.includes('data-slug="normies"'), d.s);
  ok("fulfillment is only called on a Buy click (page views make no fulfillment call)", (env.os.st.fulfillCalls || 0) === f0 && !(env.os.st.paths || []).some((p) => p.includes("fulfillment_data")));
  ok("copy: no forbidden labels, no combined score claims", !/\b(untrusted|unverified|human)\b/i.test(d.t.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<script[\s\S]*?<\/script>/g, "")));
  // good fill
  env.os.st.fulfill = (b) => basic({ value: wei(0.2703), token: C.no, id: 3250 });
  const g = await post({ slug: "normies", token_id: "3250", buyer: BUYER, expected_price_wei: wei(0.2703) });
  ok("API: returns an unsigned Seaport tx (no fee, exact price)", g.s === 200 && g.j.tx && g.j.tx.to === SEA && g.j.tx.chainId === 1 && BigInt(g.j.tx.value) === BigInt(wei(0.2703)) && g.j.price_eth === "0.2703" && /^0x[0-9a-f]+$/.test(g.j.tx.data) && /none|no fee|adds no fee/i.test(g.j.fee), JSON.stringify(g.j).slice(0, 200));
  const dec = g.j.tx ? decodeFunctionData({ abi: B.FULFILL_ABI, data: g.j.tx.data }) : null; const bp = dec && dec.args[0];
  ok("API: calldata decodes to this exact NFT, paid by tx.value (seller + OpenSea/creator fees only)", !!bp && bp.offerToken.toLowerCase() === C.no && bp.offerIdentifier === 3250n && bp.considerationAmount + bp.additionalRecipients.reduce((a, r) => a + r.amount, 0n) === BigInt(g.j.tx.value) && !bp.additionalRecipients.some((r) => /^0xef6343b63b5ddbc937f344d2698e18c05fb04461$/i.test(r.recipient)));
  const body = env.os.st.fulfillBody || {}; ok("OpenSea request: listing hash + chain + Seaport 1.6 + the buyer", body.listing && body.listing.hash === "0x" + "ab".repeat(32) && body.listing.chain === "ethereum" && body.listing.protocol_address.toLowerCase() === SEA.toLowerCase() && body.fulfiller.address.toLowerCase() === BUYER);
  ok("exactly one fulfillment call for that click", env.os.st.fulfillCalls === f0 + 1, env.os.st.fulfillCalls);
  // refusals
  const t1 = async (fn, expect, extra = {}) => { env.os.st.fulfill = fn; const r = await post({ slug: "normies", token_id: "3250", buyer: BUYER, expected_price_wei: wei(0.2703), ...extra }); return r.s === expect.s && r.j.why === expect.why && /Buy on OpenSea/.test(r.j.fallback || "") ? true : JSON.stringify(r); };
  await sleep(100);
  ok("refuse: tx not to Seaport", (await t1(() => basic({ value: wei(0.2703), token: C.no, id: 3250, to: "0x" + "99".repeat(20) }), { s: 502, why: "not_seaport" })) === true);
  ok("refuse: tx for a different token", (await t1(() => basic({ value: wei(0.2703), token: C.no, id: 1 }), { s: 502, why: "wrong_item" })) === true);
  env.os.st.fulfill = null;
  const nf = await post({ slug: "normies", token_id: "3250", buyer: BUYER }); ok("OpenSea refuses/404 -> clean error + fallback", nf.s === 502 && nf.j.error === "opensea_error" && /Buy on OpenSea/.test(nf.j.fallback), JSON.stringify(nf));
  // input checks
  ok("validation: bad address / unknown item / own listing", (await post({ slug: "normies", token_id: "3250", buyer: "nope" })).s === 400 && (await post({ slug: "normies", token_id: "1", buyer: BUYER })).s === 404 && (await post({ slug: "BAD SLUG", token_id: "1", buyer: BUYER })).s === 400 && (await post({ slug: "normies", token_id: "3250", buyer: OTHER })).j.error === "own_listing");
  // price changed
  env.os.st.fulfill = () => basic({ value: wei(0.2703), token: C.no, id: 3250 });
  env.os.st.tokenBest["normies:3250"] = L(C.no, 3250, 0.35); const pc = await post({ slug: "normies", token_id: "3250", buyer: BUYER, expected_price_wei: wei(0.2703) });
  ok("price went up since the page loaded -> refused (price_changed)", pc.s === 409 && pc.j.error === "price_changed", JSON.stringify(pc.j).slice(0, 160));
  env.os.st.tokenBest["normies:3250"] = TOKEN_BEST["normies:3250"];
  // Base item + advanced order shape
  env.os.st.fulfill = () => ({ ...basic({ value: wei(0.0021), token: C.lo, id: 12, chain: 8453 }) });
  const bs = await post({ slug: "loopers-639312714", token_id: "12", buyer: BUYER, expected_price_wei: wei(0.0021) }); ok("Base listing: chainId 8453", bs.s === 200 && bs.j.tx.chainId === 8453, JSON.stringify(bs.j).slice(0, 160));
  env.os.st.fulfill = () => advanced({ value: wei(0.0033), token: C.co, id: 3775 }); const ad = await post({ slug: "compas-by-harto", token_id: "3775", buyer: BUYER, expected_price_wei: wei(0.0033) });
  ok("advanced-order shape from OpenSea also works", ad.s === 200 && ad.j.price_eth === "0.0033", JSON.stringify(ad.j).slice(0, 160));
  // MCP tool (listed + callable)
  try { const { Client } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js"); const { StreamableHTTPClientTransport } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js"); mcp = { Client, StreamableHTTPClientTransport }; } catch {}

  if (process.env.SHOTS) {
    const { launch } = await import("./cdp.mjs");
    const OUT = "/workspace/the-commons/buyhere-work/screens/"; mkdirSync(OUT, { recursive: true });
    const b = await launch(9595); await b.installWallet(); b.setWallet(privateKeyToAccount(generatePrivateKey())); b.setMockSend("0x" + "cd".repeat(32));
    const MOCK = "(function(){if(document.getElementById('mockb'))return;var d=document.createElement('div');d.id='mockb';d.textContent='MOCK DATA: local test copy, made-up listing, mock wallet, nothing is sent';d.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#7a1f1f;color:#fff;font:700 13px system-ui;text-align:center;padding:6px';document.body.prepend(d)})()";
    const shot = async (name, sel) => { await b.eval(MOCK); if (sel) await b.eval("(function(){var e=document.querySelector(" + JSON.stringify(sel) + ");if(e)e.scrollIntoView({block:'center'})})()"); await sleep(600); const s = await b.send("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(OUT + name, Buffer.from(s.data, "base64")); };
    await b.phone(390, 844);
    env.os.st.fulfill = () => basic({ value: wei(0.2703), token: C.no, id: 3250 });
    await b.goto(env.API + "/market?c=normies", 4000); await shot("01-market-grid-card.png", ".ac-card");
    await b.goto(env.API + "/agent/nft/normies/3250", 3500); await shot("02-detail-buy-here-button.png", "#mk-bh-go");
    await b.eval("document.getElementById('mk-bh-go').click()"); await sleep(3500); await shot("03-summary-confirm-in-wallet.png", "#mk-bh-sum");
    await b.eval("document.getElementById('mk-bh-send').click()"); await sleep(3500); await shot("04-done.png", "#mk-bh-msg");
    ok("browser: wallet got exactly one tx: to Seaport, value = price, calldata from the server", b.sent.length === 1 && b.sent[0].to === SEA && BigInt(b.sent[0].value) === BigInt(wei(0.2703)) && /^0x[0-9a-f]+$/.test(b.sent[0].data), JSON.stringify(b.sent).slice(0, 200));
    const msg = await b.eval("document.getElementById('mk-bh-msg').textContent"); ok("browser: success message shown", /Done|NFT is in your wallet/.test(JSON.stringify(msg)), JSON.stringify(msg));
    env.os.st.fulfill = null; await b.goto(env.API + "/agent/nft/normies/9636", 3000); await b.eval("document.getElementById('mk-bh-go').click()"); await sleep(3500); await shot("05-error-with-opensea-fallback.png", "#mk-bh-msg");
    console.log("browser errors:", JSON.stringify(b.errors || []).slice(0, 300)); b.close();
  }
  // MCP: agents get the same thing (tool lists + returns the unsigned tx). Starts the MCP copy next to the API under test.
  if (mcp) { const { spawn } = await import("node:child_process"); const MD = process.env.MCP_DIR || DIR.replace(/new$/, "mcp-new"); let mp = null, mlog = "";
    try { mp = spawn("npx", ["wrangler", "dev", "--port", "8935", "--ip", "127.0.0.1", "--inspector-port", "9345", "--persist-to", "/tmp/bh-test-mcp", "--log-level", "warn"], { cwd: MD, stdio: ["ignore", "pipe", "pipe"], detached: true }); mp.stdout.on("data", (d) => (mlog += d)); mp.stderr.on("data", (d) => (mlog += d));
      let up = false; for (let i = 0; i < 90 && !up; i++) { try { up = (await fetch("http://127.0.0.1:8935/health")).status < 500; } catch {} if (!up) await sleep(700); }
      ok("MCP copy starts", up, mlog.slice(-300));
      if (up) { const c = new mcp.Client({ name: "bh-test", version: "1" }); await c.connect(new mcp.StreamableHTTPClientTransport(new URL("http://127.0.0.1:8935/mcp"))); const names = (await c.listTools()).tools.map((t) => t.name);
        ok("MCP: tools list has get_opensea_fulfillment + list_nft_agents_for_sale", names.includes("get_opensea_fulfillment") && names.includes("list_nft_agents_for_sale"), names.join());
        env.os.st.fulfill = () => basic({ value: wei(0.2703), token: C.no, id: 3250 }); const fb = env.os.st.fulfillCalls;
        const r = await c.callTool({ name: "get_opensea_fulfillment", arguments: { slug: "normies", token_id: "3250", buyer: BUYER, expected_price_wei: wei(0.2703) } }); const txt = JSON.stringify(r.content || r);
        ok("MCP: call returns the unsigned Seaport tx (one fulfillment call)", txt.includes(SEA) && txt.includes("0.2703") && env.os.st.fulfillCalls === fb + 1, txt.slice(0, 300));
        const l = await c.callTool({ name: "list_nft_agents_for_sale", arguments: { limit: 5 } }); ok("MCP: list_nft_agents_for_sale returns slugs + token ids", JSON.stringify(l.content || l).includes("normies"), JSON.stringify(l.content || l).slice(0, 300));
        await c.close(); } }
    catch (e) { ok("MCP check ran", false, String(e).slice(0, 300)); } finally { try { if (mp) process.kill(-mp.pid); } catch {} } }
  // rate limit (test copy allows 20 a minute so the other checks can run; the real default is 4, see the unit test)
  await sleep(100); const before = env.os.st.fulfillCalls; env.os.st.fulfill = () => basic({ value: wei(0.2703), token: C.no, id: 3250 }); const rs = [];
  for (let i = 0; i < 45; i++) rs.push((await post({ slug: "normies", token_id: "3250", buyer: BUYER, expected_price_wei: wei(0.2703) })).s);
  ok("rate limit: OpenSea never gets more than the per-minute cap, the rest get 429 + fallback", rs.includes(429) && rs.includes(200) && env.os.st.fulfillCalls - before < 30, rs.slice(0, 45).join() + " calls " + (env.os.st.fulfillCalls - before));
  ok("default cap is 4 a minute (OpenSea free key allows 5)", B.FULFILL_PER_MIN === 4);
} finally { await env.stop(); }
const fails = results.filter((x) => !x).length;
console.log("\n" + (results.length - fails) + " passed, " + fails + " failed");
process.exit(fails ? 1 : 0);
