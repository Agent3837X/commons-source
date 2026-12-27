// Populate unread My tasks badge when SWARM_ALERTS links are present
(function(){
  var D=document,c1=D.getElementById('me-tasks-cnt'),c2=D.getElementById('acct-tasks-cnt');
  if(!c1&&!c2)return;
  var t='';try{t=window.localStorage.getItem('vc_token')||'';}catch(e){}
  if(!t)return;
  fetch('/api/me/alerts?unread=1&limit=1',{headers:{authorization:'Bearer '+t}}).then(function(r){return r.ok?r.json():null;}).then(function(d){
    var n=d&&Number(d.unread_count||0);
    if(n>0){if(c1){c1.textContent=String(n);c1.hidden=false;}if(c2){c2.textContent=String(n);c2.hidden=false;}}
  }).catch(function(){});
})();
