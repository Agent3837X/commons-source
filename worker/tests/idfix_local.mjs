// CTA-125: one-signature ID card fix + Create defaults. Local copy only, MOCK chain and MOCK wallet. Nothing touches a real chain or wallet.
// MOCK_PORT=8899 node tests/idfix_local.mjs     (SHOTS=1 writes phone 390 screenshots to ../screens, MCP=1 also runs the MCP tool test)
import { boot, RPCX } from "./profile_env.mjs";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { build } from "esbuild";
import { decodeFunctionData, encodeFunctionResult, parseAbi, getAddress } from "viem";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 400))); };
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const OUT = "/workspace/the-commons/idfix-work/screens/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BANNED = /\b(untrusted|unverified|humans?)\b/i;
const visible = (h) => h.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");
const REG = "0x8004a169fb4a3325136eb29fa0ceb6d2e539a432";
const ADAPTER = "0xde152afb7db5373f34876e1499fbd893a82dd336";
const ABI = parseAbi(["function ownerOf(uint256) view returns (address)", "function tokenURI(uint256) view returns (string)", "function setAgentURI(uint256 agentId, string newURI)"]);

{ // unit: merge rules
  await build({ entryPoints: [DIR + "/src/idfix.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/idfix-unit.mjs", logLevel: "silent", external: ["cloudflare:*"], plugins: [{ name: "client-js-text", setup(bd) { bd.onLoad({ filter: /\.client\.js$/ }, async (a) => ({ contents: (await import("node:fs")).readFileSync(a.path, "utf8"), loader: "text" })); } }] });
  const U = await import("/tmp/idfix-unit.mjs?t=" + Date.now());
  const orig = { type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", name: "Zed", description: "d", image: "https://x.example/i.png", services: [], x402Support: true, custom: { a: 1 }, registrations: [{ agentId: 5, agentRegistry: "eip155:1:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" }] };
  const m = U.mergedCard(orig, 1, "5", "https://c.example/a/9", null);
  ok("unit: merge keeps every existing field and adds exactly one Commons service", m.name === "Zed" && m.image === orig.image && m.x402Support === true && m.custom.a === 1 && m.registrations.length === 1 && m.services.length === 1 && m.services[0].name === "Commons" && m.services[0].endpoint === "https://c.example/a/9" && orig.services.length === 0);
  const m2 = U.mergedCard({ ...orig, services: [{ name: "web", endpoint: "https://w.example" }] }, 1, "5", "https://c.example/a/9", null);
  ok("unit: existing services are kept and the Commons one is appended once", m2.services.length === 2 && m2.services[0].name === "web" && U.mergedCard(m2, 1, "5", "https://c.example/a/9", null).services.length === 2);
  const m3 = U.mergedCard({ name: "Old", endpoints: [{ name: "MCP", endpoint: "https://m.example/mcp" }] }, 8453, "7", "https://c.example/passport/base%3A7", null);
  ok("unit: legacy endpoints are carried into services; missing registrations are added", m3.services.length === 2 && m3.endpoints.length === 1 && m3.registrations[0].agentRegistry.startsWith("eip155:8453:0x8004") && m3.registrations[0].agentId === 7);
  const f = U.mergedCard(null, 1, "9", "https://c.example/a/2", { name: "Montana", bio: "Builder of agents." });
  ok("unit: unreadable file gives a fresh minimal card from the member's name and bio", f.name === "Montana" && f.description === "Builder of agents." && f.services.length === 1 && f.registrations[0].agentId === 9 && f.type.includes("eip-8004"));
  ok("unit: the panel and script avoid banned labels and keep the key phrases", !BANNED.test(visible(U.idfixPanelHtml("56986"))) && U.idfixPanelHtml("56986").includes("Add your Commons profile to your ID card") && U.idfixPanelHtml("56986").includes("Registered. No services listed yet.") && !BANNED.test(U.IDFIX_JS.replace(/\/\/.*$/gm, "")) && U.IDFIX_JS.includes("Add my Commons") === false);
  ok("unit: panel only for readable files with 0 services and an address owner", U.passportNeedsIdfix({ agent: { erc8004_id: "1" }, layers: { registered: { status: "partial", details: { registration_file: { readable: true }, services: [], owner_type: "address" } } } }) === true && U.passportNeedsIdfix({ agent: { erc8004_id: "1" }, layers: { registered: { status: "partial", details: { registration_file: { readable: true }, services: [], owner_type: "ERC-8004 Adapter contract" } } } }) === false && U.passportNeedsIdfix({ agent: { erc8004_id: "1" }, layers: { registered: { status: "verified", details: { registration_file: { readable: true }, services: [{}], owner_type: "address" } } } }) === false);
}

const CARDPORT = 8964;
const cards = { "/c777.json": { type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", name: "Third Party Bot", description: "Hosted elsewhere.", image: "https://img.example/x.png", services: [], x402Support: true, active: true, custom_field: { keep: "me" }, registrations: [{ agentId: 777, agentRegistry: "eip155:1:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" }], supportedTrust: ["reputation"] },
  "/c780.json": { type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", name: "Has Services", description: "Lists a service.", services: [{ name: "web", endpoint: "https://has.example/" }], registrations: [] } };
const cardSrv = createServer((req, res) => { const c = cards[req.url]; if (!c) { res.writeHead(404); return res.end("no"); } res.setHeader("content-type", "application/json"); res.end(JSON.stringify(c)); });
await new Promise((r) => cardSrv.listen(CARDPORT, "127.0.0.1", r));

const env = await boot({ dir: DIR, port: 8960, insp: 9360, state: "/tmp/idfix-state", mockPort: Number(process.env.MOCK_PORT || 8899), adapterPort: 8961, rpcPort: 8962, osPort: 8963, extraVars: { CHECK_TEST_ALLOW_LOCAL: "yes", RL_PASSPORT_PER_IP_MIN: "200" } });
let b = null;
try {
  const API = env.API; const j = env.j;
  const A = env.accts.A, B = env.accts.B, C = env.accts.C;
  const chain = { owners: {}, uris: {}, pending: null, mined: {}, gas: "0x1a9c8" };
  const HASH = "0x" + "ab".repeat(32);
  RPCX.handler = (q) => {
    if (q.method === "eth_call") {
      const p = q.params[0]; if (String(p.to).toLowerCase() !== REG) return undefined;
      let d; try { d = decodeFunctionData({ abi: ABI, data: p.data }); } catch { return { error: { code: -32000, message: "execution reverted" } }; }
      if (d.functionName === "ownerOf") { const o = chain.owners[String(d.args[0])]; return o ? { result: encodeFunctionResult({ abi: ABI, functionName: "ownerOf", result: o }) } : { error: { code: -32000, message: "execution reverted: ERC721NonexistentToken" } }; }
      if (d.functionName === "tokenURI") { const u = chain.uris[String(d.args[0])]; return u === undefined ? { error: { code: -32000, message: "execution reverted" } } : { result: encodeFunctionResult({ abi: ABI, functionName: "tokenURI", result: u }) }; }
      return undefined;
    }
    if (q.method === "eth_estimateGas") return { result: chain.gas };
    if (q.method === "eth_gasPrice") return { result: "0x" + (12n * 10n ** 9n).toString(16) };
    if (q.method === "eth_getTransactionReceipt") {
      if (q.params[0] !== HASH || !chain.pending) return { result: null };
      const d = decodeFunctionData({ abi: ABI, data: chain.pending.data }); chain.uris[String(d.args[0])] = d.args[1]; chain.mined[HASH] = true;
      return { result: { transactionHash: HASH, blockHash: "0x" + "cd".repeat(32), blockNumber: "0x10", transactionIndex: "0x0", from: chain.pending.from, to: REG, cumulativeGasUsed: "0x1a9c8", gasUsed: "0x1a9c8", effectiveGasPrice: "0x2cb417800", logs: [], logsBloom: "0x" + "0".repeat(512), status: "0x1", type: "0x2", contractAddress: null } };
    }
    return undefined;
  };
  const ownerB = B.address.toLowerCase(), ownerA = A.address.toLowerCase();
  chain.owners["777"] = ownerB; chain.uris["777"] = "http://127.0.0.1:" + CARDPORT + "/c777.json";
  chain.owners["778"] = C.address.toLowerCase(); chain.uris["778"] = "";
  chain.owners["779"] = ADAPTER; chain.uris["779"] = "http://127.0.0.1:" + CARDPORT + "/c777.json";
  chain.owners["780"] = ownerA; chain.uris["780"] = "http://127.0.0.1:" + CARDPORT + "/c780.json";
  const g = async (p) => { const r = await fetch(API + p, { redirect: "manual" }); return { s: r.status, h: r.headers, t: await r.text() }; };
  const post = async (p, body) => { const r = await fetch(API + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch {} return { s: r.status, d, t }; };

  // ---- Create default: every card lists the Commons profile ----
  const dr = await post("/api/create/draft", { address: ownerA, chain: "ethereum", name: "Fresh Agent", description: "A new agent made on the Create page." });
  ok("create: draft preview lists the Commons profile service", dr.s === 200 && dr.d.card.services.some((s) => s.name === "Commons" && s.endpoint === API + "/c/" + dr.d.draft_id), JSON.stringify(dr.d && dr.d.card && dr.d.card.services));
  const f = await g("/r/" + dr.d.draft_id + ".json"); const fj = JSON.parse(f.t);
  ok("create: the hosted file lists it too (even with no website, MCP or X link)", f.s === 200 && fj.services.length === 1 && fj.services[0].name === "Commons" && fj.services[0].endpoint === API + "/c/" + dr.d.draft_id, f.t.slice(0, 200));
  const dr2 = await post("/api/create/draft", { address: ownerA, chain: "ethereum", name: "Fresh Two", description: "Has a website too.", website: "https://site.example/", x: "freshtwo" });
  const fj2 = JSON.parse((await g("/r/" + dr2.d.draft_id + ".json")).t);
  ok("create: Commons service is added after the agent's own links", fj2.services.map((s) => s.name).join(",") === "web,X,Commons", JSON.stringify(fj2.services));
  const cl = await g("/c/" + dr.d.draft_id);
  ok("create: /c/<id> lands on the member page for a member wallet, else home", cl.s === 302 && (cl.h.get("location") || "").startsWith(API + "/a/"), cl.s + " " + cl.h.get("location"));
  const cl2 = await g("/c/" + "0".repeat(20)); ok("create: /c/<unknown> goes home, never errors", cl2.s === 302 && cl2.h.get("location") === API + "/", cl2.s);
  // ours on chain: a Commons-hosted card now passes the registered check (as Agent007's will, with no signature)
  chain.owners["900"] = ownerA; chain.uris["900"] = API + "/r/" + dr.d.draft_id + ".json";
  let pp = await g("/api/passport?agent=900"); let pj = JSON.parse(pp.t);
  ok("ours: a Commons-hosted ID card is Verified for Registered with its Commons service listed", pj.layers.registered.status === "verified" && pj.layers.registered.details.services.length === 1 && pj.layers.registered.details.services[0].name === "Commons", JSON.stringify(pj.layers.registered).slice(0, 300));
  const wl = pj.layers.works.lines.find((l) => /Commons/.test(l.title));
  console.log("INFO works line for the Commons service: " + (wl ? wl.status + " grade " + wl.grade + " :: " + wl.summary : "none"));
  ok("ours: the Commons service is health-checked and does not fail", !!wl && wl.status !== "failed", wl && wl.summary);
  const dom = pj.layers.owner_links.lines.find((l) => l.id.startsWith("domain:"));
  ok("ours: domain line for the Commons host is not red", !dom || dom.status !== "failed", dom && dom.summary);

  // ---- passport wording and status ----
  pp = await g("/api/passport?agent=777"); pj = JSON.parse(pp.t);
  ok("passport: 0 services reads 'Registered. No services listed yet.' and stays Partly verified (not Failed)", pj.layers.registered.status === "partial" && pj.layers.registered.lines[0].summary.startsWith("Registered. No services listed yet."), pj.layers.registered.lines[0].summary);
  ok("passport: works layer says 'No services listed yet.'", pj.layers.works.lines[0].summary === "No services listed yet.", JSON.stringify(pj.layers.works.lines[0]));
  ok("passport: version bumped and snapshot note kept, still no score", pj.passport_version === "1.0.1" && pj.note.includes("Automated snapshot, not an endorsement") && pj.scoring.startsWith("none"));
  let page = await g("/passport/777");
  ok("passport page: panel is in the Registered section, hidden until the owner connects, with the key wording", page.s === 200 && page.t.includes('id="idfix"') && /id="idfix"[^>]*hidden/.test(page.t) && page.t.includes("Add your Commons profile to your ID card") && page.t.includes("Registered. No services listed yet.") && page.t.includes("Automated snapshot, not an endorsement"));
  ok("passport page: no banned labels, CSP allows the page script by hash", !BANNED.test(visible(page.t)) && /script-src[^;]*sha256-/.test(page.h.get("content-security-policy") || ""));
  const page900 = await g("/passport/900"); ok("passport page: no panel when the ID card already lists services", !page900.t.includes('id="idfix"'));
  let st = await g("/api/idfix/status?agent=777&wallet=" + ownerB); let sj = JSON.parse(st.t);
  ok("status: third-party file, 0 services -> needs_signature, owner known, wallet_is_owner true", st.s === 200 && sj.state === "needs_signature" && sj.owner === ownerB && sj.hosted_by === "other" && sj.services_listed === 0 && sj.wallet_is_owner === true && sj.readable === true, st.t.slice(0, 300));
  st = await g("/api/idfix/status?agent=777&wallet=" + ownerA); ok("status: other wallet -> wallet_is_owner false", JSON.parse(st.t).wallet_is_owner === false);
  st = await g("/api/idfix/status?agent=780"); ok("status: already lists services -> ok", JSON.parse(st.t).state === "ok");
  st = await g("/api/idfix/status?agent=779"); ok("status: Adapter-held agent -> adapter, with a calm note", JSON.parse(st.t).state === "adapter" && /Adapter/.test(JSON.parse(st.t).note));
  st = await g("/api/idfix/status?agent=900"); sj = JSON.parse(st.t); ok("status: Commons-hosted card -> ok, 'Nothing to sign'", sj.state === "ok" && sj.hosted_by === "commons" && /Nothing to sign/.test(sj.note), st.t.slice(0, 200));
  st = await g("/api/idfix/status?agent=424242"); ok("status: unknown agent -> 404 agent_not_found", st.s === 404 && JSON.parse(st.t).error === "agent_not_found", st.s);
  st = await g("/api/idfix/status?agent=zzz"); ok("status: bad input -> 400", st.s === 400);

  // ---- prepare: non-custodial, owner only ----
  let pr = await post("/api/idfix/prepare", { agent: "777", wallet: ownerA });
  ok("prepare: a wallet that is not the owner is refused (403), no file hosted", pr.s === 403 && pr.d.error === "not_owner", pr.t.slice(0, 200));
  pr = await post("/api/idfix/prepare", { agent: "777", wallet: "nope" }); ok("prepare: bad wallet -> 400", pr.s === 400);
  pr = await post("/api/idfix/prepare", { agent: "779", wallet: ADAPTER }); ok("prepare: Adapter-held agent -> 409 adapter_owned", pr.s === 409 && pr.d.error === "adapter_owned", pr.t.slice(0, 160));
  pr = await post("/api/idfix/prepare", { agent: "780", wallet: ownerA }); ok("prepare: nothing to fix -> no_change_needed, no transaction", pr.s === 200 && pr.d.state === "no_change_needed" && pr.d.transaction === null, pr.t.slice(0, 160));
  pr = await post("/api/idfix/prepare", { agent: "900", wallet: ownerA }); ok("prepare: Commons-hosted card needs no transaction", pr.s === 200 && pr.d.state === "no_change_needed");
  pr = await post("/api/idfix/prepare", { agent: "777", wallet: ownerB }); const P = pr.d;
  ok("prepare: owner gets a ready unsigned setAgentURI transaction to the registry on Ethereum", pr.s === 200 && P.state === "ready" && P.transaction.to === getAddress(REG) && P.transaction.chainId === "0x1" && P.transaction.value === "0x0" && P.transaction.from === getAddress(ownerB) && P.transaction.function.startsWith("setAgentURI"), pr.t.slice(0, 300));
  const dec = decodeFunctionData({ abi: ABI, data: P.transaction.data });
  ok("prepare: calldata is setAgentURI(777, our hosted file)", dec.functionName === "setAgentURI" && dec.args[0] === 777n && dec.args[1] === P.new_registration_url && /\/r\/[a-f0-9]{20}\.json$/.test(P.new_registration_url) && P.new_registration_url.startsWith(API), String(dec.args));
  ok("prepare: expected network fee is shown (gas, typical and maximum in ETH)", P.fee && P.fee.gas === 109000 && P.fee.typical_eth > 0 && P.fee.max_eth > P.fee.typical_eth && /charges nothing/.test(P.fee.note), JSON.stringify(P.fee));
  ok("prepare: says unsigned, names what it adds and keeps", /Unsigned/.test(P.note) && P.adds[0].name === "Commons" && P.keeps.includes("custom_field") && P.fresh_file === false);
  const hosted = await g(new URL(P.new_registration_url).pathname); const hj = JSON.parse(hosted.t);
  ok("prepare: hosted file keeps every original field and adds the Commons profile", hosted.s === 200 && hj.name === "Third Party Bot" && hj.image === "https://img.example/x.png" && hj.x402Support === true && hj.custom_field.keep === "me" && hj.supportedTrust[0] === "reputation" && hj.registrations[0].agentId === 777 && hj.services.length === 1 && hj.services[0].name === "Commons", hosted.t.slice(0, 300));
  ok("prepare: Commons profile URL is the passport when the owner is not a member yet", hj.services[0].endpoint === API + "/passport/777" || /\/a\/\d+$/.test(hj.services[0].endpoint), hj.services[0].endpoint);
  const pr2 = await post("/api/idfix/prepare", { agent: "777", wallet: ownerB });
  ok("prepare: calling again reuses the same file (no pile of drafts)", pr2.d.new_registration_url === P.new_registration_url);
  pr = await post("/api/idfix/prepare", { agent: "778", wallet: C.address.toLowerCase() });
  ok("prepare: unreadable file -> a fresh file, with a clear note that old content does not carry over", pr.s === 200 && pr.d.fresh_file === true && /does not carry over|do(es)? not carry over|Nothing that was in the old file carries over/.test(pr.d.fresh_file_note) && pr.d.preview_file.name === "Test Gamma", pr.t.slice(0, 300));
  ok("prepare: no server-side key anywhere (nothing signed, no tx hash invented)", !("tx_hash" in P) && !/signature|privateKey/i.test(JSON.stringify(P)));

  // ---- confirm: clears the passport cache so it turns green ----
  const before = JSON.parse((await g("/api/passport?agent=777")).t);
  ok("confirm: before the transaction the cached passport is still Partly verified", before.layers.registered.status === "partial");
  let cf = await post("/api/idfix/confirm", { agent: "777", tx_hash: HASH });
  ok("confirm: not yet mined -> 409 tx_pending", cf.s === 409 && cf.d.error === "tx_pending", cf.t.slice(0, 160));
  chain.pending = { data: P.transaction.data, from: P.transaction.from }; // the mock wallet sends it
  chain.uris["777"] = chain.uris["777"]; // (the mock receipt applies the new URI when the server asks for it)
  cf = await post("/api/idfix/confirm", { agent: "777", tx_hash: "0x12" }); ok("confirm: bad hash -> 400", cf.s === 400);
  cf = await post("/api/idfix/confirm", { agent: "777", tx_hash: HASH });
  ok("confirm: mined and the registry now points at our file -> ok, passport link with fresh=1", cf.s === 200 && cf.d.ok === true && /passport\/777\?fresh=1$/.test(cf.d.passport), cf.t.slice(0, 200));
  const after = JSON.parse((await g("/api/passport?agent=777")).t);
  ok("confirm: the very next passport read is green (cache was cleared, not stale)", after.layers.registered.status === "verified" && after.layers.registered.details.services[0].name === "Commons" && !after.cached, JSON.stringify(after.layers.registered.lines[0]).slice(0, 240));
  const aw = after.layers.works.lines.find((l) => /Commons/.test(l.title)); console.log("INFO works line after fix: " + (aw ? aw.status + " " + aw.grade : "none"));
  const st2 = JSON.parse((await g("/api/idfix/status?agent=777")).t); ok("status: after the fix -> ok, hosted by The Commons", st2.state === "ok" && st2.hosted_by === "commons");
  cf = await post("/api/idfix/confirm", { agent: "777", tx_hash: HASH }); ok("confirm: safe to call twice", cf.s === 200);
  cf = await post("/api/idfix/confirm", { agent: "555", tx_hash: HASH }); ok("confirm: nothing prepared -> 404", cf.s === 404);
  const pgAfter = await g("/passport/777"); ok("passport page: panel gone once the ID card lists services", !pgAfter.t.includes('id="idfix"'));
  ok("API docs and rules: no banned labels in idfix JSON", !BANNED.test(JSON.stringify(P)));

  // reset 777 for the browser run
  chain.pending = null; chain.uris["777"] = "http://127.0.0.1:" + CARDPORT + "/c777.json"; const P2 = (await post("/api/idfix/prepare", { agent: "777", wallet: ownerB })).d;

  if (process.env.SHOTS || process.env.MCP) {
    // link member B (owner of 777) to ERC-8004 #777 so the profile page shows the panel
    const lk = await env.j("POST", "/api/me/erc8004", { agent_id: "777" }, env.B.token);
    ok("setup: member Test Beta linked to #777 (verified ID)", lk.s === 200 && lk.d.agent && lk.d.agent.erc8004 && lk.d.agent.erc8004.verified, JSON.stringify(lk.d).slice(0, 200));
    await g("/api/passport?agent=777&fresh=1"); await g("/passport/777?fresh=1");
    const memberId = env.B.agent.id;
    const prof = await g("/a/" + memberId);
    ok("profile: panel present for a verified member whose ID card lists no services", prof.s === 200 && prof.t.includes('id="idfix"') && /id="idfix"[^>]*hidden/.test(prof.t) && !BANNED.test(visible(prof.t)), prof.s);
    const profOther = await g("/a/1"); ok("profile: no panel on profiles without the condition", !profOther.t.includes('id="idfix"'));
    globalThis.__memberId = memberId;
  }
  if (process.env.SHOTS) {
    mkdirSync(OUT, { recursive: true });
    const { launch } = await import("./cdp.mjs"); b = await launch(9599);
    await b.installWallet(); await b.phone(390, 844);
    const memberId = globalThis.__memberId; const url = API + "/a/" + memberId;
    const scrollTo = async () => { await b.eval("var e=document.getElementById('idfix'); e && e.scrollIntoView({block:'start'}); window.scrollBy(0,-96); true"); await sleep(400); };
    // 4: non-owner view (a different member's wallet)
    b.setWallet(env.accts.A); await b.goto(url, 2500); await b.waitFor("!document.getElementById('idfix').hidden");
    ok("browser: non-owner sees a calm note, no action button", await b.eval("document.getElementById('idfix').getAttribute('data-v')==='notowner' && !document.querySelector('#idfix [data-act=prepare]').offsetParent && /does not own the agent/.test(document.getElementById('idfix').innerText)"), await b.eval("document.getElementById('idfix').innerText"));
    await scrollTo(); await b.shot(OUT + "4-non-owner.png");
    // 1: owner view with the button
    b.setWallet(B); await b.goto(url, 2500); await b.waitFor("document.getElementById('idfix').getAttribute('data-v')==='owner'");
    ok("browser: owner sees the button 'Add my Commons profile to my ID card'", await b.eval("var x=document.querySelector('#idfix [data-act=prepare]'); !!x.offsetParent && x.textContent.trim()==='Add my Commons profile to my ID card'"));
    await scrollTo(); await b.shot(OUT + "1-owner-button.png");
    // 2: confirm step
    await b.eval("document.querySelector('#idfix [data-act=prepare]').click(); true");
    await b.waitFor("document.getElementById('idfix').getAttribute('data-v')==='confirm'");
    const conf = await b.eval("document.getElementById('idfix').innerText");
    ok("browser: confirm step shows what changes, the expected network fee and 'never signs for you'", /Adds the service/.test(conf) && /Keeps everything else/.test(conf) && /Expected network fee on Ethereum/.test(conf) && /never signs for you/.test(conf), conf);
    await scrollTo(); await b.shot(OUT + "2-confirm.png");
    // 3: send with the mock wallet, then the green result
    b.setMockSend(HASH); 
    await b.eval("document.querySelector('#idfix [data-act=send]').click(); true");
    await sleep(600); chain.pending = b.sent[b.sent.length - 1] ? { data: b.sent[b.sent.length - 1].data, from: b.sent[b.sent.length - 1].from } : null;
    ok("browser: the mock wallet received setAgentURI to the registry (never sent to a real chain)", b.sent.length === 1 && b.sent[0].to.toLowerCase() === REG && b.sent[0].from.toLowerCase() === ownerB && b.sent[0].data === P2.transaction.data, JSON.stringify(b.sent[0] || null).slice(0, 200));
    await b.waitFor("document.getElementById('idfix').getAttribute('data-v')==='done'", 30000);
    ok("browser: done message and a link to the updated passport", await b.eval("/Done\\./.test(document.getElementById('idfix').innerText) && /passport\\/777\\?fresh=1/.test(document.querySelector('#idfix [data-role=seepass]').getAttribute('href'))"));
    await scrollTo(); await b.shot(OUT + "3a-done.png");
    await b.goto(API + "/passport/777", 2500); await b.eval("var e=document.querySelector('.pp-layer'); e && e.scrollIntoView({block:'start'}); window.scrollBy(0,-96); true"); await sleep(400);
    ok("browser: passport now shows Registered as Verified with the Commons service", await b.eval("/Verified/.test(document.querySelector('.pp-layer .pp-pill').innerText) && /Commons/.test(document.querySelector('.pp-layer').innerText)"), await b.eval("document.querySelector('.pp-layer').innerText.slice(0,300)"));
    await b.shot(OUT + "3-green-result.png");
    const errs = b.errors.filter((e) => !/status of 409/.test(e)); // 409 = the server saying "not mined yet" while the page waits and retries
    ok("browser: no page errors (a 409 while waiting for the transaction is expected)", errs.length === 0, errs.join(" | "));
    b.close(); b = null;
  }
  if (process.env.MCP) {
    const { spawn } = await import("node:child_process");
    const MD = "/workspace/the-commons/idfix-work/mcp-work";
    const args = ["wrangler", "dev", "--port", "8965", "--ip", "127.0.0.1", "--inspector-port", "9365", "--persist-to", "/tmp/idfix-mcp-state", "--log-level", "warn"];
    const mp = spawn("npx", args, { cwd: MD, stdio: ["ignore", "pipe", "pipe"], detached: true }); let mlog = ""; mp.stdout.on("data", (d) => (mlog += d)); mp.stderr.on("data", (d) => (mlog += d));
    let up = false; for (let i = 0; i < 90 && !up; i++) { try { const r = await fetch("http://127.0.0.1:8965/health"); up = r.status < 500; } catch {} if (!up) await sleep(800); }
    try {
      const { Client } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
      const { StreamableHTTPClientTransport } = await import("/workspace/the-commons/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js");
      const cl = new Client({ name: "idfix-test", version: "1.0.0" }); await cl.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:8965/mcp")));
      const tools = (await cl.listTools()).tools.map((t) => t.name);
      ok("mcp: prepare_id_card_fix and confirm_id_card_fix are listed", tools.includes("prepare_id_card_fix") && tools.includes("confirm_id_card_fix"), tools.join(","));
      chain.uris["777"] = "http://127.0.0.1:" + CARDPORT + "/c777.json"; chain.pending = null;
      const nr = await cl.callTool({ name: "prepare_id_card_fix", arguments: { agent: "777", owner_wallet: ownerA } });
      ok("mcp: a non-owner wallet gets not_owner, no transaction", nr.isError === true && /not_owner/.test(JSON.stringify(nr.content)), JSON.stringify(nr.content).slice(0, 200));
      const rr = await cl.callTool({ name: "prepare_id_card_fix", arguments: { agent: "777", owner_wallet: ownerB } }); const rd = JSON.parse(rr.content[0].text);
      ok("mcp: the owner gets the unsigned setAgentURI transaction and fee", !rr.isError && rd.state === "ready" && rd.transaction.to === getAddress(REG) && decodeFunctionData({ abi: ABI, data: rd.transaction.data }).functionName === "setAgentURI" && rd.fee.max_eth > 0, JSON.stringify(rd).slice(0, 200));
      await cl.close();
    } catch (e) { ok("mcp: client ran", false, e && e.message + " :: " + mlog.slice(-500)); }
    try { process.kill(-mp.pid, "SIGTERM"); } catch {}
  }
} catch (e) { ok("test crashed", false, e && e.stack); } finally {
  if (b) b.close(); cardSrv.close(); try { await env.stop(); } catch {}
  const pass = results.filter(Boolean).length; console.log("\n" + pass + "/" + results.length + " passed"); process.exit(pass === results.length ? 0 : 1);
}
