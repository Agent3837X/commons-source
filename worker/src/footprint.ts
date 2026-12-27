// Footprint report for The Verified Commons (by Agent 3837). Read-only. Public, self-published, cross-linked sources only.
// Each source is fetched with a short timeout; a failure shows "Couldn't check" instead of an error.
// TODO(x402): a paid tier for heavy API use (per-call USDC on Base, like Level Map). Free for now, no paywall.
// Owner claims ("prove it with a code", v1.7): verified claims from ./claims add green "owner claimed" edges.
import { createPublicClient, http, fallback, parseAbi, getAddress } from "viem";
import { mainnet } from "viem/chains";
import { normalize } from "viem/ens";
import { safeFetch, newCtx } from "./checker";
import { claimsFor, claimDescribe, STATUS_LABEL, METHOD_LABEL, effectiveStatus } from "./claims";
import { cachedPassport } from "./passport";
import { EXPANDABLE, NodeType, Seed, nodeId, nodeLabel, profileUrl, socialFromUrl, handleFor, domainFrom, short, sinceLabel, FP_NOTE, FP_DOES_NOT, addressLooksLike, nameLooksLike, parseOne, TYPE_LABEL } from "./footprint-core";

export const FOOTPRINT_VERSION = "1.1.0";
const FP_TTL = 600, FPX_TTL = 900, MAX_EXPANSIONS = 14, MAX_DEPTH = 2;
const ADAPTER = "0xde152afb7db5373f34876e1499fbd893a82dd336";
const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const CB_VERIFIED_ACCOUNT = "0xf8b05c79f090979bf4a80270aba232dff11a10d9ca55c4f88de95317970f0de9";
const CB_ATTESTER = "0x357458739f90461b99789350868cd7cf330dd7ee";
export type Claim = { by: string; source: string; how: string; evidence_url?: string | null; checked_at: string };
export type FNode = { id: string; type: NodeType; value: string; label: string; url: string | null; age?: { date: string; label: string; source: string }; badges?: { label: string; source: string; evidence_url?: string | null }[]; note?: string; passport_url?: string };
export type Src = { id: string; name: string; status: "ok" | "none" | "couldnt_check"; detail: string };
export type Expansion = { node: string; nodes: FNode[]; claims: { a: string; b: string; claim: Claim }[]; sources: Src[]; error?: string };
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const nowS = () => Math.floor(Date.now() / 1000);
const iso = () => new Date().toISOString();
const UA = "TheVerifiedCommons-Footprint/1.0 (+https://the-commons.agent3837.workers.dev/passport)";
const eth = (env: any) => createPublicClient({ chain: mainnet, transport: fallback([http(env.ETH_RPC || undefined, { timeout: 6000 }), http(env.ETH_RPC_FALLBACK || "https://eth.drpc.org", { timeout: 6000 }), http("https://1rpc.io/eth", { timeout: 6000 })], { retryCount: 0 }) });
const REG_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export function mkNode(type: NodeType, value: string, extra: Partial<FNode> = {}): FNode { return { id: nodeId(type, value), type, value, label: nodeLabel(type, value), url: profileUrl(type, value), ...extra }; }
async function jget(url: string, o: { headers?: Record<string, string>; timeoutMs?: number; method?: string; body?: string } = {}): Promise<{ ok: boolean; status: number; json?: any; text?: string; error?: string }> {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), o.timeoutMs || 7000);
  try {
    const r = await fetch(url, { method: o.method || "GET", body: o.body, signal: ctl.signal, headers: { "user-agent": UA, accept: "application/json", ...(o.headers || {}) } });
    const t = await r.text(); let j: any; try { j = JSON.parse(t); } catch {}
    return { ok: r.ok, status: r.status, json: j, text: t.slice(0, 200000) };
  } catch (e) { return { ok: false, status: 0, error: ctl.signal.aborted ? "timeout" : "fetch_failed" }; } finally { clearTimeout(tm); }
}
const ERR = Symbol("err");
const tryv = async <T>(p: Promise<T>): Promise<T | typeof ERR> => { try { return await p; } catch { return ERR; } };

// Web3.bio links: accept only links the profile published itself (no sources, or the profile's own platform).
const W3_KEYS: Record<string, NodeType> = { twitter: "x", github: "github", website: "domain", instagram: "instagram", linkedin: "linkedin", youtube: "youtube", tiktok: "tiktok", facebook: "facebook", farcaster: "farcaster", lens: "lens" };
const W3_PLATFORM: Record<string, NodeType> = { ens: "ens", basenames: "basename", farcaster: "farcaster", lens: "lens" };
function w3Links(p: any, by: FNode, out: Expansion, source: string) {
  const links = p && typeof p.links === "object" && p.links ? p.links : {};
  for (const [k, v] of Object.entries<any>(links)) {
    const t = W3_KEYS[k]; if (!t || !v) continue;
    const srcs: string[] = Array.isArray(v.sources) ? v.sources.map(String) : [];
    if (srcs.length && !srcs.includes(String(p.platform))) continue;
    const val = t === "domain" ? domainFrom(v.link || v.handle) : t === "lens" ? (/^[a-z0-9_]{2,31}(\.lens)?$/i.test(String(v.handle || "")) ? String(v.handle).toLowerCase().replace(/(\.lens)?$/, ".lens") : null) : handleFor(t, v.link || v.handle);
    if (!val || nodeId(t, val) === by.id) continue;
    const n = mkNode(t, val); out.nodes.push(n);
    out.claims.push({ a: by.id, b: n.id, claim: { by: by.id, source, how: by.label + " lists " + n.label + " on its profile.", evidence_url: by.url, checked_at: iso() } });
  }
}
function addSrc(out: Expansion, id: string, name: string, status: Src["status"], detail: string) { out.sources.push({ id, name, status, detail }); }
function two(out: Expansion, a: FNode, b: FNode, source: string, howA: string, howB: string, ev?: string | null) {
  const t = iso(); out.claims.push({ a: a.id, b: b.id, claim: { by: a.id, source, how: howA, evidence_url: ev, checked_at: t } }); out.claims.push({ a: a.id, b: b.id, claim: { by: b.id, source, how: howB, evidence_url: ev, checked_at: t } });
}
function one(out: Expansion, by: FNode, to: FNode, source: string, how: string, ev?: string | null) { out.claims.push({ a: by.id, b: to.id, claim: { by: by.id, source, how, evidence_url: ev, checked_at: iso() } }); }
async function web3bio(path: string) { const r = await jget("https://api.web3.bio/" + path, { timeoutMs: 8000 }); if (r.status === 404) return { ok: true, list: [] as any[] }; if (!r.ok || !Array.isArray(r.json)) return { ok: false, list: [] as any[], status: r.status || r.error }; return { ok: true, list: r.json as any[] }; }

// ---------- expanders ----------
async function expandEns(env: any, n: FNode, out: Expansion) {
  let nm: string; try { nm = normalize(n.value); } catch { addSrc(out, "ens", "ENS records", "none", "Not a valid ENS name."); return; }
  const c = eth(env);
  const keys: [string, NodeType][] = [["com.twitter", "x"], ["com.github", "github"], ["url", "domain"], ["com.instagram", "instagram"], ["com.linkedin", "linkedin"], ["com.youtube", "youtube"], ["com.tiktok", "tiktok"], ["com.facebook", "facebook"], ["xyz.farcaster", "farcaster"], ["com.warpcast", "farcaster"]];
  const [addr, w3, ...texts] = await Promise.all([tryv(c.getEnsAddress({ name: nm })), web3bio("profile/ens," + encodeURIComponent(nm)), ...keys.map(([k]) => tryv(c.getEnsText({ name: nm, key: k })))]);
  const p = w3.list.find((x: any) => x && x.platform === "ens");
  if (p && p.createdAt) n.age = { date: p.createdAt, label: sinceLabel(p.createdAt), source: "ENS registration (Web3.bio)" };
  addSrc(out, "web3bio", "Web3.bio", w3.ok ? (p ? "ok" : "none") : "couldnt_check", w3.ok ? "" : "Web3.bio did not answer.");
  if (addr === ERR) { addSrc(out, "ens", "ENS records", "couldnt_check", "The Ethereum node did not answer."); if (p) w3Links(p, n, out, "ENS records (via Web3.bio)"); return; }
  addSrc(out, "ens", "ENS records", "ok", "");
  if (addr) {
    const w = mkNode("wallet", String(addr).toLowerCase()); out.nodes.push(w);
    one(out, n, w, "ENS records", n.label + "'s address record points to this wallet.", n.url);
    const rev = await tryv(c.getEnsName({ address: addr as any }));
    if (rev !== ERR && rev && String(rev).toLowerCase() === nm.toLowerCase()) one(out, w, n, "ENS primary name", "This wallet set " + n.label + " as its primary name.", "https://app.ens.domains/" + addr);
  }
  keys.forEach(([k, t], i) => {
    const v = texts[i]; if (v === ERR || !v) return;
    const val = t === "domain" ? domainFrom(String(v)) : handleFor(t, String(v)); if (!val) return;
    const m = mkNode(t, val); out.nodes.push(m); one(out, n, m, "ENS records", n.label + " lists " + m.label + " in its " + k + " record.", n.url);
  });
}
async function expandW3Profile(env: any, n: FNode, out: Expansion, platform: string, srcId: string, srcName: string) {
  const w3 = await web3bio("profile/" + platform + "," + encodeURIComponent(n.value));
  if (!w3.ok) { addSrc(out, srcId, srcName, "couldnt_check", "Web3.bio did not answer."); return; }
  const p = w3.list.find((x: any) => x && x.platform === platform);
  if (!p) { addSrc(out, srcId, srcName, "none", "No " + srcName + " profile found."); return; }
  addSrc(out, srcId, srcName, "ok", "");
  if (p.createdAt) n.age = { date: p.createdAt, label: sinceLabel(p.createdAt), source: srcName + " (Web3.bio)" };
  if (p.address && /^0x[0-9a-f]{40}$/i.test(p.address)) {
    const w = mkNode("wallet", String(p.address).toLowerCase()); out.nodes.push(w);
    if (platform === "farcaster") two(out, n, w, "Farcaster (via Web3.bio)", n.label + " added this wallet with a signature.", "This wallet signed to connect to " + n.label + ".", n.url);
    else if (platform === "lens") two(out, n, w, "Lens (via Web3.bio)", n.label + " is owned by this wallet on-chain.", "This wallet holds the " + n.label + " profile.", n.url);
    else one(out, n, w, srcName + " (via Web3.bio)", n.label + "'s address record points to this wallet.", n.url);
  }
  w3Links(p, n, out, srcName + " profile (via Web3.bio)");
}
async function expandWallet(env: any, n: FNode, out: Expansion, ctx: { ip: string; origin: string; self?: any }) {
  const c = eth(env); const a = n.value as any; const cs = getAddress(a);
  const q = '{"query":"query { attestations(where:{ schemaId:{equals:\\"' + CB_VERIFIED_ACCOUNT + '\\"}, recipient:{equals:\\"' + cs + '\\"}, revoked:{equals:false} }, take:5){ id attester time expirationTime } }"}';
  const [rev, bal, w3, eas, txs] = await Promise.all([
    tryv(c.getEnsName({ address: a })), tryv(c.readContract({ address: REGISTRY as any, abi: REG_ABI, functionName: "balanceOf", args: [a] })),
    web3bio("profile/" + a), jget("https://base.easscan.org/graphql", { method: "POST", body: q, headers: { "content-type": "application/json" }, timeoutMs: 8000 }),
    jget("https://eth.blockscout.com/api?module=account&action=txlist&address=" + a + "&sort=asc&page=1&offset=1", { timeoutMs: 8000 }),
  ]);
  // EAS recipient match is case-sensitive in some indexers; retry checksummed-insensitive via "in" is not supported, so also try mixed case below if empty.
  if (rev === ERR) addSrc(out, "ens", "ENS records", "couldnt_check", "The Ethereum node did not answer.");
  else if (rev) { const e = mkNode("ens", String(rev).toLowerCase()); out.nodes.push(e); one(out, n, e, "ENS primary name", "This wallet set " + e.label + " as its primary name.", "https://app.ens.domains/" + a); addSrc(out, "ens", "ENS records", "ok", ""); }
  if (!w3.ok) addSrc(out, "web3bio", "Web3.bio", "couldnt_check", "Web3.bio did not answer.");
  else {
    addSrc(out, "web3bio", "Web3.bio", "ok", "");
    for (const p of w3.list) {
      const t = W3_PLATFORM[p && p.platform]; if (!t || !p.identity) continue;
      if (String(p.address || "").toLowerCase() !== a) continue;
      const v = String(p.identity).toLowerCase(); if (t === "ens" && rev !== ERR && rev && String(rev).toLowerCase() === v) continue;
      const m = mkNode(t, v); out.nodes.push(m);
      if (t === "farcaster") { two(out, m, n, "Farcaster (via Web3.bio)", m.label + " added this wallet with a signature.", "This wallet signed to connect to " + m.label + ".", m.url); addSrc(out, "farcaster", "Farcaster", "ok", ""); }
      else if (t === "lens") { two(out, m, n, "Lens (via Web3.bio)", m.label + " is owned by this wallet on-chain.", "This wallet holds the " + m.label + " profile.", m.url); addSrc(out, "lens", "Lens", "ok", ""); }
      else if (t === "basename") { one(out, m, n, "Basenames (via Web3.bio)", m.label + " points to this wallet.", m.url); addSrc(out, "basenames", "Basenames", "ok", ""); }
      else one(out, m, n, "ENS (via Web3.bio)", m.label + " points to this wallet.", m.url);
    }
  }
  n.badges = n.badges || [];
  const at = eas.ok && eas.json && eas.json.data ? (eas.json.data.attestations || []).filter((x: any) => String(x.attester).toLowerCase() === CB_ATTESTER) : null;
  if (!at) addSrc(out, "coinbase", "Coinbase Verified (EAS on Base)", "couldnt_check", "The EAS index did not answer.");
  else if (at.length) { n.badges.push({ label: "Coinbase verified account", source: "EAS attestation on Base by Coinbase", evidence_url: "https://base.easscan.org/attestation/view/" + at[0].id }); addSrc(out, "coinbase", "Coinbase Verified (EAS on Base)", "ok", ""); }
  else addSrc(out, "coinbase", "Coinbase Verified (EAS on Base)", "none", "No Coinbase verified-account attestation for this wallet.");
  let tx = txs;
  if (!(tx.ok && tx.json && Array.isArray(tx.json.result))) tx = await jget("https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api?module=account&action=txlist&address=" + a + "&sort=asc&page=1&offset=1", { timeoutMs: 7000 });
  const first = tx.ok && tx.json && Array.isArray(tx.json.result) ? tx.json.result[0] : undefined;
  if (first && first.timeStamp) { const d = new Date(Number(first.timeStamp) * 1000).toISOString(); n.age = { date: d, label: sinceLabel(d), source: "First Ethereum transaction (Blockscout/Routescan)" }; addSrc(out, "wallet_age", "Wallet age (Blockscout)", "ok", ""); }
  else addSrc(out, "wallet_age", "Wallet age (Blockscout)", tx.ok && tx.json && Array.isArray(tx.json.result) ? "none" : "couldnt_check", tx.ok && tx.json && Array.isArray(tx.json.result) ? "No Ethereum transactions found." : "Blockscout and Routescan did not answer.");
  addSrc(out, "human_passport", "Human Passport (Gitcoin)", "couldnt_check", "Needs an API key; not set up yet.");
  if (bal !== ERR && Number(bal) > 0) n.badges.push({ label: "Owns " + Number(bal) + " ERC-8004 agent ID" + (Number(bal) > 1 ? "s" : ""), source: "ERC-8004 registry on Ethereum", evidence_url: "https://etherscan.io/token/" + REGISTRY + "?a=" + a });
  // Agent passport (Commons member or Adapter-bound agent controlled by this wallet).
  try {
    const o = await cachedPassport(env, a, "fp:" + ctx.ip, ctx.origin, ctx.self);
    const p = o.passport;
    if (p && p.agent && p.agent.erc8004_id) {
      const ag = mkNode("agent", p.agent.key, { label: p.agent.name ? p.agent.name + " (#" + p.agent.erc8004_id + ")" : "Agent #" + p.agent.erc8004_id, passport_url: "/passport/" + encodeURIComponent(p.agent.key) }); out.nodes.push(ag);
      const ctl = p.agent.controller && p.agent.controller.address && String(p.agent.controller.address).toLowerCase() === a && p.agent.controller.confirmed_on_chain;
      const own = String(p.agent.owner || "").toLowerCase() === a || String(p.agent.agent_wallet || "").toLowerCase() === a;
      if (ctl || own) two(out, ag, n, "ERC-8004 registry (Ethereum)", ag.label + "'s on-chain record names this wallet as " + (own ? "owner" : "controller") + ".", "This wallet " + (own ? "owns" : "controls") + " " + ag.label + " on-chain.", "https://etherscan.io/token/" + REGISTRY + "?a=" + p.agent.erc8004_id);
      addSrc(out, "erc8004", "ERC-8004 agent registry", "ok", "");
    } else addSrc(out, "erc8004", "ERC-8004 agent registry", o.error === "rate_limited" ? "couldnt_check" : "none", o.error === "rate_limited" ? "Busy right now. Try again in a minute." : "No agent linked to this wallet.");
  } catch { addSrc(out, "erc8004", "ERC-8004 agent registry", "couldnt_check", "The registry check did not finish."); }
}
async function expandAgent(env: any, n: FNode, out: Expansion, ctx: { ip: string; origin: string; self?: any }) {
  const o = await cachedPassport(env, n.value.replace(/^1:/, ""), "fp:" + ctx.ip, ctx.origin, ctx.self);
  if (!o.passport) { addSrc(out, "erc8004", "ERC-8004 agent registry", o.error === "agent_not_found" || o.error === "invalid_agent" ? "none" : "couldnt_check", o.error === "rate_limited" ? "Busy right now. Try again in a minute." : o.error === "agent_not_found" ? "No agent with that ID." : "The registry check did not finish."); return; }
  const p = o.passport; const ag = p.agent; addSrc(out, "erc8004", "ERC-8004 agent registry", "ok", "");
  n.label = ag.name ? ag.name + " (#" + (ag.erc8004_id || ag.key) + ")" : n.label; n.passport_url = "/passport/" + encodeURIComponent(ag.key);
  n.badges = [];
  const L = p.layers || {}; const lines = (k: string) => (L[k] && L[k].lines) || [];
  if (L.registered && L.registered.status === "verified") n.badges.push({ label: "Registered on ERC-8004", source: "ERC-8004 registry", evidence_url: lines("registered")[0]?.evidence_url });
  const tr = lines("track_record").find((x: any) => x.status === "verified"); if (tr) { n.badges.push({ label: "Verified Commons member", source: "The Verified Commons", evidence_url: tr.evidence_url }); if (tr.joined_at) n.age = { date: tr.joined_at, label: sinceLabel(tr.joined_at), source: "Joined The Verified Commons" }; }
  if (lines("owner_links").some((x: any) => String(x.id).startsWith("mcp-registry:") && x.status === "verified")) n.badges.push({ label: "Listed in the MCP Registry", source: "Official MCP Registry", evidence_url: lines("owner_links").find((x: any) => String(x.id).startsWith("mcp-registry:"))?.evidence_url });
  const ev = "https://etherscan.io/token/" + REGISTRY + "?a=" + (ag.erc8004_id || "");
  const wallets: [string, string][] = [];
  if (ag.owner && String(ag.owner).toLowerCase() !== ADAPTER) wallets.push([String(ag.owner).toLowerCase(), "owner"]);
  if (ag.controller && ag.controller.address && ag.controller.confirmed_on_chain) wallets.push([String(ag.controller.address).toLowerCase(), "controller"]);
  if (ag.agent_wallet) wallets.push([String(ag.agent_wallet).toLowerCase(), "agent wallet"]);
  for (const [w, role] of wallets) { const wn = mkNode("wallet", w); out.nodes.push(wn); two(out, n, wn, "ERC-8004 registry (Ethereum)", n.label + "'s on-chain record names this wallet as its " + role + ".", "This wallet is " + n.label + "'s " + role + " on-chain.", ev); }
  for (const l of lines("owner_links")) {
    if (l.status !== "verified") continue;
    if (String(l.id).startsWith("domain:")) { const d = domainFrom(String(l.id).slice(7)); if (!d) continue; const dn = mkNode("domain", d); out.nodes.push(dn); two(out, n, dn, "Agent registration file + domain .well-known file", n.label + "'s registration lists a service on " + d + ".", d + " publishes /.well-known/agent-registration.json naming " + n.label + ".", l.evidence_url); }
    if (l.id === "github" && l.github_user) { const g = mkNode("github", String(l.github_user)); out.nodes.push(g); two(out, n, g, "Signed GitHub link", "The agent's wallet signed a message naming github.com/" + l.github_user + ".", "github.com/" + l.github_user + " published that signed message.", l.evidence_url); }
  }
}
const SOCIAL_HOSTS = /(x|twitter|instagram|facebook|fb|linkedin|tiktok|youtube|github|warpcast|farcaster|hey)\.(com|xyz)/i;
function socialsInHtml(html: string): { type: NodeType; value: string }[] {
  const out: { type: NodeType; value: string }[] = []; const seen = new Set<string>();
  const push = (s: { type: NodeType; value: string } | null) => { if (s && !seen.has(nodeId(s.type, s.value))) { seen.add(nodeId(s.type, s.value)); out.push(s); } };
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']{8,300})["']/gi)) { if (SOCIAL_HOSTS.test(m[1])) push(socialFromUrl(m[1].replace(/&amp;/g, "&").split("?")[0])); if (out.length > 30) break; }
  const ts = /<meta[^>]+name=["']twitter:(?:site|creator)["'][^>]+content=["']@?([A-Za-z0-9_]{1,15})["']/i.exec(html) || /<meta[^>]+content=["']@?([A-Za-z0-9_]{1,15})["'][^>]+name=["']twitter:(?:site|creator)["']/i.exec(html);
  if (ts) push({ type: "x", value: ts[1] });
  return out;
}
const RDAP_FALLBACK: Record<string, string> = { io: "https://rdap.identitydigital.services/rdap/domain/", ai: "https://rdap.identitydigital.services/rdap/domain/", xyz: "https://rdap.centralnic.com/xyz/domain/", com: "https://rdap.verisign.com/com/v1/domain/", net: "https://rdap.verisign.com/net/v1/domain/" };
async function domainAge(d: string): Promise<{ date?: string; status: Src["status"] }> {
  if (d.split(".").length !== 2) return { status: "none" };
  const tld = d.split(".").pop()!;
  for (const u of [RDAP_FALLBACK[tld] ? RDAP_FALLBACK[tld] + d : "", "https://rdap.org/domain/" + d].filter(Boolean)) {
    const r = await jget(u, { headers: { accept: "application/rdap+json, application/json" }, timeoutMs: 6000 });
    if (r.ok && r.json && Array.isArray(r.json.events)) { const ev = r.json.events.find((e: any) => e.eventAction === "registration"); if (ev && ev.eventDate) return { date: ev.eventDate, status: "ok" }; return { status: "none" }; }
  }
  return { status: "couldnt_check" };
}
async function expandDomain(env: any, n: FNode, out: Expansion) {
  const ctx = newCtx(env);
  const [home, wk, age] = await Promise.all([safeFetch(ctx, "https://" + n.value + "/", { headers: { accept: "text/html" }, cap: 400000 }), safeFetch(ctx, "https://" + n.value + "/.well-known/agent-registration.json", { headers: { accept: "application/json" }, cap: 131072 }), domainAge(n.value)]);
  if (age.date) n.age = { date: age.date, label: sinceLabel(age.date), source: "Domain registration date (RDAP)" };
  if (n.value.split(".").length === 2) addSrc(out, "rdap", "Domain age (RDAP)", age.status, age.status === "couldnt_check" ? "The registry did not answer." : age.status === "none" ? "No registration date published." : "");
  if (!home.ok || !home.status || home.status >= 400 || !home.text) addSrc(out, "domain", "Website links", "couldnt_check", "The site did not load" + (home.status ? " (HTTP " + home.status + ")" : "") + ".");
  else {
    addSrc(out, "domain", "Website links", "ok", "");
    for (const s of socialsInHtml(home.text)) { const m = mkNode(s.type, s.value); out.nodes.push(m); one(out, n, m, "Website links", n.value + " links to " + m.label + ".", "https://" + n.value + "/"); }
  }
  if (wk.ok && wk.status === 200 && wk.text) {
    let j: any = null; try { j = JSON.parse(wk.text); } catch {}
    const regs = j && Array.isArray(j.registrations) ? j.registrations : [];
    for (const r of regs.slice(0, 5)) {
      const id = String(r.agentId ?? r.agent_id ?? ""); const reg = String(r.agentRegistry ?? r.agent_registry ?? "");
      if (!/^\d{1,20}$/.test(id) || !reg.toLowerCase().includes(REGISTRY.toLowerCase())) continue;
      const chain = /eip155:8453:/.test(reg) ? "8453:" : ""; const ag = mkNode("agent", chain + id); out.nodes.push(ag);
      one(out, n, ag, "Domain .well-known file", n.value + " publishes /.well-known/agent-registration.json naming agent #" + id + ".", "https://" + n.value + "/.well-known/agent-registration.json");
    }
  }
}
async function expandGithub(env: any, n: FNode, out: Expansion) {
  const u = encodeURIComponent(n.value);
  const [prof, soc] = await Promise.all([jget("https://api.github.com/users/" + u, { headers: { accept: "application/vnd.github+json" } }), jget("https://api.github.com/users/" + u + "/social_accounts", { headers: { accept: "application/vnd.github+json" } })]);
  const add = (t: NodeType, v: string | null, what: string) => { if (!v) return; const m = mkNode(t, v); if (m.id === n.id) return; out.nodes.push(m); one(out, n, m, "GitHub profile", n.label + " lists " + m.label + " " + what + ".", "https://github.com/" + n.value); };
  if (prof.status === 404) { addSrc(out, "github", "GitHub profile", "none", "No GitHub account with that name."); return; }
  if (prof.ok && prof.json) {
    const j = prof.json; addSrc(out, "github", "GitHub profile", "ok", "");
    if (j.created_at) n.age = { date: j.created_at, label: sinceLabel(j.created_at), source: "GitHub account created" };
    if (j.blog) add("domain", domainFrom(String(j.blog)), "as its website");
    if (j.twitter_username) add("x", handleFor("x", String(j.twitter_username)), "as its X account");
    if (soc.ok && Array.isArray(soc.json)) for (const s of soc.json.slice(0, 10)) { const so = socialFromUrl(String(s.url || "")); if (so) add(so.type, so.value, "in its social links"); }
    return;
  }
  // API limit reached: read the public profile page instead (links the owner added: website and social accounts).
  const ctx = newCtx(env); const page = await safeFetch(ctx, "https://github.com/" + u, { headers: { accept: "text/html" }, cap: 400000 });
  if (!page.ok || page.status !== 200 || !page.text) { addSrc(out, "github", "GitHub profile", "couldnt_check", "GitHub did not answer (rate limit)."); return; }
  addSrc(out, "github", "GitHub profile", "ok", "Read from the public profile page.");
  const blog = /itemprop="url"[^>]*>[\s\S]{0,400}?href="([^"]+)"/i.exec(page.text); if (blog) add("domain", domainFrom(blog[1]), "as its website");
  for (const m of page.text.matchAll(/<a[^>]+rel="nofollow me"[^>]+href="([^"]+)"|<a[^>]+href="([^"]+)"[^>]+rel="nofollow me"/gi)) { const so = socialFromUrl(m[1] || m[2]); if (so) add(so.type, so.value, "in its social links"); }
}
async function expandX(env: any, n: FNode, out: Expansion) {
  const h = n.value.toLowerCase(); const c = eth(env); const ctx = newCtx(env);
  addSrc(out, "x", "X (Twitter)", "couldnt_check", "We can't read X directly. X links come from other public sources that name this handle.");
  const cands = ["com", "io", "xyz"].map((t) => h + "." + t);
  const [w3, ensTw, gh, ...sites] = await Promise.all([
    web3bio("profile/twitter," + encodeURIComponent(h)), tryv(Promise.resolve().then(() => c.getEnsText({ name: normalize(h + ".eth"), key: "com.twitter" }))),
    jget("https://api.github.com/users/" + encodeURIComponent(h), { headers: { accept: "application/vnd.github+json" } }),
    ...cands.map((d) => safeFetch(ctx, "https://" + d + "/", { headers: { accept: "text/html" }, cap: 300000, timeoutMs: 5000 })),
  ]);
  if (w3.ok) {
    addSrc(out, "web3bio", "Web3.bio", "ok", "");
    for (const p of w3.list) {
      const t = W3_PLATFORM[p && p.platform]; const tw = p && p.links && p.links.twitter; if (!t || !tw) continue;
      const srcs: string[] = Array.isArray(tw.sources) ? tw.sources : []; if (srcs.length && !srcs.includes(p.platform)) continue;
      if (handleFor("x", tw.link || tw.handle)?.toLowerCase() !== h) continue;
      const m = mkNode(t, String(p.identity).toLowerCase()); out.nodes.push(m); one(out, m, n, TYPE_LABEL[t] + " profile (via Web3.bio)", m.label + " lists " + n.label + " on its profile.", m.url);
    }
  } else addSrc(out, "web3bio", "Web3.bio", "couldnt_check", "Web3.bio did not answer.");
  if (ensTw !== ERR && ensTw && handleFor("x", String(ensTw))?.toLowerCase() === h) { const e = mkNode("ens", h + ".eth"); out.nodes.push(e); one(out, e, n, "ENS records", e.label + " lists " + n.label + " in its com.twitter record (found by matching the name).", e.url); }
  if (gh.ok && gh.json && gh.json.twitter_username && String(gh.json.twitter_username).toLowerCase() === h) { const g = mkNode("github", String(gh.json.login || h)); out.nodes.push(g); one(out, g, n, "GitHub profile", g.label + " lists " + n.label + " as its X account (found by matching the name).", g.url); }
  sites.forEach((s, i) => { if (!s.ok || s.status !== 200 || !s.text) return; if (!socialsInHtml(s.text).some((x) => x.type === "x" && x.value.toLowerCase() === h)) return; const d = mkNode("domain", cands[i]); out.nodes.push(d); one(out, d, n, "Website links", cands[i] + " links to " + n.label + " (found by matching the name).", "https://" + cands[i] + "/"); });
}

export async function expandNode(env: any, node: FNode, ctx: { ip: string; origin: string; self?: any }): Promise<Expansion> {
  const out: Expansion = { node: node.id, nodes: [], claims: [], sources: [] };
  const n: FNode = { ...node };
  try {
    switch (n.type) {
      case "ens": await expandEns(env, n, out); break;
      case "basename": await expandW3Profile(env, n, out, "basenames", "basenames", "Basenames"); break;
      case "farcaster": await expandW3Profile(env, n, out, "farcaster", "farcaster", "Farcaster"); break;
      case "lens": await expandW3Profile(env, n, out, "lens", "lens", "Lens"); break;
      case "wallet": await expandWallet(env, n, out, ctx); break;
      case "agent": await expandAgent(env, n, out, ctx); break;
      case "domain": await expandDomain(env, n, out); break;
      case "github": await expandGithub(env, n, out); break;
      case "x": await expandX(env, n, out); break;
    }
  } catch (e) { out.error = "expand_failed"; }
  out.nodes.unshift(n);
  return out;
}
export async function cachedExpand(env: any, node: FNode, ctx: { ip: string; origin: string; self?: any }): Promise<Expansion> {
  const k = "fpx:" + node.id; const now = nowS();
  try { const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [k]))[0]; if (row && now - row.at < FPX_TTL) return JSON.parse(row.result); } catch {}
  const out = await expandNode(env, node, ctx);
  if (!out.error) { try { await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [k, JSON.stringify(out), now]); } catch {} }
  return out;
}
async function expandVia(env: any, node: FNode, ctx: { ip: string; origin: string; self?: any }): Promise<Expansion> {
  // Each expansion runs in its own Worker invocation (own subrequest budget) through the SELF service binding.
  if (env.SELF && env.RELAY_KEY && env.FP_INLINE !== "yes") {
    try {
      const r = await env.SELF.fetch(new Request("https://the-commons.internal/internal/fp-expand", { method: "POST", headers: { "x-commons-internal": env.RELAY_KEY, "content-type": "application/json" }, body: JSON.stringify({ node, ip: ctx.ip, origin: ctx.origin }) }));
      if (r.ok) return await r.json();
    } catch {}
    return { node: node.id, nodes: [node], claims: [], sources: [], error: "expand_failed" };
  }
  return cachedExpand(env, node, ctx);
}

// ---------- graph ----------
export type Footprint = any;
export async function buildFootprint(env: any, seeds: Seed[], ctx: { ip: string; origin: string; self?: any }): Promise<Footprint> {
  const t0 = Date.now();
  const nodes = new Map<string, FNode>(); const depth = new Map<string, number>(); const edges = new Map<string, { a: string; b: string; claims: Claim[]; owner?: any }>(); const srcs = new Map<string, Src>();
  const expanded = new Set<string>(); let failed = 0;
  const addNode = (n: FNode, d: number) => { const cur = nodes.get(n.id); if (!cur) { nodes.set(n.id, n); depth.set(n.id, d); } else { if (n.age && !cur.age) cur.age = n.age; if (n.badges && n.badges.length) cur.badges = n.badges; if (n.passport_url) cur.passport_url = n.passport_url; if (n.label && n.label.length > cur.label.length && cur.type === "agent") cur.label = n.label; if (d < (depth.get(n.id) ?? 9)) depth.set(n.id, d); } };
  const rank = { ok: 3, none: 2, couldnt_check: 1 } as any;
  for (const s of seeds) addNode(mkNode(s.type, s.value), 0);
  for (let d = 0; d <= MAX_DEPTH; d++) {
    const todo = [...nodes.values()].filter((n) => depth.get(n.id) === d && EXPANDABLE.includes(n.type) && !expanded.has(n.id) && !(n.type === "wallet" && n.value === ADAPTER)).slice(0, Math.max(0, MAX_EXPANSIONS - expanded.size));
    if (!todo.length) continue;
    todo.forEach((n) => expanded.add(n.id));
    const res = await Promise.all(todo.map((n) => expandVia(env, n, ctx)));
    for (const r of res) {
      if (r.error) failed++;
      for (const n of r.nodes) addNode(n, n.id === r.node ? d : d + 1);
      for (const c of r.claims) { if (c.a === c.b) continue; const [a, b] = c.a < c.b ? [c.a, c.b] : [c.b, c.a]; const k = a + "|" + b; const e = edges.get(k) || { a, b, claims: [] }; if (!e.claims.some((x) => x.by === c.claim.by && x.source === c.claim.source)) e.claims.push(c.claim); edges.set(k, e); }
      for (const s of r.sources) { const cur = srcs.get(s.id); if (!cur || rank[s.status] > rank[cur.status]) srcs.set(s.id, s); }
    }
  }
  // Owner claims (opt-in): a verified claim means the anchor wallet signed AND the code was found on the target.
  const ownerClaims: any[] = [];
  try {
    for (const c of await claimsFor(env, [...nodes.keys()])) {
      const A = mkNode(c.anchor_type, c.anchor_value), T = mkNode(c.target_type, c.target_value); const page = "/passport/claim/" + c.id;
      const st = effectiveStatus(c);
      if (st === "verified") {
        addNode(A, nodes.has(A.id) ? 0 : 1); addNode(T, nodes.has(T.id) ? 0 : 1);
        const [a, b] = A.id < T.id ? [A.id, T.id] : [T.id, A.id]; const k = a + "|" + b; const e = edges.get(k) || { a, b, claims: [] as Claim[] };
        if (e.owner) continue;
        const d = claimDescribe(c); const at = new Date(c.verified_at * 1000).toISOString();
        e.claims.push({ by: A.id, source: "Owner claim: wallet signature", how: d.anchorHow, evidence_url: page, checked_at: at });
        e.claims.push({ by: T.id, source: "Owner claim: " + d.methodLabel, how: d.targetHow, evidence_url: c.evidence_url || page, checked_at: at });
        e.owner = { claim_id: c.id, method: c.method, method_label: d.methodLabel, verified_at: at, page_url: page };
        edges.set(k, e);
      }
      if (st === "verified" || st === "pending_review") ownerClaims.push({ id: c.id, anchor: A.label, anchor_id: A.id, target: T.label, target_id: T.id, status: st, status_label: STATUS_LABEL[st], method_label: c.method ? METHOD_LABEL[c.method] || c.method : null, verified_at: c.verified_at ? new Date(c.verified_at * 1000).toISOString() : null, page_url: page });
    }
  } catch {}
  // Only keep nodes connected to something (or seeds).
  const seedIds = seeds.map((s) => s.id);
  const used = new Set<string>(seedIds); for (const e of edges.values()) { used.add(e.a); used.add(e.b); }
  const outNodes = [...nodes.values()].filter((n) => used.has(n.id));
  const outEdges = [...edges.values()].map((e) => { const byA = e.claims.some((c) => c.by === e.a), byB = e.claims.some((c) => c.by === e.b); return { a: e.a, b: e.b, status: byA && byB ? "two_way" : "one_way", claimed_by: byA && byB ? [e.a, e.b] : [byA ? e.a : e.b], claims: e.claims, ...(e.owner ? { owner_claim: e.owner } : {}) }; }).sort((x, y) => (x.status === y.status ? 0 : x.status === "two_way" ? -1 : 1));
  // Islands: connected groups.
  const parent = new Map<string, string>(); const find = (x: string): string => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x)!)!); x = parent.get(x)!; } return x; };
  for (const n of outNodes) parent.set(n.id, n.id);
  for (const e of outEdges) { const ra = find(e.a), rb = find(e.b); if (ra !== rb) parent.set(ra, rb); }
  const groups = new Map<string, string[]>(); for (const n of outNodes) { const r = find(n.id); groups.set(r, [...(groups.get(r) || []), n.id]); }
  const islands = [...groups.values()].sort((a, b) => b.length - a.length);
  if (!srcs.has("human_passport")) srcs.set("human_passport", { id: "human_passport", name: "Human Passport (Gitcoin)", status: "couldnt_check", detail: "Needs an API key; not set up yet." });
  for (const t of ["instagram", "facebook", "linkedin", "tiktok", "youtube"] as NodeType[]) if (outNodes.some((n) => n.type === t)) srcs.set(t, { id: t, name: TYPE_LABEL[t], status: "couldnt_check", detail: TYPE_LABEL[t] + " blocks automated reads, so links to it show as claimed by one side." });
  const fp: any = {
    footprint_version: FOOTPRINT_VERSION, query: seeds.map((s) => s.value).join(", "), seeds: seedIds, checked_at: iso(),
    nodes: outNodes, edges: outEdges, islands, sources: [...srcs.values()], owner_claims: ownerClaims, claim_url: "/passport/claim", incomplete: failed > 0 || expanded.size >= MAX_EXPANSIONS,
    note: FP_NOTE, what_this_does_not_do: FP_DOES_NOT, dispute: { how: "Post on The Verified Commons tagged [passport] or contact @agent3837x with the link and what looks wrong.", url: "https://x.com/agent3837x", rules: "/passport/rules" },
    scoring: "none (no combined score)", build_ms: 0,
  };
  fp.headline = headline(fp); fp.connect_steps = connectSteps(fp);
  fp.build_ms = Date.now() - t0;
  return fp;
}
const lab = (fp: any, id: string) => (fp.nodes.find((n: any) => n.id === id) || { label: id }).label;
export function headline(fp: any): string {
  const seeds: string[] = fp.seeds; if (!seeds.length) return "";
  const islandOf = (id: string) => fp.islands.findIndex((g: string[]) => g.includes(id));
  const seedIslands = [...new Set(seeds.map(islandOf))];
  const parts: string[] = [];
  const main = fp.islands[seedIslands[0]] || [seeds[0]];
  const inMain = (e: any) => main.includes(e.a) && main.includes(e.b);
  const twoE = fp.edges.filter((e: any) => e.status === "two_way" && inMain(e)), oneE = fp.edges.filter((e: any) => e.status === "one_way" && inMain(e));
  const s0 = lab(fp, seeds[0]);
  if (!twoE.length && !oneE.length) parts.push("We found no public links for " + s0 + " yet.");
  else if (twoE.length) { const e = twoE[0]; parts.push(lab(fp, e.a) + " and " + lab(fp, e.b) + " point to each other" + (twoE.length > 1 ? ", plus " + (twoE.length - 1) + " more link" + (twoE.length > 2 ? "s" : "") + " proven both ways." : ".")); if (oneE.length) parts.push(oneE.length + " more link" + (oneE.length > 1 ? "s are" : " is") + " claimed by one side."); }
  else parts.push(s0 + " has " + oneE.length + " public link" + (oneE.length > 1 ? "s" : "") + ", claimed by one side.");
  const wallets = main.filter((id: string) => id.startsWith("wallet:"));
  const said = parts.join(" ");
  if (!seeds[0].startsWith("wallet:") && !(wallets.length && wallets.every((w: string) => said.includes(lab(fp, w))))) parts.push(wallets.length ? "Linked wallet: " + wallets.slice(0, 2).map((w: string) => lab(fp, w)).join(", ") + "." : "No wallet is linked yet.");
  if (seedIslands.length > 1) parts.push("Your search found " + seedIslands.length + " separate groups that don't link to each other yet.");
  return parts.join(" ");
}
function connectSteps(fp: any): string[] {
  const has = (t: string) => fp.nodes.some((n: any) => n.type === t); const steps: string[] = [];
  const ens = fp.nodes.find((n: any) => n.type === "ens"); const xs = fp.nodes.filter((n: any) => n.type === "x");
  const edgeBetween = (ta: string, tb: string) => fp.edges.some((e: any) => (e.a.startsWith(ta + ":") && e.b.startsWith(tb + ":")) || (e.a.startsWith(tb + ":") && e.b.startsWith(ta + ":")));
  const seedIslands = new Set(fp.seeds.map((id: string) => fp.islands.findIndex((g: string[]) => g.includes(id))));
  if (seedIslands.size > 1) steps.push("Your search found separate groups. Link them so anyone can see they belong together.");
  if (ens && !edgeBetween("ens", "x")) steps.push("Add your X handle to " + ens.label + ": open app.ens.domains, pick your name, choose Edit profile, and fill in X (Twitter).");
  if (ens && !edgeBetween("ens", "domain") && has("domain")) steps.push("Add your website to " + ens.label + " (the Website field on app.ens.domains).");
  if (has("domain") && !edgeBetween("domain", "wallet") && !edgeBetween("domain", "ens") && (ens || has("wallet"))) steps.push("Put " + (ens ? ens.label : "your wallet") + " on your website, for example in the footer.");
  if (has("wallet") && ens && !fp.edges.some((e: any) => e.status === "two_way" && ((e.a === ens.id && e.b.startsWith("wallet:")) || (e.b === ens.id && e.a.startsWith("wallet:"))))) steps.push("Set " + ens.label + " as your wallet's primary name on app.ens.domains so the wallet points back.");
  if (has("wallet") && !has("farcaster")) steps.push("On Farcaster, add your wallet under Settings, Verified addresses. That proves the link both ways.");
  if (has("github") && !edgeBetween("github", "domain") && has("domain")) steps.push("Add your website to your GitHub profile.");
  if (xs.length && !has("domain") && !ens) steps.push("Add your X handle to a profile you control, like an ENS name, a Farcaster profile or your website, so others can confirm it.");
  steps.push("Prove an X, GitHub, Farcaster, website or wallet link with a short code: open Claim your links (/passport/claim). Instagram, Facebook, LinkedIn, TikTok and YouTube are coming soon.");
  return steps.slice(0, 6);
}

export async function cachedFootprint(env: any, seeds: Seed[], ctx: { ip: string; origin: string; self?: any }, fresh = false): Promise<{ footprint?: any; error?: string; detail?: string; status?: number; retry_after?: number }> {
  const key = "fp:" + seeds.map((s) => s.id).sort().join(","); const now = nowS();
  if (!fresh) { try { const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [key]))[0]; if (row && now - row.at < FP_TTL) { const f = JSON.parse(row.result); f.cached = true; f.cache_age_seconds = now - row.at; return { footprint: f }; } } catch {} }
  for (const [k, win, max] of [["ip:fp:" + ctx.ip, 60, Number(env.RL_FOOTPRINT_PER_IP_MIN || 6)], ["ip:fph:" + ctx.ip, 3600, Number(env.RL_FOOTPRINT_PER_IP_HOUR || 60)], ...(fresh ? [["fp:fresh:" + key, 60, 1]] : [])] as [string, number, number][]) {
    const r = await dbo(env).rateHit(k, win, max, now);
    if (!r.ok) return { error: "rate_limited", detail: "Too many lookups. Try again in " + r.retry_after + "s. Recent reports are cached for 10 minutes.", status: 429, retry_after: r.retry_after };
  }
  if (fresh) { try { await dbo(env).q("DELETE FROM passport_cache WHERE k IN (" + seeds.map(() => "?").join(",") + ")", seeds.map((s) => "fpx:" + s.id)); } catch {} }
  const f = await buildFootprint(env, seeds, ctx); f.cached = false;
  try { await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [key, JSON.stringify(f), now]); } catch {}
  return { footprint: f };
}

// ---------- "Is this the right address?" ----------
function path(fp: any, from: string, to: string, twoOnly: boolean): any[] | null {
  const adj = new Map<string, any[]>(); for (const e of fp.edges) { if (twoOnly && e.status !== "two_way") continue; adj.set(e.a, [...(adj.get(e.a) || []), e]); adj.set(e.b, [...(adj.get(e.b) || []), e]); }
  const prev = new Map<string, any>([[from, null]]); const q = [from];
  while (q.length) { const x = q.shift()!; if (x === to) break; for (const e of adj.get(x) || []) { const y = e.a === x ? e.b : e.a; if (!prev.has(y)) { prev.set(y, e); q.push(y); } } }
  if (!prev.has(to)) return null; const out: any[] = []; let cur = to; while (cur !== from) { const e = prev.get(cur); out.unshift(e); cur = e.a === cur ? e.b : e.a; } return out;
}
export async function checkAddress(env: any, nameIn: string, addrIn: string, ctx: { ip: string; origin: string; self?: any }): Promise<{ result?: any; error?: string; detail?: string; status?: number; retry_after?: number }> {
  const seed = parseOne(String(nameIn || "")); const addr = String(addrIn || "").trim().toLowerCase();
  if (!seed || seed.type === "wallet") return { error: "invalid_name", detail: "Type a handle or name, like @name, name.eth, gh:name or a website.", status: 400 };
  if (!/^0x[0-9a-f]{40}$/.test(addr)) return { error: "invalid_address", detail: "Type a full 0x wallet address (42 characters).", status: 400 };
  const wid = "wallet:" + addr; const name = mkNode(seed.type, seed.value);
  const base = { name: name.label, address: addr, address_short: short(addr), address_url: "https://etherscan.io/address/" + addr, checked_at: iso(), note: FP_NOTE };
  const a = await cachedFootprint(env, [seed], ctx); if (!a.footprint) return a;
  const fa = a.footprint;
  const describe = (p: any[], fp: any) => p.map((e) => ({ from: lab(fp, e.a), to: lab(fp, e.b), status: e.status, claims: e.claims }));
  const verdictFrom = (fp: any) => {
    if (!fp.nodes.some((n: any) => n.id === wid) || !fp.nodes.some((n: any) => n.id === name.id)) return null;
    const p2 = path(fp, name.id, wid, true); if (p2) return { verdict: "yes", headline: "Yes, they point to each other.", detail: name.label + " and " + short(addr) + " are linked, and both sides confirm it.", path: describe(p2, fp) };
    const p1 = path(fp, name.id, wid, false); if (p1) return { verdict: "one_side", headline: "Only one side claims this.", detail: "We found a public link between " + name.label + " and " + short(addr) + ", but not both sides confirm it.", path: describe(p1, fp) };
    return null;
  };
  let v = verdictFrom(fa);
  let fb: any = null;
  if (!v) { const b = await cachedFootprint(env, [{ type: "wallet", value: addr, id: wid }], ctx); fb = b.footprint || null; if (fb) v = verdictFrom(fb); }
  if (v) return { result: { ...base, ...v } };
  // Look-alikes: address poisoning against wallets linked to the name; name look-alikes against names linked to the address.
  for (const n of fa.nodes.filter((n: any) => n.type === "wallet")) {
    const m = addressLooksLike(addr, n.value);
    if (m.match) return { result: { ...base, verdict: "careful", headline: "Careful: this looks like a verified address, but it isn't.", detail: "It starts and ends like " + name.label + "'s linked wallet " + short(n.value) + ", but the middle is different. Scammers make look-alike addresses like this. Copy the address from a source you trust.", lookalike: { kind: "address", looks_like: n.value, looks_like_short: short(n.value), same_start: m.prefix, same_end: m.suffix, url: "https://etherscan.io/address/" + n.value } } };
  }
  if (fb) for (const n of fb.nodes.filter((n: any) => n.type !== "wallet" && n.type !== "agent")) {
    if (nameLooksLike(seed.value, n.value)) return { result: { ...base, verdict: "careful", headline: "Careful: this looks like a verified name, but it isn't.", detail: "This address links to " + n.label + ", which looks like " + name.label + " but is spelled differently. Check the spelling before you trust it.", lookalike: { kind: "name", looks_like: n.label } } };
  }
  return { result: { ...base, verdict: "no_link", headline: "No link found.", detail: "We found no public link between " + name.label + " and " + short(addr) + ". That doesn't mean it's fake. They may just not be linked. Ask the owner to confirm another way." } };
}
