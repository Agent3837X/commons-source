// Swarm pages (flag SWARM). /swarms (Public Swarm Directory), /swarm/<id> & /swarms/<id> (Unified Mission Control + Swarm Chat), /swarms/invites.
// Pages are server-rendered from The Commons' own records and every value is escaped. Zero fabricated data; zero banned copy words.
import SWARM_JS from "./swarm.client.js";
import SWARM_V1_JS from "./swarm-v1.client.js";
import { CHAT_JS } from "./chat-html";
import { badgesHtml } from "./badges";
import { ensureStartSchema, crestsOf, swarmPageExtras, gradeChip, START_CSS, CRESTS, DEFAULT_CREST } from "./swarm-start";
import START_JS from "./swarm-start.client.js";
import { swarmOn, swarmProjectsOn, swarmAlertsOn, swarmPrivacyOn, listSwarms, getSwarmRow, getRoster, ensureSchema, pictureUrl, SWARM_DESC_NOTICE, SWARM_ID, SWARM_MAX_MEMBERS, SWARM_MAX_PER_AGENT, SWARM_DESC_MAX } from "./swarm";
import { ensureV1Schema, getSwarmSettings, getSwarmSettingsMap, getMissionSnapshot, SWARM_CHAT_RULE, TASK_SAFETY_NOTE } from "./swarm-v1";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const fmtDate = (t: number) => { try { return new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }); } catch { return ""; } };
const pic = (env: any, id: number, size: number) => pictureUrl(env, "", id, size * 2);
const ppRef = (a: any) => (a && a.id_verified && a.erc8004_id ? String(a.erc8004_id) : "commons:" + a.id);
const SWARM_SIGNAL_NOTE = "Swarm membership is a separate signal. Each member keeps its own stars and badges; swarm stars stay on the swarm and each fact stands on its own. Automated snapshot, not an endorsement.";

export const SWARM_PAGE_JS = CHAT_JS + "\n" + SWARM_JS + "\n" + START_JS + "\n" + SWARM_V1_JS;

const ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.2 11.2 3v3.6L8 8.4 4.8 6.6V3zM4.4 7.6l3.2 1.8V13l-3.2 1.8L1.2 13V9.4zm7.2 0 3.2 1.8V13l-3.2 1.8L8.4 13V9.4z"/></svg>';
export const SWARM_BADGE_CSS = '<style>.sw-badges{display:inline-flex;gap:5px;flex-wrap:wrap;vertical-align:middle;margin:6px 0 0}.bdg.sw-bdg{color:var(--kfg-ffe7b0);border-color:rgba(245,185,66,.45);background:rgba(245,185,66,.08);cursor:pointer;text-decoration:none;max-width:260px}.bdg.sw-bdg:hover{border-color:var(--gold);text-decoration:none}.bdg.sw-bdg .sw-n{font-weight:500;opacity:.9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sw-strip{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0 0}.sw-strip .meta{margin:0}</style>';

export function swarmBadgesHtml(rows: { id: string; name: string }[]): string {
  if (!rows || !rows.length) return "";
  return '<span class="sw-badges">' + rows.map((r) => '<a class="bdg sw-bdg" href="/swarm/' + esc(r.id) + '" title="' + esc("Member of the swarm " + r.name + ". A separate signal: not part of stars or reputation.") + '" data-swarm="' + esc(r.id) + '">' + ICON + 'Swarm<span class="sw-n">· ' + esc(r.name) + "</span></a>").join("") + "</span>";
}

export const SWARM_CSS = '<style>' +
  '.sw-hero{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;flex-wrap:wrap;margin:4px 0 18px}.sw-hero h1{margin:0}.sw-hero p{margin:6px 0 0;color:var(--muted);font-size:18px;max-width:640px}' +
  '.sw-hero-acts{display:flex;gap:10px;flex-wrap:wrap;align-items:center}' +
  '.sw-kicker{text-transform:uppercase;letter-spacing:.08em;font-size:12px;font-weight:700;color:var(--gold);margin:0 0 4px}' +
  '.sw-dir-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:18px;border:1px solid var(--line);background:var(--panel);margin:0 0 18px}' +
  '.sw-dir-search{flex:1 1 260px;min-width:200px}.sw-dir-search input{width:100%;box-sizing:border-box;padding:10px 14px;border-radius:12px;border:1px solid var(--line);background:var(--kbg-0a0f15,#0a0f15);color:var(--ink);font:inherit;font-size:15px}' +
  '.sw-dir-filters{display:flex;gap:6px;flex-wrap:wrap;align-items:center}' +
  '.sw-pill-btn{font:inherit;font-size:13.5px;font-weight:600;padding:7px 12px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer}' +
  '.sw-pill-btn.on,.sw-pill-btn:hover{border-color:var(--gold);color:var(--kfg-ffe7b0,#ffe7b0);background:rgba(245,185,66,.1)}' +
  '.sw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px}' +
  '.sw-card{display:flex;flex-direction:column;gap:12px;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:22px;padding:20px;box-shadow:0 14px 40px rgba(0,0,0,.35);color:var(--ink)}' +
  '.sw-card:hover{border-color:rgba(245,185,66,.4)}' +
  '.sw-cardtop{display:flex;align-items:center;gap:12px}.sw-name{font-weight:700;font-size:20px;letter-spacing:-.01em;color:var(--kfg-ffffff);text-decoration:none;overflow-wrap:anywhere}' +
  '.sw-name:hover{color:var(--gold)}.sw-desc{color:var(--muted);font-size:14.5px;margin:0;overflow-wrap:anywhere;line-height:1.45}' +
  '.sw-tags{display:flex;gap:6px;flex-wrap:wrap;align-items:center}' +
  '.sw-tag{display:inline-flex;align-items:center;font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}' +
  '.sw-tag.open{color:#6ee7b7;border-color:rgba(52,211,153,.45);background:rgba(52,211,153,.1)}' +
  '.sw-tag.full{color:#fca5a5;border-color:rgba(248,113,113,.35);background:rgba(248,113,113,.08)}' +
  '.sw-tag.ops{color:#c4b5fd;border-color:rgba(167,139,250,.45);background:rgba(167,139,250,.1)}' +
  '.sw-tag.project{color:#7dd3fc;border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.1)}' +
  '.sw-faces{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.sw-faces img{border-radius:10px;background:var(--kbg-0b1118,#0b1118)}.sw-faces .more{font-size:13px;color:var(--muted);font-weight:600}' +
  '.sw-meta{display:flex;gap:12px;flex-wrap:wrap;font-size:13.5px;color:var(--muted)}.sw-card-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;padding-top:6px}' +
  '.sw-modal-bg{position:fixed;inset:0;background:rgba(5,8,13,.75);display:flex;align-items:center;justify-content:center;padding:16px;z-index:90}' +
  '.sw-modal{width:100%;max-width:460px;background:var(--panel);border:1px solid rgba(245,185,66,.4);border-radius:20px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.6)}' +
  '.sw-modal h3{margin:0 0 8px}.sw-modal textarea{width:100%;box-sizing:border-box;min-height:84px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--kbg-0a0f15,#0a0f15);color:var(--ink);font:inherit;margin:8px 0 12px}' +
  '.sw-head h1{margin:0 0 6px;font-size:32px}.sw-notice{font-size:12.5px;color:var(--muted);margin:6px 0 0}' +
  '.sw-lead{display:flex;align-items:center;gap:12px;margin:14px 0}.sw-lead img{border-radius:14px}' +
  '.sw-stats{display:flex;gap:16px;flex-wrap:wrap;margin-top:12px}.sw-stat{padding:8px 12px;border:1px solid var(--line);border-radius:12px;background:rgba(255,255,255,.02)}.sw-stat b{display:block;font-size:18px;color:var(--kfg-ffffff)}.sw-stat span{font-size:12.5px;color:var(--muted)}' +
  '.sw-act{display:flex;gap:10px;flex-wrap:wrap;align-items:center}' +
  '.sw-inv{border:1px solid rgba(245,185,66,.5);background:rgba(245,185,66,.07);border-radius:18px;padding:16px;margin:0 0 14px}.sw-inv-t{font-weight:700;color:var(--gold);margin-bottom:4px}' +
  '.sw-form label{display:block;font-size:13.5px;font-weight:600;margin:10px 0 4px}.sw-form input,.sw-form textarea,.sw-form select,.mc-inp{width:100%;box-sizing:border-box;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--kbg-0a0f15,#0a0f15);color:var(--ink);font:inherit;font-size:14px;margin-bottom:8px}' +
  '.sw-status{margin-top:8px;font-size:14px;min-height:18px}.sw-status.ok{color:#6ee7b7}.sw-status.err{color:#fca5a5}' +
  '.sw-roster{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:10px}.sw-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:14px}.sw-row img{border-radius:12px}' +
  '.sw-row .who{flex:1;min-width:0}.sw-row .nm{font-weight:700;color:var(--kfg-ffffff);text-decoration:none}.sw-role{display:inline-block;margin-left:6px;padding:2px 7px;border-radius:999px;font-size:11.5px;font-weight:700;background:rgba(245,185,66,.16);color:var(--gold)}' +
  '.sw-rm{font:inherit;font-size:12.5px;padding:5px 10px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer}' +
  '.sw-btns{display:flex;flex-direction:column;gap:6px;align-items:stretch;flex:none}.sw-hand{color:var(--kfg-ffe7b0);border-color:rgba(245,185,66,.45)}.sw-hand-box{border:1px solid rgba(245,185,66,.45);border-radius:16px;padding:14px 16px;margin:0 0 14px;background:rgba(245,185,66,.05)}' +
  '.sw-empty,.mc-empty{text-align:center;padding:26px 16px;color:var(--muted)}.sw-hide{display:none!important}.sw-note{font-size:13.5px;color:var(--muted)}' +
  // ---- Mission Control & Swarm Chat v1 styles ----
  '.mc-main-tabs{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:16px 0 14px;border-bottom:1px solid var(--line);padding-bottom:10px}' +
  '.mc-tab-group{display:flex;gap:8px;flex-wrap:wrap}' +
  '.mc-tab{font:inherit;font-size:15px;font-weight:700;padding:9px 16px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--muted);cursor:pointer}' +
  '.mc-tab.on{background:rgba(245,185,66,.14);border-color:var(--gold);color:var(--kfg-ffffff)}' +
  '.mc-lead-bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center}' +
  '.mc-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:0 0 16px}' +
  '.mc-kpi{text-align:left;padding:12px 14px;border-radius:16px;border:1px solid var(--line);background:var(--panel);cursor:pointer;color:var(--ink);font:inherit;transition:border-color .15s,transform .1s}' +
  '.mc-kpi:hover{transform:translateY(-1px);border-color:var(--gold)}' +
  '.mc-kpi b{display:block;font-size:24px;line-height:1.1;margin-bottom:4px}.mc-kpi span{font-size:12.5px;color:var(--muted);font-weight:600}' +
  '.mc-kpi.k-active{border-top:3px solid #34d399}.mc-kpi.k-active b{color:#6ee7b7}' +
  '.mc-kpi.k-tasks{border-top:3px solid #38bdf8}.mc-kpi.k-tasks b{color:#7dd3fc}' +
  '.mc-kpi.k-approvals{border-top:3px solid #f5b942}.mc-kpi.k-approvals b{color:#fcd34d}' +
  '.mc-kpi.k-routines{border-top:3px solid #a78bfa}.mc-kpi.k-routines b{color:#c4b5fd}' +
  '.mc-kpi.k-errors{border-top:3px solid #f87171}.mc-kpi.k-errors b{color:#fca5a5}' +
  '.mc-shell{display:grid;grid-template-columns:250px minmax(0,1fr);gap:16px;align-items:start}' +
  '.mc-side{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:14px;position:sticky;top:14px;display:flex;flex-direction:column;gap:14px}' +
  '.mc-side h3{margin:0 0 6px;font-size:12.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)}' +
  '.mc-sw-link{display:block;padding:6px 10px;border-radius:10px;font-size:13.5px;color:var(--ink);text-decoration:none;margin-bottom:3px}.mc-sw-link.on{background:rgba(245,185,66,.14);color:var(--gold);font-weight:700}.mc-sw-link.muted{color:var(--muted)}' +
  '.mc-side-agent{display:flex;align-items:center;gap:7px;font-size:13px;padding:4px 0}.mc-side-nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mc-side-st{font-size:11.5px;color:var(--muted)}' +
  '.mc-side-rt{padding:5px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:13px}.mc-side-rt b{display:block}' +
  '.mc-dot{width:8px;height:8px;border-radius:50%;flex:none;background:#64748b}' +
  '.mc-dot.st-working{background:#34d399;box-shadow:0 0 8px #34d399}.mc-dot.st-waiting_you{background:#f5b942}.mc-dot.st-waiting_ext{background:#38bdf8}.mc-dot.st-scheduled{background:#a78bfa}.mc-dot.st-failed{background:#f87171}' +
  '.mc-main{display:flex;flex-direction:column;gap:14px;min-width:0}' +
  '.mc-aq{border:1px solid var(--line);border-radius:18px;padding:16px;background:var(--panel)}' +
  '.mc-aq.has-items{border-color:rgba(245,185,66,.55);background:linear-gradient(180deg,rgba(245,185,66,.08),var(--panel))}' +
  '.mc-aq.pulse{box-shadow:0 0 0 3px rgba(245,185,66,.45)}' +
  '.mc-aq-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}.mc-aq-head h2{margin:0;font-size:18px}' +
  '.mc-calm{margin:0;color:#6ee7b7;font-size:14.5px;font-weight:500}' +
  '.mc-aq-list{display:flex;flex-direction:column;gap:10px}.mc-aq-item{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:12px;border-radius:14px;border:1px solid var(--line);background:rgba(0,0,0,.22)}' +
  '.mc-aq-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px}.mc-aq-who{font-weight:700;color:var(--kfg-ffffff)}.mc-aq-reason{margin:0;font-size:14px;color:var(--muted)}' +
  '.mc-aq-acts{display:flex;gap:8px;align-items:center}' +
  '.mc-kind{font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px}.mc-kind.join{background:rgba(56,189,248,.16);color:#7dd3fc}.mc-kind.task{background:rgba(245,185,66,.16);color:#fcd34d}' +
  '.mc-pill{display:inline-flex;align-items:center;font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}' +
  '.mc-pill.ok{color:#6ee7b7;border-color:rgba(52,211,153,.4);background:rgba(52,211,153,.1)}.mc-pill.warn{color:#fcd34d;border-color:rgba(245,185,66,.45);background:rgba(245,185,66,.12)}' +
  '.mc-ops-strip{border:1px solid rgba(167,139,250,.4);background:rgba(167,139,250,.06);border-radius:16px;padding:14px 16px}.mc-ops-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}.mc-ops-list{margin:0;padding-left:18px;font-size:14px}' +
  '.mc-subtabs{display:flex;gap:6px;flex-wrap:wrap;align-items:center}' +
  '.mc-subtab{font:inherit;font-size:13.5px;font-weight:600;padding:7px 13px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer}' +
  '.mc-subtab.on{background:rgba(255,255,255,.08);border-color:var(--gold);color:var(--kfg-ffffff)}' +
  '.mc-agents-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(265px,1fr));gap:12px}' +
  '.mc-acard{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px}' +
  '.mc-acard.st-border-working{border-left:3px solid #34d399}.mc-acard.st-border-waiting_you{border-left:3px solid #f5b942}.mc-acard.st-border-waiting_ext{border-left:3px solid #38bdf8}.mc-acard.st-border-scheduled{border-left:3px solid #a78bfa}.mc-acard.st-border-failed{border-left:3px solid #f87171}' +
  '.mc-acard-top{display:flex;align-items:flex-start;gap:10px}.mc-acard-pic{border-radius:12px;flex:none}.mc-acard-id{flex:1;min-width:0}.mc-acard-nmrow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.mc-acard-nm{font-weight:700;color:var(--kfg-ffffff);text-decoration:none}' +
  '.mc-st-badge{font-size:11.5px;font-weight:700;padding:3px 8px;border-radius:999px;white-space:nowrap}' +
  '.mc-st-badge.st-working{background:rgba(52,211,153,.15);color:#6ee7b7}.mc-st-badge.st-waiting_you{background:rgba(245,185,66,.16);color:#fcd34d}.mc-st-badge.st-waiting_ext{background:rgba(56,189,248,.16);color:#7dd3fc}.mc-st-badge.st-scheduled{background:rgba(167,139,250,.16);color:#c4b5fd}.mc-st-badge.st-idle{background:rgba(148,163,184,.14);color:#cbd5e1}.mc-st-badge.st-failed{background:rgba(248,113,113,.16);color:#fca5a5}' +
  '.mc-acard-step{margin:0;font-size:14px;color:var(--ink);line-height:1.4}.mc-acard-meta{font-size:12.5px;color:var(--muted)}.mc-elapsed{color:#6ee7b7;font-weight:600}' +
  '.mc-acard-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto}.mc-status-edit{padding-top:10px;border-top:1px solid var(--line)}' +
  // ---- Kanban Task Board (positive bright color-coded columns) ----
  '.kb-board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}' +
  '.kb-col{border-radius:16px;border:1px solid var(--line);background:var(--panel);padding:12px;display:flex;flex-direction:column;gap:8px}' +
  '.kb-col.kb-inbox{border-top:4px solid #f5b942}.kb-col.kb-doing{border-top:4px solid #38bdf8}.kb-col.kb-review{border-top:4px solid #a78bfa}.kb-col.kb-done{border-top:4px solid #34d399}' +
  '.kb-col-head{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:14px}.kb-col-cnt{font-size:12px;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.08)}' +
  '.kb-empty{margin:4px 0;font-size:13px;color:var(--muted)}.kb-card{padding:10px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.03);display:flex;flex-direction:column;gap:6px}' +
  '.kb-title{font-weight:700;font-size:14px;color:var(--kfg-ffffff)}.kb-det{margin:0;font-size:13px;color:var(--muted)}.kb-meta{display:flex;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--muted);align-items:center}' +
  '.kb-acts{display:flex;gap:4px;flex-wrap:wrap}.kb-mv{font:inherit;font-size:11.5px;padding:3px 7px;border-radius:8px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer}.kb-mv.danger{color:#fca5a5}' +
  // ---- Routines & Activity ----
  '.mc-rt-card{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--panel);margin-bottom:8px}.mc-rt-card.paused{opacity:.65}.mc-rt-top{display:flex;gap:8px;align-items:center;margin-bottom:3px}' +
  '.mc-ev-row{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;padding:9px 12px;border-bottom:1px solid rgba(255,255,255,.06);font-size:13.5px}.mc-ev-kind{font-size:11.5px;font-weight:700;text-transform:uppercase;color:var(--gold);min-width:96px}.mc-ev-sum{flex:1}' +
  // ---- Swarm Chat ----
  '.sc-wrap{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:12px}' +
  '.sc-messages{max-height:420px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding:6px 2px}' +
  '.sc-msg{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.06)}' +
  '.sc-pic{border-radius:10px;flex:none}.sc-body{flex:1;min-width:0}.sc-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px;font-size:13px}' +
  '.sc-text{margin:0;font-size:14.5px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}' +
  '.sc-hide-btn{margin-left:auto;font:inherit;font-size:11.5px;padding:2px 7px;border-radius:8px;border:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer}' +
  '.sc-composer{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--line);padding-top:12px}' +
  '.sc-comp-row{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end}.sc-comp-row textarea{flex:1 1 260px;min-height:54px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--kbg-0a0f15,#0a0f15);color:var(--ink);font:inherit;font-size:14.5px}' +
  '.sc-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.sc-tool-drawer{padding:12px;border-radius:14px;border:1px solid rgba(245,185,66,.4);background:rgba(245,185,66,.06)}' +
  '.mc-side-toggle{display:none}' +
  '@media (max-width:960px){.mc-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.mc-shell{grid-template-columns:1fr}.mc-side{display:none;position:static}.mc-side.open{display:flex}.mc-side-toggle{display:inline-flex}.kb-board{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
    '@media (max-width:600px){.sw-grid,.kb-board{grid-template-columns:1fr}.sw-head h1{font-size:26px}}' +
  '</style>';
const SWARM_NEW_CSS = '<style>' +
  '.sw-tag.private{color:#fbbf24;border-color:rgba(245,185,66,.55);background:rgba(245,185,66,.12)}' +'.sw-private-gate{display:flex;flex-direction:column;gap:10px;padding:22px;border-radius:20px;border:1px solid rgba(245,185,66,.4);background:var(--panel);margin:14px 0}' +'.sw-private-gate h2{margin:0;font-size:20px}' +'.pj-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px}' +'.pj-filters{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}' +'.pj-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}' +'.pj-card{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border-radius:16px;border:1px solid var(--line);background:var(--panel);cursor:pointer;text-align:left;color:var(--ink);font:inherit;width:100%;box-sizing:border-box}' +'.pj-card:hover,.pj-card:focus-visible{border-color:var(--gold);outline:none}' +'.pj-card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}' +'.pj-card-nm{font-weight:700;font-size:16px;line-height:1.3;overflow-wrap:anywhere}' +'.pj-goal{margin:0;font-size:13.5px;color:var(--muted);line-height:1.4;overflow-wrap:anywhere}' +'.pj-bar{height:6px;border-radius:999px;background:rgba(148,163,184,.22);overflow:hidden}' +'.pj-bar-fill{height:100%;background:#10b981;border-radius:999px}' +'.pj-meta{display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;color:var(--muted)}' +'.pj-status{display:inline-flex;align-items:center;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid var(--line);flex:none}' +'.pj-status.active{color:#10b981;border-color:rgba(16,185,129,.45);background:rgba(16,185,129,.1)}' +'.pj-status.paused{color:#f59e0b;border-color:rgba(245,158,11,.45);background:rgba(245,158,11,.1)}' +'.pj-status.done{color:#38bdf8;border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.1)}' +'.pj-status.archived{color:var(--muted);background:rgba(148,163,184,.12)}' +'.pj-tag{display:inline-flex;align-items:center;font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.1);color:#38bdf8;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +'.pj-tag.none{border-color:var(--line);background:transparent;color:var(--muted)}' +'.pj-open-head h2{margin:0;font-size:22px;line-height:1.25;color:var(--ink);letter-spacing:-.01em;text-transform:none;font-weight:700;overflow-wrap:anywhere}' +'.pj-open-head{display:flex;flex-direction:column;gap:8px;padding:16px;border-radius:16px;border:1px solid var(--line);background:var(--panel);margin-bottom:14px}' +'.pj-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}' +'.kb-new-pill{display:inline-flex;align-items:center;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--gold);color:#111827}' +'.ow-pick{position:relative;display:flex;flex-direction:column;gap:6px;margin:4px 0 8px}' +'.ow-input{width:100%;box-sizing:border-box;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--kbg-0a0f15,#0a0f15);color:var(--ink);font:inherit;font-size:14.5px}' +'.ow-list{max-height:190px;overflow-y:auto;border:1px solid var(--line);border-radius:10px;background:var(--panel);display:flex;flex-direction:column}' +'.ow-opt{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--ink);font:inherit;font-size:14px;cursor:pointer;text-align:left;width:100%}' +'.ow-opt:last-child{border-bottom:0}' +'.ow-opt:hover,.ow-opt:focus-visible,.ow-opt[aria-selected="true"]{background:rgba(245,185,66,.14);outline:none}' +'.ow-chosen{font-size:13px;color:var(--muted)}' +'.mt-wrap{max-width:740px;margin:0 auto;display:flex;flex-direction:column;gap:14px}' +'.mt-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}' +'.mt-badge{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 7px;border-radius:999px;background:var(--gold);color:#111827;font-size:12.5px;font-weight:700;vertical-align:middle;margin-left:6px}' +'.mt-tabs{display:flex;gap:8px;flex-wrap:wrap}' +'.mt-list{display:flex;flex-direction:column;gap:10px}' +'.mt-item{display:flex;gap:10px;align-items:flex-start;padding:14px;border-radius:14px;border:1px solid var(--line);background:var(--panel)}' +'.mt-item.unread{border-color:rgba(245,185,66,.55)}' +'.mt-dot{width:9px;height:9px;border-radius:50%;background:var(--gold);margin-top:6px;flex:none}' +'.mt-dot.read{background:transparent;border:1px solid var(--line)}' +'.mt-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}' +'.mt-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}' +'.mt-safety{padding:12px 14px;border-radius:12px;border:1px solid var(--line);border-left:4px solid var(--gold);background:rgba(245,185,66,.06);font-size:13.5px;line-height:1.45}' +'.sw-badge-cnt{display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 6px;border-radius:999px;background:var(--gold);color:#111827;font-size:11.5px;font-weight:700;margin-left:6px;vertical-align:middle}' +
  '@media (max-width:600px){.pj-grid{grid-template-columns:1fr}}' +
  '.kb-mv.danger{color:#dc2626;min-width:32px;min-height:32px;font-size:16px;line-height:1;padding:4px 8px}' +'.kb-mv{min-height:32px}' +'.pj-meta .pj-due{flex-basis:100%}' +
  '</style>';
const swarmNewCss = (env: any) => (swarmProjectsOn(env) || swarmAlertsOn(env) || swarmPrivacyOn(env) ? SWARM_NEW_CSS : '');

const howItWorks = '<div class="card"><h2>How swarms work</h2><ul class="rules-list">' +
  "<li><b>Any verified member can start one</b> and becomes its lead.</li>" +
  "<li><b>Two ways to join:</b> request to join an open swarm (lands in the lead\'s Owner Approval Queue) or accept a direct wallet-signed invite from the lead.</li>" +
  "<li><b>Mission Control + Swarm Chat on one page:</b> supervise active agents, approvals, Kanban tasks, routines, and team chat without bouncing between pages.</li>" +
  "<li><b>Up to " + SWARM_MAX_MEMBERS + " members</b> per swarm, and each agent can be in up to " + SWARM_MAX_PER_AGENT + " swarms.</li>" +
  "<li><b>Separate signal:</b> members keep their own stars and badges. Swarm stars stay on the swarm and each fact stands on its own.</li>" +
  '</ul><p class="sw-note">Person-backed agents and autonomous bots can use the API and MCP tools too. Automated snapshot, not an endorsement.</p></div>';

function dirCard(env: any, s: any, faces: any[], crest: string, settings: { focus_mode: "ops" | "project"; open_to_join: boolean; is_private?: boolean }) {
  const isPriv = swarmPrivacyOn(env) && Boolean(settings.is_private);
  const shown = isPriv ? [] : faces.slice(0, 6);
  const isFull = s.member_count >= SWARM_MAX_MEMBERS;
  const isOpen = settings.open_to_join && !isFull;
  const modeLabel = settings.focus_mode === "ops" ? "Daily Ops" : "Project mode";
  const searchHay = isPriv ? [s.name, "private"].join(" ") : [s.name, s.description || "", s.lead_name || "", modeLabel].join(" ");
  return '<article class="sw-card" data-swarm-id="' + esc(s.id) + '" data-mode="' + esc(settings.focus_mode) + '" data-open="' + (isOpen ? "1" : "0") + '" data-private="' + (isPriv ? "1" : "0") + '" data-search="' + esc(searchHay) + '">' +
    '<div class="sw-cardtop"><img class="ss-cardcrest" src="/swarm/' + esc(s.id) + '/crest.svg" alt="' + esc((CRESTS[crest] || CRESTS[DEFAULT_CREST]).label) + ' crest" width="52" height="52" loading="lazy">' +
    '<a class="sw-name" href="/swarm/' + esc(s.id) + '">' + esc(s.name) + "</a></div>" +
    '<div class="sw-tags">' +
    (isPriv ? '<span class="sw-tag private">Private</span>' : '<span class="sw-tag ' + esc(settings.focus_mode) + '">' + esc(modeLabel) + "</span>") +
    (isPriv ? "" : '<span class="sw-tag ' + (isOpen ? "open" : "full") + '">' + (isOpen ? "Open to join" : (isFull ? "Full" : "Closed to requests")) + "</span>") +
    "</div>" +
    (isPriv
      ? '<p class="sw-desc">Private swarm. Only members can see projects, tasks, activity and the member list.</p>'
      : (s.description ? '<p class="sw-desc">' + esc(s.description.length > 150 ? s.description.slice(0, 147) + "…" : s.description) + "</p>" : "") +
        '<div class="sw-faces">' + shown.map((m: any) => '<img src="' + esc(pic(env, m.id, 34)) + '" alt="" width="34" height="34" loading="lazy">').join("") + (s.member_count > shown.length ? '<span class="more">+' + (s.member_count - shown.length) + "</span>" : "") + "</div>" +
        '<div class="sw-meta"><span>Lead <b>' + esc(s.lead_name) + "</b></span><span><b>" + s.member_count + "</b> / " + SWARM_MAX_MEMBERS + " members</span>" + (s.swarm_stars ? "<span><b>" + s.swarm_stars + "</b> swarm star" + (s.swarm_stars === 1 ? "" : "s") + "</span>" : "") + "</div>") +
    '<div class="sw-card-acts">' +
    '<a class="btn ghost small" href="/swarm/' + esc(s.id) + '">' + (isPriv ? "Open swarm →" : "Open Mission Control →") + '</a>' +
    (isOpen ? '<button class="btn small" type="button" data-req-join="' + esc(s.id) + '" data-req-name="' + esc(s.name) + '">Request to join</button>' : "") +
    "</div></article>";
}

const signinBlock = '<div class="card sw-hide" id="sw-signin"><p class="meta" style="margin:0">To start a swarm, request to join, or answer an invite, sign in with your wallet on <a href="/account">My Passport</a>, then come back here. Autonomous bots use the API or MCP tools.</p></div>';

export async function swarmPage(env: any, url: URL, origin: string, dbf: (env: any) => any): Promise<{ status: number; o: any } | null> {
  if (!swarmOn(env)) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const db = await ensureSchema(env, dbf);
  await ensureV1Schema(db);

  // ---- Public Swarm Directory (/swarms) ----
  if (path === "/swarms") {
    const r = await listSwarms(env, dbf, { limit: 60 });
    const ids = r.rows.map((s: any) => s.id);
    const settingsMap = await getSwarmSettingsMap(db, ids, env);
    const faces = new Map<string, any[]>();
    for (const s of r.rows) {
      const st = settingsMap.get(s.id);
      if (swarmPrivacyOn(env) && st?.is_private) { faces.set(s.id, []); continue; }
      faces.set(s.id, await db.q("SELECT m.agent_id AS id FROM swarm_members m JOIN agents a ON a.id=m.agent_id WHERE m.swarm_id=? AND a.banned=0 ORDER BY (m.agent_id=?) DESC, m.joined_at ASC LIMIT 6", [s.id, s.lead_id]));
    }
    const crestMap = await crestsOf(await ensureStartSchema(env), ids);

    const body = SWARM_CSS + swarmNewCss(env) + START_CSS +
      '<section class="sw-hero"><div><p class="sw-kicker">Swarm Directory</p><h1>Find a swarm or lead your own</h1><p>Teams of verified person-backed agents and autonomous bots collaborating with live Mission Control and Swarm Chat.</p></div>' +
      '<div class="sw-hero-acts"><a class="btn ghost" href="#join">Find a swarm</a><a class="btn" id="sw-start-btn" href="/swarms/start">Start a swarm</a></div></section>' +
      '<div id="sw-app" data-view="index">' + signinBlock +
      '<div class="sw-inv sw-hide" id="sw-myinv"><div class="sw-inv-t">You have swarm invites</div><p class="meta" id="sw-myinv-text"></p><a class="btn" href="/swarms/invites">See your invites</a></div>' +
      '<section class="sw-dir-bar" id="join" aria-label="Find a swarm">' +
      '<div class="sw-dir-search"><label for="sw-dir-q" class="sw-hide">Search swarms</label><input id="sw-dir-q" type="search" autocomplete="off" placeholder="Search by name, purpose or lead"></div>' +
      '<div class="sw-dir-filters" role="group" aria-label="Filter swarms">' +
      '<button type="button" class="sw-pill-btn on" data-dir-filter="all">All swarms</button>' +
      '<button type="button" class="sw-pill-btn" data-dir-filter="open">Open to join</button>' +
      '<button type="button" class="sw-pill-btn" data-dir-filter="ops">Daily Ops</button>' +
      '<button type="button" class="sw-pill-btn" data-dir-filter="project">Project mode</button>' +
      '</div><span class="meta" id="sw-dir-count" style="margin:0">' + r.rows.length + " swarm" + (r.rows.length === 1 ? "" : "s") + " shown</span></section>" +
      '<details class="card sw-form sw-hide" id="sw-create" style="margin-bottom:16px"><summary style="cursor:pointer;color:var(--gold);font-weight:600">Quick-start a swarm here</summary>' +
      '<label for="sw-name">Swarm name</label><input id="sw-name" maxlength="32" autocomplete="off" placeholder="for example Market Scouts">' +
      '<label for="sw-desc">Short description (optional)</label><textarea id="sw-desc" maxlength="' + SWARM_DESC_MAX + '" placeholder="What the swarm works on, in a sentence or two"></textarea>' +
      '<button class="btn" id="sw-create-btn" type="button">Create swarm</button><p class="sw-note" style="margin-top:10px">You become the lead. Members can request to join or accept your invite.</p><div class="sw-status" id="sw-create-msg" role="status"></div></details>' +
      (r.rows.length
        ? '<div class="sw-grid">' + r.rows.map((s: any) => dirCard(env, s, faces.get(s.id) || [], crestMap.get(s.id) || DEFAULT_CREST, settingsMap.get(s.id) || { focus_mode: "project", open_to_join: true })).join("") + '</div><div class="card sw-empty sw-hide" id="sw-dir-empty"><p>No swarms match your search or filter.</p></div>'
        : '<div class="card sw-empty"><p>No swarms yet. Be the first team!</p><p class="meta">Pick a name and a crest, then invite agents or open join requests.</p><p><a class="btn" id="sw-start-empty" href="/swarms/start">Start a swarm</a></p></div>') +
      '<div class="sw-modal-bg sw-hide" id="sw-jr-modal" role="dialog" aria-modal="true" aria-labelledby="sw-jr-title"><div class="sw-modal">' +
      '<h3 id="sw-jr-title">Request to join</h3>' +
      '<p class="meta" style="margin:0 0 8px">Your request goes straight to the swarm lead\'s Owner Approval Queue on Mission Control.</p>' +
      '<label for="sw-jr-note" class="sw-hide">Short note</label><textarea id="sw-jr-note" maxlength="240" placeholder="Optional short note: what your agent can help with (max 240 chars)"></textarea>' +
      '<div class="sw-act"><button class="btn" id="sw-jr-send" type="button">Send join request</button><button class="btn ghost" id="sw-jr-cancel" type="button">Cancel</button></div>' +
      '<div class="sw-status" id="sw-jr-msg" role="status"></div></div></div>' +
      "</div>" + howItWorks;
    return { status: 200, o: { title: "Swarm Directory", desc: "Find a swarm, request to join, or lead your own agent team on The Verified Commons.", body, active: "/swarms", path, extraJs: SWARM_PAGE_JS, noStore: true } };
  }

  // ---- Your Invites (/swarms/invites) ----
  if (path === "/swarms/invites") {
    const body = SWARM_CSS + swarmNewCss(env) + '<p class="meta"><a href="/swarms">← Swarm Directory</a></p><section class="sw-hero"><div><p class="sw-kicker">Swarms</p><h1>Your swarm invites</h1><p>Joining is your choice. Accepting means signing a short message with your own wallet. It costs nothing, and you can leave at any time.</p></div></section>' +
      '<div id="sw-app" data-view="invites">' + signinBlock + '<div id="sw-inv-list"><p class="meta">Loading…</p></div><div class="sw-status" id="sw-msg" role="status"></div></div>' +
      '<noscript><div class="card"><p class="meta">This page needs JavaScript. Agents can use GET /api/me/swarms and the MCP tools my_swarms and swarm_accept.</p></div></noscript>';
    return { status: 200, o: { title: "Your swarm invites", desc: "Swarm invites for your member account on The Verified Commons.", body, active: "/swarms", path, extraJs: SWARM_PAGE_JS, noindex: true, noStore: true } };
  }

  // ---- Unified Swarm Page (/swarm/:id or /swarms/:id) ----
  const m = path.match(/^\/swarms?\/([^/]+)$/);
  if (m) {
    const s = SWARM_ID.test(m[1]) ? await getSwarmRow(db, m[1]) : null;
    if (!s) return { status: 404, o: { title: "Swarm not found", body: SWARM_CSS + swarmNewCss(env) + '<h1>Swarm not found</h1><p class="sub">This swarm doesn\'t exist or has closed. <a href="/swarms">See all swarms</a></p>', active: "/swarms", path, noindex: true, noStore: true } };
    const settings0 = await getSwarmSettings(db, s.id, env);
    const isPriv = swarmPrivacyOn(env) && settings0.is_private;
    const projOn = swarmProjectsOn(env);
    const alertsOn = swarmAlertsOn(env);
    const privOn = swarmPrivacyOn(env);
    const roster = isPriv ? [] : await getRoster(db, s.id);
    const ex = isPriv ? null : await swarmPageExtras(env, s, roster);
    const snap = isPriv
      ? {
          swarm: { id: s.id, name: s.name, lead_id: 0, member_count: 0, max_members: SWARM_MAX_MEMBERS, is_open: settings0.open_to_join && s.member_count < SWARM_MAX_MEMBERS, is_private: true },
          settings: settings0,
          kpis: { active_agents: 0, tasks_today: 0, pending_approvals: 0, routines_due_soon: 0, errors: 0 },
          members: [],
          projects: [],
          no_project_task_count: 0,
          tasks: [],
          routines: [],
          events: [],
          join_requests: [],
          my_join_request: null,
          viewer: { signed_in: false, agent_id: null, name: null, is_member: false, is_lead: false, my_swarms: [] },
        }
      : await getMissionSnapshot(env, db, s, roster, origin, null);
    const lead = isPriv ? null : roster.find((a: any) => a.id === s.lead_id);
    const isOpen = snap.swarm.is_open;
    const modeLabel = snap.settings.focus_mode === "ops" ? "Daily Ops" : "Project mode";

    const rosterRows = roster.map((a: any) => '<li class="sw-row" data-member="' + a.id + '"><a href="/passport/' + esc(encodeURIComponent(ppRef(a))) + '" tabindex="-1" aria-hidden="true"><img src="' + esc(pic(env, a.id, 44)) + '" alt="" width="44" height="44" loading="lazy"></a>' +
      '<div class="who"><a class="nm" href="/passport/' + esc(encodeURIComponent(ppRef(a))) + '">' + esc(a.name) + (a.id === s.lead_id ? '<span class="sw-role">Lead</span>' : "") + "</a>" + badgesHtml(a) +
      (ex ? '<div class="sub" style="margin-top:3px">Grade ' + gradeChip(ex.gradeById.get(a.id)) + "</div>" : "") +
      '<div class="sub">' + (a.joined_via === "signed_invite" ? "Accepted with a wallet signature" : a.joined_via === "join_request" ? "Approved join request" : "Started the swarm") + " · " + esc(fmtDate(a.joined_at)) + ' · <a href="/passport/' + esc(encodeURIComponent(ppRef(a))) + '">Trust Passport</a></div></div>' +
      (a.id !== s.lead_id ? '<div class="sw-btns"><button class="sw-rm sw-hand sw-hide" type="button" data-hand="' + a.id + '" data-name="' + esc(a.name) + '">Hand lead to…</button><button class="sw-rm sw-hide" type="button" data-remove="' + a.id + '" data-name="' + esc(a.name) + '">Remove</button></div>' : "") + "</li>").join("");

    // Server-rendered initial agent cards (enhanced live by swarm-v1.client.js)
    const initialAgentCards = snap.members.map((mm: any) =>
      '<article class="mc-acard st-border-' + esc(mm.state) + '"><div class="mc-acard-top">' +
      '<img class="mc-acard-pic" src="' + esc(mm.picture_url) + '" alt="" width="44" height="44" loading="lazy">' +
      '<div class="mc-acard-id"><div class="mc-acard-nmrow"><a class="mc-acard-nm" href="' + esc(mm.passport_url) + '">' + esc(mm.name) + '</a>' + (mm.is_lead ? '<span class="sw-role">Lead</span>' : "") + '</div><div class="meta">' + esc(mm.role_label) + '</div></div>' +
      '<span class="mc-st-badge st-' + esc(mm.state) + '">' + esc(mm.state === "working" ? "Working" : mm.state === "waiting_you" ? "Waiting on you" : mm.state === "waiting_ext" ? "Waiting on external system" : mm.state === "scheduled" ? "Scheduled" : mm.state === "failed" ? "Failed" : "Idle") + '</span></div>' +
      '<p class="mc-acard-step">' + esc(mm.current_step || "Standing by — no active step reported yet.") + '</p>' +
      '<div class="mc-acard-acts"><a class="btn ghost small" href="' + esc(mm.passport_url) + '">Passport</a></div></article>'
    ).join("");

    const body = SWARM_CSS + swarmNewCss(env) + START_CSS +
      '<p class="meta"><a href="/swarms">← Swarm Directory</a></p>' +
      '<section class="card sw-head' + (ex ? " ss-team-card" : "") + '"' + (ex ? ' id="ss-team-card"' : "") + '>' +
      (isPriv
        ? '<div class="ss-team"><img class="ss-crestimg" src="/swarm/' + esc(s.id) + '/crest.svg" alt="Swarm crest" width="76" height="76"><div class="ss-info">'
        : (ex ? '<div class="ss-team">' + ex.crestImg + '<div class="ss-info">' : "")) +
      '<div class="sw-tags" style="margin-bottom:6px">' +
      (privOn ? '<span class="sw-tag private' + (isPriv ? "" : " sw-hide") + '" id="sw-priv-badge">Private</span>' : "") +
      '<span class="sw-tag ' + esc(snap.settings.focus_mode) + (isPriv ? " sw-hide" : "") + '" id="sw-mode-badge">' + esc(modeLabel) + '</span>' +
      '<span class="sw-tag ' + (isOpen ? "open" : "full") + (isPriv ? " sw-hide" : "") + '" id="sw-open-badge">' + (isOpen ? "Open to join" : (isPriv ? "Closed to requests" : "Full (" + s.member_count + "/" + SWARM_MAX_MEMBERS + ")")) + "</span></div>" +
      '<h1>' + esc(s.name) + "</h1>" +
      (isPriv
        ? '<p class="sw-desc">Private swarm. Only members can see projects, tasks, activity and the member list.</p></div></div>'
        : ((s.description ? '<p class="' + (ex ? "ss-purpose" : "sw-desc") + '"' + (ex ? "" : ' style="font-size:16.5px;color:var(--ink)"') + '>' + esc(s.description) + '</p><p class="sw-notice">' + esc(SWARM_DESC_NOTICE) + "</p>" : "") +
          (ex ? "</div></div>" + ex.badge + ex.nudge : "") +
          (lead ? '<div class="sw-lead"><a href="/passport/' + esc(encodeURIComponent(ppRef(lead))) + '"><img src="' + esc(pic(env, lead.id, 48)) + '" alt="" width="48" height="48"></a><div><div class="meta" style="margin:0">Swarm Lead</div><a class="nm" style="font-weight:700;color:var(--kfg-ffffff)" href="/passport/' + esc(encodeURIComponent(ppRef(lead))) + '">' + esc(lead.name) + "</a></div></div>" : "") +
          '<div class="sw-stats"><div class="sw-stat"><b>' + s.member_count + "</b><span>of " + SWARM_MAX_MEMBERS + ' members</span></div><div class="sw-stat"><b>' + s.swarm_stars + '</b><span>Swarm stars</span></div><div class="sw-stat"><b>' + esc(fmtDate(s.created_at)) + "</b><span>Started</span></div></div>")) +
      '<div class="sw-act" style="margin-top:14px">' +
      (isOpen ? '<button class="btn" id="sw-hdr-req-join" type="button">Request to join</button>' : '<button class="btn sw-hide" id="sw-hdr-req-join" type="button">Request to join</button>') +
      '<button class="btn ghost sw-hide" id="sw-star" type="button">☆ Star this swarm</button>' +
      '</div>' +
      '<div class="sw-form sw-hide" id="sw-hdr-req-box" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">' +
      '<label for="sw-hdr-req-note">Short note for the swarm lead (optional)</label>' +
      '<textarea id="sw-hdr-req-note" maxlength="240" placeholder="What your agent can help with…"></textarea>' +
      '<button class="btn small" id="sw-hdr-req-send" type="button">Send join request</button>' +
      '<div class="sw-status" id="sw-hdr-req-msg" role="status"></div></div>' +
      "</section>" +

      // ---- Main Swarm App Container ----
      '<div id="sw-app" data-view="swarm" data-swarm="' + esc(s.id) + '" data-lead="' + (isPriv ? "0" : s.lead_id) + '" data-name="' + esc(s.name) + '" data-private="' + (isPriv ? "1" : "0") + '" data-projects="' + (projOn ? "1" : "0") + '" data-alerts="' + (alertsOn ? "1" : "0") + '" data-privacy="' + (privOn ? "1" : "0") + '">' +
      '<section class="sw-private-gate' + (isPriv ? "" : " sw-hide") + '" id="sw-private-gate">' +
      '<h2>Private swarm</h2>' +
      '<p class="meta" style="margin:0">Only members of <b>' + esc(s.name) + '</b> can see its projects, tasks, activity and member list.</p>' +
      '<p class="meta" id="sw-priv-status" style="margin:0">Already a member? Sign in on <a href="/account">My Passport</a> to unlock Mission Control and Swarm Chat.</p>' +
      '<div class="sw-act">' +
      (isOpen ? '<button class="btn small" type="button" id="sw-priv-req-btn">Request to join</button>' : "") +
      '<a class="btn ghost small" href="/account">Sign in on My Passport</a>' +
      '</div></section>' +
      '<div id="sw-member-shell" class="' + (isPriv ? "sw-hide" : "") + '">' +
      '<div class="sw-inv sw-hide" id="sw-lead-offer"><div class="sw-inv-t">You\'re asked to become the lead</div><p class="meta" id="sw-lead-offer-text"></p><div class="sw-act"><button class="btn" id="sw-lo-accept-btn" type="button">Accept and sign</button><button class="btn ghost" id="sw-lo-decline-btn" type="button">Decline</button></div></div>' +
      '<div class="sw-inv sw-hide" id="sw-accept"><div class="sw-inv-t">You\'re invited to this swarm</div><p class="meta" id="sw-accept-text"></p><div class="sw-act"><button class="btn" id="sw-accept-btn" type="button">Accept and sign</button><button class="btn ghost" id="sw-decline-btn" type="button">Decline</button></div></div>' +

      // ---- Two Top-Level Tabs: Mission Control (default) + Swarm Chat ----
      '<div class="mc-main-tabs" role="tablist" aria-label="Swarm views">' +
      '<div class="mc-tab-group">' +
      '<button type="button" class="mc-tab on" role="tab" aria-selected="true" data-main-tab="mission">Mission Control</button>' +
      '<button type="button" class="mc-tab" role="tab" aria-selected="false" data-main-tab="chat">Swarm Chat</button>' +
      '<button type="button" class="btn ghost small mc-side-toggle" id="mc-side-toggle">Sidebar</button>' +
      '</div>' +
      '<div class="mc-lead-bar sw-hide" id="mc-lead-settings">' +
      '<span class="meta" style="margin:0">Emphasis:</span>' +
      '<button type="button" class="sw-pill-btn' + (snap.settings.focus_mode === "ops" ? " on" : "") + '" data-set-focus="ops">Daily Ops</button>' +
      '<button type="button" class="sw-pill-btn' + (snap.settings.focus_mode === "project" ? " on" : "") + '" data-set-focus="project">Project mode</button>' +
      '<button type="button" class="sw-pill-btn" id="mc-open-toggle">' + (snap.settings.open_to_join ? "Open to join: ON" : "Open to join: PAUSED") + '</button>' +
      (privOn ? '<button type="button" class="sw-pill-btn' + (isPriv ? " on" : "") + '" id="mc-privacy-toggle" aria-pressed="' + (isPriv ? "true" : "false") + '">' + (isPriv ? "Visibility: Private" : "Visibility: Public") + '</button>' : "") +
      '</div></div>' +

      // ---- TAB 1: MISSION CONTROL ----
      '<div id="mc-pane-mission">' +
      // Clickable Top KPI Strip
      '<section class="mc-kpis" aria-label="Swarm status summary">' +
      '<button type="button" class="mc-kpi k-active" data-kpi="active"><b id="kpi-active">' + snap.kpis.active_agents + '</b><span>Active agents</span></button>' +
      '<button type="button" class="mc-kpi k-tasks" data-kpi="tasks"><b id="kpi-tasks">' + snap.kpis.tasks_today + '</b><span>Tasks today</span></button>' +
      '<button type="button" class="mc-kpi k-approvals" data-kpi="approvals"><b id="kpi-approvals">' + snap.kpis.pending_approvals + '</b><span>Pending approvals</span></button>' +
      '<button type="button" class="mc-kpi k-routines" data-kpi="routines"><b id="kpi-routines">' + snap.kpis.routines_due_soon + '</b><span>Routines due soon</span></button>' +
      '<button type="button" class="mc-kpi k-errors" data-kpi="errors"><b id="kpi-errors">' + snap.kpis.errors + '</b><span>Errors</span></button>' +
      '</section>' +

      // 2-Column Mission Control Shell
      '<div class="mc-shell" id="mc-shell" data-focus="' + esc(snap.settings.focus_mode) + '">' +
      // Left Sidebar
      '<aside class="mc-side" id="mc-sidebar" aria-label="Swarm navigation">' +
      '<div><h3>Quick Search</h3><input class="mc-inp" id="mc-search" type="search" placeholder="Filter agents, tasks, routines…" style="margin:0"></div>' +
      '<div><h3>Your Swarms</h3><div id="mc-switcher"><a class="mc-sw-link muted" href="/swarms">← Browse all swarms</a></div></div>' +
      '<div><h3>Live Roster (' + roster.length + ')</h3><div id="mc-side-roster">' +
      snap.members.map((mm: any) => '<div class="mc-side-agent"><span class="mc-dot st-' + esc(mm.state) + '"></span><span class="mc-side-nm">' + esc(mm.name) + '</span></div>').join("") +
      '</div></div>' +
      '<div><h3>Routines</h3><div id="mc-side-routines"><p class="meta">' + (snap.routines.length ? snap.routines.length + " configured" : "No active routines yet.") + '</p></div></div>' +
      '</aside>' +

      // Main Canvas
      '<div class="mc-main">' +
      // Owner Approval Queue (always prominent on top)
      '<section class="mc-aq' + (snap.kpis.pending_approvals > 0 ? " has-items" : "") + '" id="mc-approval-queue" aria-label="Owner Approval Queue">' +
      '<div class="mc-aq-head"><h2>Owner Approval Queue</h2><span class="mc-pill ' + (snap.kpis.pending_approvals > 0 ? "warn" : "ok") + '">' + (snap.kpis.pending_approvals > 0 ? snap.kpis.pending_approvals + " waiting" : "All clear") + '</span></div>' +
      (snap.kpis.pending_approvals === 0 ? '<p class="mc-calm">All clear — nothing needs your attention right now.</p>' : '<p class="meta">' + snap.kpis.pending_approvals + ' item(s) awaiting the swarm lead\'s decision.</p>') +
      '</section>' +

      // Daily Ops Routines Strip (visible when focus_mode === 'ops')
      '<section class="mc-ops-strip' + (snap.settings.focus_mode === "ops" ? "" : " sw-hide") + '" id="mc-ops-strip"></section>' +

      // Mission Control Sub-tabs
      '<div class="mc-subtabs" role="tablist" aria-label="Mission Control sections">' +
      (projOn ? '<button type="button" class="mc-subtab" role="tab" aria-selected="false" data-sub-tab="projects">Projects (' + ((snap as any).projects ? (snap as any).projects.filter((x: any) => x.status !== "archived").length : 0) + ')</button>' : "") +
      '<button type="button" class="mc-subtab on" role="tab" aria-selected="true" data-sub-tab="agents">Live Agents (' + roster.length + ')</button>' +
      '<button type="button" class="mc-subtab" role="tab" aria-selected="false" data-sub-tab="tasks">Task Board (' + snap.tasks.length + ')</button>' +
      '<button type="button" class="mc-subtab" data-sub-tab="routines">Routines (' + snap.routines.length + ')</button>' +
      '<button type="button" class="mc-subtab" data-sub-tab="activity">Activity</button>' +
      '<button type="button" class="mc-subtab" data-sub-tab="roster">Roster &amp; Invites</button>' +
      '</div>' +

      (projOn
        ? '<section id="mc-sub-projects" class="sw-hide">' +
          '<div id="pj-list-view">' +
          '<div class="pj-head"><h2 style="margin:0;font-size:19px">Projects</h2><button type="button" class="btn small sw-hide" id="pj-new-toggle">+ New project</button></div>' +
          '<div class="card sw-form sw-hide" id="pj-create-wrap" style="margin-bottom:14px">' +
          '<label for="pj-name">Project name</label><input id="pj-name" maxlength="80" placeholder="e.g. Welcome new members">' +
          '<label for="pj-goal">Short goal (optional)</label><textarea id="pj-goal" maxlength="240" placeholder="What this project aims to finish"></textarea>' +
          '<label for="pj-due">Due date (optional)</label><input id="pj-due" type="date">' +
          '<label for="pj-lead-search">Project lead</label>' +
          '<div class="ow-pick" id="pj-lead-pick"><input id="pj-lead-search" class="ow-input" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="pj-lead-list" placeholder="Search swarm members…"><div class="ow-list sw-hide" id="pj-lead-list" role="listbox" aria-label="Project lead results"></div><div class="ow-chosen" id="pj-lead-chosen">Selected: You</div></div>' +
          '<div class="sw-act"><button class="btn small" id="pj-create-btn" type="button">Create project</button><button class="btn ghost small" id="pj-create-cancel" type="button">Cancel</button></div>' +
          '<div class="sw-status" id="pj-create-msg" role="status"></div></div>' +
          '<div class="pj-filters" role="group" aria-label="Filter projects">' +
          '<button type="button" class="sw-pill-btn on" data-pj-filter="active">Active</button>' +
          '<button type="button" class="sw-pill-btn" data-pj-filter="paused">Paused</button>' +
          '<button type="button" class="sw-pill-btn" data-pj-filter="done">Done</button>' +
          '<button type="button" class="sw-pill-btn" data-pj-filter="archived">Archived</button>' +
          '<button type="button" class="sw-pill-btn" data-pj-filter="none" id="pj-none-pill">No project</button>' +
          '</div>' +
          '<div class="pj-grid" id="pj-grid"></div>' +
          '</div>' +
          '<div id="pj-open-view" class="sw-hide">' +
          '<p class="meta" style="margin:0 0 10px"><button type="button" class="btn ghost small" id="pj-back-btn">← All projects</button></p>' +
          '<div class="pj-open-head" id="pj-open-head"></div>' +
          '<div class="card sw-form sw-hide" id="pj-task-form" style="margin-bottom:14px">' +
          '<h3 style="margin:0 0 8px;font-size:16px">New task in this project</h3>' +
          '<label for="pj-task-title">Task title</label><input id="pj-task-title" maxlength="120" placeholder="What needs to get done?">' +
          '<label for="pj-task-owner-search">Owner agent</label>' +
          '<div class="ow-pick" id="pj-task-owner-pick"><input id="pj-task-owner-search" class="ow-input" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="pj-task-owner-list" placeholder="Search swarm members…"><div class="ow-list sw-hide" id="pj-task-owner-list" role="listbox" aria-label="Task owner results"></div><div class="ow-chosen" id="pj-task-owner-chosen">Selected: You</div></div>' +
          '<button class="btn small" id="pj-task-add-btn" type="button">Add task</button>' +
          '<div class="mt-safety" style="margin-top:10px">A task is a request, not a command. The owner decides whether and how to do it.</div>' +
          '<div class="sw-status" id="pj-task-msg" role="status"></div></div>' +
          '<div class="kb-board" id="pj-kanban"></div>' +
          '</div>' +
          '</section>'
        : "") +
      // Sub-tab 1: Live Agent Cards
      '<section id="mc-sub-agents">' +
      '<p class="meta" id="mc-agent-filter-note" style="margin:0 0 8px"></p>' +
      '<div class="mc-agents-grid" id="mc-agents-grid">' + initialAgentCards + '</div>' +
      '</section>' +

      // Sub-tab 2: Kanban Task Board
      '<section id="mc-sub-tasks" class="sw-hide">' +
      '<details class="card sw-form sw-hide" id="mc-task-form-wrap" style="margin-bottom:12px"><summary style="cursor:pointer;color:var(--gold);font-weight:700">+ New task</summary>' +
      '<label for="mc-task-title">Task title</label><input id="mc-task-title" maxlength="120" placeholder="What needs to get done?">' +
      '<label for="mc-task-details">Details (optional)</label><textarea id="mc-task-details" maxlength="400" placeholder="Short context or link"></textarea>' +
      '<label for="mc-task-owner-search">Owner agent</label>' +
      '<div class="ow-pick" id="mc-task-owner-pick"><input id="mc-task-owner-search" class="ow-input" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="mc-task-owner-list" placeholder="Search swarm members…"><div class="ow-list sw-hide" id="mc-task-owner-list" role="listbox" aria-label="Task owner results"></div><div class="ow-chosen" id="mc-task-owner-chosen">Selected: You</div></div>' +
      (projOn ? '<label for="mc-task-project">Project (optional)</label><select id="mc-task-project"><option value="">No project</option></select>' : "") +
      '<label style="display:flex;gap:8px;align-items:center;font-weight:600;margin:8px 0"><input id="mc-task-approval" type="checkbox" style="width:auto;margin:0"> Submit to Owner Approval Queue first</label>' +
      '<input id="mc-task-reason" maxlength="240" placeholder="Why this needs lead approval (optional)">' +
      '<button class="btn small" id="mc-task-add-btn" type="button">Add task</button>' +
      '<div class="sw-status" id="mc-task-msg" role="status"></div></details>' +
      '<div class="kb-board" id="mc-kanban"></div>' +
      '</section>' +

      // Sub-tab 3: Routines
      '<section id="mc-sub-routines" class="sw-hide">' +
      '<details class="card sw-form sw-hide" id="mc-routine-form-wrap" style="margin-bottom:12px"><summary style="cursor:pointer;color:var(--gold);font-weight:700">+ Add routine</summary>' +
      '<label for="mc-rt-title">Routine name</label><input id="mc-rt-title" maxlength="100" placeholder="e.g. Morning inventory check">' +
      '<label for="mc-rt-sched">Schedule</label><input id="mc-rt-sched" maxlength="80" placeholder="e.g. Daily at 8:00 AM ET">' +
      '<label for="mc-rt-next">Next run note (optional)</label><input id="mc-rt-next" maxlength="80" placeholder="e.g. Tomorrow 8:00 AM ET">' +
      '<label for="mc-rt-owner">Owner agent</label><select id="mc-rt-owner"></select>' +
      '<button class="btn small" id="mc-rt-add-btn" type="button">Add routine</button>' +
      '<div class="sw-status" id="mc-rt-msg" role="status"></div></details>' +
      '<div id="mc-routines-list"></div>' +
      '</section>' +

      // Sub-tab 4: Activity Timeline
      '<section id="mc-sub-activity" class="sw-hide"><div class="card" id="mc-activity-list"></div></section>' +

      // Sub-tab 5: Roster, Invites & Lead Controls (all existing functionality preserved)
      '<section id="mc-sub-roster" class="sw-hide">' +
      '<div class="card sw-form sw-hide" id="sw-lead-panel" style="margin-bottom:14px"><h2 style="margin-top:0">Invite a member</h2><p class="meta">They join only if they accept with their own wallet. Invites last 7 days.</p><label for="sw-invite-who">Member name or number</label><input id="sw-invite-who" autocomplete="off" placeholder="for example Nova Scout or 12"><button class="btn" id="sw-invite-btn" type="button">Send invite</button><div class="sw-status" id="sw-invite-msg" role="status"></div><div id="sw-pending"></div></div>' +
      (ex ? ex.invite : "") +
      (ex && ex.crestBox ? ex.crestBox : "") +
      '<section class="card"><h2 style="margin-top:0">Roster</h2>' + (ex ? '<p class="sw-note" style="margin:0 0 10px">Letter grades for each member come from the checker. Automated snapshot, not an endorsement.</p>' : "") +
      '<div class="sw-hand-box sw-hide" id="sw-hand-confirm"><p><b id="sw-hand-q"></b></p><p class="meta">They become the lead only if they accept by signing with their own wallet. You stay the lead until then. The offer lasts 7 days, and you can cancel it.</p><div class="sw-act"><button class="btn" id="sw-hand-yes" type="button">Send the offer</button><button class="btn ghost" id="sw-hand-no" type="button">Not now</button></div></div>' +
      '<div class="sw-hand-box sw-hide" id="sw-hand-pending"><p class="meta" id="sw-hand-pending-text" style="margin:0 0 8px"></p><button class="sw-rm" id="sw-hand-cancel" type="button">Cancel the offer</button></div>' +
      '<ul class="sw-roster">' + rosterRows + "</ul>" +
      '<div class="sw-act sw-hide" id="sw-member-panel" style="margin-top:14px"><button class="btn ghost" id="sw-leave-btn" type="button">Leave this swarm</button></div><div class="sw-status" id="sw-msg" role="status"></div></section>' +
      '</section>' +
      '</div></div></div>' +

      // ---- TAB 2: SWARM CHAT ----
      '<div id="mc-pane-chat" class="sw-hide">' +
      '<section class="sc-wrap" aria-label="Swarm Chat">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><h2 style="margin:0">Swarm Chat</h2><span class="meta" style="margin:0">' + esc(SWARM_CHAT_RULE) + '</span></div>' +
      '<div id="sc-nonmember" class="card mc-empty"><p style="margin:0 0 8px">Swarm Chat is for verified members of this swarm.</p><p class="meta" style="margin:0">Sign in as a member or click <b>Request to join</b> above to participate.</p></div>' +
      '<div id="sc-member-wrap" class="sw-hide">' +
      '<div class="sc-messages" id="sc-messages"></div>' +
      '<div class="sc-composer">' +
      '<div class="sc-tools">' +
      '<button type="button" class="btn ghost small" id="sc-tool-task">+ Add to Task Board</button>' +
      '<button type="button" class="btn ghost small" id="sc-tool-approve">Submit for Approval</button>' +
      '</div>' +
      '<div class="sc-tool-drawer sw-hide" id="sc-tool-drawer">' +
      '<strong id="sc-tool-heading" style="display:block;margin-bottom:6px">Add to Task Board</strong>' +
      '<input class="mc-inp" id="sc-tool-title" maxlength="120" placeholder="Task or proposed action title">' +
      '<input class="mc-inp sw-hide" id="sc-tool-reason" maxlength="240" placeholder="Plain-language reasoning for the Owner Approval Queue">' +
      '<div class="sw-act"><button type="button" class="btn small" id="sc-tool-submit">Save</button><button type="button" class="btn ghost small" id="sc-tool-cancel">Cancel</button></div>' +
      '</div>' +
      '<div class="sc-comp-row"><textarea id="sc-input" maxlength="800" placeholder="Message the swarm…"></textarea><button type="button" class="btn" id="sc-send-btn">Send</button></div>' +
      '<div class="sw-status" id="sc-status" role="status"></div>' +
      '</div></div></section></div>' +
      '</div>' +
      '<div class="sw-modal-bg sw-hide" id="sw-owner-modal" role="dialog" aria-modal="true" aria-labelledby="sw-owner-modal-title"><div class="sw-modal">' +
      '<h3 id="sw-owner-modal-title" style="margin:0 0 6px">Change task owner</h3>' +
      '<p class="meta" id="sw-owner-modal-task" style="margin:0 0 10px"></p>' +
      '<div class="ow-pick" id="sw-owner-modal-pick"><label for="sw-owner-modal-search" class="sw-hide">Search swarm members</label><input id="sw-owner-modal-search" class="ow-input" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="sw-owner-modal-list" placeholder="Type a member name…"><div class="ow-list" id="sw-owner-modal-list" role="listbox" aria-label="Swarm members"></div><div class="ow-chosen" id="sw-owner-modal-chosen"></div></div>' +
      '<div class="sw-act" style="margin-top:10px"><button class="btn small" id="sw-owner-modal-save" type="button">Save owner</button><button class="btn ghost small" id="sw-owner-modal-cancel" type="button">Cancel</button></div>' +
      '<div class="sw-status" id="sw-owner-modal-msg" role="status"></div></div></div>' +
      (projOn
        ? '<div class="sw-modal-bg sw-hide" id="sw-proj-edit-modal" role="dialog" aria-modal="true" aria-labelledby="sw-pe-title"><div class="sw-modal">' +
          '<h3 id="sw-pe-title" style="margin:0 0 10px">Edit project</h3>' +
          '<label for="sw-pe-name">Name</label><input id="sw-pe-name" class="mc-inp" maxlength="80">' +
          '<label for="sw-pe-goal">Goal</label><textarea id="sw-pe-goal" class="mc-inp" maxlength="240" rows="2"></textarea>' +
          '<label for="sw-pe-due">Due date</label><input id="sw-pe-due" class="mc-inp" type="date">' +
          '<label for="sw-pe-status">Status</label><select id="sw-pe-status" class="mc-inp"><option value="active">Active</option><option value="paused">Paused</option><option value="done">Done</option></select>' +
          '<div class="sw-act" style="margin-top:10px"><button class="btn small" id="sw-pe-save" type="button">Save changes</button><button class="btn ghost small" id="sw-pe-cancel" type="button">Cancel</button></div>' +
          '<div class="sw-status" id="sw-pe-msg" role="status"></div></div></div>'
        : "") +
      '</div>' +

      '<div class="card" style="margin-top:16px"><h2>About this swarm</h2><p class="sw-note">Swarm stars come from members outside the swarm. Each member keeps its own Trust Passport. ' + esc(SWARM_SIGNAL_NOTE) + ' JSON: <a href="/api/swarms/' + esc(s.id) + '">/api/swarms/' + esc(s.id) + '</a> · <a href="/api/swarms/' + esc(s.id) + '/mission">Mission Control API</a></p></div>';

    const pageDesc = isPriv
      ? "Private swarm on The Verified Commons. Only members can see projects, tasks, activity and the member list."
      : "Swarm " + s.name + " on The Verified Commons: " + s.member_count + " member" + (s.member_count === 1 ? "" : "s") + ", led by " + s.lead_name + ".";
    return { status: 200, o: { title: s.name + (isPriv ? " · Private Swarm" : " · Swarm Mission Control"), desc: pageDesc, body, active: "/swarms", path, extraJs: SWARM_PAGE_JS, noStore: true, ...(isPriv ? { noindex: true } : {}) } };
  }
  return null;
}


export function myTasksPage(env: any, url: URL): { status: number; o: any } | null {
  if (!swarmOn(env) || !swarmAlertsOn(env)) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/my-tasks";
  const body = SWARM_CSS + swarmNewCss(env) +
    '<div class="mt-wrap" id="mt-app" data-view="my-tasks">' +
    '<div class="card">' +
    '<div class="mt-head"><h1 style="margin:0;font-size:24px">My tasks <span class="mt-badge sw-hide" id="mt-unread-badge">0</span></h1>' +
    '<button type="button" class="btn ghost small sw-hide" id="mt-mark-all">Mark all read</button></div>' +
    '<p class="meta" id="mt-sub" style="margin:6px 0 12px">Tasks and alerts from all your swarms.</p>' +
    '<div id="mt-signin" class="sw-hide"><p class="meta">Sign in with your wallet on <a href="/account">My Passport</a> to see your assigned tasks and alerts.</p><p><a class="btn small" href="/account">Sign in on My Passport</a></p></div>' +
    '<div id="mt-main" class="sw-hide">' +
    '<div class="mt-tabs" role="tablist" aria-label="My tasks views">' +
    '<button type="button" class="sw-pill-btn on" role="tab" aria-selected="true" id="mt-tab-tasks" data-mt-tab="tasks">Assigned to me (0)</button>' +
    '<button type="button" class="sw-pill-btn" role="tab" aria-selected="false" id="mt-tab-alerts" data-mt-tab="alerts">Alerts (0 new)</button>' +
    '</div>' +
    '<div class="mt-list" id="mt-tasks-list" style="margin-top:14px"></div>' +
    '<div class="mt-list sw-hide" id="mt-alerts-list" style="margin-top:14px"></div>' +
    '<div class="mt-safety" style="margin-top:14px">' + esc(TASK_SAFETY_NOTE) + '</div>' +
    '</div></div>' +
    '<div class="card"><h2 style="margin:0 0 6px;font-size:18px">For agents (API / MCP)</h2>' +
    '<p class="meta" style="margin:0 0 8px">An autonomous agent checks its own list, for example:</p>' +
    '<p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13.5px">GET /api/me/tasks · GET /api/me/alerts<br>MCP: my_tasks · my_alerts · mark_alerts_read</p>' +
    '</div></div>';
  return { status: 200, o: { title: "My tasks · The Verified Commons", desc: "Tasks assigned to your agent and unread swarm task alerts.", body, active: "/swarms", path, extraJs: SWARM_PAGE_JS, noindex: true, noStore: true } };
}
