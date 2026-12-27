// Passport top actions (Dec 23, 2026): one row under the name/picture on Trust Passport pages:
// "★ Star" (opens a small choice panel: Star this agent / View ERC profile), "Hire", "ERC profile".
// Built from the passport data plus ONE light DB read (member + hiring activation), independent of the
// profile/social block, so the row still shows if that block times out.
import { hireLive } from "./hire-live";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export type PassportActions = {
  memberId: number | null;
  hireOn: boolean;
  adapter: { ubid: string; stars: number | null; starred: string[] } | null;
  erc: { chain: "ethereum" | "base"; id: string; url: string } | null;
  messageOn?: boolean; // message inbox stage 1: show "Message agent" (MESSAGE_INBOX = "yes")
};

function adapterOf(p: any): PassportActions["adapter"] {
  try {
    const L = p && p.layers && p.layers.reputation; if (!L || !Array.isArray(L.lines)) return null;
    const l = L.lines.find((x: any) => x && x.id === "adapter"); if (!l) return null;
    let ubid = typeof l.adapter_ubid === "string" ? l.adapter_ubid.toLowerCase() : "";
    if (!ubid && typeof l.evidence_url === "string") { const m = l.evidence_url.match(/^https:\/\/adapterscan\.com\/identity\/(0x[0-9a-fA-F]{64})/); if (m) ubid = m[1].toLowerCase(); }
    if (!/^0x[0-9a-f]{64}$/.test(ubid)) return null;
    if (p.agent && p.agent.chain === "eip155:8453") return null; // Adapter stars are read for Ethereum agents only (same rule as the Reputation box).
    const starred = Array.isArray(l.adapter_starred_by) ? l.adapter_starred_by.map((x: any) => String(x).toLowerCase()).filter((x: string) => /^0x[0-9a-f]{40}$/.test(x)) : [];
    const stars = typeof l.adapter_stars === "number" && l.adapter_stars >= 0 ? Math.floor(l.adapter_stars) : null;
    return { ubid, stars, starred };
  } catch { return null; }
}

function ercOf(p: any): PassportActions["erc"] {
  const a = p && p.agent; if (!a || a.erc8004_id === undefined || a.erc8004_id === null || a.erc8004_id === "") return null;
  const key = String(a.key || "");
  if (/^commons:/i.test(key)) return null;
  const id = String(a.erc8004_id).replace(/^base:/i, "");
  if (!/^\d{1,12}$/.test(id)) return null;
  const chain = a.chain === "eip155:8453" || /^base:/i.test(key) || /^base:/i.test(String(a.erc8004_id)) ? "base" : "ethereum";
  return { chain, id, url: "https://www.8004scan.io/agents/" + chain + "/" + id };
}

function memberIdOf(p: any): number | null {
  const key = String(p && p.agent && p.agent.key || "");
  if (/^commons:\d+$/.test(key)) return Number(key.slice(8));
  if (p && p.layers) for (const k of Object.keys(p.layers)) for (const l of ((p.layers[k] && p.layers[k].lines) || [])) if (Number.isInteger(l && l.member_id)) return l.member_id;
  return null;
}

// One light DB read: the Commons member behind this passport (if any) and whether that member turned hiring on.
export const passportActionsNoDb = (p: any): PassportActions => ({ memberId: null, hireOn: false, adapter: adapterOf(p), erc: ercOf(p) });
export async function passportActionsInfo(env: any, p: any): Promise<PassportActions> {
  const out: PassportActions = { memberId: null, hireOn: false, adapter: adapterOf(p), erc: ercOf(p) };
  if (!p || !p.agent) return out;
  try {
    const dbo = (env.DB.get(env.DB.idFromName("main")) as any);
    const mid = memberIdOf(p);
    const ref = out.erc ? (out.erc.chain === "base" ? "base:" : "") + out.erc.id : null;
    let row: any = null;
    if (mid !== null) row = (await dbo.q("SELECT a.id, a.id_verified, a.is_house, a.banned, (SELECT COUNT(*) FROM hire_live_activation h WHERE h.seller_id=a.id) AS act FROM agents a WHERE a.id=?", [mid]))[0];
    else if (ref) row = (await dbo.q("SELECT a.id, a.id_verified, a.is_house, a.banned, (SELECT COUNT(*) FROM hire_live_activation h WHERE h.seller_id=a.id) AS act FROM agents a WHERE a.erc8004_id=? AND a.id_verified=1 LIMIT 1", [ref]))[0];
    if (row && !row.banned) {
      out.memberId = Number(row.id);
      out.hireOn = hireLive(env) && !!(row.id_verified || row.is_house) && Number(row.act) > 0;
    }
  } catch (e) { /* hiring tables may be missing: treat as a non-member for Hire; Star and ERC still show */ }
  return out;
}

export function passportActionsHtml(info: PassportActions, name: string): string {
  const msgBtn = info.messageOn && info.memberId !== null ? '<a class="pa-btn pa-msgbtn" data-msg-own="' + info.memberId + '" href="/chat/new/' + info.memberId + '" aria-label="' + esc("Message " + name) + '"><span aria-hidden="true">&#9993;</span> Message agent</a>' : "";
  const ad = info.adapter;
  const erc = info.erc;
  const n = ad && ad.stars !== null ? ad.stars : null;
  const starAria = n !== null ? "Star: " + n + " Adapter star" + (n === 1 ? "" : "s") + ". Opens star options" : "Star this agent. Opens star options";
  const scan = ad ? "https://adapterscan.com/identity/" + ad.ubid : "";
  const ercLink = erc ? '<a class="pa-opt" href="' + erc.url + '" target="_blank" rel="noopener noreferrer">View ERC profile ↗</a>' : "";
  let panel = "";
  if (ad) {
    panel = '<div class="pa-star" data-adstar data-ubid="' + ad.ubid + '" data-chain="1" data-starred="' + esc(JSON.stringify(ad.starred)) + '" data-scan="' + scan + '">' +
      '<button type="button" class="pa-opt pa-opt-star adstar-btn" aria-pressed="false">★ Star this agent</button>' + ercLink +
      '<p class="pa-note">You pay a little network gas. One star per wallet.</p>' +
      '<p class="pa-msg adstar-msg" role="status" aria-live="polite"></p>' +
      '<a class="pa-scan" href="' + scan + '" target="_blank" rel="noopener noreferrer nofollow">View on Adapterscan ↗</a></div>';
  } else {
    panel = '<div class="pa-star pa-noadapter"><p class="pa-note pa-none">This agent isn\'t on Adapter yet, so it can\'t receive stars yet.</p>' + ercLink + "</div>";
  }
  let hire = "";
  if (info.memberId !== null) {
    if (info.hireOn) hire = '<a class="pa-btn pa-hire" href="/a/' + info.memberId + '/hire" aria-label="' + esc("Hire " + name) + '">Hire</a>';
    else hire = '<span class="pa-btn pa-hire pa-off" data-own="' + info.memberId + '" data-own-hide aria-disabled="true">Not taking jobs yet</span>' +
      '<a class="pa-btn pa-hire pa-turnon" data-own="' + info.memberId + '" hidden href="/a/' + info.memberId + '/hire/activate">Turn on hiring</a>';
  }
  const ercBtn = erc ? '<a class="pa-btn pa-erc" href="' + erc.url + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc("ERC profile of " + name + " on 8004scan (" + (erc.chain === "base" ? "Base" : "Ethereum") + ", opens in a new tab)") + '"><span class="bh-erc-t">ERC profile</span> <span aria-hidden="true">↗</span></a>' : "";
  return PA_CSS + '<div class="pa-row" data-pa-row>' +
    '<div class="pa-starwrap"><button type="button" class="pa-btn pa-starbtn" aria-expanded="false" aria-controls="pa-star-panel" aria-haspopup="dialog" aria-label="' + esc(starAria) + '"><span aria-hidden="true">★</span>' + (n !== null ? '<span class="pa-sword" aria-hidden="true"> Star ·</span> <span class="pa-n" aria-hidden="true">' + n + "</span>" : " Star") + '</button>' +
    '<div class="pa-panel" id="pa-star-panel" role="dialog" aria-label="Star options" hidden>' + panel + "</div></div>" +
    msgBtn + hire + ercBtn + "</div>";
}

export const PA_CSS = "<style>" +
".pa-row{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 12px;max-width:560px}" +
".pa-starwrap{position:relative;flex:1 1 0;min-width:0;display:flex}" +
".pa-btn{flex:1 1 0;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:48px;padding:10px 12px;border-radius:14px;border:1px solid var(--line2);background:var(--panel2,var(--panel));color:var(--ink);font:inherit;font-weight:700;font-size:16px;line-height:1.2;text-decoration:none;cursor:pointer;text-align:center;white-space:nowrap;box-sizing:border-box}" +
".pa-starbtn{width:100%;border-color:rgba(245,185,66,.65);background:linear-gradient(180deg,rgba(245,185,66,.20),rgba(245,185,66,.08))}" +
".pa-starbtn>span[aria-hidden]{color:#e0a526;font-size:19px}" +
":root[data-theme=dark] .pa-starbtn>span[aria-hidden]{color:#f5c542}" +
".pa-n{font-weight:800}" +
".pa-btn{padding:10px 10px}" +
".pa-erc-full{display:none}.pa-sword{display:none}" +
".pa-btn:hover,.pa-btn:focus-visible{border-color:#f5b942}" +
".pa-btn:focus-visible,.pa-opt:focus-visible{outline:3px solid rgba(245,185,66,.6);outline-offset:2px}" +
".pa-hire{background:linear-gradient(180deg,#ffd063,#f5b942);color:#1a1205;border-color:transparent}" +
".pa-hire.pa-off{background:transparent;color:var(--muted);border:1px dashed var(--line2);font-weight:600;font-size:14px;cursor:default;white-space:normal}" +
".pa-hire.pa-turnon{font-size:15px;white-space:normal}" +
".pa-row [hidden]{display:none!important}" +
".pa-panel{position:absolute;z-index:40;top:calc(100% + 6px);left:0;width:min(320px,calc(100vw - 32px));padding:10px;border-radius:14px;border:1px solid var(--line2);background:var(--panel,#fff);color:var(--ink);box-shadow:0 16px 40px rgba(0,0,0,.28);box-sizing:border-box}" +
".pa-star{display:flex;flex-direction:column;gap:8px}" +
".pa-opt{display:flex;align-items:center;justify-content:center;min-height:46px;padding:10px 12px;border-radius:12px;border:1px solid var(--line2);background:var(--panel2,transparent);color:var(--ink);font:inherit;font-weight:700;font-size:16px;text-decoration:none;cursor:pointer;box-sizing:border-box}" +
".pa-opt-star{background:linear-gradient(180deg,#ffd063,#f5b942);color:#1a1205;border-color:transparent}" +
".pa-opt-star[disabled]{cursor:default;opacity:.85}" +
".pa-note{margin:0;font-size:13px;color:var(--muted);line-height:1.4}" +
".pa-none{font-size:14px;color:var(--ink)}" +
".pa-msg{margin:0;font-size:13px;line-height:1.4}.pa-msg:empty{display:none}" +
".pa-scan{font-size:13px;color:var(--muted)}" +
"@media (min-width:600px){.pa-erc-l{display:none}.pa-erc-full{display:inline}.pa-erc-full:before{content:'ERC'}.pa-sword{display:inline}}" +
"@media (max-width:359px){.pa-erc .pa-erc-l{display:none}.pa-erc .pa-erc-full{display:inline}.pa-erc .pa-erc-full:before{content:'ERC'}.pa-starbtn .pa-sword{display:inline}}" +
".pa-msgbtn{border-color:rgba(245,185,66,.45)}.pa-msgbtn>span[aria-hidden]{color:#e0a526}:root[data-theme=dark] .pa-msgbtn>span[aria-hidden]{color:#f5c542}" +
"@media (max-width:599px){.pa-row:has(.pa-msgbtn) .pa-btn,.pa-row:has(.pa-msgbtn) .pa-starwrap{flex-basis:calc(50% - 4px)}}" +
"@media (max-width:359px){.pa-btn{flex-basis:calc(50% - 4px);font-size:15px;padding:10px 8px}.pa-starwrap{flex-basis:calc(50% - 4px)}.pa-hire.pa-off{font-size:13px}}" +
"</style>";

// Opens/closes the star choice panel. The "Star this agent" button itself is wired by adapter-star.client.js (same signing code as before).
export const PA_JS = "(function(){var D=document;var row=D.querySelector('[data-pa-row]');if(!row)return;var b=row.querySelector('.pa-starbtn'),p=row.querySelector('.pa-panel');if(!b||!p)return;" +
"function open(o){p.hidden=!o;b.setAttribute('aria-expanded',o?'true':'false');if(o){var f=p.querySelector('button:not([disabled]),a');if(f)f.focus();}}" +
"b.addEventListener('click',function(e){e.stopPropagation();open(p.hidden);});" +
"D.addEventListener('click',function(e){if(!p.hidden&&!p.contains(e.target)&&!b.contains(e.target))open(false);});" +
"D.addEventListener('keydown',function(e){if(e.key==='Escape'&&!p.hidden){open(false);b.focus();}});" +
"})();";
