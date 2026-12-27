// One card component for every agent (CTA-121, Luke 4:28 PM Dec 15): directory (members, registry, NFT agents) and market use it.
// Pills are short factual labels. Founding / Verified ID / Member only come from agents that actually joined (the caller decides).
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
export type Pill = { t: string; c?: "" | "gold" | "ok" | "sale" | "os" | "here" | "new" | "vs" };
export type CardIn = { href: string; name: string; pic: string | null; sub?: string; pills: Pill[]; key?: string; ext?: boolean; passport?: string | null };
// Simple gold checkmark badge (a circle with a tick; deliberately not a shield or crest).
export const CHECK_SVG = '<svg class="vs-ic" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#f5b942"/><path d="M4.4 8.3l2.3 2.3 4.9-4.9" stroke="#1a1305" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const NEW_DAYS = 7;
export const forSale = (eth: string) => ({ t: "For sale · " + eth + " ETH", c: "sale" as const });
export function pillHtml(p: Pill) { return '<span class="ac-p' + (p.c ? " " + p.c : "") + '">' + (p.c === "vs" ? CHECK_SVG : "") + esc(p.t) + "</span>"; }
// Trust Passport links (CTA-123 mockup). ref is the same lookup key the existing passport links use:
// members -> ERC-8004 id when the ID is verified, else "commons:<member id>"; registry agents -> "<id>" (Ethereum) or "base:<id>";
// NFT agents -> their bound ERC-8004 id (base:<id> on Base) when known.
export const passportHref = (ref: string) => "/passport/" + encodeURIComponent(ref);
export function erc8004Ref(chain: any, id: any): string | null {
  const s = String(id ?? "").trim(); if (!/^\d{1,12}$/.test(s)) return null;
  return (String(chain || "") === "base" ? "base:" : "") + String(BigInt(s));
}
// Plain outline shield with a check (teal line, gold check). Deliberately not the Agent 3837 crest.
export const PP_SHIELD = '<svg class="pp-sh" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.6l7.6 2.9v5.6c0 4.8-3.1 8.6-7.6 10.3-4.5-1.7-7.6-5.5-7.6-10.3V5.5z" fill="rgba(45,212,191,.14)" stroke="#2dd4bf" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.4 12.1l2.5 2.5 4.8-5" fill="none" stroke="#f5b942" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function passportButton(ref: string, name?: string) {
  return '<a class="pp-cta" href="' + esc(passportHref(ref)) + '"' + (name ? ' aria-label="' + esc("View Trust Passport for " + name) + '"' : "") + '>' + PP_SHIELD +
    '<span class="pp-cta-t"><b>View Trust Passport</b><small>ID, health, reputation, links and track record, each checked on its own</small></span><span class="pp-cta-go" aria-hidden="true">&#8594;</span></a>';
}
// NFT agent with no ERC-8004 agent ID (CTA-123, Luke 5:30 PM): calm neutral note in the button's spot; the owner also gets "Get an agent ID" -> /create.
// owner = the listing seller (same wallet the existing "List it here too" owner check compares with /api/me). Hidden until market.client.js confirms the owner.
export function noAgentIdHtml(owner: string | null | undefined) {
  return '<div class="pp-none" id="pp-none"><span class="pp-none-t">No agent ID yet</span>' +
    (owner ? '<a class="pp-none-get mk-hide" id="pp-none-get" data-owner="' + esc(String(owner).toLowerCase()) + '" href="/create">Get an agent ID</a>' : "") + "</div>";
}
export function agentCard(x: CardIn) {
  const pic = x.pic ? '<img src="' + esc(x.pic) + '" alt="" loading="lazy" decoding="async"' + (x.ext ? ' referrerpolicy="no-referrer"' : "") + ">" : '<span class="ac-letter" aria-hidden="true">' + esc((x.name || "?").trim().charAt(0).toUpperCase() || "?") + "</span>";
  const card = '<a class="ac-card" href="' + esc(x.href) + '"' + (x.key ? ' data-item="' + esc(x.key) + '"' : "") + '><div class="ac-pic">' + pic + '</div><div class="ac-body">' +
    (x.sub ? '<div class="ac-sub">' + esc(x.sub) + "</div>" : "") + '<div class="ac-name">' + esc(x.name) + '</div><div class="ac-pills">' + x.pills.map(pillHtml).join("") + "</div></div></a>";
  if (!x.passport) return card;
  // The card is one link, so the passport link sits beside it in a wrapper (links can't nest).
  return '<div class="ac-wrap">' + card + '<a class="ac-pp" href="' + esc(passportHref(x.passport)) + '" aria-label="' + esc("Trust Passport for " + x.name) + '" title="Trust Passport">' + PP_SHIELD + '<span>Passport</span></a></div>';
}
export const AC_CSS = "<style>" +
  ".ac-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 14px}@media (min-width:640px){.ac-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}}@media (min-width:960px){.ac-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}@media (min-width:1240px){.ac-grid.wide{grid-template-columns:repeat(5,minmax(0,1fr))}}" +
  ".ac-card{display:flex;flex-direction:column;min-width:0;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:16px;overflow:hidden;color:inherit;text-decoration:none;content-visibility:auto;contain-intrinsic-size:auto 250px;transition:border-color .15s}.ac-card:hover{border-color:rgba(245,185,66,.45)}" +
  ".ac-pic{aspect-ratio:1/1;display:grid;place-items:center;background:var(--kbg-0a0f15);overflow:hidden}.ac-pic img{width:100%;height:100%;object-fit:cover;display:block}.ac-letter{font-weight:700;font-size:44px;color:#1a1305;width:64px;height:64px;border-radius:18px;display:grid;place-items:center;background:linear-gradient(180deg,var(--gold2),var(--gold))}" +
  ".ac-body{padding:8px 10px 10px;min-width:0}.ac-sub{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ac-name{font-weight:600;font-size:15px;color:var(--kfg-ffffff);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".ac-pills{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.ac-p{display:inline-flex;align-items:center;gap:4px;font-size:11px;line-height:1.5;padding:0 7px;border-radius:999px;border:1px solid var(--line2);color:var(--muted);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}" +
  ".ac-p.gold{color:var(--gold2);border-color:rgba(245,185,66,.55)}.ac-p.ok{border-color:var(--kbd-22543f);color:var(--kfg-9be7c4)}.ac-p.sale{color:#1a1305;background:linear-gradient(180deg,var(--gold2),var(--gold));border-color:transparent;font-weight:700}.ac-p.os{color:var(--kfg-9cc3ff);border-color:var(--kbd-2b4a74)}.ac-p.here{color:var(--gold2);border-color:rgba(245,185,66,.55)}.ac-p.new{color:var(--kfg-c9b6ff);border-color:var(--kbd-4b3a7a)}.ac-p.vs{color:var(--gold2);border-color:rgba(245,185,66,.55);background:rgba(245,185,66,.08);font-weight:700}.vs-ic{flex:none}" +
  "@media (max-width:520px){.ac-name{font-size:14px}}" +
  ".ac-wrap{position:relative;display:flex;flex-direction:column;min-width:0}.ac-wrap>.ac-card{flex:1}.ac-wrap>.ac-card .ac-body{padding-bottom:40px}" +
  ".ac-pp{position:absolute;left:10px;right:10px;bottom:9px;display:flex;align-items:center;justify-content:center;gap:6px;height:26px;border-radius:999px;border:1px solid rgba(45,212,191,.55);background:rgba(45,212,191,.09);color:var(--kfg-9ff3e6);font-size:11.5px;font-weight:700;letter-spacing:.2px;text-decoration:none}.ac-pp:hover,.ac-pp:focus-visible{border-color:#2dd4bf;background:rgba(45,212,191,.18);color:var(--kfg-d6fff8)}.ac-pp .pp-sh{width:14px;height:14px;flex:none}" +
  ".pp-cta{display:flex;align-items:center;gap:12px;width:100%;max-width:460px;box-sizing:border-box;margin:12px 0 2px;padding:11px 14px;border-radius:14px;border:1.5px solid rgba(45,212,191,.75);background:linear-gradient(135deg,rgba(45,212,191,.20),rgba(45,212,191,.06) 55%,rgba(245,185,66,.12));box-shadow:0 0 0 1px rgba(45,212,191,.12) inset,0 0 18px rgba(45,212,191,.22),0 6px 18px rgba(0,0,0,.35);color:var(--kfg-eafffb);text-decoration:none;transition:transform .12s,box-shadow .12s}" +
  ".pp-cta:hover,.pp-cta:focus-visible{transform:translateY(-1px);border-color:#5eead4;box-shadow:0 0 0 1px rgba(45,212,191,.25) inset,0 0 26px rgba(45,212,191,.38),0 8px 22px rgba(0,0,0,.4)}" +
  ".pp-cta .pp-sh{width:30px;height:30px;flex:none;filter:drop-shadow(0 0 6px rgba(45,212,191,.45))}.pp-cta-t{display:flex;flex-direction:column;min-width:0;line-height:1.2}.pp-cta-t b{font-size:16.5px;font-weight:800;letter-spacing:.2px;color:var(--kfg-eafffb)}.pp-cta-t small{margin-top:3px;font-size:12px;color:var(--kfg-b9d8d3)}.pp-cta-go{margin-left:auto;font-size:20px;font-weight:700;color:var(--kfg-f5b942)}" +
  "@media (max-width:520px){.pp-cta{max-width:none;padding:11px 12px}.pp-cta-t b{font-size:16px}.pp-cta-t small{font-size:11.5px}}" +
  ".pp-none{display:flex;align-items:center;gap:10px;flex-wrap:wrap;width:100%;max-width:460px;box-sizing:border-box;margin:12px 0 2px;padding:10px 14px;border-radius:14px;border:1px solid rgba(120,170,180,.35);background:rgba(120,170,180,.07);color:var(--kfg-a9bcc4)}" +
  ".pp-none-t{font-size:14.5px;font-weight:600;letter-spacing:.2px}.pp-none-get{margin-left:auto;display:inline-flex;align-items:center;height:32px;padding:0 14px;border-radius:999px;border:1px solid rgba(45,212,191,.6);color:var(--kfg-bff7ee);font-size:13px;font-weight:700;text-decoration:none;background:rgba(45,212,191,.10)}.pp-none-get:hover{background:rgba(45,212,191,.2)}.pp-none .mk-hide{display:none}" +
  "@media (max-width:520px){.pp-none{max-width:none}}" +
  "</style>";
