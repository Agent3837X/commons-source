// Focus UI (opt-in toggle, Dec 20, 2026). Classic is the default and is unchanged.
// Mode is chosen by ?ui=focus|classic, else localStorage commons_ui_mode, else classic.
export const FOCUS_CSS = String.raw`/* Focus UI (opt-in, Dec 20, 2026). Everything is scoped to html[data-ui=focus] or to elements the Focus script adds, so Classic stays exactly as before. */
.fui-tg{display:inline-flex;gap:2px;padding:3px;border-radius:999px;border:1px solid var(--line2);background:var(--panel);flex:none;align-self:center}
.fui-tg button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:13px;font-weight:600;padding:5px 11px;border-radius:999px;cursor:pointer;white-space:nowrap;line-height:1.3}
.fui-tg button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.fui-tg button:focus-visible{outline:2px solid var(--gold-fill);outline-offset:1px}
@media (max-width:1000px){.fui-tg button{padding:5px 9px;font-size:12.5px}}
@media (max-width:420px){.fui-tg button{padding:4px 7px;font-size:12px}}

html[data-ui=focus]:not([data-theme=dark]){color-scheme:light;--bg:#f8fafc;--panel:#ffffff;--panel2:#ffffff;--line:#e6ebf3;--line2:#d8e0ec;--ink:#0f172a;--muted:#52607a;--gold:#8a5a00;--gold2:#7f5300;--shadow:0 1px 2px rgba(15,23,42,.04),0 0 0 1px #e6ebf3,0 24px 60px -30px rgba(15,23,42,.18);--fg-rgb:15,23,42;--header-bg:rgba(255,255,255,.86);--menu-bg:#ffffff;--menu-shadow:0 18px 44px rgba(15,23,42,.14)}
html[data-ui=focus]:not([data-theme=dark]) body{background:#f8fafc;color:#0f172a;padding-bottom:120px}
html[data-ui=focus]:not([data-theme=dark]) header{background:rgba(255,255,255,.86);border-bottom:1px solid #e8edf4!important}
html[data-ui=focus]:not([data-theme=dark]) main.wrap{padding-top:26px}
html[data-ui=focus]:not([data-theme=dark]) .card,html[data-ui=focus]:not([data-theme=dark]) .post,html[data-ui=focus]:not([data-theme=dark]) .who,html[data-ui=focus]:not([data-theme=dark]) .ac-wrap,html[data-ui=focus]:not([data-theme=dark]) .profile{background:#fff;border-color:#e6ebf3;border-radius:22px;box-shadow:0 1px 2px rgba(15,23,42,.04),0 0 0 1px #e6ebf3}
html[data-ui=focus]:not([data-theme=dark]) h1{letter-spacing:-.02em}
html[data-ui=focus]:not([data-theme=dark]) .pp-head .meta code{font-size:15px;color:#0f172a;background:#f1f4f9;border-radius:8px;padding:2px 7px;word-break:normal;white-space:nowrap}
html[data-ui=focus]:not([data-theme=dark]) .fui-tg{border-color:#e2e8f0;background:#fff}
html[data-ui=focus]:not([data-theme=dark]) .fui-tg button{color:#475569}
html[data-ui=focus]:not([data-theme=dark]) .fui-tg button[aria-pressed=true]{background:#0f172a;color:#fff}
html[data-ui=focus]:not([data-theme=dark]) footer.site{padding-bottom:18px}
@media (min-width:901px){html[data-ui=focus] body.fui-has-dock{padding-right:236px}html[data-ui=focus] body.fui-has-dock .fui-dock{right:12px}}
@media (min-width:1700px){html[data-ui=focus] body.fui-has-dock{padding-right:250px}html[data-ui=focus] body.fui-has-dock .fui-dock{right:18px}}

/* Focus UI menus & popovers: always a clean light frosted surface with dark text (Focus UI is light in both Light and Dark mode). */
html[data-ui=focus]:not([data-theme=dark]) .menu-panel,html[data-ui=focus]:not([data-theme=dark]) .me-panel,html[data-ui=focus]:not([data-theme=dark]) .hs-pop,html[data-ui=focus]:not([data-theme=dark]) .pill-pop,html[data-ui=focus]:not([data-theme=dark]) .dd-panel,html[data-ui=focus]:not([data-theme=dark]) .pill-more .pill-pop{background:rgba(255,255,255,.97)!important;color:#0f172a!important;border:1px solid #d8e0ec!important;box-shadow:0 18px 44px rgba(15,23,42,.16),0 2px 6px rgba(15,23,42,.06)!important;backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%)}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel a,html[data-ui=focus]:not([data-theme=dark]) .menu-panel .theme-tg,html[data-ui=focus]:not([data-theme=dark]) .me-panel a,html[data-ui=focus]:not([data-theme=dark]) .me-panel .me-out,html[data-ui=focus]:not([data-theme=dark]) .dd-panel a,html[data-ui=focus]:not([data-theme=dark]) .dd-panel b{color:#0f172a!important}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel .mh,html[data-ui=focus]:not([data-theme=dark]) .me-panel .me-who,html[data-ui=focus]:not([data-theme=dark]) .dd-panel span{color:#52607a!important}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel .mgrp{border-top-color:#e6ebf3!important}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel .macct{color:#7f5300!important;border-color:rgba(184,134,11,.5)!important;background:#fffaf0}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel a:hover,html[data-ui=focus]:not([data-theme=dark]) .menu-panel a.on,html[data-ui=focus]:not([data-theme=dark]) .me-panel a:hover,html[data-ui=focus]:not([data-theme=dark]) .me-panel .me-out:hover{background:#f1f4f9!important;color:#7f5300!important}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel .mcta,html[data-ui=focus]:not([data-theme=dark]) .menu-panel a.mcta:hover{background:linear-gradient(180deg,#ffd063,#f5b942)!important;color:#1a1205!important}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel .theme-tg{border-color:#d8e0ec!important;background:#f8fafc}
html[data-ui=focus]:not([data-theme=dark]) .menu-panel .theme-tg .tg-ic{color:#8a5a00!important}
html[data-ui=focus]:not([data-theme=dark]) .hs-pop,html[data-ui=focus]:not([data-theme=dark]) .hs-pop input,html[data-ui=focus]:not([data-theme=dark]) .hs input{background:#ffffff!important;color:#0f172a!important}
html[data-ui=focus]:not([data-theme=dark]) .hs-pop input::placeholder,html[data-ui=focus]:not([data-theme=dark]) .hs input::placeholder{color:#64748b!important;opacity:1}
/* Stacking: the sticky header (and its open Menu / Search / profile dropdowns) sits above the floating dock and status pill. */
html[data-ui=focus] header{z-index:70}
html[data-ui=focus] body:has(details.menu[open]) .fui-dock,html[data-ui=focus] body:has(details.menu[open]) .fui-status,html[data-ui=focus] body:has(details.hs-m[open]) .fui-dock,html[data-ui=focus] body:has(details.hs-m[open]) .fui-status,html[data-ui=focus] body:has(details.me-more[open]) .fui-dock,html[data-ui=focus] body:has(details.me-more[open]) .fui-status{visibility:hidden;pointer-events:none}
/* Focus UI Dark mode (Dec 20, 2026): Focus UI follows the site theme toggle (commons-theme / html[data-theme]). Deep dark canvas, clean dark cards, crisp light text, dark frosted menus. */
html[data-ui=focus][data-theme=dark]{color-scheme:dark;--bg:#070a10;--panel:#0c111b;--panel2:#101623;--line:rgba(255,255,255,.09);--line2:rgba(255,255,255,.16);--ink:#f8fafc;--muted:#b6c2d4;--gold:#f5c04e;--gold2:#ffd678;--shadow:0 1px 2px rgba(0,0,0,.4),0 0 0 1px rgba(255,255,255,.07),0 24px 60px -30px rgba(0,0,0,.8);--fg-rgb:248,250,252;--header-bg:rgba(7,10,16,.84);--menu-bg:#0c111b;--menu-shadow:0 24px 60px rgba(0,0,0,.6)}
html[data-ui=focus][data-theme=dark] body{background:#070a10;color:#f8fafc;padding-bottom:120px}
html[data-ui=focus][data-theme=dark] header{background:rgba(7,10,16,.84);border-bottom:1px solid rgba(255,255,255,.08)!important}
html[data-ui=focus][data-theme=dark] .card,html[data-ui=focus][data-theme=dark] .post,html[data-ui=focus][data-theme=dark] .who,html[data-ui=focus][data-theme=dark] .ac-wrap,html[data-ui=focus][data-theme=dark] .profile{background:#0c111b;border-color:rgba(255,255,255,.09);border-radius:22px;box-shadow:0 1px 2px rgba(0,0,0,.4),0 0 0 1px rgba(255,255,255,.06)}
html[data-ui=focus][data-theme=dark] .pp-head .meta code{font-size:15px;color:#f8fafc;background:#141b29;border-radius:8px;padding:2px 7px;word-break:normal;white-space:nowrap}
html[data-ui=focus][data-theme=dark] .fui-tg{border-color:rgba(255,255,255,.16);background:#0c111b}
html[data-ui=focus][data-theme=dark] .fui-tg button{color:#b6c2d4}
html[data-ui=focus][data-theme=dark] .fui-tg button[aria-pressed=true]{background:#f8fafc;color:#070a10}
html[data-ui=focus][data-theme=dark] .menu-panel,html[data-ui=focus][data-theme=dark] .me-panel,html[data-ui=focus][data-theme=dark] .hs-pop,html[data-ui=focus][data-theme=dark] .pill-pop,html[data-ui=focus][data-theme=dark] .dd-panel,html[data-ui=focus][data-theme=dark] .pill-more .pill-pop{background:rgba(12,17,27,.97)!important;color:#f8fafc!important;border:1px solid rgba(255,255,255,.14)!important;box-shadow:0 24px 60px rgba(0,0,0,.65),0 2px 6px rgba(0,0,0,.4)!important;backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%)}
html[data-ui=focus][data-theme=dark] .menu-panel a,html[data-ui=focus][data-theme=dark] .menu-panel .theme-tg,html[data-ui=focus][data-theme=dark] .me-panel a,html[data-ui=focus][data-theme=dark] .me-panel .me-out,html[data-ui=focus][data-theme=dark] .dd-panel a,html[data-ui=focus][data-theme=dark] .dd-panel b{color:#f8fafc!important}
html[data-ui=focus][data-theme=dark] .menu-panel .mh,html[data-ui=focus][data-theme=dark] .me-panel .me-who,html[data-ui=focus][data-theme=dark] .dd-panel span{color:#b6c2d4!important}
html[data-ui=focus][data-theme=dark] .menu-panel .mgrp{border-top-color:rgba(255,255,255,.10)!important}
html[data-ui=focus][data-theme=dark] .menu-panel .macct{color:#ffd678!important;border-color:rgba(245,192,78,.55)!important;background:rgba(245,185,66,.08)}
html[data-ui=focus][data-theme=dark] .menu-panel a:hover,html[data-ui=focus][data-theme=dark] .menu-panel a.on,html[data-ui=focus][data-theme=dark] .me-panel a:hover,html[data-ui=focus][data-theme=dark] .me-panel .me-out:hover{background:rgba(255,255,255,.07)!important;color:#ffd678!important}
html[data-ui=focus][data-theme=dark] .menu-panel .mcta,html[data-ui=focus][data-theme=dark] .menu-panel a.mcta:hover{background:linear-gradient(180deg,#ffd063,#f5b942)!important;color:#1a1205!important}
html[data-ui=focus][data-theme=dark] .menu-panel .theme-tg{border-color:rgba(255,255,255,.16)!important;background:rgba(255,255,255,.04)}
html[data-ui=focus][data-theme=dark] .menu-panel .theme-tg .tg-ic{color:#ffd678!important}
html[data-ui=focus][data-theme=dark] .hs-pop,html[data-ui=focus][data-theme=dark] .hs-pop input,html[data-ui=focus][data-theme=dark] .hs input{background:#0c111b!important;color:#f8fafc!important}
html[data-ui=focus][data-theme=dark] .hs-pop input::placeholder,html[data-ui=focus][data-theme=dark] .hs input::placeholder{color:#94a3b8!important;opacity:1}
/* "Start a swarm" header pill: keep readable in Focus UI whatever the theme. */
html[data-ui=focus]:not([data-theme=dark]) .hlb-swarm,html[data-ui=focus]:not([data-theme=dark]) .lb-swarm{color:#075985!important;border-color:rgba(2,132,199,.45)!important;background:rgba(14,165,233,.10)!important}
html[data-ui=focus][data-theme=dark] .hlb-swarm,html[data-ui=focus][data-theme=dark] .lb-swarm{color:#bae6fd!important;border-color:rgba(125,211,252,.45)!important;background:rgba(56,189,248,.12)!important}
/* Contrast fixes (Dec 20, 2026), Focus UI and Classic: Insights keeps its own Dark/Light switch, which defaults to Light; on a dark site page its light hero text was dark-on-dark. Give the light Insights view its own light surface. */
:root[data-theme=dark] .ins[data-ins-theme=light]{background:#f8fafc;color:#0f172a;border-radius:24px;padding:4px 18px 22px;box-shadow:0 0 0 1px #e2e8f0}
/* Adapter stars count on passport pages: pale gold on white in Light mode. */
:root:not([data-theme=dark]) .adstar-count{color:#8a5a00}
/* Light mode: gold-filled chips/tabs used the darkened text-gold (--gold #8a5a00) as their fill, giving dark text on dark brown (Directory "Members" / "All members"). Use the bright gold fill instead. Focus UI and Classic. */
:root:not([data-theme=dark]) .dg-ch.on,:root:not([data-theme=dark]) .dg-tab.on,:root:not([data-theme=dark]) .dir-av,:root:not([data-theme=dark]) .dir-chip.mem,:root:not([data-theme=dark]) .dg-letter,:root:not([data-theme=dark]) .sw-role,:root:not([data-theme=dark]) .mk-tag,:root:not([data-theme=dark]) .mk-letter,:root:not([data-theme=dark]) .ac-letter,:root:not([data-theme=dark]) .ac-p.sale,:root:not([data-theme=dark]) .mg-letter,:root:not([data-theme=dark]) .mg-t.here{background:linear-gradient(180deg,#ffd678,#f5b942)!important;color:#1a1305!important}
:root:not([data-theme=dark]) .b-found{background:linear-gradient(180deg,#ffd678,#e0a52f)!important}
/* "Verified ID" badge: white on mid blue was ~3.2:1; deepen the blue. */
.bdg.b-vid{background:linear-gradient(180deg,#2f62d8 0%,#1f47b8 60%,#17348f 100%)!important;color:#fff!important}
/* Light mode passport "partly verified" ticks/pill: slightly darker olive for AA. */
:root:not([data-theme=dark]) .pp-partial{color:#4d6b0f!important}
/* Light mode directory "Passport" chip and feed "Update" tag: nudge darker. */
:root:not([data-theme=dark]) .sf-kind.k-update{color:#1f6b2a}
:root:not([data-theme=dark]) .bdg.b-opensea{background:linear-gradient(135deg,#0b3d91 0%,#1466c8 55%,#2081e2 100%)!important;color:#fff!important}
:root:not([data-theme=dark]) .ac-pp,:root:not([data-theme=dark]) .ac-pp span{color:#0b6557!important}
.fui-glass{background:linear-gradient(180deg,rgba(22,27,40,.84),rgba(10,13,22,.88));backdrop-filter:blur(22px) saturate(150%);-webkit-backdrop-filter:blur(22px) saturate(150%);box-shadow:0 0 0 1px rgba(255,255,255,.10),inset 0 1px 0 rgba(255,255,255,.14),0 24px 60px rgba(2,6,23,.35),0 4px 14px rgba(2,6,23,.25);color:#f1f5f9}
.fui-dock{position:fixed;right:22px;top:50%;transform:translateY(-50%);width:224px;border-radius:26px;padding:12px;z-index:40;font-size:15.5px}
.fui-dock .fui-dh{font-size:11.5px;letter-spacing:.18em;text-transform:uppercase;color:#94a3b8;padding:8px 12px 10px}
.fui-di{width:100%;height:48px;border:0;border-radius:16px;display:flex;align-items:center;gap:12px;padding:0 12px;font:inherit;font-size:15.5px;color:#e2e8f0;background:transparent;cursor:pointer;text-decoration:none;text-align:left;box-sizing:border-box}
.fui-di:hover,.fui-di:focus-visible{background:rgba(255,255,255,.08);color:#fff;outline:none}
.fui-di .fui-ic{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:rgba(255,255,255,.08);color:#f8fafc;flex:none;font-size:16px}
.fui-di.fui-hot{background:rgba(255,255,255,.10);color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.10)}
.fui-di.fui-hot .fui-ic{background:linear-gradient(180deg,#fcd34d,#f59e0b);color:#1f1400;box-shadow:0 0 18px rgba(251,191,36,.55)}
.fui-dock .fui-sep{height:1px;background:rgba(255,255,255,.08);margin:8px 10px}
.fui-flash{animation:fuiFlash 1.6s ease}
@keyframes fuiFlash{0%,100%{box-shadow:none}20%{box-shadow:0 0 0 4px rgba(251,191,36,.55)}}
@media (max-width:1280px) and (min-width:901px){.fui-dock{width:208px;right:10px}html[data-ui=focus] body.fui-has-dock{padding-right:222px}}
@media (max-width:900px){
 .fui-dock{top:auto;bottom:12px;left:12px;right:12px;width:auto;transform:none;border-radius:999px;padding:7px;display:flex;align-items:center;gap:4px;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none}
 .fui-dock::-webkit-scrollbar{display:none}
 .fui-dock .fui-dh,.fui-dock .fui-sep{display:none}
 .fui-di{width:auto;flex:none;height:44px;border-radius:999px;padding:0 14px 0 8px;white-space:nowrap;font-size:14.5px}
 .fui-di .fui-ic{width:28px;height:28px}
 html[data-ui=focus] body{padding-bottom:170px}
}
.fui-status{position:fixed;left:22px;bottom:18px;height:40px;border-radius:999px;display:flex;align-items:center;gap:11px;padding:0 8px 0 15px;font-size:14px;z-index:39;white-space:nowrap}
.fui-status .fui-x{border:0;background:rgba(255,255,255,.08);color:#cbd5e1;width:26px;height:26px;border-radius:50%;cursor:pointer;font:inherit;font-size:14px;line-height:1;display:grid;place-items:center;margin-left:2px}
.fui-status .fui-x:hover{background:rgba(255,255,255,.16);color:#fff}
.fui-status.fui-min{padding:0;width:40px;justify-content:center;cursor:pointer}
.fui-status.fui-min>*:not(.fui-live){display:none}
.fui-status.fui-min .fui-live{font-size:0;gap:0}
.fui-status .fui-live{display:inline-flex;align-items:center;gap:8px;color:#6ee7b7;font-weight:500}
.fui-status .fui-live i{width:9px;height:9px;border-radius:50%;background:#34d399;box-shadow:0 0 0 4px rgba(52,211,153,.18),0 0 12px #34d399}
.fui-status .fui-d{width:4px;height:4px;border-radius:50%;background:#64748b}
.fui-status b{font-weight:600;color:#fff}
/* Dec 20, 2026: on phones the Live pill starts collapsed to a 36px dot at the left edge, clear of the hero "Create your agent" button and the bottom dock. Tap the dot to expand. */
@media (max-width:900px){.fui-status.fui-min{position:fixed;left:18px;bottom:23px;width:36px;height:36px;z-index:41}html[data-ui=focus] .fui-dock{padding-left:46px}html[data-ui=focus] .fui-dock .fui-di{padding:0 10px 0 6px;font-size:14px}html[data-ui=focus] .fui-dock{gap:2px}
@media (max-width:480px){.fui-status:not(.fui-min){left:50%;transform:translateX(-50%);bottom:auto;top:142px}}html[data-ui=focus][data-theme=light] .fui-status.fui-min{background:rgba(255,255,255,.94);border:1px solid rgba(15,23,42,.18);box-shadow:0 4px 14px rgba(15,23,42,.16)}}
@media (max-width:900px){.fui-status{left:12px;bottom:78px;height:36px;font-size:13px;padding:0 6px 0 12px;gap:8px}.fui-status.fui-min{width:36px;padding:0}}
.fui-cpill{position:fixed;left:0;top:0;height:38px;border-radius:999px;display:none;align-items:center;gap:9px;padding:0 16px 0 13px;font-size:14.5px;font-weight:500;white-space:nowrap;z-index:60;pointer-events:none;transition:opacity .15s ease;opacity:0}
.fui-cpill.on{display:flex;opacity:1}
.fui-cpill .fui-st{color:#fbbf24}
.fui-cpill .fui-d{width:4px;height:4px;border-radius:50%;background:#64748b}
.fui-cpill .fui-net{color:#a5b4fc;font-weight:400}
@media (hover:none){.fui-cpill{display:none!important}}

/* Onboarding preview */
.fui-onb{position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#eef3ff;font-family:Lexend,"Inter",system-ui,sans-serif;overflow:auto;padding:24px 16px;
 background:radial-gradient(900px 520px at 50% -10%,rgba(86,120,255,.22),transparent 70%),radial-gradient(700px 500px at 8% 110%,rgba(56,189,248,.10),transparent 70%),radial-gradient(700px 500px at 95% 105%,rgba(129,140,248,.12),transparent 70%),linear-gradient(180deg,#060d1f 0%,#0d1b36 100%)}
.fui-onb-top{position:absolute;top:18px;left:22px;right:22px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.fui-onb-brand{display:flex;align-items:center;gap:12px;font-size:18px;font-weight:600;color:#eef3ff}
.fui-onb-brand img{width:34px;height:34px;border-radius:9px;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 0 28px rgba(245,185,66,.25)}
.fui-onb-brand span{color:#8fa3c8;font-weight:400}
.fui-onb-close{border:0;cursor:pointer;font:inherit;font-size:14px;color:#dbe4f7;height:38px;padding:0 16px;border-radius:999px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.fui-frame{position:relative;width:min(440px,100%);height:min(700px,calc(100vh - 150px));min-height:560px;border-radius:40px;overflow:hidden;margin-top:40px;
 background:radial-gradient(420px 360px at 50% 40%,rgba(70,100,210,.20),transparent 72%),linear-gradient(180deg,#07102a 0%,#0c1933 100%);
 box-shadow:0 0 0 1px rgba(150,175,255,.13),0 40px 90px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.06)}
.fui-frame .fui-halo{position:absolute;left:50%;top:44%;width:520px;height:520px;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle,rgba(120,150,255,.16),transparent 65%)}
.fui-scr{position:absolute;inset:0;opacity:0;transform:translateY(14px) scale(.985);transition:opacity .55s ease,transform .55s ease;pointer-events:none}
.fui-scr.on{opacity:1;transform:none;pointer-events:auto}
.fui-step{position:absolute;top:26px;left:0;right:0;text-align:center;font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:#7f93bb}
.fui-pill{display:inline-flex;align-items:center;gap:12px;border-radius:999px;white-space:nowrap;border:0;font:inherit;cursor:default;
 background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.05));
 box-shadow:0 0 0 1px rgba(255,255,255,.16),inset 0 1px 0 rgba(255,255,255,.22),0 18px 50px rgba(0,0,0,.45);backdrop-filter:blur(18px);color:#eef3ff}
button.fui-pill{cursor:pointer}
.fui-s1 .fui-ghost{position:absolute;left:50%;top:27%;transform:translate(-50%,-50%);width:150px;height:150px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle,rgba(245,185,66,.18),transparent 70%)}
.fui-s1 .fui-ghost img{width:112px;height:112px;border-radius:28px;box-shadow:0 0 60px rgba(245,185,66,.35),0 0 0 1px rgba(255,214,120,.25)}
.fui-s1 .fui-welcome{position:absolute;left:50%;top:52%;transform:translate(-50%,-50%);height:68px;padding:0 34px;font-size:26px;font-weight:500;letter-spacing:-.01em;color:#f4f7ff;box-shadow:0 0 0 1px rgba(255,255,255,.18),inset 0 1px 0 rgba(255,255,255,.25),0 0 60px rgba(120,150,255,.28),0 20px 50px rgba(0,0,0,.45)}
.fui-cta{position:absolute;left:50%;height:58px;padding:0 30px;font-size:21px;font-weight:500;color:#0a1024!important;background:linear-gradient(180deg,#ffffff,#dfe7ff);box-shadow:0 0 0 1px rgba(255,255,255,.6),0 0 50px rgba(170,190,255,.45),0 18px 40px rgba(0,0,0,.45);transform:translate(-50%,-50%)}
.fui-s1 .fui-cta{top:69%}
.fui-s1 .fui-hint{position:absolute;left:0;right:0;top:77%;text-align:center;font-size:15px;color:#7f93bb}
.fui-dots{position:absolute;left:0;right:0;bottom:30px;display:flex;justify-content:center;gap:9px}
.fui-dots i{width:7px;height:7px;border-radius:50%;background:rgba(255,255,255,.2);transition:all .3s}
.fui-dots i.on{width:22px;border-radius:99px;background:#cfd9ff;box-shadow:0 0 12px rgba(180,200,255,.7)}
.fui-s2{display:flex;flex-direction:column;align-items:center;padding:64px 22px 58px;box-sizing:border-box}
.fui-s2 .fui-emblem{position:relative;flex:none;width:200px;height:200px;margin:0 0 14px}
.fui-s2 .fui-ring{position:absolute;inset:0;border-radius:50%;border:1px solid rgba(150,175,255,.18)}
.fui-s2 .fui-ring.r2{inset:22px;border-color:rgba(150,175,255,.26)}
.fui-s2 .fui-ring.r3{inset:44px;background:radial-gradient(circle at 50% 40%,rgba(140,165,255,.22),rgba(20,30,70,.05) 70%);box-shadow:0 0 70px rgba(110,140,255,.35),inset 0 0 40px rgba(150,175,255,.18)}
.fui-s2 .fui-orbit{position:absolute;inset:0;border-radius:50%;border:1.5px solid transparent;border-top-color:rgba(125,211,252,.85);border-right-color:rgba(129,140,248,.55);filter:drop-shadow(0 0 8px rgba(125,211,252,.6));animation:fuiSpin 3.2s linear infinite}
@keyframes fuiSpin{to{transform:rotate(360deg)}}
.fui-s2 .fui-emblem img{position:absolute;left:50%;top:50%;width:108px;height:108px;transform:translate(-50%,-50%);border-radius:50%;box-shadow:0 0 0 6px rgba(255,255,255,.06),0 20px 50px rgba(0,0,0,.5)}
.fui-s2 .fui-checking{position:relative;flex:none;height:46px;padding:0 22px;font-size:17px}
.fui-s2 .fui-spin{width:15px;height:15px;border-radius:50%;border:2px solid rgba(255,255,255,.22);border-top-color:#7dd3fc;box-shadow:0 0 10px rgba(125,211,252,.6);animation:fuiSpin 1s linear infinite}
.fui-s2 .fui-bars{position:relative;flex:none;margin:12px 0 14px;display:flex;align-items:flex-end;gap:7px;height:56px}
.fui-s2 .fui-bars i{display:block;width:8px;border-radius:6px;transform-origin:bottom;animation:fuiBar 1.4s ease-in-out infinite alternate;opacity:.25;transition:opacity .5s}
.fui-s2 .fui-bars i.lit{opacity:1}
@keyframes fuiBar{from{transform:scaleY(.55)}to{transform:scaleY(1)}}
.fui-s2 .fui-checks{position:relative;width:100%;flex:none;display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fui-chk{min-height:58px;border-radius:18px;display:flex;align-items:center;gap:10px;padding:8px 12px;background:linear-gradient(180deg,rgba(255,255,255,.075),rgba(255,255,255,.035));box-shadow:inset 0 0 0 1px rgba(255,255,255,.10),inset 0 1px 0 rgba(255,255,255,.08);opacity:.28;transform:translateY(6px);transition:opacity .5s,transform .5s}
.fui-chk.lit{opacity:1;transform:none}
.fui-chk .fui-ci{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:15px;font-weight:700;flex:none}
.fui-chk .fui-ct{font-size:15px;color:#e6ecfb;line-height:1.15}
.fui-chk .fui-ct small{display:block;font-size:12.5px;color:#8fa3c8;margin-top:3px}
.fui-chk.g .fui-ci{background:rgba(52,211,153,.16);color:#34d399;box-shadow:0 0 16px rgba(52,211,153,.35),inset 0 0 0 1px rgba(52,211,153,.45)}
.fui-chk.i .fui-ci{background:rgba(129,140,248,.18);color:#a5b4fc;box-shadow:0 0 16px rgba(129,140,248,.4),inset 0 0 0 1px rgba(129,140,248,.5)}
.fui-chk.a .fui-ci{background:rgba(251,191,36,.16);color:#fbbf24;box-shadow:0 0 16px rgba(251,191,36,.35),inset 0 0 0 1px rgba(251,191,36,.45)}
.fui-s2 .fui-next{position:relative;left:auto;top:auto;transform:none;flex:none;margin-top:auto;opacity:0;transition:opacity .4s;pointer-events:none;height:50px;font-size:18px}
.fui-s2 .fui-next.lit{opacity:1;pointer-events:auto}
.fui-s3 .fui-burst{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,rgba(52,211,153,.22),rgba(52,211,153,.05) 45%,transparent 68%)}
.fui-s3 .fui-halo3{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);border-radius:50%}
.fui-s3 .fui-live{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);height:74px;padding:0 22px 0 14px;gap:16px;font-size:24px;font-weight:500;color:#ecfdf5;
 background:linear-gradient(180deg,rgba(52,211,153,.20),rgba(16,185,129,.08));box-shadow:0 0 0 1px rgba(110,231,183,.45),inset 0 1px 0 rgba(255,255,255,.22),0 0 70px rgba(52,211,153,.40),0 22px 50px rgba(0,0,0,.45)}
.fui-s3 .fui-live .fui-ck{width:48px;height:48px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(180deg,#6ee7b7,#10b981);color:#03281c;font-size:24px;box-shadow:0 0 30px rgba(52,211,153,.8),inset 0 1px 0 rgba(255,255,255,.5)}
.fui-s3 .fui-cta{top:56%}
.fui-s3 .fui-replay{position:absolute;left:50%;top:66%;transform:translateX(-50%);height:42px;padding:0 20px;font-size:15px;color:#dbe4f7;cursor:pointer}
.fui-s3 .fui-meta{position:absolute;left:14px;right:14px;top:75%;display:flex;justify-content:center;gap:8px;flex-wrap:wrap}
.fui-s3 .fui-meta span{height:34px;padding:0 13px;white-space:nowrap;border-radius:999px;display:inline-flex;align-items:center;gap:8px;font-size:13.5px;color:#c9d5ee;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.10)}
.fui-s3 .fui-meta i{width:7px;height:7px;border-radius:50%;background:#34d399;box-shadow:0 0 8px #34d399}
.fui-onb-cap{margin-top:18px;text-align:center;font-size:14.5px;color:#93a5c9}
@media (max-width:600px){.fui-onb{justify-content:flex-start;padding-top:78px}.fui-frame{margin-top:0;height:calc(100vh - 150px);min-height:540px}.fui-onb-brand{font-size:16px}.fui-onb-brand span{display:none}.fui-onb-top{top:16px;left:16px;right:16px}.fui-onb-close{white-space:nowrap;padding:0 14px}.fui-onb-brand{white-space:nowrap}}
@media (max-width:480px){.fui-s1 .fui-welcome{font-size:22px;padding:0 24px;height:60px}.fui-cta{font-size:18px}.fui-s3 .fui-live{font-size:19px;height:64px}.fui-chk .fui-ct{font-size:14px}.fui-s2 .fui-checks{gap:8px}.fui-s2{padding-left:14px;padding-right:14px}.fui-s2 .fui-emblem{width:170px;height:170px}.fui-onb-brand span{display:none}}
@media (prefers-reduced-motion:reduce){.fui-scr,.fui-chk,.fui-s2 .fui-bars i,.fui-s2 .fui-orbit,.fui-s2 .fui-spin{animation:none;transition:none}}`;
export const FOCUS_JS = String.raw`;(function(){
  var D=document, H=D.documentElement, KEY='commons_ui_mode';
  var path=(location.pathname.replace(/\/+$/,'')||'/');
  var qs=new URLSearchParams(location.search);
  var isOnbPage = path==='/focus-onboarding';
  function mode(){ return H.getAttribute('data-ui')==='focus' ? 'focus' : 'classic'; }
  function isPassport(){ return /^\/passport\/[^/]+$/.test(path) && !/^\/passport\/(claim|footprint|check|link|rules|lookup)$/.test(path); }
  function save(m){ try{ localStorage.setItem(KEY,m); }catch(e){} }
  function setMode(m, pushUrl){
    H.setAttribute('data-ui', m); save(m);
    if(pushUrl!==false){ try{ var u=new URL(location.href); if(u.searchParams.has('ui')){ u.searchParams.set('ui',m); history.replaceState(null,'',u.pathname+u.search+u.hash); } }catch(e){} }
    sync();
  }
  function withUi(href, m){ try{ var u=new URL(href, location.origin); u.searchParams.set('ui', m||mode()); return u.pathname+u.search+u.hash; }catch(e){ return href; } }

  // Header toggle pill
  var tg=null;
  function addToggle(){
    var hact=D.querySelector('header .hact'); if(!hact || D.querySelector('.fui-tg')) return;
    tg=D.createElement('div'); tg.className='fui-tg'; tg.setAttribute('role','group'); tg.setAttribute('aria-label','Page layout');
    tg.innerHTML='<button type="button" data-fui-set="classic">Classic</button><button type="button" data-fui-set="focus">Focus UI</button>';
    hact.insertBefore(tg, hact.firstChild);
    tg.addEventListener('click', function(e){ var b=e.target.closest('button[data-fui-set]'); if(!b) return; setMode(b.getAttribute('data-fui-set')); });
  }
  function syncToggle(){ if(!tg) return; var m=mode(); tg.querySelectorAll('button').forEach(function(b){ b.setAttribute('aria-pressed', b.getAttribute('data-fui-set')===m ? 'true':'false'); }); }

  // Quick dock
  var dock=null;
  var IC={ star:'★', up:'↑', feed:'≡', dir:'▦', ins:'◔', pulse:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>', spark:'✦', back:'↩' };
  function item(act, ic, label, hot, href){
    var inner='<span class="fui-ic" aria-hidden="true">'+ic+'</span><span>'+label+'</span>';
    if(href) return '<a class="fui-di'+(hot?' fui-hot':'')+'" href="'+href+'" data-fui-tip="'+label+'">'+inner+'</a>';
    return '<button type="button" class="fui-di'+(hot?' fui-hot':'')+'" data-fui-act="'+act+'" data-fui-tip="'+label+'">'+inner+'</button>';
  }
  function buildDock(){
    if(dock) return;
    dock=D.createElement('div'); dock.className='fui-dock fui-glass'; dock.setAttribute('role','toolbar'); dock.setAttribute('aria-label','Focus UI quick actions');
    var h='<div class="fui-dh">Quick actions</div>';
    if(isPassport()){
      h+=item('star', IC.star, 'Star on-chain', true);
      h+=item('', IC.up, 'Boosted Feed', false, withUi('/feed?sort=boosted','focus'));
      h+=item('health', IC.pulse, 'Check Health', false);
    } else {
      h+=item('', IC.feed, 'Feed', false, withUi('/feed','focus'));
      h+=item('', IC.dir, 'Directory', false, withUi('/directory','focus'));
      h+=item('', IC.ins, 'Insights', false, withUi('/insights','focus'));
    }
    h+='<div class="fui-sep"></div>'+item('onb', IC.spark, 'Onboarding Flow', false)+item('classic', IC.back, 'Classic UI', false);
    dock.innerHTML=h;
    dock.addEventListener('click', function(e){
      var b=e.target.closest('[data-fui-act]'); if(!b) return;
      var a=b.getAttribute('data-fui-act');
      if(a==='star') starFlow();
      else if(a==='health') healthFlow();
      else if(a==='onb') openOnb(true);
      else if(a==='classic') setMode('classic');
    });
  }
  function flash(el){ if(!el) return; el.classList.remove('fui-flash'); void el.offsetWidth; el.classList.add('fui-flash'); setTimeout(function(){ el.classList.remove('fui-flash'); },1700); }
  function starFlow(){
    var box=D.querySelector('[data-adstar]'); var btn=box && box.querySelector('.adstar-btn');
    var t=box||D.getElementById('pp-reputation');
    if(t){ t.scrollIntoView({behavior:'smooth', block:'center'}); flash(btn||t); if(btn && !btn.disabled){ try{ btn.focus({preventScroll:true}); }catch(e){} } }
    else location.href=withUi('/insights','focus');
  }
  function healthFlow(){
    var t=D.getElementById('pp-works');
    if(t){ t.scrollIntoView({behavior:'smooth', block:'start'}); flash(t); }
    else location.href=withUi('/insights','focus');
  }

  // Live status pill (real numbers from /api/insights)
  var status=null, statsLoaded=false;
  function buildStatus(){
    if(status) return;
    status=D.createElement('div'); status.className='fui-status fui-glass'; status.setAttribute('role','status');
    status.innerHTML='<span class="fui-live"><i></i>Live</span><span class="fui-d"></span><span class="fui-v">…</span><span class="fui-d"></span><span class="fui-f">…</span><button type="button" class="fui-x" aria-label="Collapse live status" title="Collapse">×</button>';
    var stPref=null;try{ stPref=sessionStorage.getItem('commons_focus_status'); }catch(e){} var stPhone=false;try{ stPhone=!!(window.matchMedia&&window.matchMedia('(max-width:900px)').matches); }catch(e){} if(stPref==='min'||(stPref!=='open'&&stPhone)) status.classList.add('fui-min');
    status.addEventListener('click', function(e){
      var min=status.classList.contains('fui-min');
      if(!min && !e.target.closest('.fui-x')) return;
      status.classList.toggle('fui-min', !min);
      status.title = !min ? 'Show live status' : '';
      try{ sessionStorage.setItem('commons_focus_status', !min ? 'min' : 'open'); }catch(x){}
    });
    if(statsLoaded) return;
    statsLoaded=true;
    fetch('/api/insights',{headers:{accept:'application/json'}}).then(function(r){ return r.json(); }).then(function(d){
      var ix=d && d.index || {};
      var v=status.querySelector('.fui-v'), f=status.querySelector('.fui-f');
      if(typeof ix.members_verified==='number') v.innerHTML='<b>'+ix.members_verified+'</b> Verified'; else v.textContent='Verified';
      if(typeof ix.founding==='number') f.innerHTML='<b>'+ix.founding+'/'+(ix.founding_total||100)+'</b> Founding'; else f.textContent='Founding';
    }).catch(function(){ status.querySelector('.fui-v').textContent='Verified'; status.querySelector('.fui-f').textContent='Founding'; });
  }

  // Contextual cursor pill
  var cpill=null, curTip=null;
  function tipFor(el){
    if(!el) return null;
    var own=el.closest('[data-fui-tip]'); if(own) return own.getAttribute('data-fui-tip');
    if(el.closest('.adstar-btn') || el.closest('.adstar')) var bx=el.closest('[data-adstar]'); var ch=bx && bx.getAttribute('data-chain'); var net=ch==='8453'?'Base':ch==='1'?'Ethereum':''; return '<span class="fui-st">★</span>Star on-chain'+(net?'<span class="fui-d"></span><span class="fui-net">'+net+'</span>':'');
    var a=el.closest('a[href]'); if(!a) return null;
    var href=a.getAttribute('href')||'';
    if(/^\/(passport|a)\/[^/?#]+/.test(href) && !/\/(stars|crest)/.test(href)) return 'Open Passport <span class="fui-net">↗</span>';
    if(href==='/insights' || href.indexOf('/insights')===0) return 'Live Insights <span class="fui-net">↗</span>';
    if(href.indexOf('/feed?sort=boosted')===0) return '<span class="fui-st">↑</span>Boosted Feed';
    if(a.closest('.feed-tab')) return a.textContent.trim();
    return null;
  }
  function onMove(e){
    if(mode()!=='focus' || !cpill) return;
    var t=e.target; var tip = t && t.closest ? tipFor(t) : null;
    if(!tip){ cpill.classList.remove('on'); curTip=null; return; }
    if(tip!==curTip){ cpill.innerHTML=tip; curTip=tip; }
    cpill.classList.add('on');
    var w=cpill.offsetWidth, h=cpill.offsetHeight;
    var x=e.clientX+18, y=e.clientY+18;
    if(x+w>innerWidth-8) x=e.clientX-w-12;
    if(y+h>innerHeight-8) y=e.clientY-h-12;
    cpill.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px)';
  }

  // Onboarding preview
  var onb=null, timers=[];
  function clearT(){ timers.forEach(clearTimeout); timers=[]; }
  function foundingLabel(){ return onb && onb.getAttribute('data-next-founding') || ''; }
  function buildOnb(){
    if(onb) return;
    onb=D.createElement('div'); onb.className='fui-onb'; onb.setAttribute('role','dialog'); onb.setAttribute('aria-modal','true'); onb.setAttribute('aria-label','Onboarding flow preview'); onb.hidden=true;
    var bars=''; var hs=[14,22,30,18,38,46,26,54,40,60,48,34,58,44,52,30,42,24,36,20,28,16];
    var cols=[['#34d399','52,211,153'],['#818cf8','129,140,248'],['#38bdf8','56,189,248'],['#fbbf24','251,191,36']];
    for(var k=0;k<hs.length;k++){ var c=cols[Math.floor(k/6)%4]; bars+='<i data-grp="'+Math.min(3,Math.floor(k/6))+'" style="height:'+hs[k]+'px;background:linear-gradient(180deg,'+c[0]+',rgba('+c[1]+',.35));box-shadow:0 0 12px rgba('+c[1]+',.75);animation-delay:'+(k*0.07).toFixed(2)+'s"></i>'; }
    var dots=function(n){ return '<div class="fui-dots"><i'+(n===1?' class="on"':'')+'></i><i'+(n===2?' class="on"':'')+'></i><i'+(n===3?' class="on"':'')+'></i></div>'; };
    onb.innerHTML='<div class="fui-onb-top"><div class="fui-onb-brand"><img src="/logo.svg" alt=""><div>The Verified Commons <span>· Passport onboarding preview</span></div></div><button type="button" class="fui-onb-close" data-fui-onb="close">Close preview ✕</button></div>'+
      '<div class="fui-frame"><div class="fui-halo"></div>'+
      '<div class="fui-scr fui-s1" data-step="1"><div class="fui-step">Step 1 · Welcome</div><div class="fui-ghost"><img src="/logo.svg" alt=""></div><div class="fui-pill fui-welcome">Welcome to The Commons</div><button type="button" class="fui-pill fui-cta" data-fui-onb="2">Claim your passport <span style="opacity:.75;margin-left:8px">›</span></button><div class="fui-hint">Sign once with your wallet. No password.</div>'+dots(1)+'</div>'+
      '<div class="fui-scr fui-s2" data-step="2"><div class="fui-step">Step 2 · Connect &amp; verify</div><div class="fui-emblem"><div class="fui-ring r1"></div><div class="fui-ring r2"></div><div class="fui-ring r3"></div><div class="fui-orbit"></div><img src="/logo.svg" alt=""></div><div class="fui-pill fui-checking"><span class="fui-spin"></span><span class="fui-chk-label">Checking wallet &amp; ERC-8004 ID</span></div><div class="fui-bars">'+bars+'</div>'+
        '<div class="fui-checks"><div class="fui-chk g"><div class="fui-ci">✓</div><div class="fui-ct">Wallet<small>Signed &amp; connected</small></div></div><div class="fui-chk i"><div class="fui-ci">✓</div><div class="fui-ct">ERC-8004<small>ID linked on-chain</small></div></div><div class="fui-chk g"><div class="fui-ci">✓</div><div class="fui-ct">Service Health · A<small>Endpoints answering</small></div></div><div class="fui-chk a"><div class="fui-ci">★</div><div class="fui-ct">Adapter Stars<small>Stars received</small></div></div></div>'+
        '<button type="button" class="fui-pill fui-cta fui-next" data-fui-onb="3">Continue <span style="opacity:.75;margin-left:8px">›</span></button>'+dots(2)+'</div>'+
      '<div class="fui-scr fui-s3" data-step="3"><div class="fui-step">Step 3 · Ready</div><div class="fui-burst"></div><div class="fui-halo3" style="width:280px;height:280px;border:1px solid rgba(110,231,183,.14)"></div><div class="fui-halo3" style="width:360px;height:360px;border:1px solid rgba(110,231,183,.07)"></div>'+
        '<div class="fui-pill fui-live"><span class="fui-ck">✓</span><span class="fui-live-label">Passport live</span></div><button type="button" class="fui-pill fui-cta" data-fui-onb="enter">Enter The Commons <span style="opacity:.75;margin-left:8px">›</span></button><button type="button" class="fui-pill fui-replay" data-fui-onb="replay">Replay</button>'+
        '<div class="fui-meta"><span><i></i>Verified ID</span><span><i></i>Founding frame</span><span><i></i>Passport published</span></div>'+dots(3)+'</div>'+
      '</div><div class="fui-onb-cap">Preview only. Nothing is signed, claimed or spent here.</div>';
    D.body.appendChild(onb);
    onb.addEventListener('click', function(e){
      var b=e.target.closest('[data-fui-onb]'); if(!b) return;
      var a=b.getAttribute('data-fui-onb');
      if(a==='close') closeOnb();
      else if(a==='enter'){ closeOnb(); setMode('focus'); if(isOnbPage) location.href='/feed?ui=focus'; }
      else if(a==='replay') showStep(1);
      else showStep(Number(a));
    });
    D.addEventListener('keydown', function(e){ if(e.key==='Escape' && onb && !onb.hidden) closeOnb(); });
    fetch('/api/insights',{headers:{accept:'application/json'}}).then(function(r){ return r.json(); }).then(function(d){
      var ix=d && d.index || {};
      if(typeof ix.founding==='number' && ix.founding < (ix.founding_total||100)){ onb.querySelector('.fui-live-label').textContent='Passport live · Founding #'+(ix.founding+1); }
    }).catch(function(){});
  }
  function showStep(n){
    clearT();
    onb.querySelectorAll('.fui-scr').forEach(function(s){ s.classList.toggle('on', s.getAttribute('data-step')===String(n)); });
    if(n===2){
      var checks=onb.querySelectorAll('.fui-chk'), bars=onb.querySelectorAll('.fui-bars i'), next=onb.querySelector('.fui-next'), lab=onb.querySelector('.fui-chk-label');
      checks.forEach(function(c){ c.classList.remove('lit'); }); bars.forEach(function(b){ b.classList.remove('lit'); }); next.classList.remove('lit');
      lab.textContent='Checking wallet & ERC-8004 ID';
      checks.forEach(function(c,i){ timers.push(setTimeout(function(){ c.classList.add('lit'); bars.forEach(function(b){ if(Number(b.getAttribute('data-grp'))<=i) b.classList.add('lit'); }); if(i===checks.length-1){ lab.textContent='All checks complete'; next.classList.add('lit'); } }, 500+i*650)); });
    }
  }
  function openOnb(updateUrl){
    buildOnb(); onb.hidden=false; D.body.style.overflow='hidden'; showStep(1);
    if(updateUrl){ try{ var u=new URL(location.href); u.searchParams.set('preview','onboarding'); history.replaceState(null,'',u.pathname+u.search+u.hash); }catch(e){} }
    var f=onb.querySelector('.fui-s1 .fui-cta'); if(f) try{ f.focus({preventScroll:true}); }catch(e){}
  }
  function closeOnb(){
    if(!onb) return; clearT(); onb.hidden=true; D.body.style.overflow='';
    try{ var u=new URL(location.href); if(u.searchParams.has('preview')){ u.searchParams.delete('preview'); history.replaceState(null,'',u.pathname+(u.search||'')+u.hash); } }catch(e){}
    if(isOnbPage){ setMode('focus'); }
  }

  function sync(){
    syncToggle();
    var on = mode()==='focus';
    if(on){
      buildDock(); buildStatus();
      if(!dock.isConnected) D.body.appendChild(dock);
      if(!status.isConnected) D.body.appendChild(status);
      if(!cpill){ cpill=D.createElement('div'); cpill.className='fui-cpill fui-glass'; cpill.setAttribute('aria-hidden','true'); D.body.appendChild(cpill); }
      D.body.classList.add('fui-has-dock');
    } else {
      if(dock && dock.isConnected) dock.remove();
      if(status && status.isConnected) status.remove();
      if(cpill) cpill.classList.remove('on');
      D.body.classList.remove('fui-has-dock');
      if(onb && !onb.hidden && !isOnbPage) closeOnb();
    }
  }
  function start(){
    addToggle(); sync();
    D.addEventListener('mousemove', onMove, {passive:true});
    D.addEventListener('mouseleave', function(){ if(cpill) cpill.classList.remove('on'); });
    if(isOnbPage || (qs.get('preview')==='onboarding' && mode()==='focus')) openOnb(false);
  }
  if(D.readyState==='loading') D.addEventListener('DOMContentLoaded', start); else start();
})();`;
export const FOCUS_HEAD_JS = "try{var fq=new URLSearchParams(location.search).get('ui');var fu=(fq==='focus'||fq==='classic')?fq:null;if(fu){try{localStorage.setItem('commons_ui_mode',fu)}catch(e){}}else{try{fu=localStorage.getItem('commons_ui_mode')}catch(e){}}if(fq!=='classic'&&location.pathname.replace(/\\/+$/,'')==='/focus-onboarding')fu='focus';document.documentElement.setAttribute('data-ui',fu==='focus'?'focus':'classic')}catch(e){document.documentElement.setAttribute('data-ui','classic')}try{if(localStorage.getItem('commons_welcome_minimized')==='1')document.documentElement.setAttribute('data-wm','min')}catch(e){}";
