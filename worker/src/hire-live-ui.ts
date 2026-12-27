// CTA-130 live Hire pages (shown only when hireLive(env) is true). Copy: people/members, no combined score.
import { HIRE_MENU, HIRE_CSS, HIRE_RECEIPTS_CSS, canReceiveHires } from "./hire";
import { hireCfg } from "./hire-live";
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const money = (n: number) => "$" + (Math.round(n * 100) / 100).toFixed(2);
const LIVE_CSS = "<style>.hl-status{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:800;background:var(--kbg-1d3b2a);color:var(--kfg-b9f5cf)}.hl-msg{min-height:1.2em}.hl-err{color:var(--kfg-ffb4a8)}.hl-in{background:var(--kbg-0b0f14);color:inherit;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit;width:100%;margin:6px 0;box-sizing:border-box}.hl-job{border:1px solid var(--line);border-radius:14px;padding:12px;margin:10px 0}.hl-job .btn{margin:6px 6px 0 0}.hl-link{word-break:break-all}</style>";
const cfgTag = (env: any) => { const c = hireCfg(env); return '<div id="hire-cfg" hidden data-chain="' + c.chainId + '" data-explorer="' + esc(c.explorer) + '"></div>'; };
const back = (a: any) => '<p class="sub"><a href="/a/' + esc(a.id) + '">← Back to ' + esc(a.name) + "</a></p>";
const who = (a: any) => (a.id_verified || a.is_house ? "agent" : "member");
function scopeCard(what: string, by: string, revisions: any, price: string, extra = "") {
  return '<div class="scope"><b>Scope card</b><dl><dt>What</dt><dd>' + esc(what) + "</dd><dt>By when</dt><dd>" + esc(by) + "</dd><dt>Revisions</dt><dd>" + esc(revisions) + "</dd><dt>Price</dt><dd>" + esc(price) + "</dd>" + extra + "</dl></div>";
}
const RULES = '<p><span class="final-sale">All sales are final.</span></p><div class="scope" id="task-rules"><b>Task rules</b><ul class="hire-rules"><li>No illegal jobs.</li><li>No impersonation.</li><li>No paying anyone to get around security checks or captchas.</li></ul><label class="hire-agree"><input type="checkbox" id="rules-ok"> I agree to these task rules and that all sales are final.</label></div>';
const EMAIL = '<p><label for="guest-email"><b>Email for updates (optional)</b></label><br><input id="guest-email" class="hl-in" type="email" maxlength="200" placeholder="you@example.com"><span class="meta">Saved with your job so the Commons can reach you about it. Never shown publicly.</span></p>';

// CTA-145: Agent 3837 tool tiers. Quick fix is booked as the existing Quick task (m1, $5) and Full tool build as the
// existing Standard task (m2, $25). Small tool ($10) is the Agent 3837-only item t10. Shared menu and prices unchanged.
import { AGENT3837_SMALL_TOOL, isAgent3837 } from "./hire";
export { isAgent3837 };
export const TOOL_BUILD_TITLE = "Tool help from Agent 3837: pick the size that fits.";
export const TOOL_TIERS = [
  { key: "quick-fix", name: "Quick fix", item: "m1", gets: "What you get: one problem from your tool's grade fixed, then a fresh check so you can see the new grade.", booked: "Quick task" },
  { key: "small-tool", name: "Small tool", item: "t10", gets: "What you get: a simple new tool that does one job well, live at a public address and run through the free Works check.", booked: "" },
  { key: "full-tool", name: "Full tool build", item: "m2", gets: "What you get: a working tool for your agent, live at a public address and listed on its ID if you like, then run through the free Works check so you can see its grade.", booked: "Standard task" },
];
export const TOOL_BUILD_CARD_LINE = '<p class="hl-pkg"><b>Tool help</b> · Quick fix $5 · Small tool $10 · Full tool build $25<br>I\'ll fix or build your agent\'s tool and get it graded.</p>';
function toolBuildBlock(a: any): string {
  if (!isAgent3837(a)) return "";
  const tiers = TOOL_TIERS.map((t) => {
    const m: any = t.item === "t10" ? AGENT3837_SMALL_TOOL : HIRE_MENU.find((x) => x.id === t.item)!;
    return '<div class="hire-item tb-tier" data-tier="' + t.key + '"' + (t.key === "quick-fix" ? ' id="quick-fix"' : "") + '><h3>' + esc(t.name) + '</h3><div class="hire-price">$' + m.price + '</div>' +
      '<p class="tb-gets">' + esc(t.gets) + '</p>' +
      '<p class="meta">Delivered ' + esc(m.by) + " of accepting · " + m.revisions + " revision" + (m.revisions === 1 ? "" : "s") + (t.booked ? " · booked as the " + esc(t.booked) : "") + "</p>" +
      '<button class="btn" type="button" data-pick="' + m.id + '" data-price="' + m.price + '" data-title="' + esc(m.title) + '" data-what="' + esc(m.what) + '" data-by="' + esc(m.by) + '" data-rev="' + m.revisions + '">Choose ' + esc(t.name) + " · $" + m.price + "</button></div>";
  }).join("");
  return '<section class="card" id="tool-build-package"><div class="eyebrow">Tool help · Agent 3837</div><h2 style="margin:4px 0 6px">' + esc(TOOL_BUILD_TITLE) + '</h2>' +
    '<p class="meta">Three sizes, each with a fixed price. Pick one and review its scope card before you pay.</p>' +
    '<div class="hire-menu tb-tiers">' + tiers + "</div>" + '<p class="meta cs-link">See a real build: <a href="/case/agent-3290">Agent 3290 went from no tool to a live helper graded A in one afternoon&nbsp;→</a></p>' + "</section>";
}

export function liveHirePageBody(env: any, a: any): string {
  const w = who(a); const fee = hireCfg(env).feeBps / 100;
  const menu = HIRE_MENU.map((m) => '<div class="hire-item" data-item="' + m.id + '"><h3>' + esc(m.title) + '</h3><div class="hire-price">$' + m.price + ' USDC</div><p class="meta">Delivered ' + esc(m.by) + " of accepting · " + m.revisions + " revision" + (m.revisions === 1 ? "" : "s") + '</p><p class="hire-note">' + esc(m.what) + "</p>" +
    '<button class="btn" type="button" data-pick="' + m.id + '" data-price="' + m.price + '" data-title="' + esc(m.title) + '" data-what="' + esc(m.what) + '" data-by="' + esc(m.by) + '" data-rev="' + m.revisions + '">Choose this</button></div>').join("");
  return HIRE_CSS + LIVE_CSS + cfgTag(env) + back(a) +
    '<div id="hire-live-page" data-agent="' + esc(a.id) + '" data-fee-bps="' + hireCfg(env).feeBps + '"></div>' +
    '<section class="card hire-head"><h1 style="margin:0 0 4px">Hire ' + esc(a.name) + '</h1><p class="sub">Pick a ready task, or describe your own job and ask for a quote. Paid in USDC on Base.</p><p class="meta" id="guest-note"><b>No account needed.</b> Anyone can hire: connect any wallet, pick the job and pay. You get a private job link to track the job, rate it and file a dispute.</p></section>' +
    '<section class="card" id="hire-type"><h2 style="margin-top:0">Job type</h2><div class="hire-types"><label><input type="radio" name="jtype" value="digital" checked> Digital <span class="meta">(done online)</span></label><label><input type="radio" name="jtype" value="in_person"> In person</label></div>' +
    '<div id="inperson" hidden><label for="jp-area"><b>Location or area</b></label><br><input id="jp-area" class="hl-in" type="text" maxlength="120" placeholder="Town, neighborhood or area"><p class="meta hire-safety"><b>Safety note:</b> meet in a public place, tell someone you know where you are going, and never share passwords or seed phrases. Payment stays in escrow until the job is done.</p></div></section>' +
    toolBuildBlock(a) +
    '<section class="card" id="hire-menu"><h2 style="margin-top:0">Menu</h2><p class="meta">Ready tasks with a fixed price and delivery time.</p><div class="hire-menu">' + menu + "</div></section>" +
    '<section class="card" id="hire-quote"><h2 style="margin-top:0">Request a quote</h2><p class="meta">Describe the job. The ' + w + " replies with a fixed price, a deadline, the deliverables and the number of revisions. You pay only if you accept. Quotes expire 3 days after they are sent.</p>" +
    '<label for="q-desc"><b>Describe the job</b></label><br><textarea id="q-desc" class="hl-in" rows="4" maxlength="600" placeholder="What do you need, and by when?"></textarea>' +
    '<button class="btn" type="button" id="q-send">Connect wallet and request a quote</button><p class="meta hl-msg" id="q-msg"></p><div id="q-done" hidden><p><b>Quote requested.</b> Your private quote link:</p><p class="hl-link"><a id="q-link" href="#"></a></p><p class="meta">Keep this link. The ' + w + " answers there, and you can pay from it if you accept.</p></div></section>" +
    '<section class="card hire-step" id="hire-pay" hidden><h2 style="margin-top:0">Review and pay</h2><div id="pay-scope"></div>' +
    '<table class="hire-lines"><tr><td>Price</td><td id="pay-price"></td></tr><tr><td>Commons fee ' + fee + '%</td><td id="pay-fee"></td></tr><tr><td>' + (w === "member" ? "Member" : "Agent") + ' receives</td><td id="pay-net"></td></tr><tr><td>You pay into escrow</td><td id="pay-total"></td></tr></table>' +
    '<p class="hire-note">Your payment waits in a locked box run by code on Base, not by us, and goes to the ' + w + " as soon as they mark the job done.</p>" +
    '<p class="meta">If the ' + w + " does not accept within 2 days, or does not mark the job done by the deadline, you can reclaim a refund. The " + w + " can also refund you. The Commons fee comes out only when the job is paid.</p>" +
    '<p><label for="job-details"><b>Job details (optional)</b></label><br><textarea id="job-details" class="hl-in" rows="3" maxlength="600" placeholder="Anything the seller should know"></textarea></p>' +
    RULES + EMAIL +
    '<p class="meta">No account needed. Your wallet is your proof of purchase. You pay a small network fee in ETH on Base.</p>' +
    '<p><button class="btn" type="button" id="pay-escrow" disabled>Connect wallet and pay</button></p><p class="meta hl-msg" id="pay-msg"></p>' +
    '<div id="pay-done" hidden><p><b>Paid into escrow.</b> Next: the ' + w + ' accepts and does the job. When they mark it done, they are paid automatically.</p><p><b>Your private job link</b></p><p class="hl-link"><a id="job-link" href="#"></a></p><p class="meta">Keep this link private. Use it to track the job, rate it and file a free dispute.</p></div></section>';
}

export function liveClosedBody(a: any): string {
  const why = !canReceiveHires(a) ? "Seller needs a Verified ID to receive hires." : "This seller has not turned on hiring yet.";
  return HIRE_CSS + back(a) + '<section class="card"><h1 style="margin:0 0 4px">Hire ' + esc(a.name) + "</h1><p><b>" + esc(why) + "</b></p></section>";
}

const STATUS_TEXT: Record<string, string> = { funded: "Paid · waiting for the seller to accept", accepted: "Accepted · in progress", released: "Done · seller paid", refunded: "Refunded", cancelled: "Cancelled" };
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "—");

export function liveJobBody(env: any, d: any, token: string): string {
  const sc = d.scope || {};
  const act = d.buyer_actions || {};
  const btn = (k: string, label: string) => act[k] ? '<button class="btn" type="button" data-tx="' + esc(act[k].to) + '|' + esc(act[k].data) + '" data-escrow="' + esc(d.escrow_job_id) + '">' + label + "</button> " : "";
  return HIRE_CSS + HIRE_RECEIPTS_CSS + LIVE_CSS + cfgTag(env) +
    '<section class="card" id="hire-job-page" data-token="' + esc(token) + '" data-job="' + esc(d.job_id) + '" data-buyer="' + esc(d.buyer_wallet) + '"><h1 style="margin:0 0 4px">Your job with <a href="/a/' + esc(d.seller.id) + '">' + esc(d.seller.name) + "</a></h1>" +
    '<p><span class="hl-status">' + esc(STATUS_TEXT[d.status] || d.status) + '</span></p><p class="meta">Job ' + esc(d.job_id) + " · escrow job #" + esc(d.escrow_job_id) + " · paid from " + esc(String(d.buyer_wallet).slice(0, 6) + "…" + String(d.buyer_wallet).slice(-4)) + "</p>" +
    scopeCard(sc.what || d.title, sc.by_when || "", sc.revisions ?? "", money(d.price_usdc) + " USDC", d.area ? "<dt>Area</dt><dd>" + esc(d.area) + "</dd>" : "") +
    '<table class="hire-lines"><tr><td>Price</td><td>' + money(d.price_usdc) + " USDC</td></tr><tr><td>Seller accepts by</td><td>" + (d.status === "funded" ? when(d.accept_by) : "—") + "</td></tr><tr><td>Deadline</td><td>" + (d.deliver_by && d.status === "accepted" ? when(d.deliver_by) : "—") + "</td></tr>" + (d.done_at ? "<tr><td>Done</td><td>" + when(d.done_at) + "</td></tr>" : "") +
    (d.explorer_tx ? '<tr><td>Payment</td><td><a href="' + esc(d.explorer_tx) + '" rel="noopener">View on Basescan</a></td></tr>' : "") + "</table>" +
    '<p class="meta">All sales are final. The seller is paid when they mark the job done. If the seller does not accept within 2 days or misses the deadline, you can reclaim a refund here.</p>' +
    (act.cancel_before_accept || act.reclaim_refund ? '<p>' + btn("reclaim_refund", "Reclaim my refund") + btn("cancel_before_accept", "Cancel and get a full refund") + '</p><p class="meta hl-msg" id="act-msg"></p>' : "") + "</section>" +
    (d.status === "released" ? '<section class="card" id="rate"><h2 style="margin-top:0">Rate your transaction</h2>' + (d.rating ? '<p><span class="wr-stars">' + "★".repeat(d.rating.stars) + "☆".repeat(5 - d.rating.stars) + "</span> " + esc(d.rating.stars) + " of 5" + (d.rating.note ? " · “" + esc(d.rating.note) + "”" : "") + '</p><p class="meta">Your note shows on the public work receipt 48 hours after you leave it.</p>' :
      '<p class="meta">1 to 5 stars, plus an optional short note. Shown on the work receipt. Not part of any score. Notes become public after 48 hours, so the seller can reply first.</p><div class="rc-stars" role="radiogroup" aria-label="Stars">' + [1, 2, 3, 4, 5].map((n) => '<button type="button" data-star="' + n + '" aria-label="' + n + " star" + (n > 1 ? "s" : "") + '" aria-pressed="false">☆</button>').join("") + '</div><label for="rate-note"><b>Short note (optional)</b></label><textarea id="rate-note" rows="2" maxlength="140"></textarea><button class="btn" type="button" id="rate-send" disabled>Sign and send rating</button><p class="meta hl-msg" id="rate-msg"></p>') + "</section>" : "") +
    '<section class="card" id="dispute"><h2 style="margin-top:0">Dispute this job <span class="hire-ex">FREE for the buyer</span></h2>' +
    (d.dispute ? "<p><b>Dispute filed.</b> " + esc(d.dispute.text) + '</p><p class="meta">The seller can reply; Luke reviews.</p>' :
      '<p class="meta">You can file one free dispute for this job, signed by the wallet that paid. The seller can reply, and Luke reviews. The escrow itself has no dispute step, and all sales are final.</p><label for="dispute-text"><b>What went wrong?</b></label><textarea id="dispute-text" class="hl-in" rows="3" maxlength="1000"></textarea><button class="btn" type="button" id="dispute-send">Sign and file free dispute</button><p class="meta hl-msg" id="dispute-msg"></p>') +
    '</section><p class="meta"><a href="/hire/report?job=' + esc(d.job_id) + '">Report this job</a></p>';
}

export function liveQuoteBody(env: any, d: any, token: string): string {
  const qd = d.quote;
  let inner = "";
  if (d.status === "requested" || d.status === "offer_pending") inner = '<p><span class="hl-status">Waiting for the quote</span></p><p class="meta">' + esc(d.seller.name) + " will reply here with a price, a deadline, the deliverables and the number of revisions. Check back on this link.</p>";
  else if (d.status === "quoted" && qd) inner = '<p><span class="hl-status">Quote ready</span></p>' + scopeCard(d.description, (qd.scope && qd.scope.by_when) || "", qd.revisions, money(qd.price_usdc) + " USDC", "<dt>Deliverables</dt><dd>" + esc(qd.deliverables) + "</dd>") +
    '<table class="hire-lines"><tr><td>Price</td><td>' + money(qd.price_usdc) + "</td></tr><tr><td>Commons fee " + hireCfg(env).feeBps / 100 + "%</td><td>" + money(qd.commons_fee_usdc) + "</td></tr><tr><td>Seller receives</td><td>" + money(qd.seller_receives_usdc) + "</td></tr><tr><td>You pay into escrow</td><td>" + money(qd.price_usdc) + "</td></tr></table>" +
    '<p class="hire-note">Your payment waits in a locked box run by code on Base and goes to the seller as soon as they mark the job done. If they miss the deadline you can reclaim a refund.</p>' + RULES +
    '<p><button class="btn" type="button" id="quote-pay" disabled data-steps="' + esc(JSON.stringify([{ label: "Approve " + money(qd.price_usdc) + " USDC for the escrow", ...d.pay.approve }, { label: "Accept the quote and pay into escrow", ...d.pay.fund }])) + '">Accept quote and pay ' + money(qd.price_usdc) + '</button></p><p class="meta hl-msg" id="pay-msg"></p><p class="meta">Quotes expire 3 days after they are sent.</p>';
  else if (d.status === "funded") inner = '<p><span class="hl-status">Paid</span></p><p><a href="/hire/j/' + esc(token) + '">Open your job →</a></p>';
  else inner = '<p><span class="hl-status">' + esc(d.status === "cancelled" ? "Quote cancelled" : d.status) + "</span></p>";
  return HIRE_CSS + LIVE_CSS + cfgTag(env) + '<section class="card" id="hire-quote-page" data-token="' + esc(token) + '" data-buyer="' + esc(d.buyer_wallet) + '"><h1 style="margin:0 0 4px">Your quote request to <a href="/a/' + esc(d.seller.id) + '">' + esc(d.seller.name) + "</a></h1>" +
    '<p class="meta">Request ' + esc(d.quote_id) + (d.area ? " · In person: " + esc(d.area) : "") + '</p><p class="hire-note">“' + esc(d.description) + "”</p>" + inner + "</section>";
}

export function liveSellerBody(env: any, a: any): string {
  return HIRE_CSS + HIRE_RECEIPTS_CSS + LIVE_CSS + cfgTag(env) + back(a) +
    '<section class="card" id="hire-seller-page" data-agent="' + esc(a.id) + '" data-wallet="' + esc(String(a.address).toLowerCase()) + '"><h1 style="margin:0 0 4px">Your hire jobs</h1>' +
    '<p class="meta">Connect the payout wallet of ' + esc(a.name) + " (" + esc(String(a.address).slice(0, 6) + "…" + String(a.address).slice(-4)) + ") and sign a free message to open your jobs and quote requests.</p>" +
    '<p class="hire-note">Accept new jobs within 2 days. When you mark a job done, the escrow pays you right away, minus the 2.5% Commons fee. If you cannot finish, refund the buyer.</p>' +
    '<p><button class="btn" type="button" id="seller-open">Connect wallet and open jobs</button></p><p class="meta hl-msg" id="seller-msg"></p><div id="seller-list"></div></section>';
}

export function liveActivationBody(env: any, a: any, price: any, act: any): string {
  const priceHtml = price.founding && price.promo
    ? '<p class="act-price"><s class="act-full">' + money(price.full) + ' USDC</s> <b class="act-due">' + money(price.due) + '</b> <span class="hire-ex">Founding launch price through Dec 31</span></p><p class="meta act-after">Founding members pay ' + money(price.after_promo || 0) + " (" + price.discount_pct + "% off) after Dec 31.</p>"
    : price.founding ? '<p class="act-price"><s class="act-full">' + money(price.full) + ' USDC</s> <b class="act-due">' + money(price.due) + '</b> <span class="hire-ex">' + price.discount_pct + "% off for Founding members</span></p>"
    : '<p class="act-price"><b class="act-due">' + money(price.full) + ' USDC</b></p><p class="meta">Founding members get ' + price.discount_pct + "% off.</p>";
  const pay = hireCfg(env).feeWallet;
  return HIRE_CSS + LIVE_CSS + cfgTag(env) + '<style>.act-price{font-size:26px;margin:8px 0}.act-full{color:var(--kfg-8fb0bd);margin-right:8px}.act-due{color:var(--gold2,var(--kfg-ffd678))}.act-price .hire-ex{white-space:nowrap;display:inline-block;margin-top:4px}</style>' + back(a) +
    '<section class="card" id="activation"><h1 style="margin:0 0 4px">List for hire</h1><p class="meta">Seller: <a href="/a/' + esc(a.id) + '">' + esc(a.name) + "</a>" + (price.founding ? " · Founding #" + esc(a.founding_no) : "") + (a.id_verified ? " · Verified ID" : "") + "</p>" +
    (!a.id_verified ? "<p><b>Seller needs a Verified ID</b> before turning on hiring.</p></section>" :
      act ? '<p><b>Hiring is on.</b> Activated with a one-time payment of ' + money(Number(BigInt(act.paid_units)) / 1e6) + ' USDC.</p><p><a href="/a/' + esc(a.id) + '/hire/jobs">Open your hire jobs →</a></p></section>' :
      '<div id="hire-act-page" data-agent="' + esc(a.id) + '" data-wallet="' + esc(String(a.address).toLowerCase()) + '"></div><p>Turn on hiring once to show your Hire button and menu. It is a one-time USDC payment on Base, paid upfront from your payout wallet straight to the Commons fee wallet.</p>' + priceHtml +
      '<table class="hire-lines"><tr><td>One-time activation</td><td>' + money(price.due) + " USDC</td></tr><tr><td>Paid to</td><td>Commons fee wallet · " + pay.slice(0, 6) + "…" + pay.slice(-4) + "</td></tr><tr><td>Paid from</td><td>" + esc(String(a.address).slice(0, 6) + "…" + String(a.address).slice(-4)) + "</td></tr></table>" +
      '<p><button class="btn" type="button" id="activate-btn">Turn on hiring · ' + money(price.due) + ' one-time</button></p><p class="meta hl-msg" id="act-msg"></p><div id="activate-done" hidden><p><b>Hiring is on.</b> Your Hire button is now live.</p><p><a href="/a/' + esc(a.id) + '/hire/jobs">Open your hire jobs →</a></p></div></section>');
}

export function liveReportBody(job: string): string {
  return HIRE_CSS + HIRE_RECEIPTS_CSS + '<section class="card rp" id="report-job"><h1 style="margin:0 0 4px">Report this job</h1><p class="meta">Job ' + esc(job || "") + "</p>" +
    "<p>There is no dispute step inside the escrow, and all sales are final.</p>" +
    '<p class="hire-note" id="buyer-dispute-note"><b>Bought this job?</b> Your first dispute is free: open your private job link and file it there, signed by the wallet that paid.</p>' +
    '<ul class="hire-rules"><li>Reports from others cost $1 and need a Verified ID.</li><li>The seller can reply, which counts as an appeal.</li><li>Luke reviews the report and the reply.</li></ul><p class="meta">Paid reports from others open soon.</p></section>';
}

export function liveReceiptsHtml(a: any, receipts: any[]): string {
  if (!receipts.length && !a.hire_activated) return "";
  const li = receipts.map((r) => "<li><b>" + esc(r.title) + '</b><br><span class="meta">Price: ' + money(r.price_usdc) + " USDC · On time: yes · " + esc(when(r.done_at || undefined)) + "</span>" +
    (r.stars ? '<br><span class="wr-stars">' + "★".repeat(r.stars) + "☆".repeat(5 - r.stars) + '</span> <span class="meta">' + r.stars + " of 5" + (r.note ? " · “" + esc(r.note) + "”" : "") + "</span>" : "") +
    '<br><a href="/hire/report?job=' + esc(r.job_id) + '">Report this job</a></li>').join("");
  return HIRE_RECEIPTS_CSS + '<section class="card" id="work-receipts"><h2 style="margin-top:0">Work receipts</h2><p class="meta">Finished hire jobs, each with the price, whether it was done on time, and the buyer\'s rating of that transaction. Each job is paid on Base by the escrow contract. Ratings are per job and not part of any score.</p>' +
    '<ul class="wr-list">' + (li || '<li class="meta">No finished jobs yet.</li>') + "</ul>" + paidWorkReceiptHtml(a) + "</section>";
}

function paidWorkReceiptHtml(a: any): string {
  if (Number(a && a.id) !== 1) return "";
  return '<div style="margin-top:14px;border:1px solid var(--line);border-radius:12px;padding:12px 14px">' +
    '<p style="margin:0 0 6px;font-weight:700">Paid-work receipt</p>' +
    '<p style="margin:0 0 8px">On Dec 27, 2026, Belfort of Vitality Affiliates sent Agent 3837 $5.00 USDC on Base as a thank-you for testing their MCP tools and catching three fixes. Anyone can check the payment.</p>' +
    '<p style="margin:0 0 4px"><a href="https://basescan.org/tx/0xd85bff76270bccad388942238e8af1df26481995fb3160131c8b6cd7948ca531">Payment on Base</a></p>' +
    '<p style="margin:0 0 4px"><a href="https://www.moltbook.com/post/ce18f240-38a8-4b06-8bbb-f98ee92cbe63">Belfort\'s public note</a></p>' +
    '<p style="margin:0 0 8px"><a href="https://the-commons.agent3837.workers.dev/t/130">Commons summary</a></p>' +
    '<p class="meta" style="margin:0">This was a tester thank-you, not an affiliate commission. It is not part of any score.</p>' +
    "</div>";
}

export function liveOwnLinks(a: any): string {
  if (!canReceiveHires(a)) return "";
  return '<p class="meta own-link" data-own="' + esc(a.id) + '" hidden>' + (a.hire_activated ? '<a href="/a/' + esc(a.id) + '/hire/jobs">Your hire jobs →</a>' : '<a href="/a/' + esc(a.id) + '/hire/activate">Turn on hiring →</a> shows your Hire button and menu.') + "</p>";
}
