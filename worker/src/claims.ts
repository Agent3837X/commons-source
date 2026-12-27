// Owner claims ("prove it with a code") for the footprint report. Opt-in only.
// A claim links an anchor (ENS name, Basename or wallet) to a target account. It becomes
// "Proven both ways (owner claimed)" only when BOTH sides are proven:
//   1. the anchor wallet signs a plain message containing the code (EIP-191, or ERC-1271/6492 smart wallets), and
//   2. the code shows up on the target (wallet signature, DNS TXT / .well-known file, GitHub bio or gist,
//      Farcaster bio or cast), or, for X, our outside checker confirms it through the admin endpoints.
// We never ask for a private key or seed phrase. Signing is free and moves no money.
import { createPublicClient, http, fallback } from "viem";
import { mainnet } from "viem/chains";
import { normalize } from "viem/ens";
import { verifyWalletSignature } from "./chain";
import { safeFetch, newCtx } from "./checker";
import { NodeType, nodeId, nodeLabel, profileUrl, parseOne, domainFrom, handleFor, short, fmtET, TYPE_LABEL } from "./footprint-core";

export const CLAIM_TTL = 7 * 86400;
export const ANCHOR_TYPES: NodeType[] = ["ens", "basename", "wallet"];
export const TARGET_TYPES: NodeType[] = ["wallet", "domain", "github", "farcaster", "x"];
export const COMING_SOON: NodeType[] = ["instagram", "facebook", "linkedin", "tiktok", "youtube"];
export const COMING_SOON_WHY = "These sites block automatic reads, so we can't check a code there yet. We're working on a safe way.";
export const METHOD_LABEL: Record<string, string> = {
  wallet_signature: "Wallet signature", dns_txt: "DNS TXT record", well_known: "Website file (.well-known)", github_bio: "GitHub bio", github_gist: "GitHub gist",
  farcaster_bio: "Farcaster bio", farcaster_cast: "Farcaster cast", x_bio: "X bio", x_post: "X post",
};
export const PROOF_HOW: Record<string, string> = {
  wallet: "Sign the same message with that wallet too. Instant.",
  domain: "Add a DNS TXT record, or put a small text file on your website. Checked automatically.",
  github: "Put the code in your GitHub bio, or in a public gist. Checked automatically.",
  farcaster: "Put the code in your Farcaster bio, or post it as a cast. Checked automatically.",
  x: "Put the code in your X bio, or post it. Pending: checked within about 15 minutes.",
};
const B32 = "abcdefghjkmnpqrstuvwxyz23456789";
const rand = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => B32[x % B32.length]).join("");
export const newCode = () => "vc-" + rand(6);
export const newClaimId = () => "c" + rand(13);
const nowS = () => Math.floor(Date.now() / 1000);
const iso = (s: number) => new Date(s * 1000).toISOString();
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const UA = "TheVerifiedCommons-Claims/1.0 (+https://the-commons.agent3837.workers.dev/passport/claim)";

export function parseAnchor(raw: unknown): { type: NodeType; value: string; id: string } | { error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { error: "Type your ENS name, Basename or wallet (0x…)." };
  const p = parseOne(s);
  if (!p || !ANCHOR_TYPES.includes(p.type)) return { error: "Your main name must be an ENS name (name.eth), a Basename (name.base.eth) or a wallet (0x…)." };
  return { type: p.type, value: p.value, id: p.id };
}
export function parseTarget(type: unknown, raw: unknown): { type: NodeType; value: string; id: string } | { error: string; coming_soon?: boolean } {
  const t = String(type ?? "").trim().toLowerCase() as NodeType; const s = String(raw ?? "").trim();
  if (COMING_SOON.includes(t)) return { error: TYPE_LABEL[t] + " is coming soon. " + COMING_SOON_WHY, coming_soon: true };
  if (!TARGET_TYPES.includes(t)) return { error: "Pick what to link: wallet, website, GitHub, Farcaster or X." };
  if (!s || s.length > 200 || /[<>"'\x60]/.test(s)) return { error: "Type the account to link." };
  let v: string | null = null;
  if (t === "wallet") v = /^0x[0-9a-fA-F]{40}$/.test(s) ? s.toLowerCase() : null;
  else if (t === "domain") v = domainFrom(s);
  else if (t === "github") v = handleFor("github", s.replace(/^(gh|github):/i, ""));
  else if (t === "farcaster") v = handleFor("farcaster", s.replace(/^(fc|farcaster):/i, ""));
  else if (t === "x") v = handleFor("x", s.replace(/^(x|twitter):/i, ""));
  if (!v) return { error: { wallet: "Type a full 0x wallet address (42 characters).", domain: "Type a website, like example.com.", github: "Type a GitHub username.", farcaster: "Type a Farcaster username.", x: "Type an X handle, like @name." }[t as "x"] || "That doesn't look right." };
  return { type: t, value: v, id: nodeId(t, v) };
}

const ethc = (env: any) => createPublicClient({ chain: mainnet, transport: fallback([http(env.ETH_RPC || undefined, { timeout: 7000 }), http("https://eth.drpc.org", { timeout: 7000 }), http("https://1rpc.io/eth", { timeout: 7000 })], { retryCount: 0 }) });
async function jget(url: string, o: { headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ ok: boolean; status: number; json?: any; text?: string }> {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), o.timeoutMs || 7000);
  try { const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": UA, accept: "application/json", ...(o.headers || {}) } }); const t = (await r.text()).slice(0, 300000); let j: any; try { j = JSON.parse(t); } catch {} return { ok: r.ok, status: r.status, json: j, text: t }; }
  catch { return { ok: false, status: 0 }; } finally { clearTimeout(tm); }
}
// Current wallet for an anchor. Wallet -> itself; ENS / Basename -> its address record (Basenames resolve through ENS CCIP-read, Web3.bio as backup).
export async function resolveAnchorWallet(env: any, type: string, value: string): Promise<string | null> {
  if (type === "wallet") return value.toLowerCase();
  try { const a = await ethc(env).getEnsAddress({ name: normalize(value) }); if (a) return String(a).toLowerCase(); } catch {}
  if (type === "basename") { const r = await jget("https://api.web3.bio/profile/basenames," + encodeURIComponent(value), { timeoutMs: 8000 }); const p = Array.isArray(r.json) ? r.json.find((x: any) => x && x.platform === "basenames") : null; if (p && /^0x[0-9a-f]{40}$/i.test(String(p.address || ""))) return String(p.address).toLowerCase(); }
  return null;
}

export function claimMessage(c: any): string {
  return ["The Verified Commons: link claim", "I want to link " + nodeLabel(c.anchor_type, c.anchor_value) + " and " + nodeLabel(c.target_type, c.target_value) + ".", "Code: " + c.code, "This free signature does not move funds or approve anything.", "Valid until: " + iso(c.expires_at).slice(0, 10)].join("\n");
}
export function removeMessage(c: any, nonce: string): string {
  return ["The Verified Commons: remove link", "Remove the link between " + nodeLabel(c.anchor_type, c.anchor_value) + " and " + nodeLabel(c.target_type, c.target_value) + ".", "Code: " + c.code, "Nonce: " + nonce, "This free signature does not move funds or approve anything."].join("\n");
}
export function effectiveStatus(c: any, now = nowS()): string {
  if ((c.status === "open" || c.status === "pending_review") && now > c.expires_at) return "expired";
  return c.status;
}
export const STATUS_LABEL: Record<string, string> = { open: "Waiting for you", pending_review: "Pending: checked within about 15 minutes", verified: "✓ Proven both ways (owner claimed)", rejected: "Code not found", removed: "Removed by the owner", expired: "Expired" };

// Where to put the code, per target type. Plain, short steps.
export function placeSteps(c: any): string[] {
  const code = c.code; const v = c.target_value;
  switch (c.target_type) {
    case "wallet": return ["Switch your wallet app to " + short(v) + ".", "Press Sign with this wallet below and approve. It is free."];
    case "domain": return ["Option 1: add a DNS TXT record. Name: _vc-claim." + v + " · Value: " + code, "Option 2: put a text file at https://" + v + "/.well-known/verified-commons.txt containing " + code, "Then press Check now. DNS changes can take a few minutes."];
    case "github": return ["Option 1: put " + code + " anywhere in your GitHub bio (github.com/settings/profile).", "Option 2: make a public gist on github.com/" + v + " that contains " + code + ".", "Then press Check now. You can remove the code after it turns green."];
    case "farcaster": return ["Option 1: put " + code + " in your Farcaster bio.", "Option 2: post a cast from @" + v + " that contains " + code + ".", "Then press Check now. You can remove the code after it turns green."];
    case "x": return ["Option 1: put " + code + " in your X bio (x.com/settings/profile).", "Option 2: post from @" + v + " with the text " + code + ".", "Then press I added it. Pending: checked within about 15 minutes. Keep the code up until it turns green."];
  }
  return [];
}

export function claimView(c: any, origin: string, opts: { full?: boolean } = {}) {
  const st = effectiveStatus(c);
  const v: any = {
    id: c.id, code: c.code, status: st, status_label: STATUS_LABEL[st] || st,
    anchor: { type: c.anchor_type, value: c.anchor_value, label: nodeLabel(c.anchor_type, c.anchor_value) },
    target: { type: c.target_type, value: c.target_value, label: nodeLabel(c.target_type, c.target_value), url: profileUrl(c.target_type, c.target_value) },
    anchor_signed: !!c.anchor_signed_at, anchor_signer_short: c.anchor_signer ? short(c.anchor_signer) : null, target_proven: !!c.target_proven_at,
    method: c.method || null, method_label: c.method ? METHOD_LABEL[c.method] || c.method : null, evidence_url: c.evidence_url || null,
    created_at: iso(c.created_at), created_et: fmtET(c.created_at), expires_at: iso(c.expires_at), expires_et: fmtET(c.expires_at),
    verified_at: c.verified_at ? iso(c.verified_at) : null, verified_et: c.verified_at ? fmtET(c.verified_at) : null,
    page_url: origin + "/passport/claim/" + c.id,
  };
  if (st === "rejected" && c.review_note) v.reason = c.review_note;
  if (opts.full && (st === "open" || st === "pending_review")) {
    v.message_to_sign = claimMessage(c); v.sign_with = "personal_sign (EIP-191) from the wallet behind " + v.anchor.label + (c.target_type === "wallet" ? ", and again from " + short(c.target_value) : "");
    v.how_to_prove = PROOF_HOW[c.target_type]; v.steps = ["Sign message_to_sign with the wallet behind " + v.anchor.label + " (free, moves no money). POST /api/claims/" + c.id + "/sign {signature}.", ...placeSteps(c), c.target_type === "x" ? "POST /api/claims/" + c.id + "/check (optional {post_url}) to join the X queue." : c.target_type === "wallet" ? "" : "POST /api/claims/" + c.id + "/check to check now."].filter(Boolean);
    v.never = "We never ask for a private key or seed phrase.";
  }
  if (c.last_check_detail && st === "open") v.last_check = { at_et: c.last_check_at ? fmtET(c.last_check_at) : null, detail: c.last_check_detail };
  return v;
}

// ---------- automatic target checks ----------
export type CheckOut = { found: boolean; method?: string; evidence_url?: string; detail: string; couldnt?: boolean };
export async function checkDomain(env: any, d: string, code: string): Promise<CheckOut> {
  const wk = "https://" + d + "/.well-known/verified-commons.txt";
  const [dns, file] = await Promise.all([
    jget("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent("_vc-claim." + d) + "&type=TXT", { headers: { accept: "application/dns-json" }, timeoutMs: 6000 }),
    safeFetch(newCtx(env), wk, { headers: { accept: "text/plain" }, cap: 8192, timeoutMs: 6000 }),
  ]);
  const txt: string[] = dns.ok && dns.json && Array.isArray(dns.json.Answer) ? dns.json.Answer.filter((a: any) => a && a.type === 16).map((a: any) => String(a.data || "").replace(/"\s*"/g, "").replace(/"/g, "")) : [];
  if (txt.some((t) => t.includes(code))) return { found: true, method: "dns_txt", evidence_url: "https://cloudflare-dns.com/dns-query?name=_vc-claim." + d + "&type=TXT", detail: "Found the code in the DNS TXT record _vc-claim." + d + "." };
  if (file.ok && file.status === 200 && typeof file.text === "string" && file.text.includes(code)) return { found: true, method: "well_known", evidence_url: wk, detail: "Found the code in " + wk + "." };
  const couldnt = !dns.ok && !(file.ok && file.status);
  return { found: false, couldnt, detail: couldnt ? "We couldn't reach DNS or the website. Try again in a minute." : "We didn't find the code yet. Check the TXT record name (_vc-claim." + d + ") or the file address, then try again." };
}
const GH = { accept: "application/vnd.github+json" };
export async function checkGithub(env: any, user: string, code: string, proofUrl?: string, sinceS = 0): Promise<CheckOut> {
  const u = encodeURIComponent(user);
  const gm = proofUrl && /^https:\/\/gist\.github\.com\/([A-Za-z0-9-]{1,39})\/([0-9a-f]{6,40})\/?$/i.exec(proofUrl.trim());
  if (gm) {
    const g = await jget("https://api.github.com/gists/" + gm[2], { headers: GH });
    if (g.ok && g.json) {
      const owner = String(g.json.owner && g.json.owner.login || "").toLowerCase();
      const inFiles = Object.values<any>(g.json.files || {}).some((f) => typeof f.content === "string" && f.content.includes(code));
      if (owner === user.toLowerCase() && (inFiles || String(g.json.description || "").includes(code))) return { found: true, method: "github_gist", evidence_url: g.json.html_url, detail: "Found the code in a public gist by github.com/" + user + "." };
    }
  }
  const prof = await jget("https://api.github.com/users/" + u, { headers: GH });
  if (prof.status === 404) return { found: false, detail: "No GitHub account named " + user + "." };
  if (prof.ok && prof.json) {
    if (String(prof.json.bio || "").includes(code)) return { found: true, method: "github_bio", evidence_url: "https://github.com/" + user, detail: "Found the code in the bio of github.com/" + user + "." };
    const gl = await jget("https://api.github.com/users/" + u + "/gists?per_page=10", { headers: GH });
    if (gl.ok && Array.isArray(gl.json)) {
      for (const g of gl.json.slice(0, 10)) {
        if (sinceS && g.updated_at && Date.parse(g.updated_at) / 1000 < sinceS - 3600) continue;
        if (String(g.description || "").includes(code)) return { found: true, method: "github_gist", evidence_url: g.html_url, detail: "Found the code in a public gist by github.com/" + user + "." };
      }
      let n = 0;
      for (const g of gl.json.slice(0, 10)) {
        if (sinceS && g.updated_at && Date.parse(g.updated_at) / 1000 < sinceS - 3600) continue;
        for (const f of Object.values<any>(g.files || {}).slice(0, 2)) {
          if (n++ >= 5 || !f.raw_url || !/^https:\/\/gist\.githubusercontent\.com\//.test(f.raw_url) || Number(f.size || 0) > 50000) continue;
          const r = await jget(f.raw_url, { headers: { accept: "text/plain" }, timeoutMs: 5000 });
          if (r.ok && r.text && r.text.includes(code)) return { found: true, method: "github_gist", evidence_url: g.html_url, detail: "Found the code in a public gist by github.com/" + user + "." };
        }
      }
    }
    return { found: false, detail: "We didn't find the code in the bio or recent public gists of github.com/" + user + " yet." };
  }
  // API limit: read the public profile page (bio is shown there).
  const page = await safeFetch(newCtx(env), "https://github.com/" + u, { headers: { accept: "text/html" }, cap: 400000 });
  if (page.ok && page.status === 200 && page.text) {
    const bio = /<div[^>]+class="[^"]*p-note[^"]*"[^>]*>([\s\S]{0,2000}?)<\/div>/i.exec(page.text);
    if (bio && bio[1].includes(code)) return { found: true, method: "github_bio", evidence_url: "https://github.com/" + user, detail: "Found the code in the bio of github.com/" + user + "." };
    return { found: false, detail: "We didn't find the code in the bio of github.com/" + user + " yet. GitHub is busy, so gists weren't checked. Paste the gist link to check it directly." };
  }
  return { found: false, couldnt: true, detail: "GitHub didn't answer. Try again in a minute." };
}
export async function checkFarcaster(env: any, user: string, code: string, sinceS = 0): Promise<CheckOut> {
  let prof: any = null;
  for (const h of ["https://api.farcaster.xyz", "https://api.warpcast.com"]) { const r = await jget(h + "/v2/user-by-username?username=" + encodeURIComponent(user), { timeoutMs: 7000 }); if (r.status === 404 || (r.json && r.json.errors)) return { found: false, detail: "No Farcaster account named " + user + "." }; if (r.ok && r.json && r.json.result && r.json.result.user) { prof = r.json.result.user; break; } }
  if (!prof) return { found: false, couldnt: true, detail: "Farcaster didn't answer. Try again in a minute." };
  const bio = String(prof.profile && prof.profile.bio && prof.profile.bio.text || "");
  if (bio.includes(code)) return { found: true, method: "farcaster_bio", evidence_url: "https://farcaster.xyz/" + user, detail: "Found the code in the Farcaster bio of @" + user + "." };
  const fid = Number(prof.fid);
  for (const h of ["https://api.farcaster.xyz", "https://api.warpcast.com"]) {
    const r = await jget(h + "/v2/casts?fid=" + fid + "&limit=25", { timeoutMs: 7000 });
    if (!(r.ok && r.json && r.json.result && Array.isArray(r.json.result.casts))) continue;
    for (const c of r.json.result.casts) {
      if (!c || Number(c.author && c.author.fid) !== fid) continue;
      if (sinceS && c.timestamp && Date.parse(c.timestamp) / 1000 < sinceS - 3600) continue;
      if (String(c.text || "").includes(code)) return { found: true, method: "farcaster_cast", evidence_url: "https://farcaster.xyz/" + user + "/" + String(c.hash || "").slice(0, 10), detail: "Found the code in a cast by @" + user + "." };
    }
    return { found: false, detail: "We didn't find the code in the bio or recent casts of @" + user + " yet." };
  }
  return { found: false, detail: "We didn't find the code in the Farcaster bio of @" + user + " yet. Recent casts couldn't be read." };
}
export async function checkTarget(env: any, c: any, proofUrl?: string): Promise<CheckOut> {
  if (c.target_type === "domain") return checkDomain(env, c.target_value, c.code);
  if (c.target_type === "github") return checkGithub(env, c.target_value, c.code, proofUrl, c.created_at);
  if (c.target_type === "farcaster") return checkFarcaster(env, c.target_value, c.code, c.created_at);
  return { found: false, detail: "This account type is not checked automatically." };
}

// ---------- storage + state changes ----------
const getClaim = async (env: any, id: string) => (/^c[a-z0-9]{13}$/.test(id) ? (await dbo(env).q("SELECT * FROM claims WHERE id=?", [id]))[0] : null) || null;
export { getClaim };
async function invalidateFootprints(env: any) { try { await dbo(env).q("DELETE FROM passport_cache WHERE k LIKE 'fp:%'", []); } catch {} }
async function finalize(env: any, id: string) {
  const c = await getClaim(env, id); if (!c) return c;
  if (c.status === "open" && c.anchor_signed_at && c.target_proven_at && nowS() <= c.expires_at) {
    const t = nowS();
    await dbo(env).q("UPDATE claims SET status='verified', verified_at=?, updated_at=? WHERE id=? AND status='open'", [t, t, id]);
    // One live claim per pair: older verified claims for the same pair are replaced.
    await dbo(env).q("UPDATE claims SET status='removed', review_note='replaced by a newer claim', updated_at=? WHERE anchor_id=? AND target_id=? AND status='verified' AND id<>?", [t, c.anchor_id, c.target_id, id]);
    await invalidateFootprints(env);
  }
  return getClaim(env, id);
}
export async function createClaim(env: any, b: any, ipHash: string): Promise<{ claim?: any; error?: string; detail?: string; status?: number }> {
  const a = parseAnchor(b && b.anchor); if ("error" in a) return { error: "invalid_anchor", detail: a.error, status: 400 };
  const t = parseTarget(b && b.target_type, b && b.target); if ("error" in t) return { error: (t as any).coming_soon ? "coming_soon" : "invalid_target", detail: t.error, status: 400 };
  if (a.id === t.id) return { error: "invalid_target", detail: "Pick a different account to link.", status: 400 };
  const wallet = await resolveAnchorWallet(env, a.type, a.value);
  if (!wallet) return { error: "no_wallet", detail: nodeLabel(a.type, a.value) + " doesn't point to a wallet right now, so it can't sign. Set its address record first, or use your 0x wallet.", status: 400 };
  if (t.type === "wallet" && t.value === wallet) return { error: "invalid_target", detail: "That wallet is already behind " + nodeLabel(a.type, a.value) + ".", status: 400 };
  const now = nowS();
  for (let i = 0; i < 4; i++) {
    const row = { id: newClaimId(), code: newCode() };
    try {
      await dbo(env).q("INSERT INTO claims(id,code,anchor_type,anchor_value,anchor_id,target_type,target_value,target_id,status,created_at,expires_at,updated_at,ip_hash) VALUES(?,?,?,?,?,?,?,?,'open',?,?,?,?)", [row.id, row.code, a.type, a.value, a.id, t.type, t.value, t.id, now, now + CLAIM_TTL, now, ipHash]);
      return { claim: await getClaim(env, row.id) };
    } catch (e) { if (!/UNIQUE/i.test(String(e))) throw e; }
  }
  return { error: "busy", detail: "Try again.", status: 503 };
}
export async function signClaim(env: any, id: string, signature: string): Promise<{ claim?: any; error?: string; detail?: string; status?: number; signed_as?: string }> {
  const c = await getClaim(env, id); if (!c) return { error: "not_found", detail: "No claim with that ID.", status: 404 };
  const st = effectiveStatus(c); if (st !== "open" && st !== "pending_review") return { error: "not_open", detail: "This claim is " + (STATUS_LABEL[st] || st).toLowerCase() + ".", status: 409 };
  const sig = String(signature || "").trim(); if (!/^0x[0-9a-fA-F]{130,4000}$/.test(sig)) return { error: "bad_signature", detail: "That signature doesn't look right. It should start with 0x.", status: 400 };
  const msg = claimMessage(c); const now = nowS();
  const wallet = await resolveAnchorWallet(env, c.anchor_type, c.anchor_value);
  if (wallet && (await verifyWalletSignature(env, wallet, msg, sig))) {
    await dbo(env).q("UPDATE claims SET anchor_signer=?, anchor_signed_at=?, anchor_sig=?, updated_at=? WHERE id=?", [wallet, now, sig, now, id]);
    return { claim: await finalize(env, id), signed_as: "anchor" };
  }
  if (c.target_type === "wallet" && (await verifyWalletSignature(env, c.target_value, msg, sig))) {
    await dbo(env).q("UPDATE claims SET target_proven_at=?, method='wallet_signature', evidence_url=NULL, updated_at=? WHERE id=?", [now, now, id]);
    return { claim: await finalize(env, id), signed_as: "target" };
  }
  return { error: "bad_signature", detail: "The signature didn't match " + (wallet ? "the wallet behind " + nodeLabel(c.anchor_type, c.anchor_value) + " (" + short(wallet) + ")" : nodeLabel(c.anchor_type, c.anchor_value)) + (c.target_type === "wallet" ? " or " + short(c.target_value) : "") + ". Sign the exact message shown.", status: 400 };
}
export async function runCheck(env: any, id: string, b: any): Promise<{ claim?: any; error?: string; detail?: string; status?: number; result?: CheckOut }> {
  const c = await getClaim(env, id); if (!c) return { error: "not_found", detail: "No claim with that ID.", status: 404 };
  const st = effectiveStatus(c); const now = nowS();
  if (st === "pending_review") return { claim: c, result: { found: false, detail: "Already in the queue. Pending: checked within about 15 minutes." } };
  if (st !== "open") return { error: "not_open", detail: "This claim is " + (STATUS_LABEL[st] || st).toLowerCase() + ".", status: 409 };
  if (c.target_type === "wallet") return { error: "use_signature", detail: "For a wallet, sign the message with that wallet instead.", status: 400 };
  if (c.target_type === "x") {
    if (!c.anchor_signed_at) return { error: "sign_first", detail: "Sign with your wallet first (step 1). Then we add the X check to the queue.", status: 400 };
    let post: string | null = null; const pu = String(b && b.post_url || "").trim();
    if (pu) { const m = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})(?:[/?#].*)?$/i.exec(pu); if (!m || m[1].toLowerCase() !== String(c.target_value).toLowerCase()) return { error: "bad_post_url", detail: "The post link must be a post from @" + c.target_value + ", like https://x.com/" + c.target_value + "/status/123…", status: 400 }; post = "https://x.com/" + m[1] + "/status/" + m[2]; }
    await dbo(env).q("UPDATE claims SET status='pending_review', submitted_at=?, post_url=?, updated_at=? WHERE id=? AND status='open'", [now, post, now, id]);
    return { claim: await getClaim(env, id), result: { found: false, detail: "Added to the queue. Pending: checked within about 15 minutes." } };
  }
  if (c.last_check_at && now - c.last_check_at < 15) return { error: "slow_down", detail: "Please wait a few seconds and try again.", status: 429 };
  const r = await checkTarget(env, c, b && b.proof_url ? String(b.proof_url).slice(0, 300) : undefined);
  if (r.found) await dbo(env).q("UPDATE claims SET target_proven_at=?, method=?, evidence_url=?, last_check_at=?, last_check_detail=?, updated_at=? WHERE id=?", [now, r.method, r.evidence_url || null, now, r.detail, now, id]);
  else await dbo(env).q("UPDATE claims SET last_check_at=?, last_check_detail=?, updated_at=? WHERE id=?", [now, r.detail, now, id]);
  return { claim: await finalize(env, id), result: r };
}
export async function removeStart(env: any, id: string): Promise<{ message?: string; nonce?: string; error?: string; detail?: string; status?: number }> {
  const c = await getClaim(env, id); if (!c) return { error: "not_found", detail: "No claim with that ID.", status: 404 };
  const st = effectiveStatus(c); if (st === "removed" || st === "rejected" || st === "expired") return { error: "not_active", detail: "This claim is already " + (STATUS_LABEL[st] || st).toLowerCase() + ".", status: 409 };
  const nonce = rand(16); const now = nowS();
  await dbo(env).q("UPDATE claims SET remove_nonce=?, remove_nonce_exp=?, updated_at=? WHERE id=?", [nonce, now + 900, now, id]);
  return { message: removeMessage(c, nonce), nonce };
}
export async function removeFinish(env: any, id: string, signature: string): Promise<{ claim?: any; error?: string; detail?: string; status?: number }> {
  const c = await getClaim(env, id); if (!c) return { error: "not_found", detail: "No claim with that ID.", status: 404 };
  if (!c.remove_nonce || nowS() > (c.remove_nonce_exp || 0)) return { error: "no_remove_message", detail: "Get a fresh remove message first (it lasts 15 minutes).", status: 400 };
  const sig = String(signature || "").trim(); if (!/^0x[0-9a-fA-F]{130,4000}$/.test(sig)) return { error: "bad_signature", detail: "That signature doesn't look right.", status: 400 };
  const msg = removeMessage(c, c.remove_nonce);
  const signers = [await resolveAnchorWallet(env, c.anchor_type, c.anchor_value), c.anchor_signer].filter((x, i, a) => x && a.indexOf(x) === i) as string[];
  let ok = false; for (const w of signers) if (await verifyWalletSignature(env, w, msg, sig)) { ok = true; break; }
  if (!ok) return { error: "bad_signature", detail: "Only the wallet behind " + nodeLabel(c.anchor_type, c.anchor_value) + " can remove this link.", status: 403 };
  const now = nowS();
  await dbo(env).q("UPDATE claims SET status='removed', remove_nonce=NULL, remove_nonce_exp=NULL, review_note='removed by the owner', updated_at=? WHERE id=?", [now, id]);
  await invalidateFootprints(env);
  return { claim: await getClaim(env, id) };
}
// ---------- X claim webhook (wakes the outside checker; no polling, no cron) ----------
// At most one send per claim (webhook_sent_at is claimed atomically), and at most ~30 sends per hour globally.
// Failures are recorded (webhook_status) and ignored: the claim simply stays pending.
export async function claimWebhookSlot(env: any, id: string): Promise<any | null> {
  const c = await getClaim(env, id);
  if (!c || c.target_type !== "x" || c.status !== "pending_review" || c.webhook_sent_at) return null;
  const rl = await dbo(env).rateHit("webhook:xclaim", 3600, Number(env.CLAIM_WEBHOOK_MAX_PER_HOUR || 30), nowS());
  if (!rl.ok) return null;
  const got = await dbo(env).q("UPDATE claims SET webhook_sent_at=? WHERE id=? AND webhook_sent_at IS NULL RETURNING id", [nowS(), id]);
  return got.length ? c : null;
}
export async function sendClaimWebhook(env: any, c: any, origin: string): Promise<number> {
  const url = String(env.CLAIM_WEBHOOK_URL || ""); const sec = String(env.CLAIM_WEBHOOK_SECRET || "");
  let status = 0;
  if (/^https:\/\//.test(url) && sec) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetch(url, { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json", authorization: "Bearer " + sec },
        body: JSON.stringify({ event: "x_claim_pending", claim_id: c.id, x_handle: c.target_value, code: c.code, created_at: iso(c.created_at), page_url: origin + "/passport/claim/" + c.id, post_url: c.post_url || null, submitted_at: c.submitted_at ? iso(c.submitted_at) : null }) });
      status = r.status;
    } catch { status = 0; } finally { clearTimeout(tm); }
  }
  try { await dbo(env).q("UPDATE claims SET webhook_status=? WHERE id=?", [status, c.id]); } catch {}
  if (!(status >= 200 && status < 300)) { try { console.log("claim webhook not delivered", c.id, status); } catch {} }
  return status;
}

// ---------- admin (X queue) ----------
export async function pendingX(env: any, origin: string) {
  const now = nowS();
  const rows = await dbo(env).q("SELECT * FROM claims WHERE status='pending_review' AND target_type='x' AND expires_at>=? ORDER BY submitted_at ASC LIMIT 100", [now]);
  return rows.map((c: any) => ({ id: c.id, code: c.code, x_handle: c.target_value, x_profile_url: "https://x.com/" + c.target_value, post_url: c.post_url || null, anchor: nodeLabel(c.anchor_type, c.anchor_value), anchor_type: c.anchor_type, anchor_wallet: c.anchor_signer, created_at: iso(c.created_at), submitted_at: c.submitted_at ? iso(c.submitted_at) : null, expires_at: iso(c.expires_at), look_for: "The exact text " + c.code + " in the bio of @" + c.target_value + ", or in a public post by @" + c.target_value + " made after " + iso(c.created_at) + ".", page_url: origin + "/passport/claim/" + c.id, webhook_sent_at: c.webhook_sent_at ? iso(c.webhook_sent_at) : null, webhook_status: c.webhook_status ?? null }));
}
export async function adminDecide(env: any, id: string, action: "verify" | "reject", b: any): Promise<{ claim?: any; error?: string; detail?: string; status?: number }> {
  const c = await getClaim(env, id); if (!c) return { error: "not_found", detail: "No claim with that ID.", status: 404 };
  if (c.target_type !== "x") return { error: "not_x", detail: "Only X claims go through this queue.", status: 409 };
  const st = effectiveStatus(c); if (st !== "pending_review") return { error: "not_pending", detail: "Claim status is " + st + ".", status: 409 };
  const now = nowS();
  if (action === "reject") {
    const reason = String(b && b.reason || "code_not_found").replace(/[\u0000-\u001f<>]/g, "").slice(0, 200);
    await dbo(env).q("UPDATE claims SET status='rejected', review_note=?, updated_at=? WHERE id=?", [reason, now, id]);
    return { claim: await getClaim(env, id) };
  }
  const method = b && b.method === "x_post" ? "x_post" : "x_bio";
  let ev: string | null = null;
  if (b && b.evidence_url) {
    const m = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:\/status\/(\d{5,25}))?\/?$/i.exec(String(b.evidence_url).trim());
    if (!m || m[1].toLowerCase() !== String(c.target_value).toLowerCase()) return { error: "bad_evidence_url", detail: "evidence_url must be https://x.com/" + c.target_value + " or one of its posts.", status: 400 };
    ev = "https://x.com/" + m[1] + (m[2] ? "/status/" + m[2] : "");
  }
  if (method === "x_post" && !ev) return { error: "bad_evidence_url", detail: "x_post needs evidence_url (the post link).", status: 400 };
  if (!c.anchor_signed_at) return { error: "not_signed", detail: "The anchor wallet has not signed.", status: 409 };
  await dbo(env).q("UPDATE claims SET target_proven_at=?, method=?, evidence_url=?, review_note=?, status='open', updated_at=? WHERE id=?", [now, method, ev || "https://x.com/" + c.target_value, b && b.note ? String(b.note).replace(/[\u0000-\u001f<>]/g, "").slice(0, 200) : null, now, id]);
  return { claim: await finalize(env, id) };
}

// ---------- footprint integration ----------
export async function claimsFor(env: any, ids: string[]): Promise<any[]> {
  if (!ids.length) return [];
  const ph = ids.slice(0, 60).map(() => "?").join(",");
  try { return await dbo(env).q("SELECT * FROM claims WHERE (status='verified' OR (status='pending_review' AND expires_at>=?)) AND (anchor_id IN (" + ph + ") OR target_id IN (" + ph + ")) ORDER BY created_at DESC LIMIT 40", [nowS(), ...ids.slice(0, 60), ...ids.slice(0, 60)]); } catch { return []; }
}
export function claimDescribe(c: any) {
  const A = nodeLabel(c.anchor_type, c.anchor_value), T = nodeLabel(c.target_type, c.target_value); const m = METHOD_LABEL[c.method] || c.method;
  const howT: Record<string, string> = { wallet_signature: short(c.target_value) + " signed the same message.", dns_txt: "The code " + c.code + " is in the DNS TXT record _vc-claim." + c.target_value + ".", well_known: "The code " + c.code + " is in " + c.target_value + "/.well-known/verified-commons.txt.", github_bio: "The code " + c.code + " was in the bio of " + T + ".", github_gist: "The code " + c.code + " was in a public gist by " + T + ".", farcaster_bio: "The code " + c.code + " was in the Farcaster bio of @" + c.target_value + ".", farcaster_cast: "The code " + c.code + " was in a cast by @" + c.target_value + ".", x_bio: "The code " + c.code + " was in the X bio of " + T + " (checked by @agent3837x).", x_post: "The code " + c.code + " was in a post by " + T + " (checked by @agent3837x)." };
  return { anchorHow: "The wallet behind " + A + " (" + short(c.anchor_signer || "") + ") signed a message linking it to " + T + ".", targetHow: howT[c.method] || "The code was found on " + T + ".", methodLabel: m };
}
