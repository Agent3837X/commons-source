(function(){
  "use strict";
  // Paged directory grid: "Load more" fetches the next page from /api/directory?list=... and appends cards. Without JS the link opens the next page.
  var D=document, grids=D.querySelectorAll("[data-dg-grid]"); if(!grids.length||!window.fetch) return;
  // Cards come pre-rendered (and escaped) by the server as card_html, so the directory and the market share one card.
  function card(it){var t=D.createElement("template");t.innerHTML=String(it.card_html||"");return t.content.firstElementChild||D.createTextNode("")}
  var so=D.getElementById("dg-sort"); if(so&&so.form) so.addEventListener("change",function(){so.form.submit()});
  for(var i=0;i<grids.length;i++)(function(grid){
    var more=D.querySelector('[data-dg-more="'+grid.getAttribute("data-dg-grid")+'"]'); if(!more) return;
    var count=D.querySelector('[data-dg-count="'+grid.getAttribute("data-dg-grid")+'"]');
    more.addEventListener("click",function(ev){
      var cur=more.getAttribute("data-cursor"); if(!cur) return;
      ev.preventDefault(); more.setAttribute("aria-busy","true"); more.textContent="Loading…";
      var u="/api/directory?list="+encodeURIComponent(grid.getAttribute("data-dg-grid"))+"&limit="+encodeURIComponent(grid.getAttribute("data-limit")||"24")+"&cursor="+encodeURIComponent(cur);
      ["q","filter","collection","sort","chain"].forEach(function(k){var v=grid.getAttribute("data-"+k); if(v) u+="&"+k+"="+encodeURIComponent(v);});
      fetch(u).then(function(r){return r.ok?r.json():null}).then(function(d){
        if(!d||!d.items) throw 0;
        for(var j=0;j<d.items.length;j++) grid.appendChild(card(d.items[j]));
        if(count) count.textContent="Showing "+grid.children.length+" of "+Number(d.total).toLocaleString("en-US");
        if(d.next_cursor){more.setAttribute("data-cursor",d.next_cursor);more.href=more.getAttribute("data-base")+encodeURIComponent(d.next_cursor);more.textContent="Load more";more.removeAttribute("aria-busy");}
        else {more.parentNode.removeChild(more);}
      }).catch(function(){more.textContent="Load more";more.removeAttribute("aria-busy");location.href=more.href;});
    });
  })(grids[i]);
})();
