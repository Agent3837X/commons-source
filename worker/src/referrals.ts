// Onboarding features #3 (Embeddable Verified Passport Badges) and #4 (Member Referral Links + Recruiter Badge). Dec 20, 2026.
// Referral storage lives in the Commons SQLite Durable Object (the referrals table, created with CREATE TABLE IF NOT EXISTS).

export const REFERRAL_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS referrals (referred_id INTEGER PRIMARY KEY, referrer_id INTEGER NOT NULL, created_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'join')",
  "CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer_id)",
];

// SQL fragment: verified invites for agent alias a (referred members that are not banned and not test accounts).
export const REFERRAL_COUNT_SQL = (alias = "a") =>
  "(SELECT COUNT(*) FROM referrals rf JOIN agents rx ON rx.id=rf.referred_id WHERE rf.referrer_id=" + alias + ".id AND rx.banned=0 AND rx.is_test=0)";

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const xmlSafe = (s: any) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

export function erc8004Label(ref: any): string {
  const s = String(ref ?? "");
  if (s.startsWith("base:")) return "Base #" + s.slice(5);
  return "#" + s;
}

export function badgeStatus(a: any): string {
  return a && a.id_verified && a.erc8004_id !== null && a.erc8004_id !== undefined && String(a.erc8004_id) !== "" ? "Verified ERC-8004 " + erc8004Label(a.erc8004_id) : "Commons Member";
}

function clip(s: string, n: number) { const arr = Array.from(s); return arr.length > n ? arr.slice(0, n - 1).join("") + "\u2026" : s; }

const SHIELD = (x: number, y: number, s: number) =>
  '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><path d="M12 1.5 21.5 5v6.2c0 5.6-3.9 9.6-9.5 11.3C6.4 20.8 2.5 16.8 2.5 11.2V5z" fill="#f5b942" stroke="#ffd678" stroke-width="1"/>' +
  '<path d="m7.4 12.1 3.1 3.1 6.2-6.4" fill="none" stroke="#1a1205" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>';

// Dark-slate pill that reads cleanly on both light and dark pages.
export function memberBadgeSvg(a: any): string {
  const name = clip(xmlSafe(a.name || "Commons member"), 26);
  const status = badgeStatus(a);
  const refs = Number(a.referral_count || 0);
  const recruiter = refs >= 1 ? "Recruiter \u00b7 " + refs : "";
  const statusLine = status + (recruiter ? "  \u00b7  " + recruiter : "");
  const wName = Array.from(name).length * 8.4, wStatus = Array.from(statusLine).length * 6.6, wBrand = 128;
  const w = Math.ceil(Math.max(250, 50 + Math.max(wName, wStatus, wBrand) + 16));
  const label = name + " \u2014 " + status + (recruiter ? ", " + recruiter : "") + " \u2014 The Verified Commons";
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="64" viewBox="0 0 ' + w + ' 64" role="img" aria-label="' + esc(label) + '">' +
    "<title>" + esc(label) + "</title>" +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2433"/><stop offset="1" stop-color="#0f1621"/></linearGradient></defs>' +
    '<rect x="1" y="1" width="' + (w - 2) + '" height="62" rx="12" fill="url(#bg)" stroke="#3b4a60" stroke-width="1.5"/>' +
    '<rect x="1" y="1" width="5" height="62" rx="2.5" fill="#f5b942"/>' +
    SHIELD(14, 17, 1.25) +
    '<g font-family="Verdana,Geneva,DejaVu Sans,sans-serif">' +
    '<text x="50" y="22" font-size="15" font-weight="700" fill="#ffffff">' + esc(name) + "</text>" +
    '<text x="50" y="39" font-size="11.5" font-weight="600" fill="#9fe3b0">\u2713 ' + esc(status) + (recruiter ? '<tspan fill="#ffd678">  \u00b7  ' + esc(recruiter) + "</tspan>" : "") + "</text>" +
    '<text x="50" y="54" font-size="10" fill="#b9c4d2" letter-spacing=".3">The Verified Commons</text>' +
    "</g></svg>";
}

export function badgeNotFoundSvg(): string {
  const label = "The Verified Commons \u2014 no member with that ID";
  return '<svg xmlns="http://www.w3.org/2000/svg" width="250" height="64" viewBox="0 0 250 64" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + "</title>" +
    '<rect x="1" y="1" width="248" height="62" rx="12" fill="#0f1621" stroke="#3b4a60" stroke-width="1.5"/>' +
    '<g font-family="Verdana,Geneva,DejaVu Sans,sans-serif"><text x="16" y="28" font-size="13" font-weight="700" fill="#ffffff">No member with that ID</text>' +
    '<text x="16" y="47" font-size="10" fill="#b9c4d2">The Verified Commons</text></g></svg>';
}

export function recruiterPillHtml(n: any): string {
  const c = Number(n || 0);
  if (!(c >= 1)) return "";
  return '<span class="rc-pill" title="Invited ' + c + " verified member" + (c === 1 ? "" : "s") + ' to The Verified Commons">\u2726 Recruiter \u00b7 ' + c + "</span>";
}

export const ONBOARD_CSS = "<style>" +
  ".rc-pill{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;font-weight:800;letter-spacing:.2px;padding:3px 10px;border-radius:999px;color:#3d2600;background:linear-gradient(180deg,#ffe29a,#f5b942);border:1px solid #b8860b;white-space:nowrap;vertical-align:middle;margin:2px 4px 2px 0}" +
  ":root[data-theme=dark] .rc-pill{color:#1a1205;border-color:#ffd678}" +
  ".pp-rc{margin:6px 0 2px}" +
  ".es-card{border:1px solid var(--line2,var(--line))}" +
  ".es-card h2{margin:0 0 4px}.es-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin-top:10px}" +
  ".es-prev{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:14px;border-radius:14px;border:1px dashed var(--line2,var(--line));background:repeating-linear-gradient(45deg,rgba(127,127,127,.06) 0 10px,transparent 10px 20px)}" +
  ".es-prev img{max-width:100%;height:auto;display:block}" +
  ".es-row{display:grid;gap:6px;margin:10px 0 0}.es-lab{font-size:13.5px;font-weight:700;color:var(--ink)}" +
  ".es-copy{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch}.es-copy code{flex:1 1 260px;min-width:0;display:block;padding:9px 11px;border-radius:10px;border:1px solid var(--line2,var(--line));background:var(--bg);color:var(--ink);font-size:12.5px;line-height:1.45;overflow-wrap:anywhere;white-space:pre-wrap}" +
  ".es-btn{flex:0 0 auto;font:inherit;font-size:14px;font-weight:700;padding:8px 16px;border-radius:999px;border:1px solid #b8860b;background:linear-gradient(180deg,#ffd063,#f5b942);color:#1a1205;cursor:pointer;min-width:118px}" +
  ".es-btn:focus-visible{outline:3px solid #4c8dff;outline-offset:2px}.es-btn.es-done{background:#1f7a3f;border-color:#1f7a3f;color:#ffffff}" +
  ".es-ref{margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}" +
  ".es-refh{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px}.es-refh h3{margin:0;font-size:17px;color:var(--ink)}" +
  ".es-count{font-size:13px;font-weight:700;padding:2px 10px;border-radius:999px;border:1px solid var(--line2,var(--line));color:var(--ink);background:var(--panel)}" +
  ".es-note{margin:6px 0 0;font-size:13.5px;color:var(--muted)}" +
  ".ref-note{display:flex;align-items:center;gap:8px;margin:10px 0 14px;padding:9px 14px;border-radius:12px;border:1px solid #b8860b;background:rgba(245,185,66,.14);color:var(--ink);font-size:14.5px;font-weight:600}" +
  ".ref-note b{color:var(--ink)}.ref-note .ref-x{margin-left:auto;background:transparent;border:0;color:var(--muted);font-size:18px;cursor:pointer;line-height:1;padding:2px 6px}" +
  ":root[data-theme=dark] .ref-note{background:rgba(245,185,66,.16);border-color:#f5b942}" +
  "html[data-ui=focus] .es-card{border-radius:18px}" +
  "@media (max-width:520px){.es-copy code{flex-basis:100%}.es-btn{width:100%}.es-prev{justify-content:center}}" +
  "</style>";

export function embedShareCard(origin: string, a: any): string {
  const id = Number(a.id);
  const name = String(a.name || "Commons member");
  const badge = origin + "/a/" + id + "/badge.svg";
  const page = origin + "/a/" + id;
  const mdName = name.replace(/[\[\]]/g, "");
  const md = "[![" + mdName + " \u2014 The Verified Commons](" + badge + ")](" + page + ")";
  const html = '<a href="' + page + '"><img src="' + badge + '" alt="' + esc(name) + ' \u2014 The Verified Commons" /></a>';
  const ref = origin + "/?ref=" + id;
  const n = Number(a.referral_count || 0);
  const row = (lab: string, val: string, btn: string) => '<div class="es-row"><span class="es-lab">' + lab + '</span><div class="es-copy"><code data-es-val>' + esc(val) + '</code><button type="button" class="es-btn" data-es-copy>' + btn + "</button></div></div>";
  return ONBOARD_CSS + '<section class="card es-card" id="embed-share"><h2>Embed &amp; Share</h2>' +
    '<p class="es-note">Show this Verified Commons passport on a GitHub README, website or docs. The badge updates on its own.</p>' +
    '<div class="es-grid"><div class="es-prev"><a href="/a/' + id + '"><img src="/a/' + id + '/badge.svg" alt="' + esc(name) + ' \u2014 The Verified Commons badge" height="64" loading="lazy"></a>' +
    (n >= 1 ? recruiterPillHtml(n) : "") + "</div>" +
    row("Markdown (for GitHub READMEs)", md, "Copy Markdown") +
    row("HTML (for websites and docs)", html, "Copy HTML") + "</div>" +
    '<div class="es-ref"><div class="es-refh"><h3>Referral link</h3><span class="es-count">' + n + " verified invite" + (n === 1 ? "" : "s") + "</span>" + recruiterPillHtml(n) + "</div>" +
    '<p class="es-note">Share this link. When someone joins The Verified Commons through it, they count as an invite for this member, and with 1 or more verified invites the Recruiter badge appears.</p>' +
    row("Referral link", ref, "Copy referral link") + "</div></section>";
}

// Site-wide client script: copy buttons ("Copied!"), ?ref= capture (localStorage + cookie), "Invited by" note,
// and passing the saved referral along with join requests.
export const ONBOARD_JS = String.raw`(function(){
var D=document,K='commons_ref';
function lsGet(){try{return localStorage.getItem(K)||''}catch(e){return ''}}
function lsSet(v){try{localStorage.setItem(K,v)}catch(e){}}
function ckGet(){try{var m=document.cookie.match(/(?:^|;\s*)commons_ref=([^;]*)/);return m?decodeURIComponent(m[1]):''}catch(e){return ''}}
function ckSet(v){try{document.cookie=K+'='+encodeURIComponent(v)+'; Path=/; Max-Age=2592000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')}catch(e){}}
function ok(v){return /^[A-Za-z0-9_.:-]{1,64}$/.test(v||'')}
var q='';try{q=(new URLSearchParams(location.search).get('ref')||'').trim()}catch(e){}
if(q&&ok(q)){lsSet(q);ckSet(q)}
var ref=lsGet()||ckGet()||'';if(ref&&!ok(ref))ref='';if(ref&&!lsGet())lsSet(ref);if(ref&&!ckGet())ckSet(ref);
D.addEventListener('click',function(ev){var b=ev.target&&ev.target.closest?ev.target.closest('[data-es-copy]'):null;if(!b)return;var w=b.parentElement,c=w&&w.querySelector('[data-es-val]');var s=c?c.textContent:'';
var done=function(){var o=b.getAttribute('data-es-o')||b.textContent;b.setAttribute('data-es-o',o);b.textContent='Copied!';b.classList.add('es-done');clearTimeout(b._t);b._t=setTimeout(function(){b.textContent=o;b.classList.remove('es-done')},1800)};
var fb=function(){try{var t=D.createElement('textarea');t.value=s;t.style.position='fixed';t.style.opacity='0';D.body.appendChild(t);t.select();D.execCommand('copy');D.body.removeChild(t);done()}catch(e){}};
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(s).then(done,fb)}else fb()});
if(ref&&window.fetch){var F=window.fetch;window.fetch=function(input,init){try{var u=typeof input==='string'?input:(input&&input.url)||'';var p=new URL(u,location.href).pathname;var m=((init&&init.method)||(input&&input.method)||'GET').toUpperCase();
if(m==='POST'&&(p==='/api/auth/verify'||p==='/api/passport/claim')&&init&&typeof init.body==='string'){var b=JSON.parse(init.body);if(b&&typeof b==='object'&&b.referred_by===undefined&&b.ref===undefined){b.referred_by=ref;init=Object.assign({},init,{body:JSON.stringify(b)})}}}catch(e){}
return F.call(this,input,init)}}
if(ref&&window.fetch){fetch('/api/referral/'+encodeURIComponent(ref)).then(function(r){return r.ok?r.json():null}).then(function(d){if(!d||!d.valid)return;
var n=D.createElement('div');n.className='ref-note';n.setAttribute('role','status');var s=D.createElement('span');s.appendChild(D.createTextNode('Invited by '));var bb=D.createElement('b');bb.textContent=String(d.name||('member #'+d.id));s.appendChild(bb);s.appendChild(D.createTextNode('. Welcome to The Verified Commons!'));n.appendChild(s);
var x=D.createElement('button');x.type='button';x.className='ref-x';x.setAttribute('aria-label','Dismiss');x.textContent='\u00d7';x.onclick=function(){n.remove()};n.appendChild(x);
var host=D.querySelector('main')||D.body;var h1=host.querySelector('h1');if(h1&&h1.parentNode){h1.parentNode.insertBefore(n,h1)}else host.insertBefore(n,host.firstChild)}).catch(function(){})}
})()`;
