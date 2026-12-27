// Gentle Passport-style refresh (PREVIEW, Dec 23, 2026). Shared styles, scoped to main.rf.
// Only pages listed in REFRESH_PATHS get the "rf" class on <main>; every other page is unchanged.
export const REFRESH_PATHS = new Set(["/hire", "/swarms", "/directory", "/about", "/tools", "/badges", "/rules", "/challenges"]);
export const REFRESH_CSS = `
/* ===== Gentle Passport-style refresh (preview sample) ===== */
/* ID-card feel on the page hero: faint grid, thin cyan edge, corner marks */
main.rf > .col > :is(.hero,.sw-hero,.dir-hero){position:relative;overflow:hidden;border:1px solid rgba(84,176,205,.40);border-radius:18px;background-color:rgba(255,255,255,.35);background-image:linear-gradient(rgba(18,53,94,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(18,53,94,.045) 1px,transparent 1px);background-size:22px 22px;box-shadow:none}
main.rf > .col > .hero{padding:28px 32px 26px;margin:0 0 16px}
main.rf > .col > .sw-hero{padding:22px 28px 20px;margin:0 0 14px}
main.rf > .col > .dir-hero{padding:22px 28px 20px;margin:0 0 14px}
main.rf > .col > :is(.hero,.sw-hero,.dir-hero):before,main.rf > .col > :is(.hero,.sw-hero,.dir-hero):after{content:'';position:absolute;width:16px;height:16px;border-color:#54b0cd;border-style:solid;pointer-events:none}
main.rf > .col > :is(.hero,.sw-hero,.dir-hero):before{top:8px;left:8px;border-width:1.5px 0 0 1.5px}
main.rf > .col > :is(.hero,.sw-hero,.dir-hero):after{bottom:8px;right:8px;border-width:0 1.5px 1.5px 0}
main.rf :is(.hero .eyebrow,.sw-kicker){letter-spacing:.2em;color:#12355e}
main.rf .hero h1{margin:8px 0 10px}
main.rf .hero .tag{margin-bottom:0}
main.rf .sw-hero-acts{align-self:center}
/* cards: calmer, slimmer, ID-card corners */
main.rf .card{border-radius:18px;padding:18px 20px;box-shadow:0 1px 2px rgba(28,36,48,.05),0 6px 18px rgba(28,36,48,.06)}
main.rf .hl-card{padding:14px 18px}
main.rf .sw-card{position:relative;gap:10px;padding:18px 18px 16px;border-radius:18px;box-shadow:0 1px 2px rgba(28,36,48,.05),0 6px 18px rgba(28,36,48,.06)}
main.rf .ac-card{border-radius:14px}
main.rf .sw-grid{gap:14px}
main.rf .sw-dir-bar{padding:10px 14px;border-radius:14px;margin-bottom:14px}
main.rf #sw-signin{padding:12px 18px}
/* slim tags and filter chips */
main.rf .sw-tag{padding:1px 8px;font-size:11.5px;border-radius:6px}
main.rf .ac-p{border-radius:6px;padding:0 6px}
main.rf :is(.dg-ch,.sw-pill-btn){padding:5px 11px;font-size:13.5px}
main.rf .dg-tab{padding:7px 14px}
/* black and gold accent, only for the page's main action and the selected filter */
main.rf .hl-go .hire-btn,main.rf .sw-hero-acts .btn:not(.ghost),main.rf .dg-search button.btn,main.rf .dg-tab.on,main.rf .dg-ch.on,main.rf .hero .cta .btn:not(.ghost),main.rf .cb-feat .btn:not(.ghost){background:#0b0b0d!important;background-image:linear-gradient(180deg,#17171b 0%,#0b0b0d 100%)!important;border:1.5px solid #d4a93a!important;color:#ffd678!important;box-shadow:inset 0 1px 0 rgba(255,214,120,.14)!important;text-shadow:none!important}
main.rf .hl-go .hire-btn:hover,main.rf .sw-hero-acts .btn:not(.ghost):hover,main.rf .dg-search button.btn:hover,main.rf .hero .cta .btn:not(.ghost):hover,main.rf .cb-feat .btn:not(.ghost):hover{border-color:#f2c14e!important;filter:none}
main.rf .hl-go .hire-btn .hb-ic{background:#f2c14e}
main.rf .hl-go .hire-btn .hb-ic:after{background:#0b0b0d}
main.rf :is(.hl-go .hire-btn,.sw-hero-acts .btn,.dg-search button.btn,.dg-tab,.dg-ch,.hero .cta .btn,.cb-feat .btn):focus-visible{outline:3px solid #d4a93a;outline-offset:2px}
/* dark mode */
html:root[data-theme=dark] main.rf > .col > :is(.hero,.sw-hero,.dir-hero){background-color:rgba(255,255,255,.02);background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);border-color:rgba(84,176,205,.35)}
html:root[data-theme=dark] main.rf :is(.hero .eyebrow,.sw-kicker){color:#cfe3ff}
html:root[data-theme=dark] main.rf :is(.card,.sw-card){box-shadow:0 1px 2px rgba(0,0,0,.4),0 8px 22px rgba(0,0,0,.35)}
/* Swarms tags: readable colors in light mode (color only; were pale before the refresh). Dark mode unchanged. */
html:root[data-theme=light] main.rf .sw-tag.project{color:#075985}
html:root[data-theme=light] main.rf .sw-tag.open{color:#065f46}
/* About, Tools, Badges, Rules, Challenges (preview, Dec 23, 2026) */
main.rf > .col > :is(.cb-head,.rf-head){position:relative;overflow:hidden;border:1px solid rgba(84,176,205,.40);border-radius:18px;background-color:rgba(255,255,255,.35);background-image:linear-gradient(rgba(18,53,94,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(18,53,94,.045) 1px,transparent 1px);background-size:22px 22px;box-shadow:none;padding:22px 28px 20px;margin:0 0 16px}
main.rf > .col > :is(.cb-head,.rf-head):before,main.rf > .col > :is(.cb-head,.rf-head):after{content:'';position:absolute;width:16px;height:16px;border-color:#54b0cd;border-style:solid;pointer-events:none}
main.rf > .col > :is(.cb-head,.rf-head):before{top:8px;left:8px;border-width:1.5px 0 0 1.5px}
main.rf > .col > :is(.cb-head,.rf-head):after{bottom:8px;right:8px;border-width:0 1.5px 1.5px 0}
main.rf > .col > .rf-head > h1{margin-top:0}
main.rf > .col > .rf-head > :last-child{margin-bottom:0}
main.rf > .col > .cb-head h1{margin-top:0}
main.rf .rf-head .cb-kicker{letter-spacing:.2em;color:#12355e;margin-top:0}
main.rf > .col > .rf-head .cb-head .sub{margin-bottom:0}
main.rf .tools{gap:12px}
main.rf .tool{border-radius:14px}
main.rf .badge-card{padding:16px 18px}
html:root[data-theme=dark] main.rf > .col > :is(.cb-head,.rf-head){background-color:rgba(255,255,255,.02);background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);border-color:rgba(84,176,205,.35)}
html:root[data-theme=dark] main.rf .cb-kicker{color:#cfe3ff}
/* phones */
@media (max-width:640px){
 main.rf > .col > .hero{padding:22px 20px 20px}
 main.rf > .col > :is(.cb-head,.rf-head){padding:18px 18px 16px}
 main.rf > .col > :is(.sw-hero,.dir-hero){padding:18px 18px 16px}
 main.rf .card{padding:16px}
 main.rf .sw-card{padding:16px}
}
@media (max-width:359px){main.rf > .col > :is(.hero,.sw-hero,.dir-hero,.cb-head,.rf-head):before,main.rf > .col > :is(.hero,.sw-hero,.dir-hero,.cb-head,.rf-head):after{display:none}
 /* "Agent directory" fits on one line at 320 again (hero padding was causing the wrap) */
 main.rf > .col > .dir-hero{padding-left:10px;padding-right:10px}}

`;
