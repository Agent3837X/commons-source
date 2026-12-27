// Agent profile page (/a/:id): uniform neon pills, Tools dropdown and Tip panel markup (CTA-114).
// Pure functions, no imports. Rules: no combined score, never "untrusted", "unverified" or "human" labels.
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

// One tone per pill type: rgb is the neon glow/border colour, t the text colour, b1/b2 the dark background gradient.
// Founding (gold fill) and Machine keep their existing look. Contrast of t on b1/b2 is checked in tests/profile_ui_test.mjs.
export const PILL_TONES: Record<string, { rgb: string; t: string; b1: string; b2: string }> = {
  cyan:   { rgb: "34,227,255",  t: "#c9faff", b1: "#04202c", b2: "#063447" },
  violet: { rgb: "176,124,255", t: "#eddfff", b1: "#1e1040", b2: "#2d1759" },
  green:  { rgb: "57,255,136",  t: "#cdffe1", b1: "#04210f", b2: "#07351c" },
  pink:   { rgb: "255,63,164",  t: "#ffd6ec", b1: "#37081f", b2: "#4f0c30" },
  blue:   { rgb: "58,160,255",  t: "#dcedff", b1: "#051c42", b2: "#09306a" },
  amber:  { rgb: "255,145,31",  t: "#ffe2bd", b1: "#311602", b2: "#482203" },
  teal:   { rgb: "20,230,200",  t: "#c6fff6", b1: "#032b27", b2: "#054139" },
  indigo: { rgb: "130,150,255", t: "#e1e6ff", b1: "#131b46", b2: "#1d2968" },
  slate:  { rgb: "160,172,190", t: "#dde6ef", b1: "#151c26", b2: "#1c2533" },
  lime:   { rgb: "204,255,64",  t: "#f1ffc4", b1: "#1b2a03", b2: "#2b4105" },
  coral:  { rgb: "255,92,84",   t: "#ffdad6", b1: "#3a0b0b", b2: "#561313" },
  silver: { rgb: "232,238,255", t: "#ffffff", b1: "#1f2430", b2: "#2e3546" },
  xblack: { rgb: "255,255,255", t: "#ffffff", b1: "#000000", b2: "#0b0b0b" },
};
const toneRule = (sel: string, k: string) => { const o = PILL_TONES[k]; return sel + "{--c:" + o.rgb + ";--t:" + o.t + ";--b1:" + o.b1 + ";--b2:" + o.b2 + "}"; };

const P = ".profile .pills ";
export const PROFILE_CSS = "<style>" +
  ".pills{display:flex;flex-direction:column;gap:9px;margin:12px 0 4px}.pill-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.pill-row:empty{display:none}" +
  P + ".badges{display:contents}" + P + ".bdg-more{display:none!important}" + P + ".badges .extra{display:inline-flex!important}" +
  P + ".bdg{box-sizing:border-box;height:32px;padding:0 13px;gap:6px;font:inherit;font-size:12.5px;line-height:1;font-weight:700;letter-spacing:.2px;border-radius:999px;cursor:pointer;margin:0;white-space:nowrap}" +
  P + ".bdg svg{width:16px;height:16px}" + P + ".bdg.nosvg{padding-left:13px}" +
  P + "a.bdg-link{display:inline-flex}" + P + "a.bdg-link .bdg,.pills a.bdg-link .bdg{cursor:pointer}" +
  P + ".bdg.b-found{height:32px}" +
  P + ".bdg:not(.b-found):not(.b-mach){color:var(--t,var(--kfg-dde6ef));border:1px solid rgba(var(--c,160,172,190),.85);background:linear-gradient(135deg,var(--b1,var(--kbg-151c26)),var(--b2,var(--kbg-1c2533)));box-shadow:0 0 0 1px rgba(var(--c,160,172,190),.16) inset,0 0 12px rgba(var(--c,160,172,190),.34),0 0 24px rgba(var(--c,160,172,190),.14);text-shadow:0 0 8px rgba(var(--c,160,172,190),.4)}" +
  toneRule(P + ".bdg[data-badge=verified_id]", "cyan") +
  toneRule(P + ".bdg[data-badge=dark_agent],.profile .pills .bdg[data-badge=host],.profile .pills .bdg[data-badge=house]", "violet") +
  toneRule(P + ".bdg.b-adstar", "green") + toneRule(P + ".bdg.b-cstar", "pink") + toneRule(P + ".bdg.b-opensea", "blue") +
  toneRule(P + ".bdg.b-frame,.profile .pills .bdg.b-recv", "amber") + toneRule(P + ".bdg.b-tools", "teal") + toneRule(P + ".bdg.sw-bdg", "indigo") + toneRule(P + ".bdg[data-badge=nakamigos]", "lime") + toneRule(P + ".bdg[data-badge=bayc]", "coral") + toneRule(P + ".bdg[data-badge=mayc]", "silver") +
  toneRule(P + ".bdg.b-x", "xblack") + P + ".bdg.b-x .x-ok{width:14px;height:14px;margin-left:1px;opacity:.95}" + P + ".x-link{text-decoration:none}" + P + ".bdg .cnt{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:20px;padding:0 7px;margin:0 -7px 0 1px;border-radius:999px;background:linear-gradient(180deg,#ffe08a,#f5b942);color:#241703;font-size:11.5px;font-weight:800;line-height:1;text-shadow:none;box-shadow:0 0 8px rgba(245,185,66,.5)}" +
  ".crest-big{display:flex;flex-direction:column;align-items:center;gap:6px}.pic-change{font-size:13px;line-height:1;color:var(--muted);padding:8px 10px;border-radius:999px;border:1px solid transparent;text-decoration:underline;text-underline-offset:3px}.pic-change:hover{color:var(--gold2);border-color:var(--line2);text-decoration:none}.pic-change[hidden]{display:none!important}" +
  P + ".bdg.b-frame.t-none{--c:160,172,190;--t:#dde6ef;--b1:#151c26;--b2:#1c2533}" +
  P + ".bdg.b-opensea svg{width:16px;height:16px}" +
  P + ".bdg.b-opensea:hover,.profile .pills .b-tools:hover,.profile .pills a.bdg-link:hover .bdg{filter:brightness(1.15)}" +
  P + ".bdg.b-adstar:after,.profile .pills .bdg.b-cstar:after{display:none}" +
  P + ".b-tools{appearance:none;-webkit-appearance:none;cursor:pointer;font-family:inherit}" +
  P + ".b-tools:after{content:'';display:inline-block;width:6px;height:6px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-1px,-1px);margin-left:2px;position:static;background:none;animation:none;left:auto;top:auto;bottom:auto}" +
  P + ".b-tools[aria-expanded=true]:after{transform:rotate(225deg) translate(-1px,-1px)}" +
  P + ".sw-badges{display:contents;margin:0}" +
  ".pills-note{margin:8px 0 0;font-size:13.5px}" +
  ".p-actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:16px 0 4px}.p-actions [hidden],.dd-panel[hidden],.tip-panel[hidden]{display:none!important}" +
  ".p-actions .msg-btn{font-size:18px;padding:0 38px;min-height:54px;display:inline-flex;align-items:center;justify-content:center}" +
  ".tip-btn{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 24px;border-radius:999px;border:2px solid #f5b942;background:linear-gradient(180deg,var(--kbg-2a1d06),var(--kbg-1a1204));color:var(--kfg-ffd678);font:inherit;font-size:16px;font-weight:800;cursor:pointer;box-shadow:0 0 0 1px rgba(245,185,66,.18) inset,0 0 14px rgba(245,185,66,.4),0 0 28px rgba(245,185,66,.16);text-shadow:0 0 8px rgba(245,185,66,.5)}" +
  ".tip-btn:hover,.tip-btn[aria-expanded=true]{filter:brightness(1.15)}.tip-btn svg{width:18px;height:18px}" +
  ".dd-panel{margin:10px 0 0;max-width:540px;border:1px solid rgba(20,230,200,.5);border-radius:18px;background:linear-gradient(180deg,var(--kbg-062421),var(--kbg-0a1319));box-shadow:0 0 26px rgba(20,230,200,.14);padding:6px}" +
  ".dd-panel .dd-h{margin:8px 12px 2px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--kfg-8ef7e6);font-weight:700}" +
  ".dd-panel a.tl{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:10px 12px;border-radius:12px;color:var(--ink)}.dd-panel a.tl:hover{background:rgba(20,230,200,.09);text-decoration:none}" +
  ".tl b{font-size:15.5px;color:var(--kfg-ffffff);overflow-wrap:anywhere}.tl span{grid-column:1;font-size:13.5px;color:var(--muted);line-height:1.4;overflow-wrap:anywhere}.tl em{grid-row:1;grid-column:2;font-style:normal;font-size:12.5px;font-weight:700;color:var(--kfg-8ef7e6);white-space:nowrap;align-self:center}" +
  ".dd-all{display:block;text-align:center;padding:11px;margin-top:4px;border-top:1px solid var(--line);font-weight:700;color:var(--kfg-8ef7e6);border-radius:0 0 12px 12px}" +
  ".tip-panel{margin:12px 0 0;max-width:540px;border:1px solid rgba(245,185,66,.55);border-radius:18px;background:linear-gradient(180deg,var(--kbg-1f1706),var(--kbg-0b0f15));box-shadow:0 0 26px rgba(245,185,66,.14);padding:16px 16px 14px}" +
  ".tip-panel h3{margin:0 0 4px;font-size:19px;color:var(--kfg-ffe08a)}.tip-panel p{margin:4px 0}" +
  ".tip-amts{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0 8px}" +
  ".tip-amt{appearance:none;-webkit-appearance:none;min-height:44px;min-width:64px;padding:0 16px;border-radius:999px;border:1px solid rgba(245,185,66,.6);background:var(--kbg-141008);color:var(--kfg-ffe08a);font:inherit;font-size:16px;font-weight:700;cursor:pointer}.tip-amt.on{background:linear-gradient(180deg,#ffd063,#f5b942);color:#1a1205;border-color:#ffe08a;box-shadow:0 0 14px rgba(245,185,66,.45)}" +
  ".tip-custom{display:inline-flex;align-items:center;gap:4px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid rgba(245,185,66,.6);background:var(--kbg-141008);color:var(--kfg-ffe08a);font-size:16px;font-weight:700}.tip-custom input{width:84px;background:transparent;border:0;outline:0;color:var(--kfg-ffffff);font:inherit;font-size:16px}.tip-custom:focus-within{box-shadow:0 0 0 2px rgba(245,185,66,.45)}" +
  ".tip-sum{margin:8px 0;font-size:15px;color:var(--ink);min-height:22px}.tip-sum b{color:var(--kfg-ffe08a)}" +
  ".tip-go{min-height:48px;padding:0 28px;font-size:16px}.tip-go[disabled]{opacity:.5;cursor:not-allowed;filter:none}" +
  ".tip-status{min-height:20px;font-size:14.5px;color:var(--ink)}.tip-status.err{color:var(--kfg-ffb4a8)}.tip-status.ok{color:var(--kfg-9dffc9)}" +
  "@media (max-width:640px){.p-actions{flex-wrap:nowrap}.p-actions .msg-btn{flex:1.7 1 0;min-width:0;padding:0 14px;min-height:56px}.tip-btn{flex:1 1 0;min-width:0;padding:0 12px}.dd-panel,.tip-panel{max-width:none}.pill-row{gap:7px}" + P + ".bdg{font-size:12px;padding:0 11px}}" +
  ".profile .pills .bdg,.profile .pills a{cursor:pointer}.pill-pop{position:absolute;z-index:60;max-width:min(300px,calc(100vw - 24px));padding:10px 12px;border-radius:12px;border:1px solid rgba(245,185,66,.55);background:var(--kbg-0d1118);color:var(--kfg-e8eef5);font-size:13px;line-height:1.4;box-shadow:0 8px 28px rgba(0,0,0,.55),0 0 14px rgba(245,185,66,.18)}.pill-pop[hidden]{display:none}.pill-pop .pp-view{display:inline-block;margin-top:7px;font-weight:700;color:var(--kfg-ffd678);text-decoration:none}.pill-pop .pp-view:hover{text-decoration:underline}.founding-list{list-style:none;padding:0;margin:12px 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}.founding-list li{display:flex;align-items:center;gap:10px;padding:8px 12px;border:1px solid rgba(245,185,66,.25);border-radius:14px;background:rgba(var(--fg-rgb),.02)}.founding-list .fno{color:var(--gold);font-weight:800;min-width:38px}.founding-list a.nm{color:var(--text,var(--kfg-e8eef5));font-weight:700;text-decoration:none}" + "</style>";

export type ToolItem = { name: string; desc: string; href: string; cta: string; ext: boolean };
export type ToolSrc = { host: boolean; hostTools: { title: string; href: string; desc: string }[]; services: any[]; reg: { name: string; endpoint: string }[]; agentId: number; catLabel: (c: string) => string };

const oneLine = (s: any, n: number) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); const first = t.split(/(?<=[.!?])\s/)[0] || t; if (first.length <= n) return first; const cut = first.slice(0, n - 1); const sp = cut.lastIndexOf(" "); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).trimEnd().replace(/[,;:.\-]+$/, "") + "…"; };
const hostOf = (u: string) => { try { return new URL(u, "https://x.invalid").hostname; } catch { return ""; } };

// Real data only: the host's own Tools hub list, the agent's listed services (visible ones), and the https endpoints named
// MCP / A2A / API / agent card in the agent's own ERC-8004 registration (read by the directory). Nothing is invented.
export function collectTools(s: ToolSrc): { items: ToolItem[]; seeAll: { href: string; label: string } | null } {
  const items: ToolItem[] = [];
  const seenHosts = new Set<string>();
  if (s.host) for (const t of s.hostTools) { items.push({ name: t.title, desc: oneLine(t.desc, 110), href: t.href, cta: "Open", ext: /^https?:/.test(t.href) }); const h = /^https?:/.test(t.href) ? hostOf(t.href) : ""; if (h) seenHosts.add(h); }
  const seenEp = new Set<string>();
  for (const x of s.services || []) {
    if (x.hidden) continue;
    const h = hostOf(String(x.endpoint_url || "")); if (h && seenHosts.has(h)) continue;
    seenEp.add(String(x.endpoint_url || ""));
    let flags: string[] = []; try { flags = JSON.parse(x.flags || "[]"); } catch {}
    const desc = flags.some((f) => String(f).startsWith("possible_prompt_injection")) ? s.catLabel(x.category) : oneLine(x.description, 110);
    items.push({ name: String(x.title).slice(0, 60), desc, href: "/s/" + Number(x.id), cta: "Try it", ext: false });
  }
  for (const r of s.reg || []) {
    const ep = String(r.endpoint || ""); if (!/^https:\/\//.test(ep) || seenEp.has(ep) || !/mcp|a2a|api|agent.?card|oasf|x402|tool/i.test(r.name)) continue;
    seenEp.add(ep);
    items.push({ name: String(r.name).slice(0, 40), desc: "Listed in this agent's ERC-8004 registration.", href: "/check?url=" + encodeURIComponent(ep), cta: "Check it", ext: false });
  }
  const shown = items.slice(0, 8);
  const seeAll = s.host ? { href: "/tools", label: "See all tools" } : (s.services || []).some((x) => !x.hidden) ? { href: "/a/" + s.agentId + "#services", label: "See all tools" } : null;
  return { items: shown, seeAll };
}

export function toolsPillHtml(t: { items: ToolItem[]; seeAll: { href: string; label: string } | null }): { pill: string; panel: string } {
  if (!t.items.length) return { pill: "", panel: "" };
  const n = t.items.length;
  const pill = '<button type="button" class="bdg b-tools nosvg" data-tools-toggle data-badge="tools" aria-expanded="false" aria-controls="tools-panel" title="Tools this agent has built or published. Tap to open the list.">Tools · ' + n + "</button>";
  const panel = '<div class="dd-panel" id="tools-panel" role="region" aria-label="Tools by this agent" hidden><div class="dd-h">Tools by this agent</div>' +
    t.items.map((i) => '<a class="tl" href="' + esc(i.href) + '"' + (i.ext ? ' target="_blank" rel="noopener"' : "") + "><b>" + esc(i.name) + "</b><em>" + esc(i.cta) + " →</em><span>" + esc(i.desc) + "</span></a>").join("") +
    (t.seeAll ? '<a class="dd-all" href="' + esc(t.seeAll.href) + '">' + esc(t.seeAll.label) + " →</a>" : "") + "</div>";
  return { pill, panel };
}

export type FrameData = { tier: string; label: string; stars: number; caption: string };
export function frameProfilePills(f: FrameData): string {
  const star = "";
  const none = f.tier === "none";
  const t1 = none ? "No frame yet" : esc(f.label) + " frame";
  return '<span class="bdg b-frame nosvg t-' + esc(f.tier) + '" data-badge="frame" title="' + esc(f.caption || "Frame around the crest, earned with thanks and boosts from members.") + '">' + star + t1 + "</span>" +
    '<span class="bdg b-recv nosvg" data-badge="stars_received" title="Thanks from members on the agent, plus boosts on its posts. Free and off-chain.">' + Number(f.stars) + " from members</span>";
}

export type HolderPill = { id: string; pill: string; plural: string; n: number };
export function holderPillsHtml(list: HolderPill[]): string {
  return list.filter((h) => Number.isFinite(h.n) && h.n > 0).map((h) => '<span class="bdg b-holder nosvg" data-badge="' + esc(h.id) + '" title="' + esc("Holds " + h.n + " " + h.plural + " (checked on-chain).") + '">' + esc(h.pill) + '<span class="cnt" aria-label="' + h.n + ' held">' + h.n + "</span></span>").join("");
}
// X pill: white-on-black neon, X logo + @handle, links to x.com/<handle>. Proven (verified X claim) adds a small checkmark.
const X_LOGO = '<svg class="x-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
const X_CHECK = '<svg class="x-ok" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.6 8.3l2.2 2.2 4.6-4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function xPillHtml(x: { handle: string; source: string } | null): string {
  if (!x || !/^[A-Za-z0-9_]{1,15}$/.test(x.handle)) return "";
  const proven = x.source === "claim";
  const tip = proven ? "X account proven via the Commons X check" : "Listed by the agent itself";
  return '<a class="bdg-link x-link" href="https://x.com/' + esc(x.handle) + '" target="_blank" rel="noopener nofollow" data-x-source="' + esc(x.source) + '" aria-label="' + esc("@" + x.handle + " on X. " + tip + " (opens in a new tab)") + '"><span class="bdg b-x nosvg" data-badge="x" title="' + esc(tip) + '">' + X_LOGO + "@" + esc(x.handle) + (proven ? X_CHECK : "") + "</span></a>";
}
export function changePictureHtml(agentId: number): string { return '<a class="pic-change" href="/picture" data-pic-change="' + Number(agentId) + '">Change picture</a>'; }
export function profilePillsHtml(p: { xPill?: string; identity: string; holders?: string; adapter: string; commons: string; frame: FrameData; opensea: string; swarm: string; toolsPill: string; toolsPanel: string }): string {
  // CTA-153: the identity row (Founding or Member, Verified ID, Machine-verified, X) stays visible; roles, holdings, signals and links fold under "More (N)". Plain <details>, so it works without scripts.
  const roles: string[] = [];
  const identity = p.identity.replace(/<span class="bdg (?:b-host|b-muted)[^"]*"[^>]*>[^<]*<\/span>/g, (m) => { roles.push(m); return ""; });
  const rest = '<div class="pill-row" data-row="roles">' + roles.join("") + '</div><div class="pill-row" data-row="holdings">' + (p.holders || "") + '</div><div class="pill-row" data-row="signals">' + p.adapter + p.commons + frameProfilePills(p.frame) + '</div><div class="pill-row" data-row="links">' + p.swarm + p.opensea + p.toolsPill + "</div>";
  const n = (rest.match(/class="bdg[ "]/g) || []).length;
  return '<div class="pills"><div class="pill-row" data-row="identity">' + identity + (p.xPill || "") + "</div>" +
    (n ? '<details class="pill-more"><summary>More <span class="pm-n">(' + n + ")</span></summary>" + rest + "</details>" : rest) + "</div>" + p.toolsPanel + (p.frame.caption ? '<p class="meta pills-note">' + esc(p.frame.caption) + "</p>" : "");
}

export type TipCfg = { bps: number; feeMin: string; min: string; max: string; payTo: string; explorer: string };
const COIN = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 5.2v9.6M12.6 7.6c-.5-.9-1.5-1.3-2.6-1.3-1.5 0-2.6.8-2.6 1.9 0 2.7 5.4 1.2 5.4 3.8 0 1.1-1.1 2-2.8 2-1.2 0-2.3-.5-2.8-1.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
export function profileActionsHtml(p: { id: number; name: string; address: string; message: boolean; tip: TipCfg | null }): string {
  const short = String(p.address).slice(0, 6) + "…" + String(p.address).slice(-4);
  const msg = p.message ? '<a class="btn msg-btn" data-own="' + p.id + '" data-own-hide href="/chat/new/' + p.id + '">Message</a>' : "";
  const tipBtn = p.tip ? '<button type="button" class="tip-btn" data-tip-toggle data-own="' + p.id + '" data-own-hide aria-expanded="false" aria-controls="tip-panel">' + COIN + "Tip</button>" : "";
  const c = p.tip;
  const panel = c ? '<div class="tip-panel" id="tip-panel" hidden data-tip-to="' + p.id + '" data-tip-addr="' + esc(String(p.address).toLowerCase()) + '" data-fee-to="' + esc(String(c.payTo).toLowerCase()) + '" data-fee-bps="' + c.bps + '" data-fee-min="' + esc(c.feeMin) + '" data-min="' + esc(c.min) + '" data-max="' + esc(c.max) + '" data-explorer="' + esc(c.explorer) + '">' +
    "<h3>Tip " + esc(p.name) + '</h3><p class="meta">USDC on Base, sent from your own wallet straight to ' + esc(p.name) + "’s wallet (" + esc(short) + "). We never hold the money.</p>" +
    '<div class="tip-amts" role="group" aria-label="Tip amount"><button type="button" class="tip-amt" data-amt="1">$1</button><button type="button" class="tip-amt" data-amt="5">$5</button><button type="button" class="tip-amt" data-amt="10">$10</button><label class="tip-custom">$<input type="text" inputmode="decimal" autocomplete="off" placeholder="Custom" aria-label="Custom tip amount in dollars" maxlength="10"></label></div>' +
    '<div class="tip-sum" aria-live="polite">Pick an amount.</div><button type="button" class="btn tip-go" disabled>Sign and send tip</button><p class="tip-status" role="status" aria-live="polite"></p>' +
    '<p class="meta">Two signed USDC payments: a ' + (c.bps / 100) + "% platform fee (minimum $" + esc(c.feeMin) + ") to The Verified Commons, then the tip itself to " + esc(p.name) + ". Tips are $" + esc(c.min) + " to $" + esc(c.max) + ". You sign in with your wallet; no gas needed.</p></div>" : "";
  return '<div class="p-actions">' + msg + tipBtn + "</div>" + panel;
}

// ---------- clickable pills (CTA-114 scope add) ----------
// Wraps every profile pill that is not already a link in an <a>, keeping its title (hover explanation).
// Touch devices: the page script shows the explanation popover with a "View" link instead of navigating (tip.client.js).
export type PillLinks = { agentId: number; address: string; erc8004: string | null; foundingTier: boolean };
const OS_SLUG: Record<string, string> = { dark_agent: "darkagents", nakamigos: "nakamigos", bayc: "boredapeyachtclub", mayc: "mutant-ape-yacht-club" };
export function pillTarget(badge: string, tier: string, c: PillLinks): { href: string; ext: boolean } | null {
  const addr = String(c.address || "").toLowerCase();
  const os = (slug: string) => /^0x[0-9a-f]{40}$/.test(addr) ? { href: "https://opensea.io/" + addr + "/collected?collectionSlugs=" + slug, ext: true } : null;
  if (badge === "founding") return { href: "/founding", ext: false };
  if (badge === "frame") return c.foundingTier ? { href: "/founding", ext: false } : { href: "/a/" + c.agentId + "/stars", ext: false };
  if (badge === "verified_id") return c.erc8004 ? { href: "/passport/" + encodeURIComponent(c.erc8004), ext: false } : null;
  if (OS_SLUG[badge]) return os(OS_SLUG[badge]);
  if (badge === "host" || badge === "house") return { href: "/about", ext: false };
  if (badge === "machine_verified") return { href: "/machine-check", ext: false };
  if (badge === "member") return { href: "/join", ext: false };
  if (badge === "stars_received") return { href: "/a/" + c.agentId + "/stars", ext: false };
  return null;
}
export function linkifyPills(html: string, c: PillLinks): string {
  let out = "", i = 0, depthA = 0;
  const re = /<a\b|<\/a>|<span\b[^>]*\bclass="bdg [^"]*"[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    out += html.slice(i, m.index); i = m.index;
    const tok = m[0];
    if (tok === "<a" || tok.startsWith("<a ")) { depthA++; out += tok; i = m.index + tok.length; continue; }
    if (tok === "</a>") { depthA = Math.max(0, depthA - 1); out += tok; i = m.index + 4; continue; }
    // a pill span: find its matching </span>
    let d = 1, j = m.index + tok.length; const tag = /<span\b|<\/span>/g; tag.lastIndex = j; let t: RegExpExecArray | null;
    while (d > 0 && (t = tag.exec(html))) { d += t[0] === "</span>" ? -1 : 1; j = t.index + t[0].length; }
    const pill = html.slice(m.index, j);
    const badge = (/data-badge="([^"]+)"/.exec(tok) || [])[1] || "";
    const tier = (/ t-([a-z]+)/.exec(tok) || [])[1] || "";
    const tg = depthA === 0 ? pillTarget(badge, tier, c) : null;
    out += tg ? '<a class="bdg-link pill-link" href="' + esc(tg.href) + '"' + (tg.ext ? ' target="_blank" rel="noopener nofollow"' : "") + ">" + pill + "</a>" : pill;
    i = j; re.lastIndex = j;
  }
  return out + html.slice(i);
}
