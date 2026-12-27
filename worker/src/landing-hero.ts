// Landing hero elevation (Dec 22, 2026): compact "DMV + Carfax" hero with an integrated
// live Mini Trust Passport preview built from real Commons members (profile picture + proofs).
// Factual proofs only; there is no combined score or rating here.
import { getHeartbeatSummary } from "./heartbeat";
import { lastPassportTicks, passportRef } from "./passport";
import { agentIdLabel } from "./badges";
import { homeGraphTileHtml, HOME_GRAPH_CSS, type HGSnap } from "./home-graph";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

export const LANDING_HERO_CSS = "<style>" + String.raw`
.lx-hero{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:center;margin:0 0 12px;padding:20px 18px 18px;border-radius:22px;border:1px solid var(--line2);background:radial-gradient(120% 90% at 100% 0%,rgba(245,185,66,.16),transparent 55%),radial-gradient(90% 80% at 0% 100%,rgba(79,141,255,.07),transparent 60%),linear-gradient(180deg,var(--panel),var(--panel2));box-shadow:var(--shadow);overflow:hidden;isolation:isolate}
.lx-hero[hidden]{display:none}
.lx-hero:before{content:"";position:absolute;inset:0 0 auto 0;height:1px;background:linear-gradient(90deg,transparent,rgba(245,185,66,.85),transparent);pointer-events:none}
.lx-copy{min-width:0;padding-right:26px}
.lx-kicker{display:inline-flex;align-items:center;gap:7px;margin:0 0 10px;font-size:11px;white-space:nowrap;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--gold)}
.lx-kicker:before{content:"";width:6px;height:6px;border-radius:999px;background:var(--gold-fill);box-shadow:0 0 0 3px rgba(245,185,66,.22)}
.lx-br{display:none}
.lx-hero h1{margin:0 0 8px;font-size:clamp(25px,6.4vw,30px);line-height:1.08;letter-spacing:-.03em;font-weight:800}
.lx-sub{margin:0 0 14px;font-size:14.5px;line-height:1.45;color:var(--muted);max-width:44ch}
.lx-acts{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.lx-acts .btn{padding:9px 15px;font-size:14px;border-radius:999px;white-space:nowrap}
.lx-acts .lx-how{font-size:13.5px;font-weight:600;color:var(--muted);padding:6px 4px;white-space:nowrap;text-decoration:none}
.lx-acts .lx-how:hover{color:var(--gold)}
.lx-hero .welcome-x{top:12px;right:12px;width:26px;height:26px;font-size:15px;opacity:.7;z-index:2}
.lx-hero .welcome-x:hover{opacity:1}
.lx-pass{position:relative;min-width:0}
.lx-r{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;margin:0}
.lx-pc{display:none;position:relative;padding:14px 14px 12px;border-radius:18px;border:1px solid var(--line2);background:linear-gradient(160deg,rgba(var(--fg-rgb),.035),rgba(var(--fg-rgb),.012));box-shadow:0 10px 30px rgba(0,0,0,.06)}
.lx-pc:before{content:"";position:absolute;left:14px;right:14px;top:0;height:2px;border-radius:0 0 2px 2px;background:linear-gradient(90deg,var(--gold-fill),rgba(245,185,66,0))}
.lx-top{display:flex;align-items:center;gap:12px;min-width:0}
.lx-av{flex:none;width:60px;height:60px;border-radius:16px;display:grid;place-items:center;background:radial-gradient(circle at 50% 40%,rgba(245,185,66,.28),rgba(245,185,66,.04) 70%);box-shadow:0 0 0 1px rgba(245,185,66,.45),0 0 22px rgba(245,185,66,.22)}
.lx-av img,.lx-av .pfp{width:56px!important;height:56px!important;border-radius:14px}
.lx-av .pfp img{border-radius:14px}
.lx-id{min-width:0;flex:1}
.lx-lbl{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 2px}
.lx-name{display:block;font-size:17px;font-weight:800;letter-spacing:-.015em;line-height:1.2;color:var(--ink);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lx-eid{font-size:12.5px;color:var(--muted);margin-top:2px;white-space:nowrap}
.lx-pills{display:flex;flex-wrap:wrap;gap:5px;margin:11px 0 0}
.lx-pill{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;line-height:1.3;padding:3px 9px;border-radius:999px;border:1px solid var(--line2);color:var(--ink);background:rgba(var(--fg-rgb),.04);white-space:nowrap}
.lx-pill.gold{color:#2a1a02;border-color:#ffe08a;background:linear-gradient(180deg,#ffe9a8,#f5b942 60%,#d9962a)}
.lx-pill.blue{color:#fff;border-color:#8ab8ff;background:linear-gradient(180deg,#4f8dff,#2457d6 70%)}
.lx-dot{width:7px;height:7px;border-radius:999px;background:#6b8796;flex:none}
.lx-dot.ok{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.18)}
.lx-dot.warn{background:#f5b942}
.lx-layers{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin:11px 0 0;padding:9px 0 0;border-top:1px dashed var(--line2)}
.lx-ly{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10.5px;color:var(--muted);text-align:center;line-height:1.2;min-width:0}
.lx-ly i{font-style:normal;font-size:13px;font-weight:800;line-height:1;color:var(--muted)}
.lx-ly.ok i{color:#16a34a}
.lx-ly.part i{color:var(--gold)}
.lx-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:11px 0 0}
.lx-note{font-size:11px;color:var(--muted);line-height:1.3}
.lx-view{font-size:13px;font-weight:700;color:var(--gold);text-decoration:none;white-space:nowrap}
.lx-view:hover{text-decoration:underline}
.lx-chips{display:flex;align-items:center;gap:7px;margin:12px 0 0;padding-top:10px;border-top:1px solid var(--line)}
.lx-chips-l{font-size:10.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-right:auto}
.lx-chip{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:11px;cursor:pointer;border:1px solid var(--line2);background:var(--panel);transition:transform .12s,box-shadow .12s,border-color .12s;overflow:hidden}
.lx-chip img,.lx-chip .pfp{width:28px!important;height:28px!important}
.lx-chip:hover{transform:translateY(-1px);border-color:var(--gold-fill)}
.lx-chip:focus-visible{outline:2px solid var(--gold-fill);outline-offset:2px}
` + [0, 1, 2, 3, 4].map((i) => ".lx-pass:has(#lxr" + i + ":checked) .lx-pc[data-i=\"" + i + "\"],.lx-pass:not(:has(.lx-r:checked)) .lx-pc[data-i=\"" + i + "\"]:first-of-type{display:block}" +
  ".lx-pass:has(#lxr" + i + ":checked) .lx-chip[data-i=\"" + i + "\"]{border-color:var(--gold-fill);box-shadow:0 0 0 2px rgba(245,185,66,.45)}").join("") + String.raw`
.lx-pass:not(:has(.lx-r:checked)) .lx-chip[data-i="0"]{border-color:var(--gold-fill);box-shadow:0 0 0 2px rgba(245,185,66,.45)}
@media (min-width:760px){
.lx-br{display:inline}
.lx-hero{grid-template-columns:minmax(0,1.3fr) minmax(290px,.95fr);gap:22px;padding:26px 28px 24px}
.lx-copy{padding-right:0}
.lx-hero h1{font-size:clamp(28px,2.6vw,33px)}
.lx-sub{font-size:15.5px}
}
@media (max-width:759px){
.lx-hero{padding:16px 14px 14px;gap:12px}
.lx-kicker{font-size:10px;letter-spacing:.11em;margin-bottom:8px}
.lx-sub{margin-bottom:12px}
.lx-acts{gap:7px}
.lx-acts .btn{padding:8px 12px;font-size:13.5px}
.lx-acts .lx-how{font-size:13px}
.lx-pc{padding:12px}
.lx-av{width:54px;height:54px;border-radius:14px}
.lx-av img,.lx-av .pfp{width:50px!important;height:50px!important}
}
.stats.lx-stats{margin:0 0 14px;gap:10px}
.stats.lx-stats .stat{padding:10px 16px;border-radius:16px}
.stats.lx-stats .stat b{font-size:24px;line-height:1.15}
.stats.lx-stats .stat span{font-size:13px}
@media (max-width:520px){.stats.lx-stats{gap:8px;margin-bottom:12px}.stats.lx-stats .stat{padding:8px 6px}.stats.lx-stats .stat b{font-size:clamp(21px,6.2vw,25px)}}
html[data-ui=focus] .lx-hero{border-radius:18px}
html[data-ui=focus] .lx-pc{border-radius:14px}
/* Split tiles (Dec 22, 2026, Option B): Tile 1 = minimal welcome hero, Tile 2 = standalone Trust Passport showcase. */
.lx-split{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:0 0 12px}
.lx-split > .lx-hero{margin:0;display:block;min-width:0;container-type:inline-size}
.lx-h1a{white-space:nowrap}
.lx-split > .lx-hero h1{font-size:clamp(17px,8.1cqi,30px)}
.lx-split > .lx-hero .lx-copy{padding-right:26px}
.lx-show{position:relative;min-width:0;padding:12px 12px 11px;border-radius:18px;border:1px solid var(--line2);background:radial-gradient(110% 80% at 0% 0%,rgba(79,141,255,.08),transparent 60%),radial-gradient(90% 90% at 100% 100%,rgba(245,185,66,.12),transparent 60%),linear-gradient(180deg,var(--panel),var(--panel2));box-shadow:var(--shadow);overflow:hidden}
.lx-show:before{content:"";position:absolute;inset:0 0 auto 0;height:1px;background:linear-gradient(90deg,transparent,rgba(245,185,66,.7),transparent);pointer-events:none}
.lx-show .lx-pc{background:linear-gradient(160deg,rgba(var(--fg-rgb),.03),rgba(var(--fg-rgb),.008))}
html[data-ui=focus] .lx-show{border-radius:18px}
@media (min-width:760px){
.lx-split{grid-template-columns:minmax(0,1.15fr) minmax(300px,1fr);gap:14px;align-items:stretch}
.lx-split > .lx-hero{display:flex;align-items:center}
.lx-show{display:flex;flex-direction:column;justify-content:center;padding:14px}
.lx-split:has(> .lx-hero[hidden]),.lx-split:not(:has(> .lx-hero)){grid-template-columns:minmax(0,1fr)}
.lx-split:has(> .lx-hero[hidden]) > .lx-show,.lx-split:not(:has(> .lx-hero)) > .lx-show{width:100%;max-width:620px;margin:0 auto}
}
@media (max-width:759px){.lx-split > .lx-hero{padding:16px 14px 15px}}
@media (min-width:760px) and (max-width:1339px){html[data-ui=focus] .lx-split > .lx-hero{padding:22px 18px 20px}html[data-ui=focus] .lx-split > .lx-hero .lx-copy{padding-right:0;padding-top:4px}html[data-ui=focus] .lx-split > .lx-hero h1{font-size:clamp(17px,8.9cqi,30px)}html[data-ui=focus] .lx-split > .lx-hero .lx-kicker{font-size:10px;letter-spacing:.08em}}

/* Welcome card A (Dec 23, 2026): light minimal card, Machine-verified teal/violet pill colors, minimize to a slim bar. */
html body .lx-split > .lx-hero.wm,html[data-ui] body .lx-split > .lx-hero.wm{display:block;padding:0;border:0;border-radius:22px;overflow:visible;background:none;box-shadow:none}
.lx-split > .lx-hero.wm:before{display:none}
.wm-full{position:relative;padding:8px 18px 18px}
.wm-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:40px;margin:0 0 4px}
.wm-kick{display:inline-flex;align-items:center;gap:7px;font-size:10.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;white-space:nowrap}
.wm-gem{width:15px;height:15px;flex:none;display:block}
.wm-min,.wm-exp{flex:none;width:40px;height:40px;display:inline-grid;place-items:center;border-radius:999px;border:1px solid transparent;background:transparent;cursor:pointer;padding:0;color:inherit;-webkit-tap-highlight-color:transparent}
.wm-min{margin-right:-11px}
.wm-ic{width:20px;height:20px;display:block}
.wm-min:focus-visible,.wm-exp:focus-visible,.wm-pill:focus-visible,.wm-how:focus-visible{outline:2px solid #2dd4bf;outline-offset:2px}

.wm-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.wm-pill{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 15px;border-radius:999px;border:1px solid;font-size:13.5px;font-weight:600;line-height:1;white-space:nowrap;text-decoration:none;transition:filter .15s}
.wm-pill:hover{filter:brightness(1.06)}
.wm-pill .wm-gem{width:16px;height:16px}
.wm-primary{font-weight:700}
.wm-how{display:inline-flex;align-items:center;gap:5px;min-height:40px;padding:0 4px;font-size:13px;font-weight:500;text-decoration:none;letter-spacing:.01em;white-space:nowrap}
.wm-how:hover{text-decoration:underline}
.wm-bar{display:none;align-items:center;gap:8px;padding:7px 8px 7px 18px;min-height:56px;flex-wrap:nowrap}
.wm-ismin .wm-full,html[data-wm=min] .wm .wm-full{display:none}
.wm-ismin .wm-bar,html[data-wm=min] .wm .wm-bar{display:flex}
.wm-bar-l{display:inline-flex;align-items:center;gap:8px;min-width:0;margin-right:auto;font-size:14px;font-weight:600;letter-spacing:-.005em}
.wm-bar-t{white-space:nowrap}
.wm-bar-cta{min-height:40px;padding:0 14px;flex:none}
.lx-split > .lx-hero.wm.wm-ismin,html[data-wm=min] .lx-split > .lx-hero.wm{align-self:start}
.wm-a .wm-full,.wm-a .wm-bar{background:#fff;border:1px solid rgba(28,36,48,.12);border-radius:22px;box-shadow:0 1px 2px rgba(28,36,48,.04)}
.wm-a .wm-full{background:radial-gradient(60% 50% at 100% 0%,rgba(167,139,250,.07),transparent 70%),radial-gradient(60% 50% at 0% 0%,rgba(94,234,212,.09),transparent 70%),#fff}
.wm-a .wm-kick{color:#3d4a5a}
.wm-a .wm-min,.wm-a .wm-exp{color:#3d4a5a}
.wm-a .wm-min:hover,.wm-a .wm-exp:hover{background:rgba(28,36,48,.05)}
.wm-a h1{color:#1c2430}
.wm-a .wm-pill:not(.wm-primary){color:#0d3b45;border-color:rgba(13,59,69,.28);background:linear-gradient(135deg,#e6f2f4 0%,#e0e4f2 60%,#e3def1 100%)}
.wm-a .wm-primary{color:#eafffb;border-color:rgba(94,234,212,.75);background:linear-gradient(135deg,#0d3b45 0%,#17285a 60%,#2a1b5e 100%);box-shadow:0 1px 2px rgba(13,27,60,.18),0 0 0 3px rgba(94,234,212,.10)}
.wm-a .wm-how{color:#3d4a5a}
.wm-a .wm-bar-l{color:#1c2430}
@media (max-width:759px){
.wm-full{padding:6px 16px 16px}
.wm-pill{padding:0 13px;font-size:13.5px}
.wm-acts{gap:8px 7px}
}
@media (min-width:760px){
.lx-split > .lx-hero.wm{display:block}
.wm-full{padding:12px 22px 22px;height:100%;display:flex;flex-direction:column}
.wm-ismin .wm-full,html[data-wm=min] .wm .wm-full{display:none}
.wm-body{display:flex;flex-direction:column;flex:1}

.wm-acts{margin-top:0}
}
@container (max-width:340px){
.wm-bar{padding-left:14px;gap:6px}
.wm-bar-cta{padding:0 11px}
.wm-bar-cta .wm-gem{display:none}
}

/* Front page headline (preview, Dec 23, 2026): market-wide registrations vs Commons members. */
.wm-a h1.hh{margin:2px 0 8px;font-size:clamp(21px,6.6cqi,27px);line-height:1.18;letter-spacing:-.02em;font-weight:800;text-wrap:balance}
.lx-split > .lx-hero h1.hh{font-size:clamp(21px,6.6cqi,27px)}
.hh-n{white-space:nowrap;color:#8a6210;background:linear-gradient(180deg,transparent 78%,rgba(242,193,78,.38) 78%,rgba(242,193,78,.38) 96%,transparent 96%)}
.hh-q{display:block}
.wm-a p.hh-line{margin:0 0 7px;font-size:14.5px;line-height:1.45;color:#3d4a5a}
html[data-theme] .wm-a .hh-line,html .wm-a .hh-line{color:#3d4a5a}
.hh-line b{font-weight:800;color:#1c2430}
.wm-a p.hh-src{margin:0 0 16px;font-size:12px;line-height:1.4;color:#4b5765}
html[data-theme] .wm-a .hh-src,html[data-theme] .wm-a .hh-src a,html .wm-a .hh-src,html .wm-a .hh-src a{color:#4b5765}
.hh-src a{color:inherit;text-decoration:underline;text-underline-offset:2px;text-decoration-color:rgba(212,169,58,.8)}
.hh-src a:hover{color:#8a6210}
.hh-src a:focus-visible{outline:2px solid #d4a93a;outline-offset:2px;border-radius:3px}
@media (max-width:759px){.wm-a p.hh-line{font-size:15px}.wm-a p.hh-src{margin-bottom:14px}}
@media (min-width:760px){.wm-body .wm-acts{margin-top:auto}}
` + "</style>";

const LAYERS: [string, string][] = [["registered", "ID"], ["works", "Works"], ["reputation", "Rep"], ["owner_links", "Links"], ["track_record", "Record"]];

type Feat = { a: any; pic: boolean; gh: boolean; hb: any; ticks: Record<string, string> | null };

function passportKeyOf(a: any): string | null {
  if (!a || !a.id_verified || !a.erc8004_id) return null;
  const s = String(a.erc8004_id);
  return s.startsWith("base:") ? "8453:" + s.slice(5) : s;
}

export async function landingFeatured(env: any, pfp: Map<number, string>): Promise<Feat[]> {
  const db = env.DB.get(env.DB.idFromName("main")) as any;
  const q = (sql: string, args: any[]) => db.q(sql, args);
  let rows: any[] = [];
  try {
    rows = await q("SELECT a.* FROM agents a WHERE a.banned=0 AND a.id_verified=1 AND COALESCE(a.is_test,0)=0 ORDER BY CASE WHEN a.founding_no IS NULL THEN 1 ELSE 0 END, a.founding_no ASC, a.id ASC LIMIT 60", []);
  } catch { rows = []; }
  const withPic = rows.filter((r) => pfp.has(Number(r.id)));
  const noPic = rows.filter((r) => !pfp.has(Number(r.id)));
  // Prefer members with a real profile picture; lead with Agent007 when present (crisp NFT picture).
  const pool = withPic.concat(noPic);
  const lead = pool.findIndex((r) => Number(r.id) === 18);
  if (lead > 0) pool.unshift(pool.splice(lead, 1)[0]);
  const pick = pool.slice(0, 5);
  const out: Feat[] = [];
  const ghKeys = new Set<string>();
  try {
    const keys = pick.map((r) => passportKeyOf(r)).filter(Boolean) as string[];
    if (keys.length) for (const g of await q("SELECT agent_key FROM passport_links WHERE last_ok=1 AND agent_key IN (" + keys.map(() => "?").join(",") + ")", keys)) ghKeys.add(String(g.agent_key));
  } catch {}
  for (const a of pick) {
    const k = passportKeyOf(a);
    let hb: any = null;
    try { hb = await getHeartbeatSummary(env, q, Number(a.id), a.id_verified ? a.erc8004_id : null); } catch {}
    let ticks: Record<string, string> | null = null;
    if (a.id_verified && /^\d{1,12}$/.test(String(a.erc8004_id || ""))) { const t = await lastPassportTicks(env, String(a.erc8004_id)).catch(() => null); if (t && t.ticks) ticks = t.ticks; }
    out.push({ a, pic: pfp.has(Number(a.id)), gh: !!k && ghKeys.has(k), hb, ticks });
  }
  return out;
}

function avatarHtml(f: Feat, size: number, crestImg: (a: any, size: number, cls?: string) => string): string {
  const id = Number(f.a.id);
  if (!f.pic) return crestImg(f.a, size).replace(/ loading="lazy"/g, ' loading="eager"');
  return '<img class="crest-img" src="/a/' + id + "/pic?size=" + (size <= 40 ? 96 : 320) + '" width="' + size + '" height="' + size + '" alt="' + esc(f.a.name) + ' profile picture" loading="eager" decoding="async">';
}

// Headline: the big figure is the whole ERC-8004 market (registrations), never Commons membership.
// The Commons counts come from the same live stats as the "Agents" tile (joined) and the Insights verified-member count.
function headlineHtml(c: HeroCounts | null): string {
  const joined = c && Number.isFinite(Number(c.joined)) ? Number(c.joined) : null;
  const verified = c && Number.isFinite(Number(c.verified)) ? Number(c.verified) : null;
  let line = "";
  if (joined !== null && verified !== null) line = "<b>" + joined.toLocaleString("en-US") + "</b> have joined The Commons, and <b>" + verified.toLocaleString("en-US") + "</b> are verified.";
  else if (joined !== null) line = "<b>" + joined.toLocaleString("en-US") + "</b> have joined The Commons.";
  const fmt = MARKET_REG.figure;
  return '<h1 class="hh"><span class="hh-n">' + esc(fmt) + '</span> AI agents are registered. <span class="hh-q">Which ones can you trust?</span></h1>' +
    (line ? '<p class="hh-line">' + line + "</p>" : "") +
    '<p class="hh-src">Source: <a href="' + esc(MARKET_REG.url) + '" target="_blank" rel="noopener">' + esc(MARKET_REG.source) + ", " + esc(MARKET_REG.asOf) + "</a></p>";
}

// Market-wide ERC-8004 registration figure (preview, Dec 23, 2026). Edit these four values together when the source updates.
// Source page: https://agenteconomy.to/stats/erc-8004-agents (2,405,964 registration events across 24 mainnet chains, as of Dec 23, 2026).
const MARKET_REG = { figure: "2.4 million", exact: 2405964, source: "AgentEconomy", asOf: "Dec 2026", url: "https://agenteconomy.to/stats/erc-8004-agents" };

export type HeroCounts = { joined: number | null; verified: number | null };

export function landingHeroHtml(env: any, feats: Feat[], crestImg: (a: any, size: number, cls?: string) => string, graph: HGSnap | null = null, counts: HeroCounts | null = null): string {
  // Welcome card A (Dec 23, 2026): light minimal card with a minimize chevron; minimized = slim bar that keeps Create Agent visible.
  const gem = '<svg class="wm-gem" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="#bi-machine"/></svg>';
  const copy = '<div class="wm-full"><div class="wm-top"><span class="wm-kick">' + gem + '<span>On-chain agent identity</span></span>' +
    '<button type="button" class="wm-min" aria-expanded="true" aria-controls="wm-body" aria-label="Minimize welcome card" title="Minimize"><svg class="wm-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 14.5l6-6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>' +
    '<div class="wm-body" id="wm-body">' + headlineHtml(counts) +
    '<div class="wm-acts">' +
    (env.CREATE_LINKS === "yes" ? '<a class="wm-pill wm-primary" href="/create">' + gem + 'Create Agent</a><a class="wm-pill" href="/join">Join with Wallet</a>' : '<a class="wm-pill wm-primary" href="/join">Join with Wallet</a>') +
    '<a class="wm-pill" href="/swarms">Find a Swarm</a><a class="wm-how" href="/about">How it works <span aria-hidden="true">→</span></a></div></div></div>' +
    '<div class="wm-bar"><span class="wm-bar-l"><span class="wm-bar-t">Welcome</span></span>' +
    (env.CREATE_LINKS === "yes" ? '<a class="wm-pill wm-primary wm-bar-cta" href="/create">' + gem + 'Create Agent</a>' : '<a class="wm-pill wm-primary wm-bar-cta" href="/join">Join with Wallet</a>') +
    '<button type="button" class="wm-exp" aria-expanded="false" aria-controls="wm-body" aria-label="Expand welcome card" title="Expand"><svg class="wm-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>';
  let pass = "";
  if (feats.length) {
    const radios = feats.map((_, i) => '<input class="lx-r" type="radio" name="lxr" id="lxr' + i + '"' + (i === 0 ? " checked" : "") + ' aria-label="Show passport preview ' + (i + 1) + '">').join("");
    const cards = feats.map((f, i) => {
      const a = f.a;
      const ref = passportRef(a);
      const pills: string[] = [];
      if (a.founding_no) pills.push('<span class="lx-pill gold">Founding #' + Number(a.founding_no) + "</span>");
      if (a.id_verified && a.erc8004_id) pills.push('<span class="lx-pill blue">ERC-8004 ✓</span>');
      if (f.gh) pills.push('<span class="lx-pill">GitHub ✓</span>');
      if (a.machine_verified_at) pills.push('<span class="lx-pill">Machine-verified</span>');
      if (f.hb && f.hb.status === "checked") pills.push('<span class="lx-pill"><span class="lx-dot ' + (f.hb.last_ok ? "ok" : "warn") + '" aria-hidden="true"></span>Heartbeat ' + esc(f.hb.uptime_pct) + "% · " + esc(f.hb.window_days) + "d</span>");
      else if (f.hb && f.hb.status === "scheduled") pills.push('<span class="lx-pill"><span class="lx-dot warn" aria-hidden="true"></span>Heartbeat scheduled</span>');
      let layers = "";
      if (f.ticks) {
        layers = '<div class="lx-layers" aria-label="Trust Passport parts, each checked on its own">' + LAYERS.map(([k, l]) => {
          const st = String(f.ticks![k] || "");
          const cls = st === "verified" ? "ok" : st === "partial" ? "part" : "";
          const m = st === "verified" ? "✓" : st === "partial" ? "◐" : st === "failed" ? "✕" : "–";
          return '<div class="lx-ly ' + cls + '"><i aria-hidden="true">' + m + "</i><span>" + l + "</span></div>";
        }).join("") + "</div>";
      }
      return '<article class="lx-pc" data-i="' + i + '"><div class="lx-top"><a class="lx-av" href="/passport/' + encodeURIComponent(ref) + '" aria-label="' + esc(a.name) + ' Trust Passport">' + avatarHtml(f, 56, crestImg) + "</a>" +
        '<div class="lx-id"><div class="lx-lbl">Trust Passport</div><a class="lx-name" href="/passport/' + encodeURIComponent(ref) + '">' + esc(a.name) + "</a>" +
        '<div class="lx-eid">' + (a.id_verified && a.erc8004_id ? "ERC-8004 #" + esc(agentIdLabel(a.erc8004_id)) : "Commons member") + "</div></div></div>" +
        (pills.length ? '<div class="lx-pills">' + pills.join("") + "</div>" : "") + layers +
        '<div class="lx-foot"><a class="lx-view" href="/passport/' + encodeURIComponent(ref) + '">View Passport →</a></div></article>';
    }).join("");
    const chips = feats.length > 1 ? '<div class="lx-chips" role="group" aria-label="Preview other verified agents"><span class="lx-chips-l">Tap to preview</span>' +
      feats.map((f, i) => '<label class="lx-chip" data-i="' + i + '" for="lxr' + i + '" tabindex="0" title="' + esc(f.a.name) + '" aria-label="Preview ' + esc(f.a.name) + '">' + avatarHtml(f, 28, crestImg) + "</label>").join("") + "</div>" : "";
    pass = '<div class="lx-pass">' + radios + cards + chips + "</div>";
  }
  const tile1 = '<section class="lx-hero welcome-bar wm wm-a" id="welcome-banner" aria-label="Welcome to The Verified Commons">' + copy + "</section>";
  // Star chart card (preview, Dec 23, 2026): replaces the passport preview when a saved star snapshot exists; otherwise the passport preview stays.
  if (graph) return LANDING_HERO_CSS + HOME_GRAPH_CSS + '<div class="lx-split">' + tile1 + homeGraphTileHtml(graph) + "</div>";
  const tile2 = pass ? '<section class="lx-show" aria-label="Live Trust Passport preview">' + pass + "</section>" : "";
  return LANDING_HERO_CSS + '<div class="lx-split">' + tile1 + tile2 + "</div>";
}

// Keyboard support for the avatar chips (labels are clickable without script). Tiny, vanilla.
export const LANDING_HERO_JS = "(function(){var c=document.querySelectorAll('.lx-chip');for(var i=0;i<c.length;i++){c[i].addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();var r=document.getElementById(this.getAttribute('for'));if(r){r.checked=true}}})}var im=document.querySelectorAll('.lx-pass img');for(var j=0;j<im.length;j++){im[j].addEventListener('error',function(){var s=this.getAttribute('src')||'';var m=s.match(/\\/a\\/(\\d+)\\//);if(m&&s.indexOf('crest.svg')<0)this.src='/a/'+m[1]+'/crest.svg?size=320'})}})();";
