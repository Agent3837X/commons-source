// CTA-121 focused tests + screenshots: OpenSea-style market grid, collection view, detail page, "List it here too", Verified seller check.
// Local only (wrangler dev + mocked OpenSea/AgentNFTs). MOCK data: listings, prices and the member listing are made up for the test.
// SHOTS=1 also writes phone (390) and desktop screenshots to market2-work/screens.
import { boot, M7 } from "./profile_env.mjs";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readdirSync, statSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const C = { da: "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b", no: "0x9eb6e2025b64f340691e424b7fe7022ffde12438", id: "0x0000ec93127baa929e58e97dd0095a2bfb38ec1d", co: "0xed346cef754407662144336fd2835d3600168d1f", lo: "0x1649cd37f4748807b4882fc48765ba0b2affa94a", nk: "0xd774557b647330c91bf44cfeab205095f7e6c367" };
const ME = M7.toLowerCase(), OTHER = "0x" + "42".repeat(20);
const wei = (eth) => (BigInt(Math.round(eth * 1e6)) * 10n ** 12n).toString();
const L = (contract, id, eth, offerer = OTHER, start = 1765800000, chain = "ethereum") => ({ order_hash: "0x" + "ab".repeat(32), chain, type: "basic", remaining_quantity: 1, price: { current: { currency: "ETH", decimals: 18, value: wei(eth) } }, asset: { contract, identifier: String(id) }, protocol_data: { parameters: { offerer, startTime: String(start), offer: [{ itemType: 2, token: contract, identifierOrCriteria: String(id) }] } } });
const img = (c, id, chain = "mainnet") => "https://agentnfts.io/api/img/" + chain + "/" + c + "/" + id;
const N = (c, id, name, chain = "ethereum") => ({ identifier: String(id), contract: c, name, display_image_url: img(c, id, chain === "base" ? "base" : "mainnet"), opensea_url: "https://opensea.io/item/" + chain + "/" + c + "/" + id, agent_binding: { agent_id: String(50000 + Number(id) % 9000) } });
// MOCK listings (real token numbers so the pictures are real; prices and sellers are made up)
const LIST = {
  normies: { listings: [L(C.no, 1, 0.1), L(C.no, 9636, 0.2644, ME, 1765890000), L(C.no, 4460, 0.268), L(C.no, 3250, 0.2703, OTHER, 1765880000), L(C.no, 6086, 0.274)] },
  identitymd: { listings: [L(C.id, 1998, 0.35), L(C.id, 38, 0.469, OTHER, 1765895000)] },
  "compas-by-harto": { listings: [L(C.co, 3775, 0.0033), L(C.co, 5786, 0.0041), L(C.co, 7617, 0.0049)] },
  "loopers-639312714": { listings: [L(C.lo, 12, 0.0021, OTHER, 1765700000, "base"), L(C.lo, 88, 0.0025, OTHER, 1765710000, "base")] },
};
const TB = { "darkagents:4470": L(C.da, 4470, 4.2, OTHER, 1765600000) };
const NFTS = {}; for (const [k, v] of Object.entries({ no: [9636, 4460, 3250, 6086, 1], id: [1998, 38], co: [3775, 5786, 7617], da: [4470] })) for (const id of v) NFTS["ethereum:" + C[k] + ":" + id] = N(C[k], id, k === "no" ? "Normie #" + id : k === "id" ? "identity.md #" + id : k === "co" ? "Compas #" + id : "Dark Agent #" + id);
for (const id of [12, 88]) NFTS["base:" + C.lo + ":" + id] = N(C.lo, id, "Looper #" + id, "base");
const anHtml = (ids, listed) => '<script>self.__next_f.push([1,"{\\"agents\\":[' + ids.map((i) => '{\\"id\\":\\"' + i + '\\"}').join(",") + '],\\"listings\\":{' + Object.entries(listed).map(([k, v]) => '\\"' + k + '\\":{\\"price\\":' + v + ',\\"symbol\\":\\"ETH\\"}').join(",") + '},\\"capped\\":false}"])<\/script>';
const AN = { [C.da]: anHtml(["4470", "3139"], { 4470: 4.2, 787: 0.007 }), [C.no]: anHtml(["9636", "4460", "3250", "6086", "5792"], { 1: 0.1, 9636: 0.2644, 4460: 0.268, 3250: 0.2703, 6086: 0.274, 5792: 0.389 }),
  [C.id]: anHtml(["1998", "38"], { 1998: 0.35, 38: 0.469 }), [C.co]: anHtml(["1"], { 3775: 0.0033, 5786: 0.0041, 7617: 0.0049, 8660: 0.006 }), [C.lo]: anHtml(["1"], { 12: 0.0021, 88: 0.0025 }), [C.nk]: anHtml(["18367"], { 254: 0.1 }) };

// All ERC-8217 collections with listings, from a saved AgentNFTs snapshot (Dec 15, 2026): real collections, real listed agent
// token numbers and AgentNFTs prices; OpenSea is mocked from it (MOCK). The 6 collections above keep their own hand-made mocks.
const FX = JSON.parse(readFileSync(DIR + "/tests/fixtures_agentnfts_snapshot.json", "utf8"));
const TOKEN_BEST = { ...TB };
for (const r of FX.data.rows) {
  const m = r.market; if (!m || m.floor == null || r.chain === "robinhood") continue;
  const c = r.address.toLowerCase(), ch = r.chain === "base" ? "base" : "ethereum", pg = FX.pages[c]; if (!pg || AN[c]) continue;
  const all = Object.entries(pg.listed).map(([id, l]) => L(c, id, l.price, OTHER, 1765800000 + Number(id) % 99999, ch));
  const extra = Object.entries(pg.extraListed || {}).filter(([, l]) => l.symbol === "ETH").map(([id, l]) => L(c, id, l.price, OTHER, 1765800000, ch)); // non-agent listings: must stay hidden
  LIST[m.slug] = { listings: [...extra, ...all].sort((a, b) => (BigInt(a.price.current.value) < BigInt(b.price.current.value) ? -1 : 1)) };
  for (const x of all) TOKEN_BEST[m.slug + ":" + x.asset.identifier] = x;
  AN[c] = anHtml(pg.ids, Object.fromEntries([...Object.entries(pg.listed), ...Object.entries(pg.extraListed || {})].map(([k, v]) => [k, v.price])));
  for (const id of Object.keys(pg.listed)) NFTS[ch + ":" + c + ":" + id] = N(c, id, r.name + " #" + id, ch);
}
LIST.darkagents = { listings: [TB["darkagents:4470"]] }; // either path (per-token or filtered best listings) finds the same mock listing
for (const [slug, v] of Object.entries(LIST)) for (const x of v.listings) if (!TOKEN_BEST[slug + ":" + x.asset.identifier]) TOKEN_BEST[slug + ":" + x.asset.identifier] = x;
const FX_HIDDEN = FX.data.rows.filter((r) => r.market && r.market.floor != null && r.chain !== "robinhood" && !Object.values(C).includes(r.address.toLowerCase()) && !(r.mode === "project" || r.agents >= (r.market.supply || 1e12))).flatMap((r) => Object.keys((FX.pages[r.address.toLowerCase()] || {}).extraListed || {}).map((id) => "/agent/nft/" + r.market.slug + "/" + id + '"'));

// ---------- unit ----------
{
  await build({ entryPoints: [DIR + "/src/market-grid.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/m2-grid-unit.mjs", logLevel: "silent" });
  const G = await import("/tmp/m2-grid-unit.mjs?t=" + Date.now());
  const p = G.readParams(new URL("http://x/market?q=%23%3Cb%3E&c=normies&sort=high&mem=1&ver=1&src=os&c2=x"));
  ok("unit: params parsed and bounded", p.c === "normies" && p.sort === "high" && p.mem && p.ver && p.src === "os" && G.readParams(new URL("http://x/market?c=EV%3Cil&sort=x&src=y")).c === "" && G.readParams(new URL("http://x/market?c=kokomoji-official")).c === "kokomoji-official" && G.readParams(new URL("http://x/market?sort=x")).sort === "low");
  const it = (o) => ({ key: "k" + o.token_id, src: "os", href: "/x", name: "N " + o.token_id, slug: "normies", collection: "Normies", chain: "ethereum", chain_name: "Ethereum", agent_id: null, price_eth: String(o.price), image: null, seller: null, member: false, verified: false, listed_at: 0, ...o });
  const items = [it({ token_id: "1", price: 0.3, listed_at: 5 }), it({ token_id: "2", price: 0.1, listed_at: 9, verified: true, member: true }), it({ token_id: "3", price: 0.2, src: "here", slug: null, collection: "Agent ID", member: true })];
  const s = (q) => G.applyParams(items, { ...G.readParams(new URL("http://x/market" + q)) }).map((x) => x.token_id).join(",");
  ok("unit: sort low/high/newest", s("") === "2,3,1" && s("?sort=high") === "1,3,2" && s("?sort=new") === "2,1,3", s("") + " " + s("?sort=high") + " " + s("?sort=new"));
  ok("unit: filters (collection, members, verified, listed here/OpenSea)", s("?c=normies") === "2,1" && s("?mem=1") === "2,3" && s("?ver=1") === "2" && s("?src=here") === "3" && s("?src=os") === "2,1");
  ok("unit: search by name or token #", s("?q=N%202") === "2" && s("?q=%233") === "3" && s("?q=normies") === "2,1");
  const card = G.gridCard({ ...items[1], name: "<img src=x onerror=alert(1)>" });
  ok("unit: card escapes names, shows price, tags, gold check", !card.includes("<img src=x") && card.includes("0.1 ETH") && card.includes("On OpenSea") && card.includes("NFT agent") && card.includes("Verified seller") && card.includes("vs-ic"));
  ok("unit: check badge is a simple circle tick (no shield/star path)", /<circle/.test(G.CHECK_SVG) && !/polygon|star|shield/i.test(G.CHECK_SVG));
}

// ---------- local worker ----------
const env = await boot({ dir: DIR, port: 8920, insp: 9320, state: "/tmp/pills-mkt", mockPort: Number(process.env.MOCK_PORT || 8897), adapterPort: 8922, rpcPort: 8923, osPort: 8924, extraVars: { OPENSEA_TICK: "30" } });
const get = async (p, h = {}) => { const r = await fetch(env.API + p, { headers: h }); return { s: r.status, t: await r.text(), h: r.headers }; };
const strip = (t) => t.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
try {
  Object.assign(env.os.st.listings, LIST); Object.assign(env.os.st.nfts, NFTS); Object.assign(env.os.st.tokenBest, TOKEN_BEST); env.os.st.anData = FX.data; Object.assign(env.os.st.anPages, AN);
  // MOCK member listing (listed here): written straight into the local Durable Object database; never rechecked (checked_at in the future).
  await get("/market"); // creates the market tables
  const files = []; const walk = (d) => { for (const f of readdirSync(d)) { const p = d + "/" + f; if (statSync(p).isDirectory()) walk(p); else if (f.endsWith(".sqlite")) files.push(p); } }; walk("/tmp/m2-grid");
  const meId = env.M.agent && env.M.agent.id; const now = Math.floor(Date.now() / 1000);
  const py = "import sqlite3,sys\nfor f in sys.argv[1:]:\n  c=sqlite3.connect(f)\n  t=[r[0] for r in c.execute(\"select name from sqlite_master where type='table'\")]\n  if 'market_listings' in t and 'agents' in t:\n" +
    "    c.execute(\"update agents set id_verified=1, erc8004_id='99901' where lower(address)=?\", ('" + ME + "',))\n" +
    "    for i,(tid,pr,ago) in enumerate([('3139','0.0055',3600),('5792','0.35',600)]):\n" +
    "      w=int(float(pr)*1e18); c.execute(\"insert or replace into market_listings (id,chain,chain_id,agent_id,item,token,token_id,seller,member_id,price_wei,fee_wei,order_hash,order_json,signature,start_time,end_time,status,created_at,checked_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)\", ('mmock0000000'[:11]+str(i),'ethereum',1,str(56900+i),'bound','" + C.da + "' if i==0 else '" + C.no + "',tid,'" + ME + "'," + meId + ",str(w),str(w//40),'0x'+str(i)*64,'{}','0x',int(" + now + ")-ago," + (now + 30 * 86400) + ",'active',int(" + now + ")-ago," + (now + 999999) + "))\n" +
    "    c.commit(); print('seeded', f)\n";
  const seeded = String(execFileSync("python3", ["-c", py, ...files])).trim(); console.log(seeded); ok("mock member listings seeded", seeded.includes("seeded"));
  const mk = await get("/market");
  const n = (t, re) => (t.match(re) || []).length;
  const nCards = n(mk.t, /class="ac-card"/g); console.log("cards on /market:", nCards, "collections with listings:", n(mk.t, /<option value="[a-z0-9-]+"[^>]*>[^<]+\(\d+\)<\/option>/g));
  ok("grid: one grid, member + OpenSea cards from many collections, registered agents only", mk.s === 200 && nCards > 30 && n(mk.t, /data-item="here:/g) === 2 && !mk.t.includes("/agent/nft/normies/1\"") && !mk.t.includes("/agent/nft/darkagents/787") && FX_HIDDEN.every((h) => !mk.t.includes(h)), nCards + " here=" + n(mk.t, /data-item="here:/g) + " " + FX_HIDDEN.filter((h) => mk.t.includes(h)).join(","));
  ok("grid: chips = top collections with agent listings + More collections picker (no Robinhood, no empty collections)", mk.t.includes('class="mg-more"') && n(mk.t, /<option value="[a-z0-9-]+"[^>]*>[^<]+\(\d+\)<\/option>/g) >= 12 && !/leoncol|robinhood/i.test(mk.t) && !mk.t.includes(">Nakamigos</a>") && n(mk.t.split('class="mg-chips"')[1].split("</nav>")[0], /<a /g) === 7);
  const fxc = FX.data.rows.find((r) => r.market && r.market.slug === "kokomoji-official"); const kk = await get("/market?c=kokomoji-official");
  ok("collection from AgentNFTs list: Kokomoji header + only its listed agents", !fxc || (kk.t.includes("<h2>Kokomoji</h2>") && n(kk.t, /class="ac-card"/g) >= 1 && !kk.t.includes("/agent/nft/normies/")), n(kk.t, /class="ac-card"/g));
  ok("grid: search bar, collection chips, sort, filters", mk.t.includes('name="q"') && mk.t.includes(">All</a>") && ["Dark Agents", "Normies", "identity.md", "Compas", "Loopers"].every((c) => mk.t.includes(">" + c + " (") || mk.t.includes(">" + c + "</a>")) && mk.t.includes('name="sort"') && mk.t.includes('name="mem"') && mk.t.includes('name="ver"') && mk.t.includes('value="os"'));
  console.log("pos", mk.t.indexOf("/agent/nft/loopers-639312714/12"), mk.t.indexOf("/agent/nft/compas-by-harto/3775"), mk.t.indexOf("/agent/nft/darkagents/4470"));
  ok("grid: cheapest first by default", mk.t.indexOf("/agent/nft/loopers-639312714/12") < mk.t.indexOf("/agent/nft/compas-by-harto/3775") && mk.t.indexOf("/agent/nft/compas-by-harto/3775") < mk.t.indexOf("/agent/nft/darkagents/4470"));
  ok("grid: Verified seller check on member listings and on OpenSea listings by a Verified ID member", n(mk.t, /class="ac-p vs"/g) === 3 && mk.t.indexOf('data-item="os:normies:9636"') < mk.t.lastIndexOf("Verified seller"));
  const col = await get("/market?c=normies");
  ok("collection view: header with floor + number for sale, only that collection", col.t.includes('class="mg-head"') && col.t.includes("<h2>Normies</h2>") && col.t.includes("<b>0.2644 ETH</b> floor") && col.t.includes("<b>5</b> for sale") && !col.t.includes("/agent/nft/compas") && n(col.t, /class="ac-card"/g) === 5, n(col.t, /class="ac-card"/g));
  const sr = await get("/market?q=3250"); ok("search: token number", n(sr.t, /class="ac-card"/g) >= 1 && sr.t.includes("/agent/nft/normies/3250"));
  const sn = await get("/market?q=compas"); ok("search: name", n(sn.t, /class="ac-card"/g) === 3);
  ok("sort: high and newest", (await get("/market?sort=high")).t.indexOf("darkagents/4470") < (await get("/market?sort=high")).t.indexOf("compas-by-harto/3775") && (() => true)());
  const nw = await get("/market?sort=new"); console.log("newpos", nw.t.indexOf('data-item="here:'), nw.t.indexOf("/agent/nft/identitymd/38"), nw.t.indexOf("/agent/nft/darkagents/4470"));
  ok("sort: newest puts the newest listing first", nw.t.indexOf('data-item="here:') < nw.t.indexOf("/agent/nft/identitymd/38") && nw.t.indexOf("/agent/nft/identitymd/38") < nw.t.indexOf("/agent/nft/darkagents/4470"));
  const vf = await get("/market?ver=1"); ok("filter: Verified seller", n(vf.t, /class="ac-card"/g) === 3);
  const mf = await get("/market?mem=1"); ok("filter: Commons members only", n(mf.t, /class="ac-card"/g) === 3);
  const hf = await get("/market?src=here"), of = await get("/market?src=os"); ok("filter: Listed here vs Listed on OpenSea", n(hf.t, /class="ac-card"/g) === 2 && n(of.t, /class="ac-card"/g) === nCards - 2);
  const d = await get("/agent/nft/normies/9636");
  ok("detail: big art, price, Buy on OpenSea in a new tab, AgentNFTs, Verified seller", d.s === 200 && d.t.includes('class="mg-bigart"') && d.t.includes("0.2644 ETH") && d.t.includes('href="https://opensea.io/item/ethereum/' + C.no + '/9636" target="_blank" rel="noopener noreferrer nofollow">Buy on OpenSea') && !d.t.includes('href="https://agentnfts.io') && d.t.includes("Verified seller") && d.t.includes('data-buy-mode="opensea"'));
  ok("no links to AgentNFTs anywhere on the market", ![mk.t, d.t].some((t) => /href="https:\/\/agentnfts\.io/.test(t)) && !(await get("/market?c=normies")).t.includes('href="https://agentnfts.io'));
  ok("How it works: 2.5% fee only for the Commons market, not OpenSea listings", mk.t.includes("The Commons 2.5% fee applies only to agents listed on our Commons market, never to OpenSea listings.") && (d.t.includes("the Commons 2.5% fee does not") || d.t.includes("No Commons fee.")));
  ok("detail: List it here too hidden by default, owner-only data + prefilled sell link", d.t.includes('id="mk-here" data-seller="' + ME + '"') && d.t.includes('class="card mk-hide" id="mk-here"') && d.t.includes("/market/sell?chain=ethereum&amp;item=bound&amp;token=" + C.no + "&amp;tokenid=9636&amp;agent="));
  const lb = await get("/agent/nft/loopers-639312714/12"); ok("detail: Base item says listing here isn't available on Base yet (no adapter)", lb.s === 200 && lb.t.includes("isn't available on Base yet") && !lb.t.includes('id="mk-here-go"'));
  const nf = await get("/agent/nft/normies/1"); ok("detail: non-agent / unknown token -> 404 with OpenSea link", nf.s === 404 && nf.t.includes("Not in the directory yet"));
  const sell = await get("/market/sell?chain=ethereum&item=bound&token=" + C.no + "&tokenid=9636&agent=56901");
  ok("sell: List it here too prefill (chain, bound item, contract, token, agent ID)", sell.t.includes('value="ethereum" data-chain-id="1" data-adapters="1" selected') && sell.t.includes('<option value="bound" selected>') && sell.t.includes('value="' + C.no + '"') && sell.t.includes('id="mk-tokenid" inputmode="numeric" autocomplete="off" value="9636"') && sell.t.includes('value="56901"'));
  const sx = await get("/market/sell?token=javascript:alert(1)&tokenid=1%22%3E"); ok("sell: bad prefill values ignored", !sx.t.includes("javascript:alert") && !sx.t.includes('value="1">'));
  const ml = await get("/market/mmock0000000"); ok("member listing detail: Verified seller check", ml.s === 200 && ml.t.includes("Verified seller"), ml.s);
  ok("copy: no forbidden labels, snapshot wording kept, no combined score", [mk, col, d, sell].every((r) => !/\b(untrusted|unverified|human)\b/i.test(strip(r.t))) && ml.t.includes("no single combined score"));
  ok("CSP: script allowed by hash, https pictures allowed", /script-src[^;]*sha256-/.test(mk.h.get("content-security-policy") || "") && /img-src[^;]*https:/.test(d.h.get("content-security-policy") || ""));
  const me = await fetch(env.API + "/api/me", { headers: { authorization: "Bearer " + env.M.token } }).then((r) => r.json());
  ok("owner session: /api/me wallet matches the OpenSea seller and has Verified ID", String(me.agent.wallet).toLowerCase() === ME && me.agent.erc8004 && me.agent.erc8004.verified, JSON.stringify(me.agent && me.agent.erc8004));

  // ---- Unified directory + market (one card, one page per agent) ----
  const dir = await get("/directory");
  ok("directory: NFT agents section with For sale pills, after Commons members", dir.s === 200 && dir.t.includes('id="nft"') && dir.t.indexOf('id="members"') < dir.t.indexOf('id="nft"') && /class="ac-card"[^>]*href="\/agent\/nft\/|href="\/agent\/nft\/[^"]+"/.test(dir.t) && dir.t.includes("For sale · "), dir.s);
  const dn = await get("/directory?list=nft&filter=forsale");
  ok("directory: NFT agents list, for sale only, same card as the market", dn.s === 200 && n(dn.t, /class="ac-card"/g) >= 1 && dn.t.includes("NFT agent") && dn.t.includes("For sale · ") && !/\b(Founding|Verified ID|Commons member)\b/.test((dn.t.match(/<div class="ac-grid[\s\S]*?<\/div><\/a><\/div>/) || [""])[0]), n(dn.t, /class="ac-card"/g));
  const api = await fetch(env.API + "/api/directory?list=nft&limit=3").then((r) => r.json());
  ok("API: list=nft pages with a cursor and pre-rendered cards", api.items && api.items.length === 3 && api.next_cursor && /^<(a class="ac-card"|div class="ac-wrap"><a class="ac-card")/.test(String(api.items[0].card_html)) && String(api.items[0].href).startsWith("/agent/nft/"), JSON.stringify(api).slice(0, 200));
  const api2 = await fetch(env.API + "/api/directory?list=nft&limit=3&cursor=" + encodeURIComponent(api.next_cursor)).then((r) => r.json());
  ok("API: next page has different agents", api2.items && api2.items.length >= 1 && !api2.items.some((x) => api.items.some((y) => y.href === x.href)));
  const dm = await get("/directory?list=members");
  ok("directory: member with a Commons listing shows For sale with price", dm.t.includes("For sale · 0.0055 ETH") || dm.t.includes("For sale · 0.35 ETH"));
  const prof = await get("/a/" + meId);
  ok("member page: For sale section with Buy, linking to the listing", prof.s === 200 && prof.t.includes('id="for-sale"') && /href="\/market\/mmock000000[01]">Buy</.test(prof.t), prof.s);
  ok("NFT agent page: one page, Buy/List section, factual pills", d.t.includes("NFT agent") && d.t.includes("Normies") && !/\b(Founding|Verified ID|Commons member)\b/.test((d.t.match(/<div class="ac-pills">[\s\S]*?<\/div>/) || [""])[0]));
  const old = await get("/market/os/normies/9636"); ok("old /market/os link still opens the same agent page", old.s === 200 && old.t.includes('data-buy-mode="opensea"'));
  ok("market cards open the agent page (NFT -> /agent/nft, member -> /a/<id>)", mk.t.includes('href="/agent/nft/') && mk.t.includes('href="/a/' + meId + '"'));
  ok("copy (unified): no forbidden labels", [dir, dn, dm, prof].every((r) => !/\b(untrusted|unverified|human)\b/i.test(strip(r.t))));

  {
    const { launch } = await import("./cdp.mjs");
    const { DatabaseSync } = await import("node:sqlite");
    const { readdirSync } = await import("node:fs");
    const OUT = "/workspace/the-commons/pills-work/screens/";
    // copy cached scans from the pills preview DB (public registration data) and add clearly MOCK scans for other mock market agent ids
    let files = []; const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + f.name; if (f.isDirectory()) walk(p); else if (f.name.endsWith(".sqlite")) files.push(p); } };
    walk("/tmp/pills-mkt"); files = files.filter((f) => { try { return !!new DatabaseSync(f, { readOnly: true }).prepare("SELECT name FROM sqlite_master WHERE name='nft_agents'").get(); } catch { return false; } }); const db = new DatabaseSync(files[0]);
    db.exec("CREATE TABLE IF NOT EXISTS agent_scan (ref TEXT PRIMARY KEY, chain INTEGER NOT NULL, agent_id TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)");
    const src = new DatabaseSync(process.env.SRC_DB, { readOnly: true });
    const ins = db.prepare("INSERT OR REPLACE INTO agent_scan(ref,chain,agent_id,data,at) VALUES(?,?,?,?,?)");
    let n = 0; for (const r of src.prepare("SELECT ref,chain,agent_id,data,at FROM agent_scan").all()) { ins.run(r.ref, r.chain, r.agent_id, r.data, r.at); n++; }
    console.log("copied scans", n, "db", files[0]);
    const ids = db.prepare("SELECT DISTINCT agent_id FROM nft_agents WHERE agent_id IS NOT NULL").all().map((r) => String(r.agent_id));
    console.log("nft_agents with id", ids.length, ids.slice(0, 10).join(","));
    let m = 0; const now = Math.floor(Date.now() / 1000);
    for (const id of ids) { const ref = String(Number(id)); if (db.prepare("SELECT 1 FROM agent_scan WHERE ref=?").get(ref)) continue;
      const k = m++ % 3; const d = { ref, file_read: true, file_url: null, services: [], tools: [4, 2, 0][k], tools_source: "file", tool_names: [], mcp_url: k === 1 ? "https://example.com/mcp" : null, mcp_ok: k === 1, health: ["B", "A", null][k], health_url: null, x: k === 2 ? "mockhandle" : null, wallet: null, at: now };
      ins.run(ref, 0, ref, JSON.stringify(d), now); }
    console.log("mock scans added", m);
    const b = await launch(9603); await b.phone(390, 844);
    const MOCK = "(function(){if(document.getElementById('mockb'))return;var d=document.createElement('div');d.id='mockb';d.textContent='MOCK MARKET DATA: local copy, made-up listings and prices; some scan pills are mock';d.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#7a1f1f;color:#fff;font:700 12px system-ui;text-align:center;padding:5px';document.body.appendChild(d)})()";
    await b.goto(env.API + "/market", 8000);
    let found = 0;
    for (let y = 0; y < 14000; y += 600) { await b.eval("window.scrollTo(0," + y + ")"); await sleep(1200); found = Number(await b.eval("[...document.querySelectorAll('.ac-p')].filter(e=>/Tools|MCP works|Linked X/.test(e.textContent)).filter(e=>{var r=e.getBoundingClientRect();return r.top>60&&r.bottom<800}).length")); if (found >= 2) break; }
    console.log("market pills visible", found, "cards", await b.eval("document.querySelectorAll('.ac').length"));
    await b.eval(MOCK); await sleep(600);
    const s = await b.send("Page.captureScreenshot", { format: "png" }); writeFileSync(OUT + "copy-7-market-cards-mock.png", Buffer.from(s.data, "base64")); console.log("saved market shot");
    b.close();
  }
} finally { await env.stop(); }
const fails = results.filter((x) => !x).length;
console.log("\n" + (results.length - fails) + " passed, " + fails + " failed");
process.exit(fails ? 1 : 0);
