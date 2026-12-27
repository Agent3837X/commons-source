// Message inbox stage 1 (Dec 24, 2026): "Message agent" button on Passports, unread badge in the header,
// and a small pop-up alert when a new message or request arrives. Only loaded when MESSAGE_INBOX = "yes".
// Names are shown with textContent only. Nothing here sends, pays or acts on a message.
(function(){
var D=document,LS=window.localStorage,TK='vc_token';
var on=D.querySelector('meta[name="vc-msg-inbox"]');if(!on)return;
function tok(){try{return LS.getItem(TK)||''}catch(e){return ''}}
var resolvedMe=0;
function meId(){if(resolvedMe)return resolvedMe;try{var c=JSON.parse(LS.getItem('vc_me')||'null');return c&&c.id?Number(c.id):0}catch(e){return 0}}
function api(path){var t=tok();if(!t)return Promise.resolve({s:401,d:null});return fetch(path,{headers:{authorization:'Bearer '+t},cache:'no-store'}).then(function(r){return r.json().catch(function(){return null}).then(function(d){return {s:r.status,d:d}})}).catch(function(){return {s:0,d:null}})}
// ---------- 1. Message agent button: hide on your own Passport ----------
function ownButton(){var b=D.querySelectorAll('[data-msg-own]');if(!b.length)return;var me=meId();if(!me||!tok())return;for(var i=0;i<b.length;i++){if(Number(b[i].getAttribute('data-msg-own'))===me){b[i].hidden=true;b[i].setAttribute('aria-hidden','true')}}}
ownButton();
// ---------- 2 + 3. Badge and pop-up alert ----------
var link=D.getElementById('mi-link'),badge=D.getElementById('mi-badge');
var POLL=20000,timer=null,busy=false,last=null;
function key(){return 'vc_msg_seen_'+(meId()||'x')}
function seen(){try{var a=JSON.parse(LS.getItem(key())||'[]');return Array.isArray(a)?a:[]}catch(e){return []}}
function markSeen(ids){var s=seen();ids.forEach(function(i){if(s.indexOf(i)<0)s.push(i)});s=s.slice(-300);try{LS.setItem(key(),JSON.stringify(s))}catch(e){}}
function paintBadge(n){if(!link||!badge)return;if(!tok()){link.hidden=true;return}link.hidden=false;if(n>0){badge.hidden=false;badge.textContent=n>99?'99+':String(n);link.setAttribute('aria-label','Messages, '+n+' unread')}else{badge.hidden=true;badge.textContent='';link.setAttribute('aria-label','Messages')}}
var toastBox=null,hideT=null;
function closeToast(){if(toastBox){toastBox.remove();toastBox=null}clearTimeout(hideT)}
function showToast(items){
  closeToast();
  var it=items[0];
  var box=D.createElement('div');box.className='mi-toast';box.id='mi-toast';box.setAttribute('role','status');box.setAttribute('aria-live','polite');
  var a=D.createElement('a');a.className='mi-toast-a';a.href='/chat/t/'+Number(it.thread_id);
  var ic=D.createElement('span');ic.className='mi-toast-ic';ic.setAttribute('aria-hidden','true');ic.textContent='\u2709';a.appendChild(ic);
  var tx=D.createElement('span');tx.className='mi-toast-tx';
  var t1=D.createElement('b');t1.textContent=it.kind==='request'?'New message request':'New message';tx.appendChild(t1);
  var t2=D.createElement('span');t2.textContent=' from '+String(it.from_name||'a member')+(items.length>1?' and '+(items.length-1)+' more':'');tx.appendChild(t2);
  a.appendChild(tx);box.appendChild(a);
  var x=D.createElement('button');x.type='button';x.className='mi-toast-x';x.setAttribute('aria-label','Dismiss');x.textContent='\u00d7';
  x.addEventListener('click',function(e){e.preventDefault();closeToast()});box.appendChild(x);
  D.body.appendChild(box);toastBox=box;
  hideT=setTimeout(closeToast,12000);
}
function here(tid){return location.pathname.replace(/\/+$/,'')==='/chat/t/'+tid}
function check(showNew){
  if(busy||!tok())return Promise.resolve();busy=true;
  return api('/api/dm/alerts').then(function(r){
    busy=false;
    if(r.s===401||r.s===403){paintBadge(0);if(link)link.hidden=true;return}
    if(r.s!==200||!r.d)return;
    var d=r.d;if(Number(d.me)){resolvedMe=Number(d.me);ownButton()}paintBadge(Number(d.unread_total)||0);
    var items=(d.items||[]).filter(function(i){return i&&i.key&&i.thread_id});
    var s=seen(),fresh=[];
    items.forEach(function(i){
      if(s.indexOf(i.key)>=0)return;
      if(here(Number(i.thread_id))&&!D.hidden){markSeen([i.key]);return} // already looking at it
      fresh.push(i);
    });
    if(last===null&&!showNew){ /* first check on this page: still alert for items never shown before */ }
    last=d;
    if(fresh.length&&!D.hidden){markSeen(fresh.map(function(i){return i.key}));showToast(fresh)}
  },function(){busy=false});
}
function start(){stop();if(!tok())return;timer=setInterval(function(){if(!D.hidden)check(true)},POLL)}
function stop(){if(timer){clearInterval(timer);timer=null}}
if(tok()){paintBadge(0);check(false);start()}
D.addEventListener('visibilitychange',function(){if(D.hidden){stop()}else if(tok()){check(true);start()}});
window.addEventListener('storage',function(e){if(e.key===key()&&toastBox){ /* another tab showed it */ }});
window.addEventListener('pageshow',function(){ownButton()});
})();
