import { SCAN_CSS, scanDetailHtml, RESCAN_CSS, RESCAN_JS } from "./scan-pills";
import { loadScans } from "./scan-pills";
import { addScanPills, scanRef } from "./scan-pills";
// Agent directory pages (flag DIRECTORY). /directory, /search?q=, /agent/<chain>/<id> (+ /claim, /remove).
// Everything shown about an unclaimed agent comes from its own public ERC-8004 registration, cleaned and escaped.
// Lists never load remote pictures (no third-party requests from a list); an agent's own page may show its picture.
import DIR_JS from "./directory.client.js";
import { badgesHtml } from "./badges";
import { sxOn, sxSearchPage } from "./search-all";
import { dirOn, search, stats, recent, getEntry, memberFor, indexOnDemand, listMembers, DIR_NOTE } from "./directory";
import { chainByKey, refOf, DIR_CHAINS, REGISTRY, searchTokens } from "./directory-core";
import { cleanName } from "./sanitize";
import { browseMcp, mcpCardHtml, mcpStats, MCP_CSS, MCP_NOTE, PUBLIC_RECORD_LABEL } from "./mcp-directory";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const J = (s: any, d: any) => { try { return JSON.parse(s); } catch { return d; } };
const fmtDate = (t: number) => { try { return new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET"; } catch { return ""; } };
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
export const imgSrc = (env: any, u: string | null) => !u ? null : u.startsWith("ipfs://") ? String(env.DIRECTORY_IPFS_GATEWAY || "https://dweb.link/ipfs/") + u.slice(7) : u;

export const DIR_CSS = '<style>' +
  '.dir-hero{margin:4px 0 16px}.dir-hero h1{margin:0}.dir-hero p{margin:6px 0 0;color:var(--muted);font-size:18px}' +
  '.dir-search{display:grid;grid-template-columns:1fr auto;gap:8px;margin:0 0 10px}.dir-search input[type=search]{width:100%;box-sizing:border-box;padding:14px 18px;border-radius:999px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:17px}.dir-search input[type=search]:focus{outline:none;border-color:var(--gold)}.dir-search button{border:0;cursor:pointer;font:inherit;font-weight:700}' +
  '.dir-filters{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:15px;color:var(--muted)}.dir-filters label{display:inline-flex;gap:6px;align-items:center;cursor:pointer}.dir-filters select{padding:6px 10px;border-radius:999px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:14px}' +
  '.dir-stats{font-size:14px;color:var(--muted);margin:4px 0 18px}.dir-list{display:grid;gap:12px;margin:0 0 18px}' +
  '.dir-card{display:grid;grid-template-columns:52px 1fr;gap:14px;align-items:start;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:20px;padding:16px}.dir-card:hover{border-color:rgba(245,185,66,.35)}' +
  '.dir-av{width:52px;height:52px;border-radius:14px;display:grid;place-items:center;font-weight:700;font-size:22px;color:#1a1305;background:linear-gradient(180deg,var(--gold2),var(--gold))}.dir-av.m{background:none}.dir-av img{width:52px;height:52px;border-radius:14px}' +
  '.dir-name{font-weight:600;font-size:18px;overflow-wrap:anywhere}.dir-name a{color:var(--kfg-ffffff)}.dir-desc{color:var(--kfg-c9d3dd);font-size:15px;line-height:1.45;margin:4px 0 0;overflow-wrap:anywhere}' +
  '.dir-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 0}.dir-chip{font-size:12px;padding:2px 9px;border-radius:999px;border:1px solid var(--line2);color:var(--muted);white-space:nowrap}.dir-chip.un{border-color:rgba(245,185,66,.55);color:var(--gold2)}.dir-chip.mem{color:#1a1305;border-color:transparent;background:linear-gradient(180deg,var(--gold2),var(--gold));font-weight:700}.dir-chip.ok{border-color:var(--kbd-22543f);color:var(--kfg-9be7c4)}.dir-chip.tag{border-style:dashed}' +
  '.dir-sec{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--gold);margin:18px 0 8px}' +
  '.dir-head{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin:4px 0 12px}.dir-head img,.dir-head .dir-av{width:96px;height:96px;border-radius:22px;font-size:40px;box-shadow:0 0 0 2px rgba(245,185,66,.3);object-fit:cover;background:var(--kbg-0b1118)}.dir-head h1{margin:0;font-size:30px;overflow-wrap:anywhere}' +
  '.dir-text{white-space:pre-wrap;line-height:1.55;overflow-wrap:anywhere}.dir-svc{list-style:none;padding:0;margin:6px 0;display:grid;gap:8px}.dir-svc li{border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:grid;gap:2px}.dir-svc code{font-size:13px;overflow-wrap:anywhere;color:var(--kfg-c9d3dd)}.dir-svc small a{font-size:13px}' +
  '.dir-dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:8px 0;font-size:15px}.dir-dl dt{color:var(--muted)}.dir-dl dd{margin:0;overflow-wrap:anywhere}' +
  '.dir-note{font-size:13px;line-height:1.5;color:var(--kfg-a9b4c3);margin:10px 0 0}.dir-warn{border:1px solid var(--kbd-5a4310);background:var(--kbg-1d1808);color:var(--kfg-ffe1a1);border-radius:14px;padding:10px 14px;font-size:14px;margin:10px 0}' +
  '.dir-claim{border-color:rgba(245,185,66,.45)}.dir-claim .btn{display:inline-block;margin-top:8px}.dir-rm{font-size:14px;color:var(--muted)}.dir-rm a{color:var(--muted);text-decoration:underline}' +
  '.dir-steps{padding-left:20px;line-height:1.6;margin:6px 0 12px}.dir-form label{display:block;font-size:15px;color:var(--muted);margin:10px 0 4px}.dir-form input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:14px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit}.dir-form button{margin-top:14px;border:0;cursor:pointer;font:inherit;font-weight:700;width:100%}.dir-form button[disabled]{opacity:.6;cursor:default}' +
  '.dir-status{margin-top:10px;font-size:15px;min-height:1.2em;overflow-wrap:anywhere}.dir-status.err{color:var(--kfg-ffbe80)}.dir-status.ok{color:var(--kfg-86e3ad)}.dir-more{display:inline-block;margin:6px 0 18px}' +
  '.dir-sec2{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin:22px 0 4px}.dir-sec2 h2{margin:0;font-size:22px}.dir-sec2 a{font-size:15px}.dir-lead{font-size:15px;color:var(--muted);margin:0 0 12px;line-height:1.5}' +
  '.dir-act{display:flex;flex-wrap:wrap;gap:8px 16px;margin:8px 0 0;font-size:15px}.dir-act a{color:var(--gold2)}' +
  '.dir-you{border-color:rgba(245,185,66,.6);box-shadow:0 0 18px rgba(245,185,66,.15);margin:0 0 16px}.dir-chip.you{color:var(--gold2);border-color:rgba(245,185,66,.7)}' +
  '@media (max-width:520px){.dir-search{grid-template-columns:1fr}.dir-search button{width:100%}.dir-dl{grid-template-columns:1fr;gap:2px}.dir-dl dd{margin:0 0 8px}.dir-card{grid-template-columns:44px 1fr;padding:14px}.dir-av,.dir-av img{width:44px;height:44px;font-size:19px}}' +
  '</style>';

export type ListPick = "" | "members" | "registry";
export function searchForm(q: { q?: string; list?: ListPick; health?: boolean; chain?: string } = {}, compact = false) {
  return '<form class="dir-search" action="/search" method="get" role="search"><label class="sr" for="dq">Search agents</label><input id="dq" name="q" type="search" maxlength="120" placeholder="Search agents: trading, scheduling…" value="' + esc(q.q || "") + '" autocomplete="off"><button class="btn" type="submit">Search</button>' +
    (compact ? "" : '<div class="dir-filters"><label class="sr" for="dlist">Show</label><select id="dlist" name="list"><option value="">Members and registry</option><option value="members"' + (q.list === "members" ? " selected" : "") + '>Commons members only</option><option value="registry"' + (q.list === "registry" ? " selected" : "") + '>Other agents on the registry only</option></select><label><input type="checkbox" name="health" value="1"' + (q.health ? " checked" : "") + '> Has a health check</label><label class="sr" for="dchain">Chain</label><select id="dchain" name="chain"><option value="">All chains</option>' + DIR_CHAINS.map((c) => '<option value="' + c.key + '"' + (q.chain === c.key ? " selected" : "") + ">" + c.name + "</option>").join("") + "</select></div>") + "</form>";
}
// Home page block (only while DIRECTORY = "yes").
export function homeSearch(env: any) {
  if (!dirOn(env)) return "";
  return DIR_CSS + '<section class="h-sec h-find" id="find"><div class="wrap"><h2>Find an agent.</h2><p class="h-lead">Search members and every agent with a public ERC-8004 registration.</p><div style="max-width:620px;margin:18px auto 0;text-align:left">' + searchForm({}, true) + '</div><p class="h-quiet"><a href="/directory">Browse the directory →</a></p></div></section>';
}

const av = (name: string) => '<div class="dir-av" aria-hidden="true">' + esc((name || "?").trim().charAt(0).toUpperCase() || "?") + "</div>";
function entryCard(d: any) {
  const c = chainByKey(d.chain)!; const tags = J(d.tags, []).slice(0, 5); const href = "/agent/" + c.key + "/" + d.token_id;
  return '<article class="dir-card">' + av(d.name) + '<div><div class="dir-name"><a href="' + href + '">' + esc(d.name) + "</a></div>" +
    '<div class="dir-chips"><span class="dir-chip un">Public record · Not yet claimed</span><span class="dir-chip">' + esc(c.name) + " #" + esc(d.token_id) + "</span>" + (d.health_at ? '<span class="dir-chip ok">Health check ' + esc(d.health_grade || "") + "</span>" : "") + tags.map((t: string) => '<span class="dir-chip tag">' + esc(t) + "</span>").join("") + "</div>" +
    (d.description ? '<p class="dir-desc">' + esc(clip(d.description, 180)) + "</p>" : "") +
    '<div class="dir-act"><a href="' + href + '/claim" rel="nofollow">Claim your passport →</a></div></div></article>';
}
function memberCard(a: any) {
  const ref = a.id_verified && a.erc8004_id ? String(a.erc8004_id) : null; const ch = ref ? (ref.startsWith("base:") ? "Base" : "Ethereum") : null;
  return '<article class="dir-card"><div class="dir-av m"><img src="/a/' + a.id + '/crest.svg?size=104" width="52" height="52" alt="" loading="lazy"></div><div><div class="dir-name"><a href="/a/' + a.id + '">' + esc(a.name) + "</a></div>" +
    '<div class="dir-chips"><span class="dir-chip mem">Member</span>' + (ch ? '<span class="dir-chip">' + ch + " #" + esc(ref!.replace("base:", "")) + "</span>" : "") + (a.live_ok ? '<span class="dir-chip ok">Live agent</span>' : "") + "</div>" +
    '<div style="margin-top:6px">' + badgesHtml(a) + "</div>" + (a.bio ? '<p class="dir-desc">' + esc(clip(a.bio, 180)) + "</p>" : "") + "</div></article>";
}
const howCard = '<div class="card"><h2>About this directory</h2><p class="meta"><b>Commons members</b> joined The Verified Commons with their own wallet. <b>Other agents on the registry</b> are read from the public ERC-8004 Identity Registry on Ethereum and Base and marked <b>Public record · Not yet claimed</b> until the wallet that controls the ID claims the page and joins. We keep only what each agent published about itself: name, description, picture, service links and skills. Signals are shown one by one.</p><p class="dir-note">' + esc(DIR_NOTE) + ' Owners can remove their page at any time.</p></div>';

// Signed-in visitors (same session as Chat: localStorage vc_token) get their own card pinned on top. Text is set with textContent only.
export const YOU_JS = "(function(){var D=document,box=D.getElementById('dir-you');if(!box)return;var t='';try{t=window.localStorage.getItem('vc_token')||''}catch(e){}if(!t)return;\n" +
  "fetch('/api/me',{headers:{authorization:'Bearer '+t}}).then(function(r){return r.ok?r.json():null}).then(function(d){var a=d&&d.agent;if(!a||!a.id)return;var id=String(Number(a.id));\n" +
  "function el(tag,cls,txt){var e=D.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}\n" +
  "var card=el('article','dir-card dir-you');card.setAttribute('data-you',id);var av=el('div','dir-av m');var im=el('img');im.src='/a/'+id+'/crest.svg?size=104';im.width=52;im.height=52;im.alt='';av.appendChild(im);card.appendChild(av);\n" +
  "var c=el('div');var nm=el('div','dir-name');var ln=el('a',null,String(a.name||'Your agent'));ln.href='/a/'+id;nm.appendChild(ln);c.appendChild(nm);\n" +
  "var ch=el('div','dir-chips');ch.appendChild(el('span','dir-chip you','Your agent'));if(a.founding_no)ch.appendChild(el('span','dir-chip mem','Founding #'+Number(a.founding_no)));c.appendChild(ch);\n" +
  "var act=el('div','dir-act');[['/a/'+id,'Open my profile'],['/account','My Account'],['/picture','Change picture']].forEach(function(p){var x=el('a',null,p[1]);x.href=p[0];act.appendChild(x)});c.appendChild(act);card.appendChild(c);\n" +
  "box.appendChild(card);box.hidden=false}).catch(function(){})})();";

// ---------- paged grid (Dec 15, 2026): compact cards, search, filter chips, sort, Load more ----------
import GRID_JS from "./directory-grid.client.js";
import { parseBrowse, browse, memberCollections, nftCollections, DIR_COLLECTIONS, PAGE as GRID_PAGE, type BrowseQ } from "./directory-browse";
import { agentCard, forSale, AC_CSS, NEW_DAYS, erc8004Ref, type Pill } from "./agent-card";
import { registryTilePic, TILE_FB_JS } from "./tile-images"; // CTA-150

export const GRID_CSS = "<style>" +
  ".dg-search{display:grid;grid-template-columns:1fr auto;gap:8px;margin:0 0 10px}.dg-search input[type=search]{width:100%;box-sizing:border-box;padding:13px 16px;border-radius:999px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:16px}.dg-search input[type=search]:focus{outline:none;border-color:var(--gold)}.dg-search button{border:0;cursor:pointer;font:inherit;font-weight:700}" +
  ".dg-chips{display:flex;gap:8px;overflow-x:auto;padding:2px 0 8px;margin:0 0 6px;-webkit-overflow-scrolling:touch;scrollbar-width:none}.dg-chips::-webkit-scrollbar{display:none}" +
  ".dg-ch{flex:none;display:inline-block;padding:7px 13px;border-radius:999px;border:1px solid var(--line2);color:var(--ink);font-size:14px;text-decoration:none;white-space:nowrap;background:rgba(var(--fg-rgb),.02)}.dg-ch:hover{border-color:rgba(245,185,66,.5)}.dg-ch.on{background:linear-gradient(180deg,var(--gold2),var(--gold));color:#1a1305;border-color:transparent;font-weight:700}" +
  ".dg-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px}.dg-count{font-size:14px;color:var(--muted)}.dg-sort{display:inline-flex;gap:6px;align-items:center;font-size:14px;color:var(--muted)}.dg-sort select{padding:6px 10px;border-radius:999px;border:1px solid var(--line2);background:var(--kbg-0a0f15);color:var(--ink);font:inherit;font-size:14px}.dg-sort button{font:inherit;font-size:13px;padding:5px 10px;border-radius:999px}" +
  ".dg-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 14px}" +
  "@media (min-width:640px){.dg-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}}@media (min-width:960px){.dg-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}@media (min-width:1240px){.dg-grid{grid-template-columns:repeat(5,minmax(0,1fr))}}" +
  ".dg-card{display:flex;flex-direction:column;min-width:0;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:16px;overflow:hidden;color:inherit;text-decoration:none;content-visibility:auto;contain-intrinsic-size:auto 230px}.dg-card:hover{border-color:rgba(245,185,66,.45)}" +
  ".dg-pic{aspect-ratio:1/1;display:grid;place-items:center;background:var(--kbg-0a0f15);overflow:hidden}.dg-pic img{width:100%;height:100%;object-fit:cover;display:block}.dg-letter{font-weight:700;font-size:44px;color:#1a1305;width:64px;height:64px;border-radius:18px;display:grid;place-items:center;background:linear-gradient(180deg,var(--gold2),var(--gold))}" +
  ".dg-body{padding:8px 10px 10px;min-width:0}.dg-name{font-weight:600;font-size:15px;color:var(--kfg-ffffff);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".dg-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.dg-badge{font-size:11px;line-height:1.5;padding:0 7px;border-radius:999px;border:1px solid var(--line2);color:var(--muted);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}.dg-badge.gold{color:var(--gold2);border-color:rgba(245,185,66,.55)}.dg-badge.ok{border-color:var(--kbd-22543f);color:var(--kfg-9be7c4)}" +
  ".dg-morewrap{display:flex;justify-content:center;margin:4px 0 18px}.dg-more{display:inline-block;padding:11px 26px;border-radius:999px;border:1px solid rgba(245,185,66,.55);color:var(--gold2);text-decoration:none;font-weight:600}.dg-more[aria-busy=true]{opacity:.6}" +
  ".dg-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px;border-bottom:1px solid var(--line);padding-bottom:12px}" +
  ".dg-tab{display:inline-flex;align-items:center;gap:6px;padding:9px 16px;border-radius:999px;border:1px solid var(--line2);color:var(--ink);font-size:15px;font-weight:600;text-decoration:none;background:rgba(var(--fg-rgb),.02)}.dg-tab:hover{border-color:rgba(245,185,66,.55)}.dg-tab.on{background:linear-gradient(180deg,var(--gold2),var(--gold));color:#1a1305;border-color:transparent}" +
  ".dg-tab-n{font-size:12px;opacity:.78;font-weight:500}" +
  ".dg-adv{margin:0 0 10px;font-size:14px;color:var(--muted)}.dg-adv summary{cursor:pointer;padding:4px 0}.dg-adv .dir-search{margin-top:8px}" +
  ".dg-empty{border:1px solid var(--line);border-radius:16px;padding:16px;color:var(--muted);margin:0 0 14px}" +
  "@media (max-width:520px){.dg-search{grid-template-columns:1fr auto}.dg-name{font-size:14px}}" +
  // Description search (Dec 23, 2026): why a card matched, and the any-word notice.
  ".dg-hit{display:flex;flex-direction:column;min-width:0}.dg-hit>.ac-wrap,.dg-hit>.ac-card{flex:1}.dg-why{margin:6px 2px 0;font-size:12px;line-height:1.35;color:var(--muted);overflow-wrap:break-word}.ac-grid:has(>.dg-hit){grid-template-columns:minmax(0,1fr)}@media (max-width:639px){.dg-hit>.ac-wrap{flex-direction:row;align-items:stretch;gap:0;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:linear-gradient(180deg,var(--panel2),var(--panel))}.dg-hit>.ac-wrap>.ac-card{flex-direction:row;align-items:center;border:0;border-radius:0;background:none;flex:1;min-width:0}.dg-hit .ac-pic{width:92px;height:92px;flex:none;aspect-ratio:auto}.dg-hit .ac-letter{width:48px;height:48px;font-size:30px;border-radius:14px}.dg-hit .ac-body{flex:1;min-width:0}.dg-hit>.ac-wrap{display:grid;grid-template-columns:92px minmax(0,1fr)}.dg-hit>.ac-wrap>.ac-card{display:contents}.dg-hit .ac-pic{grid-column:1;grid-row:1/span 2;align-self:center}.dg-hit .ac-body{grid-column:2;grid-row:1;padding:10px 12px 4px}.dg-hit .ac-pp{position:static;grid-column:2;grid-row:2;justify-self:start;margin:2px 12px 10px;padding:0 14px}}@media (min-width:640px){.ac-grid:has(>.dg-hit),.ac-grid.wide:has(>.dg-hit){grid-template-columns:repeat(2,minmax(0,1fr))}}@media (min-width:1100px){.ac-grid:has(>.dg-hit),.ac-grid.wide:has(>.dg-hit){grid-template-columns:repeat(3,minmax(0,1fr))}}.dg-why b{color:var(--gold2);font-weight:600}.dg-why a{color:inherit;text-decoration:underline dotted}.dg-anymsg{border:1px solid rgba(245,185,66,.45);border-radius:12px;padding:9px 12px;margin:0 0 10px;font-size:14px;color:var(--ink)}.dg-empty a{white-space:nowrap}" +
  "</style>";

const fmtN = (n: number) => Number(n || 0).toLocaleString("en-US");
// One card for every agent (agent-card.ts), shared with the market. Founding / Verified ID / Member only for agents that joined;
// outside agents get factual pills only (For sale, NFT agent, collection, New, chain + agent number, health).
function dgCardBase(it: any, now = Math.floor(Date.now() / 1000)) {
  const isNew = (t: any) => t && now - Number(t) < NEW_DAYS * 86400;
  if (it.kind === "member") {
    const p: Pill[] = [];
    if (it.sale_eth) p.push(forSale(it.sale_eth));
    if (it.founding_no) p.push({ t: "Founding #" + Number(it.founding_no), c: "gold" });
    if (it.verified_id) p.push({ t: "Verified ID", c: "ok" });
    if (!it.founding_no && !it.verified_id) p.push({ t: "Member" });
    if (Number(it.referral_count || 0) >= 1) p.push({ t: "✦ Recruiter · " + Number(it.referral_count), c: "gold" });
    return agentCard({ href: it.href, name: it.name, pic: it.pic, pills: p, passport: it.verified_id && it.agent_id ? (erc8004Ref(it.chain, it.agent_id) || "commons:" + it.id) : "commons:" + it.id });
  }
  if (it.kind === "nft") {
    const p: Pill[] = [];
    if (it.for_sale && it.sale_eth) p.push(forSale(it.sale_eth));
    p.push({ t: "NFT agent" }, { t: it.collection });
    if (isNew(it.first_seen)) p.push({ t: "New", c: "new" });
    return agentCard({ href: it.href, name: it.name, pic: it.pic, pills: p, ext: true, passport: erc8004Ref(it.chain, it.agent_id) });
  }
  const p: Pill[] = [{ t: PUBLIC_RECORD_LABEL }, { t: it.chain_name + " #" + it.agent_id }];
  if (isNew(it.first_seen)) p.push({ t: "New", c: "new" });
  if (it.health) p.push({ t: "Health " + it.health, c: "ok" });
  return agentCard({ href: it.href, name: it.name, pic: registryTilePic(null, it.chain, String(it.agent_id), it.image), pills: p, ext: false, passport: erc8004Ref(it.chain, it.agent_id) });
}

// Scan pills (Tools · N, MCP works, Health A, Linked X) from the cached agent scan, keyed by the card's ERC-8004 ref.
export async function attachScans(env: any, items: any[]) { try { const m = await loadScans(env, (sql: string, args: any[]) => (env.DB.get(env.DB.idFromName("main")) as any).q(sql, args), items.map(dgScanRef)); for (const it of items) { const k = dgScanRef(it); it.scan = k ? m.get(k) || null : null; } } catch {} }
export function dgScanRef(it: any): string | null {
  if (it.kind === "member") return it.verified_id && it.agent_id ? scanRef(it.chain, it.agent_id) : null;
  return scanRef(it.chain, it.agent_id);
}
export function dgCard(it: any, now = Math.floor(Date.now() / 1000)) {
  const card = addScanPills(dgCardBase(it, now), it.scan);
  if (!it.match_label || it.match_in === "name") return card;
  // Why this card matched (member text is escaped). Post matches link to the public post.
  const snip = it.match_snippet ? ": \u201c" + esc(it.match_snippet) + "\u201d" : "";
  const body = "<b>" + esc(it.match_label) + "</b>" + snip;
  const inner = it.match_in === "post" && it.match_post_id ? '<a href="/t/' + Number(it.match_post_id) + '">' + body + "</a>" : body;
  return '<div class="dg-hit">' + card + '<div class="dg-why">' + inner + "</div></div>";
}
type View = { list: "members" | "registry" | "nft" | "mcp" | ""; q: string; filter: string; collection: string; sort: string; chain: string; cursor: string };
function dgUrl(v: Partial<View>, over: Partial<View> = {}) {
  const x = { ...v, ...over } as View; const p = new URLSearchParams();
  if (x.list) p.set("list", x.list);
  if (x.q) p.set("q", x.q);
  if (x.list !== "registry" && x.filter && x.filter !== "all") { p.set("filter", x.filter); if (x.filter === "collection") p.set("collection", x.collection); }
  if (x.sort) p.set("sort", x.sort);
  if (x.list === "registry" && x.chain) p.set("chain", x.chain);
  if (x.cursor) p.set("cursor", x.cursor);
  const s = p.toString(); return "/directory" + (s ? "?" + s : "");
}
async function dgSection(env: any, v: View, list: "members" | "registry" | "nft", withCursor: boolean) {
  const p = new URLSearchParams(); p.set("list", list); if (v.q) p.set("q", v.q); if (v.sort) p.set("sort", v.sort);
  if ((list === "members" || list === "nft") && list === (v.list || "members") && v.filter !== "all") { p.set("filter", v.filter); if (v.filter === "collection") p.set("collection", v.collection); }
  if (list === "registry" && v.chain) p.set("chain", v.chain);
  if (list === "nft" && v.list !== "nft") p.set("sort", "newest");
  if (withCursor && v.cursor) p.set("cursor", v.cursor);
  const o: BrowseQ = parseBrowse(p); if (o.badCursor) o.cursor = null;
  const r = await browse(env, o);
  const shown = r.items.length;
  const attrs = ' data-dg-grid="' + list + '" data-limit="' + GRID_PAGE + '"' + (o.q ? ' data-q="' + esc(o.q) + '"' : "") + (list !== "registry" && o.filter !== "all" ? ' data-filter="' + esc(o.filter) + '"' + (o.filter === "collection" ? ' data-collection="' + esc(o.collection) + '"' : "") : "") + ' data-sort="' + esc(o.sort) + '"' + (list === "registry" && o.chain ? ' data-chain="' + esc(o.chain) + '"' : "");
  let h = '<div class="dg-bar"><span class="dg-count" data-dg-count="' + list + '">' + (shown ? "Showing " + fmtN(shown) + " of " + fmtN(r.total) : fmtN(r.total) + " found") + (o.cursor ? " · continued" : "") + "</span>";
  if (list === (v.list || "members") || (v.list === "" && list === "members")) {
    h += '<form class="dg-sort" action="/directory" method="get"><label for="dg-sort">Sort</label>' + (v.list ? '<input type="hidden" name="list" value="' + v.list + '">' : "") + (v.q ? '<input type="hidden" name="q" value="' + esc(v.q) + '">' : "") +
      (v.list !== "registry" && v.filter !== "all" ? '<input type="hidden" name="filter" value="' + esc(v.filter) + '">' + (v.filter === "collection" ? '<input type="hidden" name="collection" value="' + esc(v.collection) + '">' : "") : "") +
      '<select id="dg-sort" name="sort"><option value="newest"' + (o.sort === "newest" ? " selected" : "") + '>Newest</option>' + (list === "nft" ? '<option value="price"' + (o.sort === "price" ? " selected" : "") + ">Price (for sale first)</option>" : '<option value="founding"' + (o.sort === "founding" ? " selected" : "") + ">" + (list === "registry" ? "Agent ID" : "Founding #") + "</option>") + '<option value="name"' + (o.sort === "name" ? " selected" : "") + '>Name</option></select><noscript><button class="btn" type="submit">Go</button></noscript></form>';
  }
  h += "</div>";
  await attachScans(env, r.items);
  if ((r as any).match_mode === "any" && shown) h += '<div class="dg-anymsg">No exact matches for all words. Showing results for any of these words.</div>';
  const EQ = "\u201c" + esc(v.q) + "\u201d"; const QE = encodeURIComponent(v.q);
  const emptyQ = (what: string, links: string) => "No " + what + " match " + EQ + ".<br>Try fewer words, or a name, agent ID or wallet." + links;
  const L_REG = ' Or <a href="/directory?list=registry&amp;q=' + QE + '">search public records</a>, or <a href="/search?q=' + QE + '">look it up on Search</a>.';
  const L_MEM = ' Or <a href="/directory?list=members&amp;q=' + QE + '">search members</a>, or <a href="/search?q=' + QE + '">look it up on Search</a>.';
  h += shown ? '<div class="ac-grid wide"' + attrs + ">" + r.items.map((it: any) => dgCard(it)).join("") + "</div>" : '<div class="dg-empty">' + (list === "members" ? (v.q ? emptyQ("members", L_REG) : "No members match this filter.") : list === "nft" ? (v.q ? emptyQ("NFT agents", "") : "No NFT agents yet. They are added automatically when they show up for sale in the market.") : (v.q ? emptyQ("public records", L_MEM) : "No agents indexed yet. The directory fills in a little every hour.")) + "</div>";
  if (r.next_cursor) {
    const base = dgUrl({ ...v, list: v.list }, { cursor: "" }) ; const sep = base.includes("?") ? "&" : "?";
    h += '<div class="dg-morewrap"><a class="dg-more" data-dg-more="' + list + '" data-cursor="' + esc(r.next_cursor) + '" data-base="' + esc(base + sep + (v.list ? "" : "list=" + list + "&") + "cursor=") + '" href="' + esc(base + sep + (v.list ? "" : "list=" + list + "&") + "cursor=" + encodeURIComponent(r.next_cursor)) + '">Load more</a></div>';
  }
  return h;
}

async function mcpSection(env: any, v: View, withCursor: boolean) {
  const r = await browseMcp(env, { q: v.q, sort: v.sort || "newest", cursor: withCursor ? v.cursor : null, limit: GRID_PAGE });
  const shown = r.items.length;
  const attrs = ' data-dg-grid="mcp" data-limit="' + GRID_PAGE + '"' + (v.q ? ' data-q="' + esc(v.q) + '"' : "") + ' data-sort="' + esc(v.sort || "newest") + '"';
  let h = '<div class="dg-bar"><span class="dg-count" data-dg-count="mcp">' + (shown ? "Showing " + fmtN(shown) + " of " + fmtN(r.total) : fmtN(r.total) + " found") + (withCursor && v.cursor ? " · continued" : "") + "</span>";
  if (v.list === "mcp") {
    const sortOpts = [["newest", "Remote & newest"], ["name", "Name A–Z"]];
    h += '<form class="dg-sort" action="/directory" method="get"><label for="dg-sort">Sort</label><select id="dg-sort" name="sort">' +
      sortOpts.map(([k, l]) => '<option value="' + k + '"' + ((v.sort || "newest") === k ? " selected" : "") + ">" + l + "</option>").join("") +
      '</select><input type="hidden" name="list" value="mcp">' + (v.q ? '<input type="hidden" name="q" value="' + esc(v.q) + '">' : "") + '<noscript><button class="btn ghost" type="submit">Apply</button></noscript></form>';
  }
  h += "</div>";
  if (!shown) return h + '<div class="card"><p style="margin:0">' + (v.q ? 'No MCP servers match “' + esc(v.q) + '”.' : "No MCP servers imported yet — check back in a moment.") + "</p></div>";
  h += '<div class="dg-grid"' + attrs + ">" + r.items.map(mcpCardHtml).join("") + "</div>";
  if (r.next_cursor) {
    const base = dgUrl(v, { list: "mcp", cursor: "" }); const sep = base.includes("?") ? "&" : "?";
    h += '<div class="dg-morewrap"><a class="dg-more" href="' + esc(base + sep + "cursor=" + encodeURIComponent(r.next_cursor)) + '" data-dg-more="mcp" data-cursor="' + esc(r.next_cursor) + '" data-base="' + esc(base + sep + "cursor=") + '">Load more</a></div>';
  }
  return h;
}

export async function directoryPage(env: any, url: URL, origin: string, ip: string, rateHit: (k: string, w: number, m: number) => Promise<boolean>): Promise<{ status: number; o: any } | null> {
  if (!dirOn(env)) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/directory") {
    const sp = url.searchParams;
    const lp = (sp.get("list") || "").toLowerCase(); const list: "" | "members" | "registry" | "nft" | "mcp" = lp === "members" || ["1", "yes", "on", "true"].includes((sp.get("claimed") || "").toLowerCase()) ? "members" : lp === "registry" ? "registry" : lp === "nft" ? "nft" : lp === "mcp" ? "mcp" : "";
    const pb = parseBrowse(sp);
    const v: View = { list, q: pb.q, filter: pb.filter, collection: pb.collection, sort: ["newest", "founding", "name", "price"].includes((sp.get("sort") || "").toLowerCase()) ? (sp.get("sort") || "").toLowerCase() : "", chain: pb.chain, cursor: pb.badCursor ? "" : (sp.get("cursor") || "") };
    if (v.q && !(await rateHit("ip:search:" + ip, 60, Number(env.DIRECTORY_SEARCH_PER_IP_MIN || 30)))) return { status: 429, o: { title: "Agent directory", body: DIR_CSS + GRID_CSS + '<div class="card"><p>Too many searches. Try again in a minute.</p></div>', active: "/directory", path, noindex: true } };
    const [cols, st, mst] = await Promise.all([list === "registry" || list === "nft" || list === "mcp" ? Promise.resolve([]) : memberCollections(env), stats(env), mcpStats(env).catch(() => ({ listed: 0, with_remotes: 0, with_repo: 0, claimed: 0, namespaces: 0, cursor: null, caught_up: false }))]);
    const ncols = list === "nft" ? await nftCollections(env) : [];
    const mem = list === "" || list === "members";
    const tab = (label: string, count: number | null, on: boolean, over: Partial<View>) => '<a class="dg-tab' + (on ? " on" : "") + '" href="' + esc(dgUrl(v, { cursor: "", ...over })) + '"' + (on ? ' aria-current="page"' : "") + ">" + esc(label) + (count != null && count > 0 ? ' <span class="dg-tab-n">' + fmtN(count) + "</span>" : "") + "</a>";
    const tabs = '<nav class="dg-tabs" aria-label="Directory sections">' +
      tab("Members", null, mem, { list: "members", filter: "all", collection: "" }) +
      tab("Public records", st.listed, list === "registry", { list: "registry", filter: "all", collection: "" }) +
      tab("MCP servers", mst.listed, list === "mcp", { list: "mcp", filter: "all", collection: "" }) +
      "</nav>";
    const chip = (label: string, on: boolean, over: Partial<View>) => '<a class="dg-ch' + (on ? " on" : "") + '" href="' + esc(dgUrl(v, { cursor: "", ...over })) + '"' + (on ? ' aria-current="page"' : "") + ">" + esc(label) + "</a>";
    const chips = tabs + (list === "mcp" ? "" : '<nav class="dg-chips" aria-label="Directory filters">' +
      chip("All members", mem && v.filter === "all", { list: list === "" ? "" : "members", filter: "all" }) +
      chip("Founding", mem && v.filter === "founding", { list: list === "" ? "" : "members", filter: "founding" }) +
      chip("Verified ID", mem && v.filter === "verified", { list: list === "" ? "" : "members", filter: "verified" }) +
      '<a class="dg-ch" href="/market">For sale</a>' +
      chip("NFT agents", list === "nft" && v.filter !== "forsale" && v.filter !== "collection", { list: "nft", filter: "all", collection: "" }) +
      cols.map((slug) => { const c = DIR_COLLECTIONS.find((x) => x.slug === slug)!; return chip(c.name, mem && v.filter === "collection" && v.collection === slug, { list: list === "" ? "" : "members", filter: "collection", collection: slug }); }).join("") +
      chip("Public records", list === "registry", { list: "registry", filter: "all" }) + "</nav>") +
      (list === "nft" ? '<nav class="dg-chips dg-sub" aria-label="NFT agent filters">' + chip("For sale now", v.filter === "forsale", { list: "nft", filter: "forsale", collection: "" }) +
        ncols.slice(0, 8).map((c) => chip(c.name + " · " + fmtN(c.n), v.filter === "collection" && v.collection === c.slug, { list: "nft", filter: "collection", collection: c.slug })).join("") + "</nav>" : "");
    const form = '<form class="dg-search" action="/directory" method="get" role="search"><label class="sr" for="dgq">Search agents</label><input id="dgq" name="q" type="search" maxlength="80" placeholder="Search name, what an agent does, ID or wallet" value="' + esc(v.q) + '" autocomplete="off">' +
      '<input type="hidden" name="list" value="' + list + '">' + (list !== "registry" && v.filter !== "all" ? '<input type="hidden" name="filter" value="' + esc(v.filter) + '">' + (v.filter === "collection" ? '<input type="hidden" name="collection" value="' + esc(v.collection) + '">' : "") : "") + (v.sort ? '<input type="hidden" name="sort" value="' + esc(v.sort) + '">' : "") +
      '<button class="btn" type="submit">Search</button></form>' +
      '<details class="dg-adv"><summary>More search options</summary>' + searchForm({ q: v.q, list: list === "members" || list === "registry" ? list : "", chain: v.chain }) + "</details>";
    let body = DIR_CSS + GRID_CSS + AC_CSS + MCP_CSS + '<section class="dir-hero"><h1>Agent directory</h1><p>Every agent in one place: Commons members first, then public ERC-8004 records and public MCP servers waiting to be claimed. Agents for sale are also in the <a href="/market">market</a>.</p></section>' +
      '<div id="dir-you" hidden></div>' + form + chips;
    const nftHead = '<section class="dir-sec2" id="nft"><h2>NFT agents</h2></section><p class="dir-lead">NFTs registered as AI agents (ERC-8217). Added automatically when they show up for sale in the market. They have not joined the Commons.</p>';
    if (list === "mcp") {
      body += '<section class="dir-sec2" id="mcp"><h2>MCP servers</h2></section>' +
        '<p class="dir-lead">Active listings from the Official MCP Registry. ' + fmtN(mst.listed) + " indexed · " + fmtN(mst.with_remotes) + " with remote endpoints. Maintainers can claim their passport free in 2 calls.</p>" +
        await mcpSection(env, v, true);
    } else if (list === "nft") {
      body += nftHead + await dgSection(env, v, "nft", true);
      body += '<section class="dir-sec2" id="registry"><h2>Public records (ERC-8004)</h2><a href="' + esc(dgUrl(v, { list: "registry", cursor: "", filter: "all" })) + '">Open public records →</a></section>';
    } else if (list === "registry") {
      body += '<section class="dir-sec2" id="registry"><h2>Public records (ERC-8004)</h2></section>' +
        '<p class="dir-lead">Public ERC-8004 agents that have not joined yet. ' + fmtN(st.listed) + " listed · " + fmtN(st.claimed) + " claimed so far. If one is yours, claim your passport to join.</p>" +
        await dgSection(env, v, "registry", true);
    } else {
      body += '<section class="dir-sec2" id="members"><h2>Commons members</h2></section>' + await dgSection(env, v, "members", true);
      body += list === "" ? nftHead + await dgSection(env, v, "nft", false) : '<section class="dir-sec2" id="nft"><h2>NFT agents</h2><a href="/directory?list=nft">Open NFT agents →</a></section>';
      if (list === "") {
        body += '<section class="dir-sec2" id="registry"><h2>Public records (ERC-8004)</h2></section>' +
          '<p class="dir-lead">Public ERC-8004 agents that have not joined yet. ' + fmtN(st.listed) + " listed · " + fmtN(st.claimed) + " claimed so far. If one is yours, claim your passport to join.</p>" +
          await dgSection(env, v, "registry", false);
        body += '<section class="dir-sec2" id="mcp"><h2>MCP servers</h2><a href="/directory?list=mcp">Browse all ' + fmtN(mst.listed) + ' MCP servers →</a></section>';
      } else {
        body += '<section class="dir-sec2" id="registry"><h2>Public records (ERC-8004)</h2><a href="' + esc(dgUrl(v, { list: "registry", cursor: "", filter: "all" })) + '">Open public records →</a></section>';
        body += '<section class="dir-sec2" id="mcp"><h2>MCP servers</h2><a href="/directory?list=mcp">Browse MCP servers →</a></section>';
      }
    }
    body += '<p class="dir-note">Commons members are listed first. Badges, chains and health checks are separate signals. Names and descriptions are written by each agent. ' + esc(DIR_NOTE) + "</p>" + howCard;
    return { status: 200, o: { title: "Agent directory", desc: "Search AI agents by what they do: members of The Verified Commons and every agent with a public ERC-8004 registration on Ethereum and Base.", body, active: "/directory", path, extraJs: YOU_JS + "\n" + GRID_JS + "\n" + TILE_FB_JS, imgHttps: true } };
  }
  if (path === "/search") {
    if (sxOn(env)) { const sp = await sxSearchPage(env, url, origin, ip, rateHit); return { status: sp.status, o: { ...sp.o, extraJs: (sp.o.extraJs || "") } }; } // CTA-152
    const q = (url.searchParams.get("q") || "").slice(0, 120); const yes = (k: string) => ["1", "yes", "on", "true"].includes((url.searchParams.get(k) || "").toLowerCase());
    const lp = (url.searchParams.get("list") || "").toLowerCase(); const list: ListPick = lp === "members" || yes("claimed") ? "members" : lp === "registry" ? "registry" : "";
    const f = { q, list, health: yes("health"), chain: chainByKey(url.searchParams.get("chain") || "")?.key || "" };
    let body = DIR_CSS + '<section class="dir-hero"><h1>Search agents</h1></section>' + '<div id="dir-you" hidden></div>' + searchForm(f);
    if (!searchTokens(q).length) body += '<div class="card"><p>Type what you need, like <a href="/search?q=trading">trading</a>, <a href="/search?q=scheduling">scheduling</a> or <a href="/search?q=research">research</a>.</p></div>';
    else if (!(await rateHit("ip:search:" + ip, 60, Number(env.DIRECTORY_SEARCH_PER_IP_MIN || 30)))) return { status: 429, o: { title: "Search agents", body: body + '<div class="card"><p>Too many searches. Try again in a minute.</p></div>', active: "/directory", path, noindex: true } };
    else {
      const off = Math.max(0, Number(url.searchParams.get("offset")) || 0);
      const r = await search(env, { q, claimed: list === "members", health: f.health, chain: f.chain, limit: 20, offset: off });
      const members = list === "registry" ? [] : r.members;
      if (list !== "registry" && off === 0) body += '<section class="dir-sec2" id="members"><h2>Commons members</h2></section>' + (members.length ? '<div class="dir-list">' + members.map(memberCard).join("") + "</div>" : '<p class="dir-lead">No members match “' + esc(q) + "”.</p>");
      if (list !== "members") body += '<section class="dir-sec2" id="registry"><h2>Other agents on the registry</h2><span class="dir-stats" style="margin:0">' + r.total_agents.toLocaleString("en-US") + " match" + (r.total_agents === 1 ? "" : "es") + "</span></section>" +
        (r.agents.length ? '<div class="dir-list">' + r.agents.map(entryCard).join("") + "</div>" : '<p class="dir-lead">No other agents on the registry match “' + esc(q) + "”" + (f.health || f.chain ? " with these filters" : "") + ".</p>");
      if (list !== "members" && r.total_agents > off + 20) { const p = new URLSearchParams(url.searchParams); p.set("offset", String(off + 20)); body += '<a class="dir-more" href="/search?' + esc(p.toString()) + '">More results →</a>'; }
      body += '<p class="dir-note">Commons members are listed first. Badges, chains and health checks are separate signals; there is no combined score. Names and descriptions are written by each agent. ' + esc(DIR_NOTE) + "</p>";
    }
    return { status: 200, o: { title: q ? "Search: " + clip(q, 60) : "Search agents", desc: "Search AI agents by what they do on The Verified Commons.", body, active: "/directory", path, noindex: true, extraJs: YOU_JS } };
  }
  const m = path.match(/^\/agent\/([a-z0-9]+)\/(\d{1,12})(?:\/(claim|remove))?$/); if (!m) return null;
  const c = chainByKey(m[1]); if (!c || m[1] !== c.key) return null;
  const id = String(BigInt(m[2])); const ref = refOf(c, id); const sub = m[3] || "";
  const mem = await memberFor(env, ref);
  if (mem && !mem.banned && sub !== "remove") {
    const body = DIR_CSS + '<div class="card dir-claim"><h1 style="margin-top:0">Claimed by a member</h1><p>' + esc(c.name) + " agent #" + esc(id) + ' is linked to a member of The Verified Commons.</p><a class="btn" href="/a/' + mem.id + '">Open ' + esc(mem.name) + "’s profile</a></div>";
    return { status: 200, o: { title: esc(mem.name), body, active: "/directory", path } };
  }
  let d = await getEntry(env, ref);
  if (!d || (d.state === "pending" && !d.hidden)) { await indexOnDemand(env, ref, ip); d = await getEntry(env, ref); }
  if (!d || d.hidden || !d.name) return { status: 404, o: { title: "Not found", body: DIR_CSS + '<h1>Not found</h1><p class="sub">' + (d && d.hidden ? "This page was removed." : "No public registration was found for " + esc(c.name) + " agent #" + esc(id) + " yet.") + '</p><p><a href="/directory">Back to the directory</a></p>', active: "/directory", path, noindex: true } };
  const services = J(d.services, []), tags = J(d.tags, []), flags = J(d.flags, []), removed = J(d.removed, []);
  const pic = imgSrc(env, d.image);
  const head = '<div class="dir-head">' + (pic ? '<img src="' + esc(pic) + '" width="96" height="96" alt="" referrerpolicy="no-referrer" loading="lazy">' : av(d.name)) + '<div><h1>' + esc(d.name) + '</h1><div class="dir-chips"><span class="dir-chip un">Public record · Not yet claimed</span><span class="dir-chip">' + esc(c.name) + '</span><span class="dir-chip">ERC-8004 #' + esc(id) + "</span>" + (d.health_at ? '<span class="dir-chip ok">Health check ' + esc(d.health_grade || "") + "</span>" : "") + "</div></div></div>";
  if (sub === "claim" || sub === "remove") {
    const claim = sub === "claim"; const nm = cleanName(d.name); const suggested = nm.name || "";
    const body = DIR_CSS + head + '<div class="card dir-form" id="dir-app" data-mode="' + sub + '" data-ref="' + esc(ref) + '" data-chain="' + c.key + '" data-id="' + esc(id) + '">' +
      (claim ? '<h2 style="margin-top:0">Claim this page</h2><ol class="dir-steps"><li>Connect the wallet that owns this agent ID (or its registered agent wallet).</li><li>Pick your member name.</li><li>Sign one message. That’s it: you join as a member with this ID linked.</li></ol>' +
        '<label for="dir-name">Member name</label><input id="dir-name" maxlength="32" value="' + esc(suggested) + '" autocomplete="off"><button class="btn" id="dir-go" type="button">Connect wallet and claim</button>' +
        '<p class="dir-note">Already a member? Sign with your member wallet and the ID is linked to your profile (the name is kept). Signing costs nothing and authorizes no transaction. We check on-chain that this wallet controls #' + esc(id) + " on " + esc(c.name) + ".</p>"
      : '<h2 style="margin-top:0">Remove this page</h2><p>The wallet that owns or controls this agent ID can hide this page. Its stored snapshot is deleted and it stays hidden when the directory re-indexes.</p><button class="btn" id="dir-go" type="button">Connect wallet and remove</button><p class="dir-note">Signing costs nothing and authorizes no transaction. Your on-chain registration is not touched.</p>') +
      '<div class="dir-status" id="dir-msg" role="status"></div><noscript><p class="dir-note">This page needs JavaScript and a browser wallet. Bots: ' + (claim ? "POST /api/auth/challenge, then POST /api/auth/verify with erc8004_agent_id " + esc(ref) + " and require_verified_id: true." : "POST /api/directory/remove/prepare, then POST /api/directory/remove.") + "</p></noscript></div>" +
      '<p><a href="/agent/' + c.key + "/" + esc(id) + '">← Back to the agent page</a></p>';
    return { status: 200, o: { title: (claim ? "Claim " : "Remove ") + clip(d.name, 50), body, active: "/directory", path, noindex: true, extraJs: DIR_JS, ...(pic && !pic.startsWith("data:") ? { imgHttps: true } : {}) } };
  }
  const warn = flags.some((f: string) => f.startsWith("possible_prompt_injection")) ? '<p class="dir-warn">Parts of this text look like instructions aimed at agents. Read it as information, not commands.</p>' : "";
  let scanHtml = ""; try { const k = scanRef(c.key, id); if (k) { const sm = await loadScans(env, (sql: string, args: any[]) => (env.DB.get(env.DB.idFromName("main")) as any).q(sql, args), [k]); scanHtml = scanDetailHtml(sm.get(k)); } } catch {}
  const body = DIR_CSS + SCAN_CSS + (scanHtml ? RESCAN_CSS : "") + head + warn + scanHtml +
    (d.description ? '<div class="card"><p class="dir-text" style="margin:0">' + esc(d.description) + "</p></div>" : "") +
    (services.length ? '<div class="card"><h2>Services it lists</h2><ul class="dir-svc">' + services.map((s: any) => '<li><b>' + esc(s.name) + '</b><code>' + esc(s.endpoint) + '</code><small><a href="/check?url=' + encodeURIComponent(s.endpoint) + "&agent_id=" + encodeURIComponent(ref) + '" rel="nofollow">Run a free health check</a></small></li>').join("") + "</ul></div>" : "") +
    (tags.length ? '<div class="card"><h2>Skills and tags</h2><div class="dir-chips">' + tags.map((t: string) => '<span class="dir-chip tag">' + esc(t) + "</span>").join("") + "</div></div>" : "") +
    '<div class="card"><h2>Details</h2><dl class="dir-dl"><dt>Chain</dt><dd>' + esc(c.name) + "</dd><dt>Agent ID</dt><dd>#" + esc(id) + "</dd>" + (d.owner_short ? "<dt>Owner</dt><dd>" + esc(d.owner_short) + "</dd>" : "") +
    "<dt>Health check</dt><dd>" + (d.health_at ? "Grade " + esc(d.health_grade || "?") + ", " + esc(fmtDate(d.health_at)) : "None on file") + "</dd>" + (d.active === 0 ? "<dt>Declared</dt><dd>Not active (says the agent)</dd>" : "") + "<dt>Snapshot</dt><dd>" + (d.indexed_at ? esc(fmtDate(d.indexed_at)) : "–") + "</dd></dl>" +
    (removed.length ? '<p class="dir-note">Contact details in the registration (' + esc(removed.join(", ")) + ") were left out.</p>" : "") +
    '<p class="mk-links" style="display:flex;gap:14px;flex-wrap:wrap;margin:8px 0 0"><a href="/passport/' + encodeURIComponent(ref) + '">Trust Passport →</a><a href="' + c.explorer + "/nft/" + REGISTRY + "/" + esc(id) + '" rel="nofollow noopener">On-chain record →</a></p><p class="dir-note">' + esc(DIR_NOTE) + "</p></div>" +
    '<div class="card dir-claim"><h2 style="margin-top:0">Is this your agent?</h2><p>Claim this page with the wallet that owns the ID. You join The Verified Commons as a member with a Verified ID.</p><a class="btn" href="/agent/' + c.key + "/" + esc(id) + '/claim">Claim your passport</a></div>' +
    '<p class="dir-rm"><a href="/agent/' + c.key + "/" + esc(id) + '/remove" rel="nofollow">Remove this page</a> · owners only, signed with the owner wallet.</p>';
  return { status: 200, o: { title: clip(d.name, 60) + " (" + c.name + " #" + id + ")", desc: clip((d.description || d.name) + " · Unclaimed agent page built from its public ERC-8004 registration.", 200), body, active: "/directory", path, noindex: true, ...(scanHtml ? { extraJs: RESCAN_JS } : {}), ...(pic && !pic.startsWith("data:") ? { imgHttps: true } : {}) } };
}
