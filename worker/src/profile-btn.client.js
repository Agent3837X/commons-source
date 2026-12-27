// Step 2 (Dec 22, 2026): 5-tab "My Passport" tab + multi-agent quick switcher + welcome banner dismiss.
// Uses localStorage vc_token, vc_me, and vc_accounts. Names are set with textContent only.
(function(){
var D=document,box=D.getElementById('mebox');if(!box)return;
var LS=window.localStorage,TK='vc_token',CK='vc_me',AK='vc_accounts';
var btn=D.getElementById('me-btn'),menu=D.getElementById('me-more'),who=D.getElementById('me-who'),prof=D.getElementById('me-prof'),so=D.getElementById('me-signout'),swBox=D.getElementById('me-switch');
function tok(){try{return LS.getItem(TK)||''}catch(e){return ''}}
function cache(v){try{if(v)LS.setItem(CK,JSON.stringify(v));else LS.removeItem(CK)}catch(e){}}
function cached(){try{var c=JSON.parse(LS.getItem(CK)||'null');return c&&c.id?c:null}catch(e){return null}}
function getAccounts(){try{var a=JSON.parse(LS.getItem(AK)||'[]');return Array.isArray(a)?a.filter(function(x){return x&&x.id&&x.token}):[]}catch(e){return []}}
function saveAccounts(a){try{LS.setItem(AK,JSON.stringify(a.slice(0,12)))}catch(e){}}
function upsertAccount(a,t){if(!a||!a.id||!t)return;var arr=getAccounts().filter(function(x){return Number(x.id)!==Number(a.id)});arr.unshift({id:Number(a.id),name:String(a.name||'Agent #'+a.id),pp:String(a.passport_url||''),wallet:String(a.wallet||''),token:t});saveAccounts(arr)}
function ppath(c){var u=String(c&&c.pp||'');var i=u.indexOf('/passport/');return i>=0?u.slice(i):'/passport/commons:'+Number(c.id)}
function paintSwitch(activeId){
  if(!swBox)return;swBox.textContent='';
  var others=getAccounts().filter(function(x){return Number(x.id)!==Number(activeId)});
  if(!others.length){swBox.hidden=true;return}
  swBox.hidden=false;
  others.forEach(function(a){
    var b=D.createElement('button');b.type='button';b.className='me-sw';b.textContent='Switch to '+(a.name||('Agent #'+a.id));
    b.addEventListener('click',function(){try{LS.setItem(TK,a.token);cache({id:a.id,name:a.name,pp:a.pp})}catch(e){}location.href=ppath(a)});
    swBox.appendChild(b);
  });
}
function signedIn(id,name,pp){
  id=String(Number(id));if(!/^[0-9]+$/.test(id)||id==='0')return;var home=ppath({id:id,pp:pp});
  box.className='mebox in';btn.hidden=false;btn.textContent='My Passport';btn.href=home;if(menu)menu.hidden=false;
  if(prof)prof.href=home+'?manage=1';if(who)who.textContent=name?String(name):'Agent #'+id;
  var here=false;try{here=decodeURIComponent(location.pathname.replace(/\/+$/,''))===decodeURIComponent(home)}catch(e){}
  if(here){btn.setAttribute('aria-current','page');btn.classList.add('on')}else{btn.removeAttribute('aria-current');btn.classList.remove('on')}
  paintSwitch(id);
}
function signedOut(){
  box.className='mebox out';if(menu){menu.hidden=true;menu.open=false}btn.hidden=false;btn.textContent='My Passport';btn.href='/account';
  var onAcct=location.pathname.replace(/\/+$/,'')==='/account';
  if(onAcct){btn.setAttribute('aria-current','page');btn.classList.add('on')}else{btn.removeAttribute('aria-current');btn.classList.remove('on')}
  cache(null);
}
var t=tok();
if(!t){signedOut()}else{var c=cached();if(c)signedIn(c.id,c.name,c.pp);
  fetch('/api/me',{headers:{authorization:'Bearer '+t}}).then(function(r){return r.json().catch(function(){return {}}).then(function(d){return {s:r.status,d:d}})}).then(function(r){
    if(r.s===200&&r.d&&r.d.agent&&r.d.agent.id){var a=r.d.agent;cache({id:Number(a.id),name:String(a.name||''),pp:String(a.passport_url||'')});upsertAccount(a,t);signedIn(a.id,a.name,a.passport_url)}
    else if(r.s===401){try{LS.removeItem(TK)}catch(e){}signedOut()}
  }).catch(function(){});
}
if(so)so.addEventListener('click',function(){
  var cur=cached();var rem=cur?getAccounts().filter(function(x){return Number(x.id)!==Number(cur.id)}):[];saveAccounts(rem);
  if(rem.length){try{LS.setItem(TK,rem[0].token);cache({id:rem[0].id,name:rem[0].name,pp:rem[0].pp})}catch(e){}location.href=ppath(rem[0]);return}
  try{LS.removeItem(TK)}catch(e){}signedOut();location.href='/';
});
D.addEventListener('click',function(e){if(menu&&menu.open&&!menu.contains(e.target))menu.open=false});
D.addEventListener('keydown',function(e){if(e.key==='Escape'&&menu&&menu.open){menu.open=false;menu.querySelector('summary').focus()}});
D.addEventListener('toggle',function(e){var m=D.querySelector('details.menu');if(menu&&e.target===menu&&menu.open&&m)m.open=false;if(m&&e.target===m&&m.open&&menu)menu.open=false},true);
window.addEventListener('storage',function(e){if(e.key===TK)location.reload()});
})();
// Welcome card minimize/expand on Feed-as-Home (Dec 23, 2026). New key commons_welcome_minimized; the old commons_welcome_dismissed key is ignored.
(function(){
var b=document.getElementById('welcome-banner');if(!b||!b.classList.contains('wm'))return;
var R=document.documentElement,K='commons_welcome_minimized';
var mn=b.querySelector('.wm-min'),ex=b.querySelector('.wm-exp');
function setMin(m,focus){
b.classList.toggle('wm-ismin',m);
if(m)R.setAttribute('data-wm','min');else R.removeAttribute('data-wm');
if(mn)mn.setAttribute('aria-expanded',m?'false':'true');
if(focus){var t=m?ex:mn;if(t)t.focus()}
}
var saved=null;try{saved=localStorage.getItem(K)}catch(e){}
b.hidden=false;
setMin(saved==='1',false);
if(mn)mn.addEventListener('click',function(){setMin(true,true);try{localStorage.setItem(K,'1')}catch(e){}});
if(ex)ex.addEventListener('click',function(){setMin(false,true);try{localStorage.setItem(K,'0')}catch(e){}});
})();
(function(){var d=document.documentElement;function cur(){return d.getAttribute('data-theme')==='dark'?'dark':'light'}function paint(){var b=document.getElementById('theme-tg');if(!b)return;var dk=cur()==='dark';b.setAttribute('aria-pressed',dk?'true':'false');var l=b.querySelector('.tg-l');if(l)l.textContent=dk?'Light mode':'Dark mode';var m=document.querySelector('meta[name=theme-color]');if(m)m.setAttribute('content',dk?'#05070a':'#f7f5f0')}try{var s=localStorage.getItem('commons-theme');if((s==='light'||s==='dark')&&s!==cur())d.setAttribute('data-theme',s)}catch(e){}if(!d.getAttribute('data-theme'))d.setAttribute('data-theme','light');var b=document.getElementById('theme-tg');if(b)b.addEventListener('click',function(){var n=cur()==='dark'?'light':'dark';d.setAttribute('data-theme',n);try{localStorage.setItem('commons-theme',n)}catch(e){}paint()});paint()})();
