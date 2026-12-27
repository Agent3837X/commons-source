import { addScanPills, scanRef } from "./scan-pills";
// OpenSea-style market grid (CTA-121): one grid of member listings (Seaport, listed here) and outside listings (OpenSea),
// with search, collection chips + header, sort, filters and a detail page per outside listing. Server-rendered (works without JS);
// market.client.js only auto-submits the filter form and shows the "List it here too" button to the owner.
// Outside listings come from the 10-minute snapshot (opensea-market.ts); pages here never call OpenSea themselves beyond that.
import { OS_COLLECTIONS, type OsItem, type OsStat, type OsCollMeta } from "./opensea-market";
import { MARKET_NOTE, enabledChains, short } from "./market-core";
import { agentCard, forSale, NEW_DAYS, CHECK_SVG as CHK, erc8004Ref, passportButton, noAgentIdHtml, type Pill } from "./agent-card";
import { nftHref } from "./nft-agents";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const CHAIN_LABEL: Record<string, string> = { ethereum: "Ethereum", base: "Base", sepolia: "Sepolia", "base-sepolia": "Base Sepolia" };
const EXT = ' target="_blank" rel="noopener noreferrer nofollow"';

export type GItem = { key: string; src: "here" | "os"; href: string; name: string; slug: string | null; collection: string; chain: string; chain_name: string;
  token_id: string; agent_id: string | null; price_eth: string; price: number; image: string | null; seller: string | null; member: boolean; verified: boolean; listed_at: number; testnet?: boolean; member_id?: number | null; first_seen?: number | null; listing_id?: string | null };
export type GParams = { q: string; c: string; sort: "low" | "high" | "new"; mem: boolean; ver: boolean; src: "" | "here" | "os"; chain: string };
export type SellerInfo = { member: boolean; verified: boolean };

export const TOP_CHIPS = 6; // collection chips shown; the rest are in the "More collections" picker
export function readParams(url: URL): GParams {
  const g = (k: string) => String(url.searchParams.get(k) || "").trim();
  const c = g("c").toLowerCase(); const sort = g("sort"); const src = g("src");
  return { q: g("q").slice(0, 60), c: /^[a-z0-9-]{1,60}$/.test(c) ? c : "", sort: sort === "high" || sort === "new" ? sort : "low", mem: g("mem") === "1", ver: g("ver") === "1", src: src === "here" || src === "os" ? src : "", chain: g("chain").toLowerCase().slice(0, 20) };
}
export function qs(p: GParams, over: Partial<GParams> = {}) {
  const x = { ...p, ...over }; const u = new URLSearchParams();
  if (x.q) u.set("q", x.q); if (x.c) u.set("c", x.c); if (x.sort !== "low") u.set("sort", x.sort); if (x.mem) u.set("mem", "1"); if (x.ver) u.set("ver", "1"); if (x.src) u.set("src", x.src); if (x.chain) u.set("chain", x.chain);
  const s = u.toString(); return "/market" + (s ? "?" + s : "");
}
// Simple gold checkmark badge (a circle with a tick; deliberately not a shield or crest).
export const CHECK_SVG = CHK;
export const verifiedBadge = () => '<span class="vs" title="This seller has Verified ID on The Verified Commons">' + CHECK_SVG + "Verified seller</span>";

export function fromOs(x: OsItem, si: SellerInfo | undefined): GItem {
  return { key: "os:" + x.slug + ":" + x.token_id, src: "os", href: nftHref(x.slug, x.token_id), name: x.name, slug: x.slug, collection: x.collection, chain: x.chain,
    chain_name: CHAIN_LABEL[x.chain] || x.chain, token_id: x.token_id, agent_id: x.agent_id || null, price_eth: x.price_eth, price: Number(x.price_eth) || 0, image: x.image, seller: x.seller || null,
    member: !!si?.member, verified: !!si?.verified, listed_at: Number(x.listed_at) || 0 };
}
// Member listing (row + agent from listListings, already shaped by listingOut).
export function fromHere(L: any, agentName: string, origin: string, cols: OsCollMeta[] = OS_COLLECTIONS): GItem {
  const coll = L.item === "bound" ? cols.find((c) => c.contract === String(L.token || "").toLowerCase()) : undefined;
  return { key: "here:" + L.id, src: "here", href: L.member && L.member.id ? "/a/" + L.member.id : "/market/" + L.id, member_id: L.member ? L.member.id : null, listing_id: L.id, name: coll ? coll.name + " #" + L.token_id : agentName, slug: coll ? coll.slug : null, collection: coll ? coll.name : "Agent ID", chain: L.chain, chain_name: L.chain_name,
    token_id: L.item === "bound" ? String(L.token_id) : String(L.agent_id), agent_id: String(L.agent_id), price_eth: L.price_eth, price: Number(L.price_eth) || 0, image: String(L.member.crest_url).replace(origin, ""),
    seller: String(L.seller).toLowerCase(), member: true, verified: !!L.member.verified_id, listed_at: Math.floor(Date.parse(L.listed_at) / 1000) || 0, testnet: !!L.testnet };
}
export function applyParams(items: GItem[], p: GParams): GItem[] {
  const q = p.q.toLowerCase().replace(/^#/, "");
  let out = items.filter((x) => (!p.c || x.slug === p.c) && (!p.mem || x.member) && (!p.ver || x.verified) && (!p.src || x.src === p.src) && (!p.chain || x.chain === p.chain) &&
    (!q || x.name.toLowerCase().includes(q) || x.collection.toLowerCase().includes(q) || x.token_id === q || x.agent_id === q));
  out = out.slice().sort((a, b) => p.sort === "new" ? b.listed_at - a.listed_at : p.sort === "high" ? b.price - a.price : a.price - b.price);
  return out;
}
const letter = (s: string, cls = "mg-letter") => '<div class="' + cls + '" aria-hidden="true">' + esc((s || "?").charAt(0).toUpperCase()) + "</div>";
// Passport lookup key for a market card: a Commons member listing uses the member's own passport (commons:<member id> resolves to their
// verified ERC-8004 ID when they have one); an OpenSea listing uses the NFT's bound ERC-8004 agent ID when known.
export function marketPassportRef(x: GItem): string | null {
  if (x.src === "here") return x.member_id ? "commons:" + x.member_id : erc8004Ref(x.chain, x.agent_id);
  return erc8004Ref(x.chain, x.agent_id);
}
// Same card as the directory (agent-card.ts). Taps open the agent's own page (NFT agent page or member profile), which has Buy / List.
export function itemPills(x: GItem, now = Math.floor(Date.now() / 1000)): Pill[] {
  const p: Pill[] = [forSale(x.price_eth)];
  if (x.src === "os" || x.slug) p.push({ t: "NFT agent" });
  if (x.slug) p.push({ t: x.collection });
  if (x.first_seen && now - x.first_seen < NEW_DAYS * 86400) p.push({ t: "New", c: "new" });
  p.push(x.src === "here" ? { t: "Commons market", c: "here" } : { t: "On OpenSea", c: "os" });
  if (x.verified) p.push({ t: "Verified seller", c: "vs" });
  return p;
}
export function gridScanRef(x: GItem): string | null { return x.testnet ? null : scanRef(x.chain, x.agent_id); }
export function gridCard(x: GItem) {
  return addScanPills(agentCard({ href: x.href, name: x.name, pic: x.image, sub: x.chain_name, pills: itemPills(x), key: x.key, ext: x.src === "os", passport: marketPassportRef(x) }), (x as any).scan);
}
export function collectionHeader(slug: string, items: GItem[], stats: Record<string, OsStat> | undefined, cols: OsCollMeta[] = OS_COLLECTIONS) {
  const c = cols.find((x) => x.slug === slug); if (!c) return "";
  const mine = items.filter((x) => x.slug === slug); const st = stats && stats[slug];
  const floor = st && st.floor != null ? st.floor : c.allAgents && c.floor != null ? c.floor : mine.length ? Math.min(...mine.map((x) => x.price)) : null;
  const n = st ? Math.max(st.listed, mine.length) : mine.length; const pic = c.image ? { image: c.image } : mine.find((x) => x.image && x.src === "os") || mine.find((x) => x.image);
  return '<section class="mg-head">' + (pic ? '<img src="' + esc(pic.image) + '" alt="" referrerpolicy="no-referrer">' : letter(c.name, "mg-letter big")) +
    '<div><h2>' + esc(c.name) + '</h2><div class="mg-stats"><span><b>' + (floor != null ? esc(String(+floor.toFixed(4))) + " ETH" : "–") + "</b> floor</span><span><b>" + n + "</b> for sale</span><span>" + esc(CHAIN_LABEL[c.chain]) + "</span></div>" +
    '<p class="mk-note">' + (c.allAgents ? "Every token in this collection is a registered agent." : "Only tokens registered as agents are shown.") + ' <a href="https://opensea.io/collection/' + esc(c.slug) + '"' + EXT + ">OpenSea ↗</a></p></div></section>";
}
// Collections that actually have agent listings right now, most listings first.
export function listedCollections(all: GItem[], cols: OsCollMeta[]): { slug: string; name: string; n: number }[] {
  const n: Record<string, number> = {}; for (const x of all) if (x.slug) n[x.slug] = (n[x.slug] || 0) + 1;
  return cols.filter((c) => n[c.slug]).map((c) => ({ slug: c.slug, name: c.name, n: n[c.slug] })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
export function gridBody(env: any, all: GItem[], p: GParams, stats: Record<string, OsStat> | undefined, banner: string, cols: OsCollMeta[] = OS_COLLECTIONS) {
  const items = applyParams(all, p);
  const lc = listedCollections(all, cols); const top = lc.slice(0, TOP_CHIPS);
  if (p.c && !top.some((x) => x.slug === p.c)) { const sel = lc.find((x) => x.slug === p.c) || cols.filter((x) => x.slug === p.c).map((x) => ({ slug: x.slug, name: x.name, n: 0 }))[0]; if (sel) top.push(sel); }
  const CHIPS = [{ slug: "", name: "All" }, ...top];
  const more = lc.length > TOP_CHIPS ? '<select name="c" class="mg-more" aria-label="More collections"><option value="">More collections (' + lc.length + ")</option>" + lc.slice().sort((a, b) => a.name.localeCompare(b.name)).map((x) => '<option value="' + esc(x.slug) + '"' + (p.c === x.slug ? " selected" : "") + ">" + esc(x.name) + " (" + x.n + ")</option>").join("") + "</select>" : "";
  const chips = '<nav class="mg-chips" aria-label="Collections">' + CHIPS.map((c) => '<a href="' + esc(qs(p, { c: c.slug })) + '"' + (p.c === c.slug ? ' class="on" aria-current="true"' : "") + ">" + esc(c.name) + "</a>").join("") + "</nav>" + (more ? '<div class="mg-morew">' + more + "</div>" : "");
  const chainOpts = enabledChains(env).filter((c) => !c.testnet).map((c) => '<option value="' + esc(c.key) + '"' + (p.chain === c.key ? " selected" : "") + ">" + esc(c.short + (c.testnet ? " (test)" : "")) + "</option>").join("");
  const radio = (v: string, label: string) => '<label class="mg-r"><input type="radio" name="src" value="' + v + '"' + (p.src === v ? " checked" : "") + "> " + label + "</label>";
  const filters = '<div class="mg-f">' +
    '<label class="mg-r"><input type="checkbox" name="mem" value="1"' + (p.mem ? " checked" : "") + "> Commons members only</label>" +
    '<label class="mg-r"><input type="checkbox" name="ver" value="1"' + (p.ver ? " checked" : "") + "> " + CHECK_SVG + " Verified seller</label>" +
    "<h3>Where it's listed</h3>" + radio("", "Anywhere") + radio("here", "Listed here") + radio("os", "Listed on OpenSea") +
    (chainOpts ? '<h3>Chain</h3><select name="chain" aria-label="Chain"><option value="">All chains</option>' + chainOpts + "</select>" : "") +
    '<button class="btn ghost mg-apply" type="submit">Apply</button>' + (p.mem || p.ver || p.src || p.chain ? ' <a class="mg-clear" href="' + esc(qs(p, { mem: false, ver: false, src: "", chain: "" })) + '">Clear filters</a>' : "") + "</div>";
  const sort = '<select name="sort" aria-label="Sort" class="mg-sort"><option value="low"' + (p.sort === "low" ? " selected" : "") + ">Price: low to high</option><option value=\"high\"" + (p.sort === "high" ? " selected" : "") + ">Price: high to low</option><option value=\"new\"" + (p.sort === "new" ? " selected" : "") + ">Newest</option></select>";
  const nf = (p.mem ? 1 : 0) + (p.ver ? 1 : 0) + (p.src ? 1 : 0) + (p.chain ? 1 : 0);
  const grid = items.length ? '<div class="ac-grid">' + items.map(gridCard).join("") + "</div>" :
    '<div class="card mk-empty"><p>No agent listings match' + (p.q ? " “" + esc(p.q) + "”" : "") + ".</p>" + '<a class="btn ghost" href="/market">Show everything</a></div>';
  return '<form class="mg-form" method="get" action="/market" id="mg-form">' + (p.c && !more ? '<input type="hidden" name="c" value="' + esc(p.c) + '">' : "") +
    '<div class="mg-search"><input type="search" name="q" value="' + esc(p.q) + '" placeholder="Name or token #" aria-label="Search the market" autocomplete="off" enterkeyhint="search"><button class="btn" type="submit">Search</button></div>' +
    chips + (p.c ? collectionHeader(p.c, all, stats, cols) : "") + banner +
    '<div class="mg-wrap"><aside class="mg-side"><details class="mg-fd" id="mg-fd"' + (nf ? " open" : "") + '><summary>Filters' + (nf ? " (" + nf + ")" : "") + "</summary>" + filters + "</details></aside>" +
    '<div class="mg-main"><div class="mg-bar"><span class="mg-count">' + items.length + (items.length === 1 ? " listing" : " listings") + "</span>" + sort + "</div>" + grid +
    '<p class="mk-note" style="margin-top:12px">OpenSea prices refresh about every 10 minutes; check the price on OpenSea before you buy. ' + esc(MARKET_NOTE) + "</p></div></div></form>";
}
// The NFT agent's one page (/agent/nft/<slug>/<token>): art, factual pills, Buy (Commons listing and/or OpenSea) and, for the owner, List it here too.
export type NftPage = { slug: string; collection: string; chain: string; chain_name: string; contract: string; token_id: string; name: string; image: string | null; agent_id: string | null;
  first_seen: number | null; for_sale: boolean; price_eth: string | null; price_wei: string | null; seller: string | null; opensea_url: string; verified: boolean; member: boolean; buy_here?: boolean };
export function nftAgentBody(x: NftPage, here: { id: string; price_eth: string } | null, ownerHref: string | null, noAdapter: boolean, now = Math.floor(Date.now() / 1000)) {
  const art = x.image ? '<img src="' + esc(x.image) + '" alt="" referrerpolicy="no-referrer">' : letter(x.collection, "mg-letter huge");
  const pills: Pill[] = [];
  if (here) pills.push(forSale(here.price_eth)); else if (x.for_sale && x.price_eth) pills.push(forSale(x.price_eth));
  pills.push({ t: "NFT agent" }, { t: x.collection });
  if (x.first_seen && now - x.first_seen < NEW_DAYS * 86400) pills.push({ t: "New", c: "new" });
  if (x.for_sale && x.verified) pills.push({ t: "Verified seller", c: "vs" });
  const pillsHtml = '<div class="ac-pills">' + pills.map((p) => '<span class="ac-p' + (p.c ? " " + p.c : "") + '">' + (p.c === "vs" ? CHECK_SVG : "") + esc(p.t) + "</span>").join("") + "</div>";
  // Buy box. mode "opensea" = link out today; built so a later "Buy here" for OpenSea listings (OpenSea fulfillment data + a Seaport
  // fill signed in the buyer's own wallet) can swap in by changing data-buy-mode and the button only.
  const hereBox = here ? '<div class="mg-buybox" id="mk-here-buy" data-buy-mode="commons"><div class="mk-price">' + esc(here.price_eth) + ' ETH <small>on The Verified Commons</small></div><a class="btn mg-buy" href="/market/' + esc(here.id) + '">Buy here</a><p class="mk-note">Commons market: Seaport sale signed in your own wallet; the 2.5% seller fee is included in the price.</p></div>' : "";
  const osBox = x.for_sale && x.price_eth ? '<div class="mg-buybox" id="mk-os-buy" data-buy-mode="opensea" data-chain="' + esc(x.chain) + '" data-contract="' + esc(x.contract) + '" data-token="' + esc(x.token_id) + '" data-price-wei="' + esc(x.price_wei || "") + '" data-slug="' + esc(x.slug) + '"' + (x.buy_here ? ' data-buy-here="1"' : "") + ">" +
    '<div class="mk-price">' + esc(x.price_eth) + " ETH <small>on OpenSea · " + esc(x.chain_name) + "</small></div>" +
    (x.buy_here ? '<button class="btn mg-buy" id="mk-bh-go" type="button">Buy here</button><div class="mk-status" id="mk-bh-msg" role="status"></div><div class="mk-hide" id="mk-bh-sum"><dl class="mk-dl" id="mk-bh-dl"></dl><button class="btn mg-buy" id="mk-bh-send" type="button">Confirm in your wallet</button></div>' +
      '<p class="mk-note">Buy here: you pay the listed price from your own wallet, straight to the seller through Seaport. <b>No Commons fee.</b> OpenSea\'s own fees are already inside the price. We never hold your money, and nothing is sent until you confirm in your wallet.</p>' : "") +
    '<a class="btn' + (x.buy_here ? " ghost" : "") + ' mg-buy" id="mk-os-buy-link" href="' + esc(x.opensea_url) + '"' + EXT + ">Buy on OpenSea ↗</a>" +
    (x.buy_here ? '<p class="mk-note">Or buy it on OpenSea: this opens the item there in a new tab, where you pay from your own wallet and OpenSea\'s own fees apply. Prices refresh about every 30–60 minutes. Listings can sell at any moment.</p></div>' : '<p class="mk-note">Buy opens this item on OpenSea in a new tab, where you pay from your own wallet. OpenSea\'s own fees apply there; the Commons 2.5% fee does not. Prices refresh about every 30–60 minutes. We never hold your money.</p></div>') : "";
  const none = !hereBox && !osBox ? '<p class="meta">Not for sale right now. <a href="' + esc(x.opensea_url) + '"' + EXT + ">See it on OpenSea ↗</a></p>" : "";
  return '<p class="meta"><a href="/directory?list=nft">← Agent directory</a> · <a href="/market">Market</a> · <a href="' + esc(qs({ q: "", c: x.slug, sort: "low", mem: false, ver: false, src: "", chain: "" })) + '">' + esc(x.collection) + "</a></p>" +
    '<div class="mg-detail"><div class="mg-bigart">' + art + "</div><div>" +
    '<section class="card"><div class="mg-coll">' + esc(x.collection) + " · " + esc(x.chain_name) + '</div><h1 style="margin:2px 0 8px">' + esc(x.name) + "</h1>" + (erc8004Ref(x.chain, x.agent_id) ? passportButton(erc8004Ref(x.chain, x.agent_id)!, x.name) : noAgentIdHtml(x.for_sale ? x.seller : null)) + pillsHtml +
    '<div style="margin-top:12px">' + hereBox + osBox + none + "</div>" +
    '<dl class="mk-dl"><dt>Token</dt><dd>#' + esc(x.token_id) + "</dd>" + (x.agent_id ? "<dt>Agent ID</dt><dd>ERC-8004 #" + esc(x.agent_id) + "</dd>" : "") + "<dt>Chain</dt><dd>" + esc(x.chain_name) + "</dd>" +
    (x.for_sale && x.seller ? "<dt>Seller</dt><dd>" + esc(short(x.seller)) + "</dd>" : "") + (x.first_seen ? "<dt>First seen</dt><dd>" + esc(new Date(x.first_seen * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" })) + "</dd>" : "") + "</dl></section>" +
    // Shown by market.client.js only to the signed-in member whose wallet is the seller (owner of the token).
    (x.for_sale ? '<section class="card mk-hide" id="mk-here" data-seller="' + esc(x.seller || "") + '" data-href="' + esc(ownerHref || "") + '"><h2>' + CHECK_SVG + " List it here too</h2>" +
    (noAdapter ? '<p class="meta">This is your NFT. Listing on The Verified Commons isn\'t available on ' + esc(x.chain_name) + " yet.</p>" :
      '<p class="meta" id="mk-here-ok">This is your NFT. List it on The Verified Commons market as well: you sign a Seaport order in your own wallet (free, no gas), nothing moves until someone buys, and the 2.5% Commons fee comes out of the sale price there. Only members with Verified ID can list.</p>' +
      '<p class="meta mk-hide" id="mk-here-id">This is your NFT. To list it here too, link your ERC-8004 agent ID first for the Verified ID badge (only members with Verified ID can list). <a href="/link-check">Link checker →</a></p>' +
      '<a class="btn mk-hide" id="mk-here-go" href="' + esc(ownerHref || "/market/sell") + '">List it here too</a>') + "</section>" : "") +
    '<section class="card"><p class="mk-note">This NFT is registered as an AI agent (ERC-8217). Names and pictures come from the token. ' + esc(MARKET_NOTE) + "</p></section></div></div>";
}
export const GRID_CSS = '<style>' +
  '.mg-search{display:flex;gap:8px;margin:0 0 12px}.mg-search input{flex:1;min-width:0;font-size:16px;padding:11px 14px;border-radius:12px;border:1px solid var(--line2);background:var(--panel);color:var(--ink)}.mg-search .btn{border:0;cursor:pointer}' +
  '.mg-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 0 12px;padding-bottom:2px}.mg-chips::-webkit-scrollbar{display:none}.mg-chips a{flex:none;font-size:14px;padding:7px 14px;border:1px solid var(--line2);border-radius:999px;color:var(--ink);white-space:nowrap}.mg-chips a.on{border-color:var(--gold);color:#1a1305;background:var(--gold-fill)}.mg-morew{margin:-4px 0 12px}.mg-more{font-size:14px;padding:7px 10px;border-radius:999px;border:1px solid var(--line2);background:var(--panel);color:var(--ink);max-width:100%}' +
  '.mg-head{display:flex;gap:14px;align-items:center;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:18px;padding:14px;margin:0 0 12px}.mg-head img,.mg-letter.big{width:72px;height:72px;border-radius:14px;object-fit:cover;flex:none;background:var(--kbg-0b1118)}.mg-head h2{margin:0 0 4px;font-size:22px}' +
  '.mg-stats{display:flex;gap:12px;flex-wrap:wrap;font-size:14px;color:var(--muted)}.mg-stats b{color:var(--gold2)}.mg-head .mk-note{margin-top:4px;font-size:13px}' +
  '.mg-wrap{display:block}.mg-side{margin:0 0 10px}.mg-fd{border:1px solid var(--line2);border-radius:12px;padding:8px 12px}.mg-fd summary{cursor:pointer;font-weight:600}' +
  '.mg-f h3{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:12px 0 6px}.mg-r{display:flex;gap:8px;align-items:center;font-size:15px;padding:4px 0}.mg-f select,.mg-sort{font-size:15px;padding:8px 10px;border-radius:10px;border:1px solid var(--line2);background:var(--panel);color:var(--ink)}.mg-apply{margin-top:12px;cursor:pointer}.mg-clear{font-size:14px;margin-left:8px}' +
  '.mg-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 10px}.mg-count{color:var(--muted);font-size:14px}' +
  '.mg-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}' +
  '.mg-card{display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;color:var(--ink);text-decoration:none;transition:border-color .15s,transform .15s}.mg-card:hover{border-color:rgba(245,185,66,.45);transform:translateY(-2px)}' +
  '.mg-art{aspect-ratio:1/1;background:var(--kbg-0b1118);display:grid;place-items:center;overflow:hidden}.mg-art img{width:100%;height:100%;object-fit:cover;display:block}' +
  '.mg-letter{width:100%;height:100%;display:grid;place-items:center;font-weight:700;font-size:40px;color:#1a1305;background:linear-gradient(180deg,var(--gold2),var(--gold))}.mg-letter.big{font-size:30px}.mg-letter.huge{aspect-ratio:1/1;font-size:90px;border-radius:20px}' +
  '.mg-body{padding:9px 10px 11px;display:flex;flex-direction:column;gap:3px;min-width:0}.mg-coll{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mg-name{font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.mg-price{font-weight:700;font-size:17px;color:var(--gold2)}.mg-price small{font-size:12px;color:var(--muted);font-weight:500}' +
  '.mg-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}.mg-t,.vs{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;border:1px solid var(--line2);color:var(--muted);white-space:nowrap}' +
  '.mg-t.here{color:#1a1305;background:linear-gradient(180deg,var(--gold2),var(--gold));border-color:transparent}.mg-t.os{color:var(--kfg-9cc3ff);border-color:var(--kbd-2b4a74)}.vs{color:var(--gold2);border-color:rgba(245,185,66,.55);background:rgba(245,185,66,.08)}.vs-ic{flex:none;vertical-align:-2px}' +
  '.mg-detail{display:grid;grid-template-columns:1fr;gap:16px}.mg-bigart img{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:20px;background:var(--kbg-0b1118);display:block}.mg-buy{display:block;text-align:center;font-weight:700;margin:12px 0 6px}#mk-here h2{display:flex;gap:8px;align-items:center}#mk-here .btn{display:block;text-align:center;font-weight:700}' +
  '@media(min-width:720px){.mg-grid{grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px}.mg-detail{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}' +
  '@media(min-width:960px){.mg-wrap{display:grid;grid-template-columns:230px minmax(0,1fr);gap:20px;align-items:start}.mg-fd{position:sticky;top:14px;border:1px solid var(--line);border-radius:16px;padding:10px 14px 14px;background:var(--panel)}.mg-fd[open] summary{pointer-events:none;list-style:none;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}.mg-fd[open] summary::-webkit-details-marker{display:none}}' +
  '</style>';
