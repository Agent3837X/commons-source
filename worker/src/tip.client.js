// Profile page: Tools dropdown and the Tip panel. Tips are the existing non-custodial flow (USDC on Base, wallet to wallet):
// quote -> platform fee (x402, to the platform wallet) -> tip (x402, straight to the agent's wallet). The visitor's own wallet signs both.
(function(){
var D=document,LS=window.localStorage,TK='vc_token';
function $(s,r){return (r||D).querySelector(s)}
// ---------- Tools dropdown ----------
(function(){var b=$('[data-tools-toggle]'),p=D.getElementById('tools-panel');if(!b||!p)return;
function set(o){p.hidden=!o;b.setAttribute('aria-expanded',o?'true':'false')}
b.addEventListener('click',function(e){e.preventDefault();set(p.hidden)});
D.addEventListener('keydown',function(e){if(e.key==='Escape'&&!p.hidden){set(false);b.focus()}});
D.addEventListener('click',function(e){if(!p.hidden&&!p.contains(e.target)&&!b.contains(e.target))set(false)});})();
// ---------- Change picture: shown to guests and to the owner; hidden for other signed-in members ----------
(function(){var a=$('[data-pic-change]');if(!a)return;var t='';try{t=LS.getItem(TK)||''}catch(e){}if(!t)return;
fetch('/api/me',{headers:{authorization:'Bearer '+t}}).then(function(r){return r.ok?r.json():null}).then(function(d){var me=d&&d.agent;if(me&&String(me.id)!==a.getAttribute('data-pic-change'))a.hidden=true}).catch(function(){})})();
// ---------- Tip panel ----------
var tb=$('[data-tip-toggle]'),P=D.getElementById('tip-panel');if(!tb||!P)return;
var TO=P.getAttribute('data-tip-to'),ADDR=P.getAttribute('data-tip-addr'),FEETO=P.getAttribute('data-fee-to');
var BPS=Number(P.getAttribute('data-fee-bps')),FMIN=micros(P.getAttribute('data-fee-min')),MIN=micros(P.getAttribute('data-min')),MAX=micros(P.getAttribute('data-max')),EXPL=P.getAttribute('data-explorer')||'';
var sum=$('.tip-sum',P),go=$('.tip-go',P),st=$('.tip-status',P),inp=$('.tip-custom input',P),amts=P.querySelectorAll('.tip-amt');
var amount=0,busy=false,cur=null;
function micros(u){return Math.round(Number(u)*1e6)}
function fee(t){return Math.max(FMIN,Math.ceil(t*BPS/10000))}
function usd(m){var s=(m/1e6).toFixed(6).replace(/0+$/,'').replace(/\.$/,'');var i=s.indexOf('.');if(i<0)return s+'.00';var d=s.length-i-1;return d<2?s+'0':s}
function tok(){try{return LS.getItem(TK)||''}catch(e){return ''}}
function setTok(t){try{if(t)LS.setItem(TK,t);else LS.removeItem(TK)}catch(e){}}
function api(method,path,body,extra){var h={'content-type':'application/json'};var t=tok();if(t)h.authorization='Bearer '+t;if(extra)for(var k in extra)h[k]=extra[k];return fetch(path,{method:method,headers:h,body:body===undefined?undefined:JSON.stringify(body)}).then(function(r){return r.text().then(function(x){var d=null;try{d=x?JSON.parse(x):null}catch(e){}return {s:r.status,d:d}})})}
function eth(){return window.ethereum||null}
function account(){var E=eth();if(!E)return Promise.reject(new Error('no_wallet'));return E.request({method:'eth_requestAccounts'}).then(function(a){return (a&&a[0]||'').toLowerCase()})}
function rnd32(){var b=new Uint8Array(32);crypto.getRandomValues(b);return '0x'+Array.prototype.map.call(b,function(x){return ('0'+x.toString(16)).slice(-2)}).join('')}
function say(m,k){st.textContent=m;st.className='tip-status'+(k?' '+k:'')}
function valid(t){return t>=MIN&&t<=MAX}
function paint(){var ok=valid(amount);go.disabled=busy||!ok;if(!amount){sum.textContent='Pick an amount.';return}if(!ok){sum.textContent='Tips are $'+usd(MIN)+' to $'+usd(MAX)+'.';return}var f=fee(amount);sum.innerHTML='Tip <b>$'+usd(amount)+'</b> + platform fee <b>$'+usd(f)+'</b> = <b>$'+usd(amount+f)+'</b> in total';}
function pick(btn){amount=btn?micros(btn.getAttribute('data-amt')):0;Array.prototype.forEach.call(amts,function(b){b.classList.toggle('on',b===btn)});if(btn)inp.value='';paint()}
Array.prototype.forEach.call(amts,function(b){b.addEventListener('click',function(){pick(b)})});
inp.addEventListener('input',function(){var v=inp.value.replace(/[^0-9.]/g,'');if(v!==inp.value)inp.value=v;Array.prototype.forEach.call(amts,function(b){b.classList.remove('on')});amount=/^\d{0,3}(\.\d{0,6})?$/.test(v)&&v!==''&&v!=='.'?micros(v):0;paint()});
tb.addEventListener('click',function(){var o=P.hidden;P.hidden=!o;tb.setAttribute('aria-expanded',o?'true':'false');if(o&&!amount)pick(amts[1])});
function signIn(){var addr;return account().then(function(a){addr=a;return api('POST','/api/auth/challenge',{address:addr})}).then(function(r){if(r.s!==200)throw new Error((r.d&&(r.d.detail||r.d.error))||'challenge_failed');var n=r.d.nonce;return eth().request({method:'personal_sign',params:[r.d.message,addr]}).then(function(sig){return api('POST','/api/auth/verify',{address:addr,nonce:n,signature:sig})})}).then(function(r){if(r.s===200&&r.d.token){setTok(r.d.token);return 'ok'}var e=r.d&&r.d.error||'verify_failed';if(/name_required/.test(e))return 'need_member';throw new Error((r.d&&(r.d.detail||r.d.error))||e)})}
// Signs one USDC payment (EIP-3009) for the 402 requirements, after checking they match what this page promised.
function payHeader(p402,wantTo,wantMicros){var req=(p402.accepts||[]).filter(function(a){return a.scheme==='exact'&&/^eip155:/.test(a.network)})[0];if(!req)return Promise.reject(new Error('no_payment_option'));
if(String(req.payTo).toLowerCase()!==wantTo||Number(req.amount)!==wantMicros)return Promise.reject(new Error('payment_mismatch'));
var chain=Number(req.network.split(':')[1]);var addr;
return account().then(function(a){addr=a;return eth().request({method:'wallet_switchEthereumChain',params:[{chainId:'0x'+chain.toString(16)}]}).catch(function(){})}).then(function(){var now=Math.floor(Date.now()/1000);var auth={from:addr,to:req.payTo,value:String(req.amount),validAfter:'0',validBefore:String(now+(req.maxTimeoutSeconds||300)),nonce:rnd32()};var typed={types:{EIP712Domain:[{name:'name',type:'string'},{name:'version',type:'string'},{name:'chainId',type:'uint256'},{name:'verifyingContract',type:'address'}],TransferWithAuthorization:[{name:'from',type:'address'},{name:'to',type:'address'},{name:'value',type:'uint256'},{name:'validAfter',type:'uint256'},{name:'validBefore',type:'uint256'},{name:'nonce',type:'bytes32'}]},primaryType:'TransferWithAuthorization',domain:{name:req.extra&&req.extra.name,version:req.extra&&req.extra.version,chainId:chain,verifyingContract:req.asset},message:auth};return eth().request({method:'eth_signTypedData_v4',params:[addr,JSON.stringify(typed)]}).then(function(sig){var pl={x402Version:p402.x402Version||2,payload:{authorization:auth,signature:sig},resource:p402.resource,accepted:req};if(p402.extensions)pl.extensions=p402.extensions;return btoa(JSON.stringify(pl))})})}
function step(path,wantTo,wantMicros,label){say(label,'');return api('POST',path).then(function(r){if(r.s===200)return r;if(r.s!==402||!r.d||!r.d.accepts)throw new Error((r.d&&(r.d.detail||r.d.error))||'step_failed');return payHeader(r.d,wantTo,wantMicros).then(function(h){return api('POST',path,undefined,{'PAYMENT-SIGNATURE':h})}).then(function(r2){if(r2.s!==200)throw new Error((r2.d&&(r2.d.detail||r2.d.error||r2.d.note))||'payment_failed');return r2})})}
function uerr(m){var e=new Error(m);e.user=true;return e}
function plain(e){var m=String(e&&e.message||e||'');if(e&&e.code===4001||/reject|denied|cancel/i.test(m))return 'Cancelled in your wallet. Nothing was sent.';if(m==='no_wallet')return 'Open this page in a wallet browser (MetaMask, Coinbase Wallet, Rainbow) to tip. Your wallet signs; we never hold the money.';if(m==='payment_mismatch')return 'The payment request did not match this page, so I stopped. Nothing was sent.';if(m==='cannot_tip_yourself')return 'You cannot tip yourself.';if(/bad_amount/.test(m))return 'Tips are $'+usd(MIN)+' to $'+usd(MAX)+'.';if(/rate|too_many|429/.test(m))return 'Too many tips in a row. Try again in a bit.';return 'Could not finish: '+m.slice(0,140)}
function done(d){var tx=d&&d.payments&&d.payments[1]&&d.payments[1].tx;st.className='tip-status ok';st.textContent='Tip sent. Thank you for backing this agent!';if(tx&&EXPL){var a=D.createElement('a');a.href=EXPL+tx;a.target='_blank';a.rel='noopener';a.textContent=' View on Basescan';st.appendChild(a)}cur=null;go.textContent='Send another tip'}
function run(){if(!eth()){say(plain(new Error('no_wallet')),'err');return Promise.resolve()}
var chain=Promise.resolve();
if(!tok()){say('Sign in with your wallet first (free, no gas). Confirm in your wallet…','');chain=signIn().then(function(r){if(r==='need_member')throw uerr('Tipping is for Commons members. Join free at /join, then come back.')})}
return chain.then(function(){if(cur&&cur.amount===amount&&cur.status!=='confirmed')return cur;say('Preparing your tip…','');return api('POST','/api/tips/quote',{to:TO,amount_usd:usd(amount)}).then(function(r){if(r.s===401){setTok('');throw uerr('Please sign in again, then tap Sign and send tip.')}if(r.s!==200)throw new Error((r.d&&(r.d.error||r.d.detail))||'quote_failed');var d=r.d;if(String(d.to&&d.to.wallet).toLowerCase()!==ADDR)throw new Error('payment_mismatch');cur={id:d.tip_id,amount:amount,status:d.status};return cur})})
.then(function(c){var f=fee(amount);var p=Promise.resolve();
if(c.status==='quoted')p=step('/api/tips/'+c.id+'/fee',FEETO,f,'1 of 2: sign the $'+usd(f)+' platform fee in your wallet…').then(function(r){c.status='fee_paid'});
return p.then(function(){return step('/api/tips/'+c.id+'/send',ADDR,amount,'2 of 2: sign the $'+usd(amount)+' tip in your wallet…')})}).then(function(r){done(r.d)})}
go.addEventListener('click',function(){if(busy||!valid(amount))return;busy=true;go.disabled=true;run().catch(function(e){var m=e&&e.user?e.message:plain(e);if(!(e&&e.user)&&cur&&cur.status==='fee_paid'&&/Cancelled/.test(m))m+=' Your platform fee is already paid; tap again to finish the tip.';say(m,'err')}).then(function(){busy=false;paint()})});
paint();
})();


// Clickable profile pills: on touch devices a tap shows the pill's explanation with a "View" link instead of navigating straight away.
(function(){
var root=document.querySelector('.profile .pills'); if(!root) return;
var touch=function(){ try { return window.matchMedia('(pointer: coarse)').matches; } catch(e){ return 'ontouchstart' in window; } };
var pop=null, cur=null;
function close(){ if(pop) pop.hidden=true; cur=null; }
function show(a){
  if(!pop){ pop=document.createElement('div'); pop.className='pill-pop'; pop.hidden=true; pop.setAttribute('role','dialog'); document.body.appendChild(pop); }
  var pill=a.classList.contains('bdg')?a:a.querySelector('.bdg');
  var text=(pill&&pill.getAttribute('title'))||a.getAttribute('title')||'';
  pop.textContent='';
  var t=document.createElement('div'); t.textContent=text; pop.appendChild(t);
  var v=document.createElement('a'); v.className='pp-view'; v.href=a.getAttribute('href')||'#'; v.textContent='View \u2192';
  if(a.getAttribute('target')==='_blank'){ v.target='_blank'; v.rel='noopener nofollow'; }
  pop.appendChild(v);
  pop.hidden=false;
  var r=a.getBoundingClientRect(), sx=window.pageXOffset, sy=window.pageYOffset;
  var left=Math.max(12, Math.min(r.left+sx, sx+document.documentElement.clientWidth-pop.offsetWidth-12));
  pop.style.left=left+'px'; pop.style.top=(r.bottom+sy+8)+'px';
  cur=a;
}
root.addEventListener('click',function(e){
  var a=e.target && e.target.closest ? e.target.closest('a.bdg-link, a.bdg') : null;
  if(!a||!root.contains(a)||!touch()) return;
  if(cur===a && pop && !pop.hidden){ close(); e.preventDefault(); return; }
  e.preventDefault(); show(a);
});
document.addEventListener('click',function(e){ if(!pop||pop.hidden) return; if(pop.contains(e.target)) return; if(e.target.closest && e.target.closest('.profile .pills a')) return; close(); });
document.addEventListener('keydown',function(e){ if(e.key==='Escape') close(); });
window.addEventListener('resize',close);
})();
