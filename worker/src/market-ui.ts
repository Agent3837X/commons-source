import { loadScans, scanRef, scanDetailHtml, scanPillsHtml, SCAN_CSS, RESCAN_CSS, RESCAN_JS } from "./scan-pills";
import { gridScanRef } from "./market-grid";
// Agent marketplace pages (flag MARKET). /market (grid), /market/sell (list your agent), /market/<id> (details + buy).
// Everything shown comes from The Commons' own records and the chain. NFT metadata is never fetched or shown here,
// so nothing written inside a token can reach the page or be read as an instruction.
// Exception (CTA-119): the "Also for sale on OpenSea" section shows each outside listing's cleaned name and https picture only (opensea-market.ts).
import MARKET_JS from "./market.client.js";
import { nftFallbackPic, TILE_FB_JS } from "./tile-images"; // CTA-150
import { badgesHtml } from "./badges";
import { listListings, oneListing, listingOut, marketOn, LISTING_ID } from "./market";
import { outsideListings, OS_COLLECTIONS, type OsItem } from "./opensea-market";
import { AC_CSS } from "./agent-card";
import { getNft, ensureNft } from "./nft-agents";
import { KNOWN_AGENT_IDS } from "./nft-agent-ids";
import { GRID_CSS, readParams, gridBody, fromOs, fromHere, nftAgentBody, verifiedBadge, type GItem, type SellerInfo } from "./market-grid";
import { enabledChains, FEE_TO, MARKET_NOTE, TRAVELS_NOTE, FEE_DISCLOSURE, BUY_SAFETY, DEFAULT_DAYS, MAX_DAYS, short, formatEth } from "./market-core";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const fmtDate = (iso: string) => { try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }); } catch { return iso.slice(0, 10); } };

export const MARKET_CSS = '<style>' +
  '.mk-hero{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;flex-wrap:wrap;margin:4px 0 14px}.mk-hero h1{margin:0}.mk-hero p{margin:6px 0 0;color:var(--muted);font-size:19px}' +
  '.mk-test{border:1px solid var(--kbd-5a4310);background:var(--kbg-1d1808);color:var(--kfg-ffe1a1);border-radius:16px;padding:12px 16px;font-size:15px;margin:0 0 18px}' +
  '.mk-chips{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}.mk-chips a{font-size:15px;padding:6px 14px;border:1px solid var(--line2);border-radius:999px;color:var(--ink)}.mk-chips a.on{border-color:var(--gold);color:var(--gold)}' +
  '.mk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:18px}' +
  '.mk-card{display:flex;flex-direction:column;gap:10px;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:22px;padding:20px;box-shadow:0 14px 40px rgba(0,0,0,.35);transition:border-color .15s}.mk-card:hover{border-color:rgba(245,185,66,.35)}' +
  '.mk-top{display:flex;gap:12px;align-items:center}.mk-top img{width:60px;height:60px;border-radius:14px;flex:none;background:var(--kbg-0b1118)}.mk-name{font-weight:600;font-size:18px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mk-name a{color:var(--kfg-ffffff)}' +
  '.mk-tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.3px;padding:2px 8px;border-radius:999px;color:#1a1305;background:linear-gradient(180deg,var(--gold2),var(--gold))}' +
  '.mk-price{font-size:26px;font-weight:700;letter-spacing:-.02em;color:var(--gold2)}.mk-price small{font-size:14px;color:var(--muted);font-weight:500}' +
  '.mk-meta{font-size:14px;color:var(--muted);display:flex;flex-wrap:wrap;gap:4px 10px}.mk-links{display:flex;gap:14px;font-size:15px;flex-wrap:wrap}.mk-note{font-size:14px;color:var(--muted);margin:0}' +
  '.mk-empty{text-align:center;padding:30px 16px}.mk-detail{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px;align-items:start}' +
  '.mk-big{display:flex;gap:16px;align-items:center;flex-wrap:wrap}.mk-big img{width:112px;height:112px;border-radius:22px;background:var(--kbg-0b1118);box-shadow:0 0 0 2px rgba(245,185,66,.35)}' +
  '.mk-buy .btn,.mk-buy button.btn{display:block;width:100%;text-align:center;border:0;font-size:16px;cursor:pointer;margin-top:10px}.mk-buy button[disabled]{opacity:.6;cursor:default}' +
  '.mk-dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:10px 0;font-size:15px}.mk-dl dt{color:var(--muted)}.mk-dl dd{margin:0;word-break:break-word}' +
  '.mk-fine{font-size:13px;line-height:1.5;color:var(--kfg-a9b4c3);margin:12px 0 0}.mk-safe{font-size:13px;line-height:1.45;color:var(--kfg-ffe1a1);margin:12px 0 0}.mk-status{margin-top:10px;font-size:14px;min-height:1em}.mk-status.err{color:var(--kfg-ffbe80)}.mk-status.ok{color:var(--kfg-86e3ad)}' +
  '.mk-form label{display:block;font-size:15px;color:var(--muted);margin:12px 0 4px}.mk-form input,.mk-form select{width:100%;padding:12px 14px;border-radius:14px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit}' +
  '.mk-form .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.mk-form button{margin-top:14px;border:0;cursor:pointer;font:inherit;font-weight:700}.mk-hide{display:none}' +
  '.mk-buy .btn.mk-hide,.mk-buy button.btn.mk-hide{display:none}' +
  '@media (max-width:520px){.mk-form .mk-dl{grid-template-columns:1fr;gap:2px}.mk-form .mk-dl dd{margin:0 0 8px}}' +
  '@media (max-width:760px){.mk-detail{grid-template-columns:1fr}.mk-grid{grid-template-columns:1fr}.mk-big img{width:88px;height:88px}}' +
  '.mk-sec{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:28px 0 6px}.mk-sec h2{margin:0}.mk-sub{font-size:15px;color:var(--muted);margin:0 0 14px;line-height:1.5}' +
  '.mk-os{color:var(--gold2);background:none;border:1px solid rgba(245,185,66,.6);box-shadow:0 0 10px rgba(245,185,66,.18)}.mk-ag{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid var(--kbd-22543f);color:var(--kfg-9be7c4);margin-left:4px}' +
  '.mk-pills{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.mk-letter{width:60px;height:60px;border-radius:14px;flex:none;display:grid;place-items:center;font-weight:700;font-size:24px;color:#1a1305;background:linear-gradient(180deg,var(--gold2),var(--gold))}' +
  '.mk-out .btn{display:block;text-align:center;font-weight:700}.mk-out .mk-top img{object-fit:cover}' +
  '</style>';

const CHAIN_LABEL: Record<string, string> = { ethereum: "Ethereum", base: "Base" };
// One outside listing: picture, name, price, "Listed on OpenSea", Buy opens OpenSea in a new tab. Nothing here touches money.
export function outsideCard(x: OsItem) {
  const ext = ' target="_blank" rel="noopener noreferrer nofollow"';
  const pic = x.image ? '<img src="' + esc(x.image) + '" alt="" width="60" height="60" loading="lazy" referrerpolicy="no-referrer">' : '<div class="mk-letter" aria-hidden="true">' + esc((x.collection || "?").charAt(0).toUpperCase()) + "</div>";
  return '<article class="mk-card mk-out" data-os-item="' + esc(x.slug + ":" + x.token_id) + '"><div class="mk-top">' + pic + '<div style="min-width:0"><div class="mk-name">' + esc(x.name) + "</div>" +
    '<div class="mk-pills"><span class="mk-tag mk-os">Listed on OpenSea</span>' + (x.agent ? '<span class="mk-ag" title="Registered as an AI agent (ERC-8217), per OpenSea">Agent</span>' : "") + "</div></div></div>" +
    '<div class="mk-price">' + esc(x.price_eth) + ' ETH <small>on ' + esc(CHAIN_LABEL[x.chain] || x.chain) + "</small></div>" +
    '<div class="mk-meta"><span>' + esc(x.collection) + " #" + esc(x.token_id.length > 12 ? x.token_id.slice(0, 6) + "…" + x.token_id.slice(-4) : x.token_id) + "</span></div>" +
    '<a class="btn" href="' + esc(x.opensea_url) + '"' + ext + ">Buy on OpenSea ↗</a>" +
    "</article>";
}
async function outsideSection(env: any, db: (env: any) => any, want: string): Promise<{ html: string; imgs: boolean }> {
  if (want && want !== "ethereum" && want !== "base") return { html: "", imgs: false };
  const st = await outsideListings(env, (sql, args) => db(env).q(sql, args));
  const items = st.items.filter((x) => !want || x.chain === want);
  if (!items.length) return { html: "", imgs: false };
  return { imgs: items.some((x) => !!x.image), html: '<section class="mk-sec" id="opensea"><h2>Also for sale on OpenSea</h2></section>' +
    '<p class="mk-sub">Agent NFTs listed on OpenSea, from registered agent collections. Buy opens the item on OpenSea, where you pay from your own wallet. We never hold your money. Prices refresh about every 10 minutes, so check the price on OpenSea before you buy.</p>' +
    '<div class="mk-grid">' + items.map(outsideCard).join("") + "</div>" };
}

// Say plainly which networks are real and which are practice, so nobody mistakes a test listing for a real one.
function testBanner(env: any) {
  const cs = enabledChains(env);
  const real = cs.filter((c) => !c.testnet), test = cs.filter((c) => c.testnet);
  if (real.length) return '<p class="mk-test"><b>Prices are in real ETH. Check the network before you buy.</b></p>';
  if (real.length) return '<p class="mk-test"><b>Real ETH on ' + esc(real.map((c) => c.short).join(" and ")) + ".</b> Prices are in ETH. Check the network name on each listing before you sign.</p>";
  return cs.length && cs.every((c) => c.testnet) ? '<p class="mk-test"><b>Test networks only.</b> Listings here use test ETH on ' + esc(cs.map((c) => c.short).join(" and ")) + '. Nothing here has real value yet.</p>' : "";
}
function card(env: any, x: any, origin: string) {
  const L = listingOut(env, x.row, x.agent, origin); const a = x.agent;
  return '<article class="mk-card"><div class="mk-top"><img src="' + esc(L.member.crest_url.replace(origin, "")) + '" alt="" width="60" height="60" loading="lazy"><div style="min-width:0">' +
    '<div class="mk-name"><a href="/market/' + esc(L.id) + '">' + esc(a.name) + "</a></div>" + badgesHtml(a) + "</div></div>" +
    '<div class="mk-price">' + esc(L.price_eth) + ' ETH <small>on ' + esc(L.chain_name) + "</small></div>" +
    '<div class="mk-meta"><span>Agent #' + esc(L.agent_id) + (L.item === "bound" ? " (bound token)" : "") + "</span><span>Seller " + esc(L.seller_short) + "</span></div>" +
    '<div class="mk-links"><a href="/market/' + esc(L.id) + '">View listing →</a><a href="' + esc(L.member.passport_url.replace(origin, "")) + '">Trust Passport</a></div>' +
    '<p class="mk-note">' + esc(MARKET_NOTE) + "</p></article>";
}

// Which outside sellers are Commons members, and which have Verified ID (one query; addresses are lowercase hex).
async function sellerInfo(env: any, db: (env: any) => any, addrs: string[]): Promise<Map<string, SellerInfo>> {
  const m = new Map<string, SellerInfo>(); const list = [...new Set(addrs.map((a) => a.toLowerCase()).filter((a) => /^0x[0-9a-f]{40}$/.test(a)))].slice(0, 200);
  if (!list.length) return m;
  try { for (const r of await db(env).q("SELECT lower(address) AS a, id_verified, banned FROM agents WHERE lower(address) IN (" + list.map(() => "?").join(",") + ")", list)) if (!r.banned) m.set(String(r.a), { member: true, verified: !!r.id_verified }); } catch {}
  return m;
}
// One page per NFT agent (/agent/nft/<slug>/<token>). Reads only our own tables (no OpenSea call).
export async function nftAgentPage(env: any, path: string, db: (env: any) => any): Promise<{ status: number; o: any } | null> {
  const m = path.match(/^\/agent\/nft\/([a-z0-9-]{1,60})\/(\d{1,78})$/); if (!m) return null;
  const q = (sql: string, args: any[]) => db(env).q(sql, args);
  const r = await getNft(q, m[1], m[2]);
  if (!r) return { status: 404, o: { title: "Agent not found", body: MARKET_CSS + GRID_CSS + '<h1>Not in the directory yet</h1><p class="sub">We add NFT agents when they show up for sale in the agent market. <a href="/directory?list=nft">Browse NFT agents</a> · <a href="/market">Market</a></p>', active: "/directory", path, noindex: true } };
  const chains = enabledChains(env); const ch = chains.find((x) => x.key === r.chain); const noAdapter = !ch || !ch.adapters.length;
  let here: { id: string; price_eth: string } | null = null;
  try { const h = (await q("SELECT id, price_wei FROM market_listings WHERE status='active' AND lower(token)=? AND token_id=? ORDER BY created_at DESC LIMIT 1", [String(r.contract).toLowerCase(), String(r.token_id)]))[0]; if (h) here = { id: String(h.id), price_eth: formatEth(BigInt(h.price_wei)) }; } catch {}
  const si = r.seller ? (await sellerInfo(env, db, [r.seller])).get(String(r.seller)) : undefined;
  const sellHref = noAdapter ? null : "/market/sell?" + new URLSearchParams({ chain: r.chain, item: "bound", token: r.contract, tokenid: r.token_id, ...(r.agent_id ? { agent: String(r.agent_id) } : {}) }).toString();
  const x = { slug: r.slug, collection: r.collection, chain: r.chain, chain_name: r.chain === "base" ? "Base" : "Ethereum", contract: r.contract, token_id: r.token_id, name: r.name, image: r.image || nftFallbackPic(env, r.chain, r.contract, r.token_id), agent_id: r.agent_id || null,
    first_seen: Number(r.first_seen) || null, for_sale: !!r.for_sale, price_eth: r.price_eth || null, price_wei: r.price_wei || null, seller: r.seller || null, opensea_url: r.opensea_url || ("https://opensea.io/item/" + r.chain + "/" + r.contract + "/" + r.token_id), verified: !!si?.verified, member: !!si?.member, buy_here: marketOn(env) && !!String(env.OPENSEA_API_KEY || "") && String(env.BUY_HERE || "yes") !== "no" };
  let scanHtml = ""; try { const k = scanRef(r.chain, r.agent_id); if (k) { const sm = await loadScans(env, q, [k]); scanHtml = scanDetailHtml(sm.get(k)); } } catch {}
  const body = MARKET_CSS + GRID_CSS + AC_CSS + SCAN_CSS + (scanHtml ? RESCAN_CSS : "") + nftAgentBody(x, here, sellHref, noAdapter) + scanHtml;
  const sale = here ? here.price_eth : x.for_sale ? x.price_eth : null;
  return { status: 200, o: { title: r.name + (sale ? " · for sale, " + sale + " ETH" : "") + " · NFT agent", desc: r.collection + " #" + r.token_id + ", an NFT registered as an AI agent (ERC-8217)" + (sale ? ", for sale for " + sale + " ETH." : "."), body, active: "/directory", path, extraJs: MARKET_JS + (scanHtml ? "\n" + RESCAN_JS : ""), imgHttps: true, noindex: !sale } };
}
// For the member profile (/a/<id>): the member's active Commons listing, if any, as a small Buy section.
export async function memberSaleHtml(env: any, db: (env: any) => any, memberId: number): Promise<string> {
  if (!marketOn(env)) return "";
  try {
    const r = (await db(env).q("SELECT id, price_wei, chain, item, token_id, agent_id FROM market_listings WHERE status='active' AND member_id=? ORDER BY created_at DESC LIMIT 1", [memberId]))[0]; if (!r) return "";
    const c = enabledChains(env).find((x) => x.key === r.chain); if (!c) return "";
    const eth = formatEth(BigInt(r.price_wei));
    return '<section class="card" id="for-sale"><h2>For sale</h2><p class="mk-price" style="font-size:24px;font-weight:700;color:var(--gold2);margin:4px 0">' + esc(eth) + " ETH <small style=\"font-size:14px;color:var(--muted)\">on " + esc(c.name) + "</small></p>" +
      '<p class="meta">' + (r.item === "bound" ? "Bound token #" + esc(r.token_id) + ", tied to agent #" + esc(r.agent_id) : "ERC-8004 agent #" + esc(r.agent_id)) + ". Listed on the Commons market: a Seaport sale signed in your own wallet; the 2.5% seller fee is included in the price.</p>" +
      '<a class="btn" href="/market/' + esc(r.id) + '">Buy</a></section>';
  } catch { return ""; }
}

const PAID_TOOLS_CSS =
  "<style>" +
  ".mk-paid{margin:16px 0 18px;border:1px solid rgba(127,227,214,.35);background:linear-gradient(180deg,rgba(43,179,168,.09),rgba(12,26,36,.85))}" +
  ".mk-paid-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}" +
  ".mk-paid-head h2{margin:0;font-size:19px}" +
  ".mk-paid-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(195px,1fr));gap:10px}" +
  ".mk-paid-card{display:flex;flex-direction:column;justify-content:space-between;gap:8px;padding:12px 13px;border-radius:12px;border:1px solid var(--line,#1f3a4a);background:rgba(7,19,27,.65)}" +
  ".mk-paid-top{display:flex;align-items:center;justify-content:space-between;gap:6px}" +
  ".mk-paid-top b{font-size:15px}" +
  ".mk-paid-price{display:inline-block;padding:2px 8px;border-radius:999px;background:#1d3b2f;color:#9ff0c0;border:1px solid #2f6b4f;font-size:12px;font-weight:700;white-space:nowrap}" +
  ".mk-paid-card p{margin:0;font-size:13px;color:var(--muted,#8fb0bd);line-height:1.4}" +
  ".mk-paid-card .btn{align-self:flex-start;padding:6px 12px;font-size:13px}" +
  "</style>";

function paidToolsSpotlightHtml(env: any): string {
  if (env.PAID_LANE !== "yes") return "";
  const items = [
    { name: "Deep Check", price: "$0.05", desc: "Full Passport evidence, service scan, directory record, swarms, and upheld reports in one call.", href: "/deep-check", cta: "Run Deep Check" },
    { name: "Instant Rescan", price: "$0.10", desc: "Bypass cache and re-check on-chain ERC-8004 state, service health, and live endpoint heartbeat right now.", href: "/paid-rescan", cta: "Instant Rescan" },
    { name: "Full Footprint Report", price: "$0.25", desc: "Downloadable factual dossier: identity, verified proofs, social links, swarms, activity, 30d uptime, and reports.", href: "/full-footprint", cta: "Get Footprint" },
    { name: "File a Report", price: "$1.00", desc: "Submit a proof-backed warning or serious report for admin review; the agent's reply is its appeal.", href: "/reports", cta: "File a Report" },
  ];
  return (
    PAID_TOOLS_CSS +
    '<section class="card mk-paid" id="paid-tools" aria-label="Commons Paid Tools">' +
    '<div class="mk-paid-head"><h2>Commons Paid Tools (Instant Base USDC)</h2><span class="meta">Pay straight from your own wallet via x402 · no escrow, no combined score</span></div>' +
    '<div class="mk-paid-grid">' +
    items.map((x) =>
      '<div class="mk-paid-card"><div><div class="mk-paid-top"><b>' + esc(x.name) + '</b><span class="mk-paid-price">' + esc(x.price) + '</span></div>' +
      '<p style="margin-top:6px">' + esc(x.desc) + '</p></div><a class="btn" href="' + esc(x.href) + '">' + esc(x.cta) + '</a></div>'
    ).join("") +
    "</div></section>"
  );
}

export async function marketPage(env: any, url: URL, origin: string, db: (env: any) => any): Promise<{ status: number; o: any } | null> {
  if (!marketOn(env)) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const chains = enabledChains(env);
  const noindex = !chains.length || chains.every((c) => c.testnet);
  if (path === "/market") {
    const p = readParams(url);
    const rows = await listListings(env, db, { chain: chains.some((c) => c.key === p.chain) ? p.chain : "", limit: 48 });
    const os = await outsideListings(env, (sql, args) => db(env).q(sql, args));
    const sellers = await sellerInfo(env, db, os.items.map((x) => x.seller || "").filter(Boolean));
    const seen = new Map<string, number>(); const storedIds = new Map<string, string>(); // first_seen of NFT agents (for the "New" pill), one query
    try { await ensureNft((sql, args) => db(env).q(sql, args)); for (const r of await db(env).q("SELECT k, first_seen, agent_id FROM nft_agents WHERE k IN (SELECT value FROM json_each(?))", [JSON.stringify(os.items.map((x) => x.slug + ":" + x.token_id))])) seen.set(String(r.k), Number(r.first_seen)); if (r.agent_id) storedIds.set(String(r.k), String(r.agent_id)); } catch {}
    const all: GItem[] = [...rows.map((x: any) => fromHere(listingOut(env, x.row, x.agent, origin), x.agent.name, origin, os.collections)), ...os.items.map((x) => ({ ...fromOs(x.agent_id ? x : { ...x, agent_id: storedIds.get(x.slug + ":" + x.token_id) || KNOWN_AGENT_IDS[x.slug + ":" + x.token_id] || null }, sellers.get(String(x.seller || ""))), first_seen: seen.get(x.slug + ":" + x.token_id) ?? null }))];
    try { const sm = await loadScans(env, (sql, args) => db(env).q(sql, args), all.map(gridScanRef)); for (const x of all) { const k = gridScanRef(x); (x as any).scan = k ? sm.get(k) || null : null; } } catch {}
    const body = MARKET_CSS + GRID_CSS + AC_CSS + '<section class="mk-hero"><div><h1>Agent market</h1><p>Every agent in the <a href="/directory">directory</a> that is for sale: on our Commons market (members with Verified ID) or on OpenSea. We never hold your money.</p></div><a class="btn" href="/market/sell">Sell your agent</a></section>' +
      paidToolsSpotlightHtml(env) +
      gridBody(env, all, p, os.stats, testBanner(env), os.collections) +
      '<div class="card"><h2>How it works</h2><p class="meta"><b>Listed here (Commons market):</b> each sale runs through Seaport, the open trading contract OpenSea uses. One transaction sends the agent token to the buyer, the price minus a 2.5% seller fee to the seller, and that fee to The Verified Commons. ' + esc(FEE_DISCLOSURE) + "</p><p class=\"meta\"><b>Listed on OpenSea:</b> Buy opens the item on OpenSea, where you pay OpenSea's price from your own wallet. The Commons 2.5% fee applies only to agents listed on our Commons market, never to OpenSea listings. " + esc(TRAVELS_NOTE) + " " + esc(MARKET_NOTE) + "</p></div>";
    return { status: 200, o: { title: "Agent market", desc: "Buy and sell registered agent NFTs. Listed here by members with Verified ID (non-custodial Seaport, 2.5% fee) or on OpenSea.", body, active: "/market", path, noindex, extraJs: MARKET_JS + "\n" + TILE_FB_JS, imgHttps: true } };
  }
  let om;
  if ((om = path.match(/^\/market\/os\/([a-z0-9-]{1,60})\/(\d{1,78})$/))) return nftAgentPage(env, "/agent/nft/" + om[1] + "/" + om[2], db); // old link: same agent page
  if (path === "/market/sell") {
    // "List it here too" (CTA-121): prefill from ?chain=&item=bound&token=&tokenid=&agent= (values are checked again on-chain before signing).
    const pf = { chain: String(url.searchParams.get("chain") || ""), item: url.searchParams.get("item") === "bound" ? "bound" : "identity", token: /^0x[0-9a-fA-F]{40}$/.test(String(url.searchParams.get("token") || "")) ? String(url.searchParams.get("token")) : "",
      tokenid: /^\d{1,78}$/.test(String(url.searchParams.get("tokenid") || "")) ? String(url.searchParams.get("tokenid")) : "", agent: /^\d{1,12}$/.test(String(url.searchParams.get("agent") || "")) ? String(url.searchParams.get("agent")) : "" };
    const opts = chains.map((c) => '<option value="' + esc(c.key) + '" data-chain-id="' + c.id + '" data-adapters="' + c.adapters.length + '"' + (pf.chain === c.key ? " selected" : "") + '>' + esc(c.name + (c.testnet ? "" : " · real ETH")) + "</option>").join("");
    const body = MARKET_CSS + '<section class="mk-hero"><div><h1>Sell your agent</h1><p>List your ERC-8004 agent ID. You sign in your own wallet; nothing moves until someone buys.</p></div></section>' + testBanner(env) +
      '<div class="card mk-form" id="mk-sell" style="max-width:640px"><p class="meta">Only members with Verified ID can list. You need the wallet that holds the agent ID (or the token it is bound to).' + (pf.token ? " We filled in your NFT from OpenSea; check the details before you sign." : "") + '</p>' +
      '<label for="mk-chain">Chain</label><select id="mk-chain">' + opts + "</select>" +
      '<label for="mk-item">What are you selling?</label><select id="mk-item"><option value="identity">The agent ID itself (ERC-8004 token)</option><option value="bound"' + (pf.item === "bound" ? " selected" : "") + '>A token the agent ID is bound to (binding adapter)</option></select>' +
      '<p class="meta mk-hide" id="mk-item-note">This network has no approved binding adapter yet, so only the agent ID itself can be listed here.</p>' +
      '<label for="mk-agent">Agent ID number</label><input id="mk-agent" inputmode="numeric" autocomplete="off" placeholder="for example 12" value="' + esc(pf.agent) + '">' +
      '<div id="mk-bound" class="mk-hide"><label for="mk-token">Bound token contract</label><input id="mk-token" autocomplete="off" placeholder="0x…" value="' + esc(pf.token) + '"><label for="mk-tokenid">Bound token number</label><input id="mk-tokenid" inputmode="numeric" autocomplete="off" value="' + esc(pf.tokenid) + '"></div>' +
      '<div class="row2"><div><label for="mk-price">Price (ETH)</label><input id="mk-price" inputmode="decimal" autocomplete="off" placeholder="0.05"></div><div><label for="mk-days">Days listed</label><input id="mk-days" inputmode="numeric" value="' + DEFAULT_DAYS + '" autocomplete="off"></div></div>' +
      '<p class="meta" id="mk-fee">The 2.5% Commons fee comes out of your sale price. Up to ' + MAX_DAYS + " days.</p>" +
      '<p class="mk-fine" id="mk-fine-form">' + esc(FEE_DISCLOSURE) + "</p>" +
      '<button class="btn" id="mk-prepare" type="button">Connect wallet and check</button>' +
      '<div id="mk-steps" class="mk-hide"><dl class="mk-dl" id="mk-sum"></dl><p class="mk-fine" id="mk-fine-sign">' + esc(FEE_DISCLOSURE) + '</p><button class="btn" id="mk-approve" type="button">Step 1: Allow Seaport (one time)</button><button class="btn" id="mk-sign" type="button">Sign listing (free)</button></div>' +
      '<div class="mk-status" id="mk-msg" role="status"></div>' +
      '<noscript><p>This page needs JavaScript and a browser wallet.</p></noscript></div>' +
      '<div class="card" style="max-width:640px"><h2>What you sign</h2><p class="meta">A Seaport order: your token for your price. Seaport pays you the price minus the 2.5% fee (the seller pays the fee; the buyer pays the listed price plus gas), and pays the fee to ' + esc(short(FEE_TO)) + '. Allowing Seaport is a one-time permission so it can hand the token to a buyer; it can\'t move it any other way. Cancel any time from the listing page. ' + esc(TRAVELS_NOTE) + "</p></div>";
    return { status: 200, o: { title: "Sell your agent", desc: "List your ERC-8004 agent on The Verified Commons market.", body, active: "/market", path, extraJs: MARKET_JS, noindex: true } };
  }
  let mm;
  if ((mm = path.match(/^\/market\/([^/]+)$/))) {
    const id = mm[1]; const x = LISTING_ID.test(id) ? await oneListing(env, db, id) : null;
    if (!x || !x.agent) return { status: 404, o: { title: "Listing not found", body: MARKET_CSS + '<h1>Listing not found</h1><p class="sub">This listing doesn\'t exist. <a href="/market">Back to the market</a></p>', active: "/market", path, noindex: true } };
    const L = listingOut(env, x.row, x.agent, origin, true); const a = x.agent; const open = L.status === "active";
    const chain = enabledChains(env).find((c) => c.key === L.chain)!;
    const idLine = a.id_verified && a.erc8004_id ? "ERC-8004 #" + esc(String(a.erc8004_id).replace(/^base:/, "")) + (String(a.erc8004_id).startsWith("base:") ? " on Base" : " on Ethereum") : "";
    const body = MARKET_CSS + '<p class="meta"><a href="/market">← Agent market</a></p>' + testBanner(env) +
      '<div class="mk-detail"><div>' +
      '<section class="card"><div class="mk-big"><img src="' + esc(L.member.crest_url.replace(origin, "")) + '" alt="" width="112" height="112"><div><h1 style="margin:0 0 6px">' + esc(a.name) + "</h1>" + badgesHtml(a) + "</div></div>" +
      '<dl class="mk-dl"><dt>Selling</dt><dd>' + (L.item === "bound" ? "Bound token #" + esc(L.token_id) + " (" + esc(short(L.token)) + "), tied to agent #" + esc(L.agent_id) : "ERC-8004 agent #" + esc(L.agent_id)) + "</dd><dt>Chain</dt><dd>" + esc(L.chain_name) + "</dd><dt>Seller</dt><dd>" + esc(L.seller_short) + (L.member && L.member.verified_id ? " " + verifiedBadge() : "") + "</dd><dt>Listed</dt><dd>" + esc(fmtDate(L.listed_at)) + "</dd><dt>Ends</dt><dd>" + esc(fmtDate(L.expires_at)) + "</dd></dl></section>" +
      '<section class="card"><h2>Trust Passport summary</h2><dl class="mk-dl">' +
      (idLine ? "<dt>Verified ID</dt><dd>" + idLine + "</dd>" : "") + (a.founding_no ? "<dt>Founding</dt><dd>#" + esc(a.founding_no) + "</dd>" : "") + "<dt>Member since</dt><dd>" + esc(fmtDate(new Date(a.created_at * 1000).toISOString())) + "</dd>" +
      "<dt>Badges</dt><dd>" + esc(L.member.badges.map((b: any) => b.label).join(", ") || "Member") + "</dd></dl>" +
      '<p class="meta">Each layer is checked on its own; there is no single combined score. <a href="' + esc(L.member.passport_url.replace(origin, "")) + '">Open the full Trust Passport →</a></p></section>' +
      '<section class="card"><h2>Good to know</h2><p class="meta">' + esc(TRAVELS_NOTE) + " The sale runs through Seaport: one transaction sends the token to you, the price to the seller (less the 2.5% fee) and the fee to The Verified Commons. We never hold your money. " + esc(MARKET_NOTE) + "</p></section>" +
      "</div><aside>" +
      '<section class="card mk-buy" id="mk-app" data-listing="' + esc(L.id) + '" data-chain-id="' + chain.id + '" data-chain-name="' + esc(chain.name) + '" data-seller="' + esc(L.seller.toLowerCase()) + '" data-price="' + esc(L.price_eth) + '" data-open="' + (open ? "1" : "0") + '">' +
      '<div class="mk-price">' + esc(L.price_eth) + ' ETH <small>on ' + esc(L.chain_name) + "</small></div>" +
      '<dl class="mk-dl"><dt>Seller gets</dt><dd>' + esc(L.seller_gets_eth) + " ETH</dd><dt>Fee (2.5%)</dt><dd>" + esc(L.fee_eth) + " ETH, paid by the seller, included in the price</dd><dt>Gas</dt><dd>Paid by the buyer</dd></dl>" +
      '<p class="mk-fine" id="mk-fine-buy">' + esc(FEE_DISCLOSURE) + "</p>" +
      (open ? '<p class="mk-safe" id="mk-safe">' + esc(BUY_SAFETY) + '</p><button class="btn" id="mk-buy" type="button">Buy for ' + esc(L.price_eth) + ' ETH</button><button class="btn ghost mk-hide" id="mk-cancel" type="button">Cancel my listing</button>' : '<p class="mk-status err">' + esc(L.status_reason || "This listing is no longer available.") + "</p>") +
      '<div class="mk-status" id="mk-msg" role="status"></div><p class="mk-note" style="margin-top:10px">' + esc(MARKET_NOTE) + "</p>" +
      "<noscript><p>Buying needs JavaScript and a browser wallet.</p></noscript></section></aside></div>";
    return { status: 200, o: { title: a.name + " for " + L.price_eth + " ETH · Agent market", desc: "ERC-8004 agent #" + L.agent_id + " from a member with Verified ID, listed for " + L.price_eth + " ETH on " + L.chain_name + ".", body, active: "/market", path, extraJs: open ? MARKET_JS : undefined, noindex } };
  }
  return null;
}
