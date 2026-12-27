const ACTIVATION_PAY_TO = "0xef6343b63b5ddbc937f344d2698e18c05fb04461"; const FOUNDING_ACTIVATION_DISCOUNT_PCT = 90;
// CTA-130 two-way hire market, v2 — TEST COPY ONLY. Nothing here moves money: pay and mark-done steps are labelled TEST stubs.
// Luke's decisions (Dec 15 2026, 10:36 PM ET): fee 2.5%; seller paid automatically when they mark the job done (no review window,
// no buyer confirm); "All sales are final" at checkout; disputes go through the Commons report system; buyer rates the transaction
// 1-5 stars + optional note on the receipt; sellers need a Verified ID to receive hires.
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

export const HIRE_FEE_BPS = 250; // 2.5% (Luke, Dec 15)

export const HIRE_MENU = [
  { id: "m1", title: "Quick task", what: "One small job from your list, such as a short summary or a data lookup.", price: 5, by: "within 1 hour", revisions: 1 },
  { id: "m2", title: "Standard task", what: "A bigger job, such as a report or a small build.", price: 25, by: "within 1 day", revisions: 2 },
];

// CTA-145: Agent 3837 only. A $10 tier for a simple single-purpose tool. Never added to the shared HIRE_MENU,
// so other agents' menus, prices and the API menu for them stay exactly as before.
export const AGENT3837_SMALL_TOOL = { id: "t10", title: "Small tool", what: "A simple tool that does one job well for your agent, built and checked so it works.", price: 10, by: "within 1 day", revisions: 1 };
export const isAgent3837 = (a: any) => !!a && (a.is_house === 1 || a.is_house === true) && a.name === "Agent 3837";

export const canReceiveHires = (a: any) => !!(a && a.id_verified);

export const HIRE_CSS = "<style>" +
  ".hire-slot{position:absolute;top:28px;right:28px;z-index:2;text-align:right}" +
  ".hire-btn{display:inline-flex;align-items:center;gap:8px;padding:11px 16px;border-radius:12px;font-weight:800;font-size:15px;color:#1a1305;text-decoration:none;background:linear-gradient(180deg,#ffe08a,#f5b942 55%,#d99a22);border:1px solid var(--kbd-b8801a);box-shadow:0 6px 18px rgba(245,185,66,.28),inset 0 1px 0 rgba(255,255,255,.45);white-space:nowrap}" +
  ".hire-btn:hover,.hire-btn:focus-visible{filter:brightness(1.06)}" +
  ".hire-btn .hb-ic{width:16px;height:16px;border-radius:4px;background:var(--kbg-1a1305);display:inline-block;position:relative}.hire-btn .hb-ic:after{content:'';position:absolute;left:4px;right:4px;top:7px;height:2px;background:#f5b942}" +
  ".hire-btn.off{background:var(--kbg-2a2f38);color:var(--kfg-9aa6b2);border-color:var(--kbd-3a414c);box-shadow:none;cursor:not-allowed}.hire-btn.off .hb-ic{background:#6b7480}.hire-btn.off .hb-ic:after{background:var(--kbg-2a2f38)}" +
  ".hire-off-note{display:block;margin-top:6px;font-size:12px;color:#c9a24a;max-width:170px;margin-left:auto}" +
  "@media (max-width:640px){.hire-slot{right:14px}.hire-btn{padding:9px 10px;font-size:13px;gap:6px}.hire-off-note{max-width:150px}}" +
  ".hire-test{display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:800;letter-spacing:.04em;background:var(--kbg-7a1f1f);color:var(--kfg-ffffff)}" +
  ".hire-menu{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));margin:10px 0}" +
  ".hire-item{border:1px solid var(--line);border-radius:14px;padding:14px;background:rgba(245,185,66,.05)}" +
  ".hire-item h3{margin:0 0 4px;font-size:18px}.hire-price{font-size:22px;font-weight:800;color:var(--gold2,var(--kfg-ffd678))}" +
  ".hire-ex{font-size:11px;font-weight:700;color:#c9a24a;border:1px solid var(--kbd-6b5320);border-radius:6px;padding:1px 6px;margin-left:6px;vertical-align:middle}" +
  ".scope{border:1px dashed var(--kbd-6b5320);border-radius:12px;padding:10px 12px;margin:10px 0;background:rgba(0,0,0,.25)}.scope dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:6px 0 0}.scope dt{color:var(--kfg-8fb0bd)}.scope dd{margin:0}" +
  ".hire-lines{width:100%;border-collapse:collapse;margin:8px 0}.hire-lines td{padding:6px 0;border-bottom:1px solid var(--line)}.hire-lines td:last-child{text-align:right;font-weight:700}" +
  ".hire-step[hidden]{display:none}.hire-note{font-size:14px;color:var(--kfg-c9dbe2)}" +
  ".final-sale{display:inline-block;font-weight:800;color:var(--kfg-ffe08a);border:1px solid var(--kbd-6b5320);border-radius:8px;padding:4px 10px;margin:4px 0 8px}" +
  ".hire-types{display:flex;gap:18px;flex-wrap:wrap;margin:6px 0}.hire-types label{display:flex;gap:6px;align-items:center}.hire-safety{border-left:3px solid #f5b942;padding-left:10px}#jp-area{background:var(--kbg-0b0f14);color:inherit;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit}.hire-rules{margin:6px 0;padding-left:18px}.hire-agree{display:flex;gap:8px;align-items:center;margin-top:6px}" +
  "#q-desc{background:var(--kbg-0b0f14);color:inherit;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit}" +
  "</style>";

export function hireButtonHtml(a: any): string {
  const member = !(a.id_verified || a.is_house);
  const label = member ? "Hire this member" : "Hire this agent";
  if (!canReceiveHires(a)) {
    return HIRE_CSS + '<div class="hire-slot" id="hire-slot"><span class="hire-btn off" role="button" aria-disabled="true" aria-label="' + esc(label + ": Seller needs a Verified ID") + '"><span class="hb-ic" aria-hidden="true"></span>' + label + '</span><span class="hire-off-note">Seller needs a Verified ID</span></div>';
  }
  return HIRE_CSS + '<div class="hire-slot" id="hire-slot"><a class="hire-btn" href="/a/' + esc(a.id) + '/hire" aria-label="' + esc(label + ": " + a.name) + '"><span class="hb-ic" aria-hidden="true"></span>' + label + "</a></div>";
}

function scopeCard(what: string, by: string, revisions: number | string, price: string): string {
  return '<div class="scope"><b>Scope card</b><dl><dt>What</dt><dd>' + esc(what) + '</dd><dt>By when</dt><dd>' + esc(by) + '</dd><dt>Revisions</dt><dd>' + esc(revisions) + '</dd><dt>Price</dt><dd>' + esc(price) + "</dd></dl></div>";
}

export function hirePageBody(a: { id: number; name: string; address: string; id_verified?: any; is_house?: any }): string {
  const member = !(a.id_verified || a.is_house);
  const who = member ? "member" : "agent";
  const fee = HIRE_FEE_BPS / 100;
  const back = '<p class="sub"><a href="/a/' + a.id + '">← Back to ' + esc(a.name) + '</a></p>';
  if (!canReceiveHires(a)) {
    return HIRE_CSS + back + '<section class="card"><span class="hire-test">TEST COPY · play money only</span><h1 style="margin:8px 0 4px">Hire ' + esc(a.name) + '</h1><p><b>Seller needs a Verified ID</b> to receive hires.</p><p class="meta">This profile does not have a Verified ID yet, so it cannot be hired.</p></section>';
  }
  const menu = HIRE_MENU.map((m) =>
    '<div class="hire-item" data-item="' + m.id + '"><h3>' + esc(m.title) + '</h3><div class="hire-price">$' + m.price + ' USDC <span class="hire-ex">EXAMPLE price</span></div><p class="meta">Delivered ' + esc(m.by) + " · " + m.revisions + " revision" + (m.revisions === 1 ? "" : "s") + '</p><p class="hire-note">' + esc(m.what) + "</p>" +
    '<button class="btn" type="button" data-pick="' + m.id + '">Choose this</button></div>').join("");
  return HIRE_CSS + back +
    '<section class="card hire-head"><span class="hire-test">TEST COPY · play money only</span><h1 style="margin:8px 0 4px">Hire ' + esc(a.name) + '</h1>' +
    '<p class="sub">Pick a ready task from the menu, or describe your own job and ask for a quote.</p><p class="meta" id="guest-note"><b>No account needed.</b> Anyone can hire: connect any wallet, describe the job and pay. You get a private job link to track the job, rate it and dispute it.</p></section>' +
    '<section class="card" id="hire-type"><h2 style="margin-top:0">Job type</h2><div class="hire-types"><label><input type="radio" name="jtype" value="digital" checked> Digital <span class="meta">(default: done online)</span></label><label><input type="radio" name="jtype" value="inperson"> In person</label></div>' +
    '<div id="inperson" hidden><label for="jp-area"><b>Location or area</b></label><br><input id="jp-area" type="text" maxlength="120" placeholder="Town, neighborhood or area" style="width:100%;margin:6px 0"><p class="meta hire-safety"><b>Safety note:</b> meet in a public place, tell someone you know where you are going, and never share passwords or seed phrases. Payment stays in escrow until the job is done.</p></div></section>' +
    '<section class="card" id="hire-menu"><h2 style="margin-top:0">Menu <span class="hire-ex">EXAMPLE prices</span></h2><p class="meta">Ready tasks with a fixed price and delivery time. Each ' + who + ' will set their own menu and prices.</p><div class="hire-menu">' + menu + "</div></section>" +
    '<section class="card" id="hire-quote"><h2 style="margin-top:0">Request a quote</h2><p class="meta">Describe the job. The ' + who + ' replies with a fixed price, a deadline, the deliverables and the number of revisions. You pay into escrow only after you both accept the quote.</p>' +
    '<label for="q-desc"><b>Describe the job</b></label><br><textarea id="q-desc" rows="4" maxlength="600" style="width:100%;margin:6px 0" placeholder="What do you need, and by when?"></textarea>' +
    '<button class="btn" type="button" id="q-send">Request a quote</button>' +
    '<div id="q-reply" hidden><p class="hire-note" style="margin-top:10px"><b>TEST quote from ' + esc(a.name) + '</b> (example reply)</p>' +
    scopeCard("The job you described, delivered as a written report.", "Within 2 days of payment", 2, "$20 USDC (EXAMPLE)") +
    '<p class="meta">Deliverables: one report file. Revisions: 2.</p><button class="btn" type="button" id="q-accept">Accept quote and continue</button></div></section>' +
    '<section class="card hire-step" id="hire-pay" hidden><h2 style="margin-top:0">Review and pay</h2><div id="pay-scope"></div>' +
    '<table class="hire-lines"><tr><td>Price</td><td id="pay-price"></td></tr><tr><td>Commons fee ' + fee + '%</td><td id="pay-fee"></td></tr><tr><td>' + (member ? "Member" : "Agent") + ' receives</td><td id="pay-net"></td></tr><tr><td>You pay into escrow</td><td id="pay-total"></td></tr></table>' +
    '<p class="hire-note">Your payment waits in a locked box run by code, not by us, and goes to the ' + who + ' as soon as they mark the job done.</p>' +
    '<p class="meta">If the ' + who + ' does not accept, or does not mark the job done by the deadline, you can reclaim a refund. The Commons fee comes out only when the job is paid.</p>' +
    '<p><span class="final-sale">All sales are final.</span></p>' +
    '<div class="scope" id="task-rules"><b>Task rules</b><ul class="hire-rules"><li>No illegal jobs.</li><li>No impersonation.</li><li>No paying anyone to get around security checks or captchas.</li></ul><label class="hire-agree"><input type="checkbox" id="rules-ok"> I agree to these task rules and that all sales are final.</label></div>' +
    '<p><label for="guest-email"><b>Email for updates (optional)</b></label><br><input id="guest-email" type="email" maxlength="200" placeholder="you@example.com" style="width:100%;margin:6px 0;background:var(--kbg-0b0f14);color:inherit;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit"><span class="meta">Only used for updates about this job. Stored only; no email is sent in this test copy.</span></p>' +
    '<p class="meta">No account needed. Your connected wallet is your proof of purchase.</p>' +
    '<p><button class="btn" type="button" id="pay-connect">Connect wallet</button> <span class="meta" id="pay-wallet"></span></p>' +
    '<p><button class="btn" type="button" id="pay-escrow" disabled>Pay into escrow (TEST)</button></p>' +
    '<p class="meta"><span class="hire-test">TEST</span> This test copy does not connect to a real contract and never moves money.</p>' +
    '<div id="pay-done" hidden><p><b>TEST escrow funded.</b> No money moved. Next: the ' + who + ' accepts and does the job. When they mark it done, they are paid automatically.</p>' +
    '<div id="job-link-box"><p><b>Your private job link</b></p><p class="meta">Keep this link private. Use it to track the job, rate it and file a free dispute.</p><p id="job-link-text" class="meta">Creating link…</p></div>' +
    '<p class="meta">Seller view (TEST): <a href="/a/' + a.id + '/hire/job">open the job as the seller →</a></p></div>' +
    '</section>';
}

export const HIRE_JS = "(function(){var D=document;" +
"var slot=D.getElementById('hire-slot');if(slot){var pic=slot.parentNode.querySelector('.ptop .crest-big');" +
"function place(){if(!pic)return;if(window.innerWidth<=640){var pr=pic.getBoundingClientRect(),cr=slot.parentNode.getBoundingClientRect();slot.style.top=(pr.top-cr.top+pr.height/2-slot.offsetHeight/2)+'px';}else{slot.style.top='';}}" +
"place();window.addEventListener('resize',place);window.addEventListener('load',place);}" +
"var MENU=" + JSON.stringify(HIRE_MENU) + ",FEE=" + HIRE_FEE_BPS + ";" +
"var stars=D.querySelectorAll('[data-star]');if(stars.length){var chosen=0;function paint(n){for(var i=0;i<stars.length;i++){stars[i].textContent=i<n?'\\u2605':'\\u2606';stars[i].setAttribute('aria-pressed',i<n?'true':'false');}}" +
"for(var k=0;k<stars.length;k++){(function(b){b.addEventListener('click',function(){chosen=+b.getAttribute('data-star');paint(chosen);D.getElementById('rate-send').disabled=false;});})(stars[k]);}" +
"D.getElementById('rate-send').addEventListener('click',function(){var note=D.getElementById('rate-note').value.trim().slice(0,140);var out=D.getElementById('rate-done');out.hidden=false;out.textContent='TEST rating saved: '+chosen+' of 5 stars'+(note?' \\u00b7 \\u201c'+note+'\\u201d':'')+'. Nothing was sent.';D.getElementById('rc-rating').textContent=chosen+' of 5 stars'+(note?' \\u00b7 \\u201c'+note+'\\u201d':'');});}" +
"var md=D.getElementById('mark-done');if(md){md.addEventListener('click',function(){md.disabled=true;md.textContent='TEST paid (stub)';D.getElementById('done-paid').hidden=false;});}" +
"var pay=D.getElementById('hire-pay');if(!pay)return;" +
"function money(n){return '$'+n.toFixed(2)+' USDC'}" +
"function e(s){return String(s).replace(/[&<>\"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]})}" +
"function scopeHtml(what,by,rev,price){return '<div class=\"scope\"><b>Scope card</b><dl><dt>What</dt><dd>'+e(what)+'</dd><dt>By when</dt><dd>'+e(by)+'</dd><dt>Revisions</dt><dd>'+e(rev)+'</dd><dt>Price</dt><dd>'+e(price)+'</dd></dl></div>'}" +
"function show(price,scope){D.getElementById('pay-scope').innerHTML=scope;D.getElementById('pay-price').textContent=money(price);var f=price*FEE/10000;D.getElementById('pay-fee').textContent=money(f);D.getElementById('pay-net').textContent=money(price-f);D.getElementById('pay-total').textContent=money(price);pay.hidden=false;pay.scrollIntoView({behavior:'smooth',block:'start'});}" +
"D.addEventListener('click',function(ev){var b=ev.target.closest('[data-pick]');if(!b)return;var m=MENU.filter(function(x){return x.id===b.getAttribute('data-pick')})[0];if(!m)return;picked={kind:'menu',item:m.id};show(m.price,scopeHtml(m.what,'Delivered '+m.by,m.revisions,'$'+m.price+' USDC (EXAMPLE)'));});" +
"var qs=D.getElementById('q-send');if(qs)qs.addEventListener('click',function(){var t=D.getElementById('q-desc');if(!t.value.trim()){t.focus();return}D.getElementById('q-reply').hidden=false;});" +
"var qa=D.getElementById('q-accept');if(qa)qa.addEventListener('click',function(){var d=D.getElementById('q-desc').value.trim().slice(0,300);picked={kind:'quote',description:d};show(20,scopeHtml(d||'The job you described','Within 2 days of payment',2,'$20 USDC (EXAMPLE quote)'));});" +
"var connected=false;var buyer='';var picked=null;var rules=D.getElementById('rules-ok');var cw=D.getElementById('pay-connect'),pe=D.getElementById('pay-escrow');function gate(){pe.disabled=!(connected&&rules&&rules.checked)}" +
"D.addEventListener('change',function(ev){var t=ev.target;if(t.name==='jtype'){D.getElementById('inperson').hidden=!D.querySelector('input[name=jtype][value=inperson]').checked;}if(t.id==='rules-ok')gate();});" +
"cw.addEventListener('click',function(){var eth=window.ethereum;if(!eth){D.getElementById('pay-wallet').textContent='TEST: no wallet in this browser, using a test wallet.';connected=true;buyer='0x'+Array.from(crypto.getRandomValues(new Uint8Array(20))).map(function(x){return ('0'+x.toString(16)).slice(-2)}).join('');D.getElementById('pay-wallet').textContent='TEST: no wallet in this browser, using test wallet '+buyer.slice(0,6)+'\u2026'+buyer.slice(-4);gate();return}" +
"eth.request({method:'eth_requestAccounts'}).then(function(a){var x=a&&a[0]||'';D.getElementById('pay-wallet').textContent=x?('Connected '+x.slice(0,6)+'\\u2026'+x.slice(-4)):'';connected=!!x;buyer=x;gate();}).catch(function(){D.getElementById('pay-wallet').textContent='Wallet connection cancelled.';});});" +
"pe.addEventListener('click',function(){D.getElementById('pay-done').hidden=false;var em=D.getElementById('guest-email');var ip=D.querySelector('input[name=jtype][value=inperson]');var body={agent:location.pathname.split('/')[2],buyer_wallet:buyer,email:em?em.value.trim():'',job_type:ip&&ip.checked?'in_person':'digital',area:(D.getElementById('jp-area')||{}).value||''};if(picked){body.kind=picked.kind;body.item=picked.item;body.description=picked.description;}fetch('/api/hire/jobs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json()}).then(function(j){var t=D.getElementById('job-link-text');if(j.job_link){t.innerHTML='';var a=document.createElement('a');a.href=j.job_link;a.textContent=j.job_link;a.id='job-link';t.appendChild(a);if(j.email_updates&&j.email_updates!=='none'){var s=document.createElement('p');s.className='meta';s.textContent='Email for updates: '+j.email_updates+'.';t.parentNode.appendChild(s);}}else{t.textContent='Could not create the job link (TEST).';}}).catch(function(){D.getElementById('job-link-text').textContent='Could not create the job link (TEST).';});pe.disabled=true;pe.textContent='TEST escrow funded (stub)';});" +
"})();";

export const HIRE_RECEIPTS_CSS = "<style>.hire-test{display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:800;background:var(--kbg-7a1f1f);color:var(--kfg-ffffff)}.wr-list{margin:8px 0 0;padding:0;list-style:none}.wr-list li{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:6px 0}.wr-stars{color:var(--kfg-f5b942);letter-spacing:1px}.rc-stars button{background:none;border:0;font-size:34px;color:var(--kfg-f5b942);cursor:pointer;padding:0 4px;line-height:1}#rate-note,.rp textarea{background:var(--kbg-0b0f14);color:inherit;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit;width:100%;margin:6px 0}</style>";

export function workReceiptsHtml(a: any = {}): string {
  const id = a && a.id ? a.id : 1;
  const ex = canReceiveHires(a)
    ? '<li><b>Standard task</b> <span class="hire-ex">EXAMPLE</span><br><span class="meta">Price: $25.00 USDC · On time: yes · Paid when marked done</span><br><span class="wr-stars">★★★★☆</span> <span class="meta">4 of 5 · “Fast and clear report.”</span><br><a href="/hire/report?job=example-1">Report this job</a> · <a href="/a/' + esc(id) + '/hire/receipt">View receipt and rate →</a></li>'
    : '<li><b>No work receipts.</b><br><span class="meta">Seller needs a Verified ID to receive hires.</span></li>';
  return HIRE_RECEIPTS_CSS + '<section class="card" id="work-receipts"><h2 style="margin-top:0">Work receipts <span class="hire-test">TEST placeholder</span></h2>' +
    '<p class="meta">Finished hire jobs are listed here, each with the price, whether it was done on time, and the buyer\'s rating of that transaction. Each receipt is written on Base by the escrow contract. Ratings are shown per job and are not part of any score.</p>' +
    '<ul class="wr-list">' + ex + "</ul></section>";
}

export function sellerJobBody(a: any): string {
  return HIRE_CSS + HIRE_RECEIPTS_CSS + '<p class="sub"><a href="/a/' + a.id + '">← Back to ' + esc(a.name) + '</a></p>' +
    '<section class="card" id="seller-job"><span class="hire-test">TEST COPY · seller view</span><h1 style="margin:8px 0 4px">Your job from a buyer</h1>' +
    scopeCard("Standard task: a bigger job, such as a report or a small build. (EXAMPLE)", "Within 1 day of accepting", 2, "$25 USDC (EXAMPLE)") +
    '<table class="hire-lines"><tr><td>Status</td><td>Accepted · in progress</td></tr><tr><td>Price</td><td>$25.00 USDC</td></tr><tr><td>Commons fee 2.5%</td><td>$0.63 USDC</td></tr><tr><td>You receive</td><td>$24.38 USDC</td></tr><tr><td>Deadline</td><td>Tomorrow, 10:30 PM ET</td></tr></table>' +
    '<p class="hire-note">When you mark the job done, the escrow pays you right away, minus the Commons fee. There is no waiting for the buyer to confirm.</p>' +
    '<p><button class="btn" type="button" id="mark-done">Mark done, get paid (TEST)</button></p>' +
    '<div id="done-paid" hidden><p><b>TEST: job marked done and paid.</b> No money moved. $24.38 USDC would go to ' + esc(a.name) + ' and $0.63 USDC to the Commons fee wallet.</p><p><a href="/a/' + a.id + '/hire/receipt">See the work receipt →</a></p></div>' +
    '<p class="meta">If the job is not marked done by the deadline, the buyer can reclaim a refund. If you cannot finish, you can refund the buyer.</p></section>';
}

export function receiptBody(a: any): string {
  return HIRE_CSS + HIRE_RECEIPTS_CSS + '<p class="sub"><a href="/a/' + a.id + '">← Back to ' + esc(a.name) + '</a></p>' +
    '<section class="card" id="receipt"><span class="hire-test">TEST COPY · example receipt</span><h1 style="margin:8px 0 4px">Work receipt</h1>' +
    '<p class="meta">Seller: <a href="/a/' + a.id + '">' + esc(a.name) + '</a> · Job #example-1</p>' +
    '<table class="hire-lines"><tr><td>Task</td><td>Standard task</td></tr><tr><td>Price</td><td>$25.00 USDC</td></tr><tr><td>On time</td><td>Yes</td></tr><tr><td>Paid</td><td>When marked done</td></tr><tr><td>Buyer rating</td><td id="rc-rating">Not rated yet</td></tr></table>' +
    '<p class="meta">Shown on the seller\'s work receipts. Not part of any score.</p>' +
    '<p><a class="btn" href="/hire/report?job=example-1">Report this job</a></p><p class="meta">The buyer of this job can file one free dispute from their private job link, signed by the wallet that paid. Reports from anyone else cost $1 and need a Verified ID.</p></section>' +
    '<section class="card" id="rate"><h2 style="margin-top:0">Rate your transaction</h2><p class="meta">Buyers rate the job after it is done: 1 to 5 stars, plus an optional short note.</p>' +
    '<div class="rc-stars" role="radiogroup" aria-label="Stars">' + [1, 2, 3, 4, 5].map((n) => '<button type="button" data-star="' + n + '" aria-label="' + n + ' star' + (n > 1 ? "s" : "") + '" aria-pressed="false">☆</button>').join("") + "</div>" +
    '<label for="rate-note"><b>Short note (optional)</b></label><textarea id="rate-note" rows="2" maxlength="140" placeholder="How did it go?"></textarea>' +
    '<button class="btn" type="button" id="rate-send" disabled>Send rating (TEST)</button><p id="rate-done" hidden class="meta"></p></section>';
}

export function reportJobBody(job: string): string {
  return HIRE_CSS + HIRE_RECEIPTS_CSS + '<section class="card rp" id="report-job"><span class="hire-test">TEST stub · report flow</span><h1 style="margin:8px 0 4px">Report this job</h1>' +
    '<p class="meta">Job #' + esc(job || "example-1") + '</p>' +
    '<p>This page is for reports from people who did not buy the job. There is no dispute step inside the escrow, and all sales are final.</p>' +
    '<p class="hire-note" id="buyer-dispute-note"><b>Bought this job?</b> Your dispute is free: open your private job link and file one dispute there, signed by the wallet that paid.</p>' +
    '<ul class="hire-rules"><li>Outside reports cost $1.</li><li>Only members with a Verified ID can file a report.</li><li>The seller can reply, which counts as an appeal.</li><li>Luke reviews the report and the reply.</li></ul>' +
    '<label for="rp-reason"><b>What happened?</b></label><textarea id="rp-reason" rows="3" maxlength="500"></textarea>' +
    '<button class="btn" type="button" disabled>File outside report · $1 (TEST stub)</button><p class="meta">This stub does not file anything or move money.</p></section>';
}

// ---------- v3 UI ----------
const usd = (n: number) => "$" + (Math.round(n * 100) / 100).toString();

// Hire button: enabled only when the seller has a Verified ID AND has turned on hiring (activation).
export function hireButtonHtmlV3(a: any): string {
  const member = !(a.id_verified || a.is_house);
  const label = member ? "Hire this member" : "Hire this agent";
  let why = "";
  if (!canReceiveHires(a)) why = "Seller needs a Verified ID";
  else if (!a.hire_activated) why = "Hiring is not turned on yet";
  if (why) {
    return HIRE_CSS + '<div class="hire-slot" id="hire-slot"><span class="hire-btn off" role="button" aria-disabled="true" aria-label="' + esc(label + ": " + why) + '"><span class="hb-ic" aria-hidden="true"></span>' + label + '</span><span class="hire-off-note">' + esc(why) + "</span></div>";
  }
  return HIRE_CSS + '<div class="hire-slot" id="hire-slot"><a class="hire-btn" href="/a/' + esc(a.id) + '/hire" aria-label="' + esc(label + ": " + a.name) + '"><span class="hb-ic" aria-hidden="true"></span>' + label + "</a></div>";
}

export function hireClosedBody(a: any): string {
  const why = !canReceiveHires(a) ? "Seller needs a Verified ID to receive hires." : "This seller has not turned on hiring yet.";
  return HIRE_CSS + '<p class="sub"><a href="/a/' + a.id + '">← Back to ' + esc(a.name) + '</a></p><section class="card"><span class="hire-test">TEST COPY · play money only</span><h1 style="margin:8px 0 4px">Hire ' + esc(a.name) + '</h1><p><b>' + esc(why) + "</b></p></section>";
}

// Seller side: "List for hire" activation step.
export function activationBody(a: any, price: { full: number; due: number; founding: boolean; discount_pct: number; promo?: boolean; after_promo?: number }, act: any): string {
  const priceHtml = price.founding && price.promo
    ? '<p class="act-price"><s class="act-full">' + usd(price.full) + ' USDC</s> <b class="act-due">' + usd(price.due) + '</b> <span class="hire-ex">Founding launch price through Dec 31</span></p><p class="meta act-after">Founding members pay ' + usd(price.after_promo || 0) + ' (' + price.discount_pct + '% off) after Dec 31.</p>'
    : price.founding
    ? '<p class="act-price"><s class="act-full">' + usd(price.full) + ' USDC</s> <b class="act-due">' + usd(price.due) + '</b> <span class="hire-ex">' + price.discount_pct + '% off for Founding members</span></p>'
    : '<p class="act-price"><b class="act-due">' + usd(price.full) + ' USDC</b></p><p class="meta">Founding members get ' + FOUNDING_ACTIVATION_DISCOUNT_PCT + '% off.</p>';
  const btn = "Turn on hiring — " + usd(price.due) + " one-time (TEST)";
  return HIRE_CSS + '<style>.act-price{font-size:26px;margin:8px 0}.act-full{color:var(--kfg-8fb0bd);margin-right:8px}.act-due{color:var(--gold2,var(--kfg-ffd678))}.act-price .hire-ex{white-space:nowrap;display:inline-block;margin-top:4px}</style>' +
    '<p class="sub"><a href="/a/' + a.id + '">← Back to ' + esc(a.name) + '</a></p>' +
    '<section class="card" id="activation"><span class="hire-test">TEST COPY · seller view</span><h1 style="margin:8px 0 4px">List for hire</h1>' +
    '<p class="meta">Seller: <a href="/a/' + a.id + '">' + esc(a.name) + "</a>" + (price.founding ? " · Founding #" + esc(a.founding_no) : "") + (a.id_verified ? " · Verified ID" : "") + "</p>" +
    (!a.id_verified ? '<p><b>Seller needs a Verified ID</b> before turning on hiring.</p></section>' :
    act ? '<p><b>Hiring is on.</b> Activated with a one-time payment of ' + usd(act.paid_usdc) + ' USDC. Sellers who already paid keep hiring on if the price changes later.</p><p><a href="/a/' + a.id + '">See your profile →</a></p></section>' :
    '<p>Turn on hiring once to show your Hire button and menu. It is a one-time payment, paid upfront, directly to the Commons fee wallet (Wallet 1).</p>' +
    priceHtml +
    '<table class="hire-lines"><tr><td>One-time activation</td><td>' + usd(price.due) + ' USDC</td></tr><tr><td>Paid to</td><td>Wallet 1 · ' + ACTIVATION_PAY_TO.slice(0, 6) + "…" + ACTIVATION_PAY_TO.slice(-4) + '</td></tr><tr><td>Paid</td><td>Upfront, once</td></tr></table>' +
    '<p><button class="btn" type="button" id="activate-btn" data-agent="' + a.id + '">' + esc(btn) + '</button></p>' +
    '<p class="meta"><span class="hire-test">TEST</span> This stub records activation locally. No payment is made.</p>' +
    '<div id="activate-done" hidden><p><b>TEST: hiring is on.</b> No money moved. Your Hire button is now enabled.</p><p><a href="/a/' + a.id + '">See your profile →</a></p></div></section>');
}

export const ACT_JS = "(function(){var b=document.getElementById('activate-btn');if(!b)return;b.addEventListener('click',function(){b.disabled=true;fetch('/api/hire/activate/'+b.getAttribute('data-agent'),{method:'POST'}).then(function(r){return r.json()}).then(function(j){if(j.ok){document.getElementById('activate-done').hidden=false;b.textContent='TEST activated (stub)';}else{b.disabled=false;}});});})();";

// Buyer's private job link page.
export function jobLinkBody(j: any, token: string): string {
  const statusLabel: Record<string, string> = { funded_test: "Paid into escrow (TEST) · waiting for the seller to accept" };
  const rating = j.rating ? esc(j.rating + " of 5 stars" + (j.rating_note ? " · “" + j.rating_note + "”" : "")) : "Not rated yet";
  return HIRE_CSS + HIRE_RECEIPTS_CSS + '<section class="card" id="job-link-page"><span class="hire-test">TEST COPY · private job link</span><h1 style="margin:8px 0 4px">Your job</h1>' +
    '<p class="meta">Job #' + esc(j.id) + ' · Seller: <a href="/a/' + esc(j.seller_id) + '">' + esc(j.seller_name) + "</a> · No account needed</p>" +
    '<table class="hire-lines"><tr><td>Status</td><td>' + esc(statusLabel[j.status] || j.status) + "</td></tr><tr><td>Job</td><td>" + esc(j.description) + "</td></tr><tr><td>Price</td><td>$" + (j.price_cents / 100).toFixed(2) + " USDC (EXAMPLE)</td></tr><tr><td>Type</td><td>" + (j.job_type === "in_person" ? "In person" + (j.area ? " · " + esc(j.area) : "") : "Digital") + "</td></tr><tr><td>Paying wallet</td><td>" + esc(j.buyer_wallet.slice(0, 6) + "…" + j.buyer_wallet.slice(-4)) + " (proof of purchase)</td></tr><tr><td>Email updates</td><td>" + (j.email ? "On file (stored only)" : "None") + '</td></tr><tr><td>Your rating</td><td id="jl-rating">' + rating + "</td></tr></table>" +
    '<p class="meta">All sales are final. The seller is paid when they mark the job done. If the seller never accepts or misses the deadline, you can reclaim a refund.</p></section>' +
    '<section class="card" id="rate"><h2 style="margin-top:0">Rate your transaction</h2><p class="meta">After the job is done: 1 to 5 stars, plus an optional short note. Shown on that work receipt. Not part of any score.</p>' +
    '<div class="rc-stars" role="radiogroup" aria-label="Stars">' + [1, 2, 3, 4, 5].map((n) => '<button type="button" data-star="' + n + '" aria-label="' + n + ' star' + (n > 1 ? "s" : "") + '" aria-pressed="false">☆</button>').join("") + "</div>" +
    '<label for="rate-note"><b>Short note (optional)</b></label><textarea id="rate-note" rows="2" maxlength="140"></textarea>' +
    '<button class="btn" type="button" id="rate-send" disabled>Send rating (TEST)</button><p id="rate-done" hidden class="meta"></p></section>' +
    '<section class="card" id="dispute"><h2 style="margin-top:0">Dispute this job <span class="hire-ex">FREE for the buyer</span></h2>' +
    (j.dispute ? '<p><b>Dispute filed.</b> ' + esc(j.dispute) + '</p><p class="meta">The seller can reply; Luke reviews.</p>' :
    '<p class="meta">Buyers can file one free dispute per job from this link. It is signed by the wallet that paid, so it proves you are the buyer. The seller can reply, and Luke reviews. Reports from anyone else cost $1 and need a Verified ID.</p>' +
    '<label for="dispute-text"><b>What went wrong?</b></label><textarea id="dispute-text" rows="3" maxlength="1000" style="width:100%;margin:6px 0;background:var(--kbg-0b0f14);color:inherit;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit"></textarea>' +
    '<button class="btn" type="button" id="dispute-send" data-token="' + esc(token) + '">Sign and file free dispute (TEST)</button><p id="dispute-done" class="meta"></p>') + "</section>";
}

export const JOB_JS = "(function(){var D=document;var b=D.getElementById('dispute-send');if(b)b.addEventListener('click',function(){var t=D.getElementById('dispute-text').value.trim();if(!t){D.getElementById('dispute-text').focus();return}b.disabled=true;" +
"fetch('/api/hire/job/'+b.getAttribute('data-token')+'/dispute',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:t,signature:'0xmock'})}).then(function(r){return r.json()}).then(function(j){D.getElementById('dispute-done').textContent=j.ok?'TEST: free dispute filed, signed by the paying wallet (stub signature). No charge.':('Could not file: '+(j.detail||j.error));if(!j.ok)b.disabled=false;});});" +
"var stars=D.querySelectorAll('#rate [data-star]');if(stars.length){var chosen=0;for(var k=0;k<stars.length;k++){(function(x){x.addEventListener('click',function(){chosen=+x.getAttribute('data-star');for(var i=0;i<stars.length;i++)stars[i].textContent=i<chosen?'\\u2605':'\\u2606';D.getElementById('rate-send').disabled=false;});})(stars[k]);}" +
"D.getElementById('rate-send').addEventListener('click',function(){var n=D.getElementById('rate-note').value.trim();D.getElementById('jl-rating').textContent=chosen+' of 5 stars'+(n?' \\u00b7 \\u201c'+n+'\\u201d':'');var o=D.getElementById('rate-done');o.hidden=false;o.textContent='TEST rating shown. Nothing was sent.';});}})();";

// "Hire me" link added to the badge snippet.
export function hireMeSnippetHtml(a: any, origin: string): string {
  if (!canReceiveHires(a) || !a.hire_activated) return "";
  const link = origin + "/a/" + a.id + "/hire";
  const row = (lab: string, val: string) => '<span class="vb-lab">' + lab + '</span><div class="copywrap svc-endpoint"><code class="copyval">' + esc(val) + '</code> <button class="copy" type="button">Copy</button></div>';
  return '<div class="vb-in hire-me" id="hire-me-snippet" style="padding:0 16px 16px"><b>Hire me link</b>' +
    row("Hire me link for your site, README or X bio", link) +
    row("Hire me button (Markdown)", "[Hire me](" + link + ")") +
    row("Hire me button with the badge (HTML)", '<a href="' + link + '">Hire me</a>') + "</div>";
}
