import { currentBg, passportForce, runWithBg } from "./bg";
import { hostedCardJson } from "./create";
// Trust Passport (Phase 1) for The Verified Commons by Agent 3837. Read-only: no transactions, no payments, no writes anywhere but our own cache.
// Layers stay separate (never one score): Registered (ERC-8004), Works (health checker), Reputation (Adapter), Owner links (domain,
// MCP Registry, signed GitHub link), Track record (Commons activity; more coming). Every outbound fetch goes through the checker's SSRF guards.
import { createPublicClient, http, parseAbi, getAddress } from "viem";
import { baseTransport } from "./chain";
import { mainnet, base } from "viem/chains";
import { safeFetch, newCtx, getCached, putCached, runCheck, cleanRemote, validateTarget, Ctx } from "./checker";
import { verifyWalletSignature } from "./chain";
import { resolveUbid } from "./adapter";
import { PASSPORT_NOTE, REGISTRY, CHAINS, Status, layerStatus, parseAgentRef, agentKey, parseLinkText, checkLinkFields, parseGithubEvidence, AgentRef } from "./passport-core";

export const PASSPORT_TTL = 600;
export const PASSPORT_VERSION = "1.0.2"; // 1.0.2: CTA-175 failed tokenURI reads are no longer shown or cached as "empty tokenURI"; stored 1.0.1 snapshots are rebuilt. 1.0.1: wording for agents with no services
const ADAPTER = "0xde152afb7db5373f34876e1499fbd893a82dd336";
const ABI = parseAbi([
  "function ownerOf(uint256) view returns (address)", "function tokenURI(uint256) view returns (string)",
  "function getAgentWallet(uint256) view returns (address)", "function isController(uint256,address) view returns (bool)",
]);
type Fetcher = (r: Request) => Promise<Response>;
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const nowS = () => Math.floor(Date.now() / 1000);
const iso = (t?: number) => new Date((t ?? nowS()) * 1000).toISOString();
// Passport fixes (Dec 19, 2026): shorter per-call RPC timeout and no viem retries, so one stalled public RPC cannot hold a passport page for ~24 s.
const client = (env: any, chain: number) => createPublicClient({ chain: chain === 8453 ? base : mainnet, transport: chain === 8453 ? baseTransport(env, 2500) : http(env.ETH_RPC || undefined, { timeout: 3500, retryCount: 0 }) });
const isContractRevert = (e: any): boolean => { let x = e; for (let i = 0; x && i < 8; i++) { if (/execution reverted|ContractFunctionRevertedError/i.test(String(x.name || "") + " " + String(x.message || "") + " " + String(x.shortMessage || ""))) return true; x = x.cause; } return false; };
// A call to an address with no isController (plain wallet owner: "returned no data"; delegated/other contract: revert) is a real "no".
const isNoControllerFn = (e: any): boolean => { if (isContractRevert(e)) return true; let x = e; for (let i = 0; x && i < 8; i++) { if (/ZeroDataError|returned no data/i.test(String(x.name || "") + " " + String(x.message || "") + " " + String(x.shortMessage || ""))) return true; x = x.cause; } return false; };
const parseJson = (t: any) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
const host = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };
const norm = (u: string) => { try { const x = new URL(u); return x.hostname.toLowerCase() + (x.pathname.replace(/\/+$/, "") || ""); } catch { return ""; } };

function line(o: { id: string; title: string; status: Status; summary: string; evidence_url?: string | null; proves: string; does_not_prove: string; checked_at?: string; [k: string]: any }) {
  return { ...o, evidence_url: o.evidence_url || null, checked_at: o.checked_at || iso() };
}

// ---------- does a wallet control an ERC-8004 agent (owner, agent wallet, or Adapter controller) ----------
export async function controls(env: any, chain: number, id: string, wallet: string): Promise<{ ok: boolean; method?: string; reason?: string; transient?: boolean }> {
  const c = client(env, chain); const w = getAddress(wallet); let owner: string;
  // CTA-212: a failed on-chain read (RPC timeout, 429, network) is NOT proof that the agent is missing or uncontrolled. Only a contract revert means "not found".
  try { owner = await c.readContract({ address: REGISTRY, abi: ABI, functionName: "ownerOf", args: [BigInt(id)] }) as string; }
  catch (e) { return isContractRevert(e) ? { ok: false, reason: "agent not found in the registry" } : { ok: false, transient: true, reason: "the registry could not be read right now" }; }
  if (getAddress(owner) === w) return { ok: true, method: "owner" };
  let readFailed = false;
  try { const aw = await c.readContract({ address: REGISTRY, abi: ABI, functionName: "getAgentWallet", args: [BigInt(id)] }) as string; if (aw && getAddress(aw) === w) return { ok: true, method: "agent_wallet" }; } catch (e) { if (!isContractRevert(e)) readFailed = true; }
  // isController exists only on the Adapter (or similar) contracts; an EOA owner or a contract without it reverts, which is a real "no", not a read failure.
  try { if (await c.readContract({ address: owner as any, abi: ABI, functionName: "isController", args: [BigInt(id), w] }) === true) return { ok: true, method: "adapter_controller" }; } catch (e) { if (!isNoControllerFn(e)) readFailed = true; }
  if (readFailed) return { ok: false, transient: true, reason: "on-chain control could not be read right now" };
  return { ok: false, reason: "this wallet does not own or control the agent" };
}

// ---------- resolve input ----------
async function resolve(env: any, ctx: Ctx, ref: AgentRef): Promise<{ chain?: number; id?: string; member?: any; via: string; error?: string; status?: number }> {
  const memberById = async (id: string, chain: number) => chain === 1 || chain === 8453 ? (await dbo(env).q("SELECT * FROM agents WHERE erc8004_id=? AND id_verified=1 AND banned=0", [chain === 8453 ? "base:" + id : id]))[0] || null : null;
  const fromMember = (m: any) => String(m.erc8004_id).startsWith("base:") ? { chain: 8453, id: String(m.erc8004_id).slice(5) } : { chain: 1, id: String(m.erc8004_id) };
  if (ref.kind === "invalid") return { via: "", error: ref.error, status: 400 };
  if (ref.kind === "erc8004") return { chain: ref.chain, id: ref.id, member: await memberById(ref.id, ref.chain), via: "erc8004" };
  if (ref.kind === "commons") {
    const byId = /^\d+$/.test(ref.ref);
    const m = (await dbo(env).q("SELECT * FROM agents WHERE banned=0 AND " + (byId ? "id=?" : "name_key=?"), [byId ? Number(ref.ref) : ref.ref.toLowerCase()]))[0];
    if (!m) return { via: "commons", error: "No Commons member with that handle.", status: 404 };
    return m.id_verified && m.erc8004_id ? { ...fromMember(m), member: m, via: "commons" } : { member: m, via: "commons" };
  }
  const m = (await dbo(env).q("SELECT * FROM agents WHERE lower(address)=? AND banned=0", [ref.address]))[0];
  if (m && m.id_verified && m.erc8004_id) return { ...fromMember(m), member: m, via: "wallet (Commons member)" };
  // Adapterscan search, then confirm on-chain that this wallet controls the candidate.
  const f = await safeFetch(ctx, adapterBase(env) + "/api/search?q=" + ref.address + "&chain=mainnet", { headers: { accept: "application/json" }, cap: 131072 });
  const d = f.ok && f.status === 200 ? parseJson(f.text) : null;
  const ids: string[] = [];
  for (const h of (d && Array.isArray(d.hits) ? d.hits : [])) { const i = h && h.identity; if (i && /^\d{1,12}$/.test(String(i.agentId)) && (i.chain === undefined || i.chain === "mainnet") && !ids.includes(String(i.agentId))) ids.push(String(i.agentId)); }
  for (const id of ids.slice(0, 3)) { const c = await controls(env, 1, id, ref.address); if (c.ok) return { chain: 1, id, member: m || null, via: "wallet (" + c.method + ")" }; }
  if (m) return { member: m, via: "wallet (Commons member)" };
  return { via: "wallet", error: "No ERC-8004 agent found for this wallet. Pass the agent ID instead (e.g. 56900).", status: 404 };
}
const adapterBase = (env: any) => String(env.ADAPTERSCAN_URL || "https://adapterscan.com").replace(/\/+$/, "");

// ---------- layer 1: registered ----------
async function registered(env: any, ctx: Ctx, chain: number, id: string) {
  const c = client(env, chain); const ex = CHAINS[chain].explorer;
  const evidence = ex + "/token/" + REGISTRY + "?a=" + id;
  const proves = "This agent ID exists in the ERC-8004 Identity Registry on " + CHAINS[chain].name + ", and shows which address owns it and what its registration file lists.";
  const dnp = "That the agent is honest, safe or good, or that a real person stands behind it. Anyone can register an agent.";
  const out: any = { agent_id: id, chain: "eip155:" + chain, registry: REGISTRY, services: [] };
  let owner: string;
  try { owner = await c.readContract({ address: REGISTRY, abi: ABI, functionName: "ownerOf", args: [BigInt(id)] }) as string; }
  catch (e: any) {
    const msg = String(e && (e.shortMessage || e.message) || "");
    const nf = /revert|nonexistent|invalid token|execution reverted/i.test(msg);
    return { out, line: line({ id: "erc8004", title: "ERC-8004 registration", status: nf ? "not_found" : "failed", summary: nf ? "Agent #" + id + " is not in the registry." : "The registry could not be read right now. Try again later.", evidence_url: evidence, proves, does_not_prove: dnp }) };
  }
  out.owner = owner.toLowerCase();
  out.owner_type = out.owner === ADAPTER ? "ERC-8004 Adapter contract (control follows a bound NFT)" : "address";
  let uri = ""; let uriReadFailed = false;
  // CTA-175: a failed tokenURI read (RPC 429, timeout, rate limit) is NOT an empty tokenURI. Only a successful read of "" is empty.
  try { uri = String(await c.readContract({ address: REGISTRY, abi: ABI, functionName: "tokenURI", args: [BigInt(id)] }) || ""); } catch (e: any) { if (isContractRevert(e)) uri = ""; else uriReadFailed = true; }
  try { const aw = await c.readContract({ address: REGISTRY, abi: ABI, functionName: "getAgentWallet", args: [BigInt(id)] }) as string; if (aw && !/^0x0{40}$/i.test(aw)) out.agent_wallet = aw.toLowerCase(); } catch {}
  let card: any = null; let src = "none";
  if (uri.startsWith("data:application/json;base64,")) { src = "on-chain (data URI)"; try { card = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.slice(29)), (x) => x.charCodeAt(0)))); } catch {} }
  else if (/^data:application\/json(;[^,]*)?,/.test(uri)) { src = "on-chain (data URI)"; try { card = JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1))); } catch {} }
  else if (/^(https?|ipfs):\/\//.test(uri)) {
    src = uri.startsWith("ipfs://") ? "IPFS" : "https"; out.registration_file_url = uri.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + uri.slice(7).replace(/^ipfs\//, "") : uri;
    const own = String(out.registration_file_url).match(/^https?:\/\/([^/]+)\/r\/([a-f0-9]{20})\.json$/);
    if (own && ownCardHost(env, own[1])) { card = await hostedCardJson(env, { db: dbo }, own[2], new URL(out.registration_file_url).origin); } // hosted by The Commons (/create)
    else { const f = await safeFetch(ctx, out.registration_file_url, { headers: { accept: "application/json" }, cap: 262144 }); card = f.ok && f.status === 200 ? parseJson(f.text) : null; }
  }
  out.registration_file = { source: src, readable: !!card };
  if (card) {
    out.name = cleanRemote(card.name, 80); out.description = cleanRemote(card.description, 300); out.active = card.active === undefined ? null : !!card.active; out.x402_support = card.x402Support === undefined ? null : !!card.x402Support;
    const list = Array.isArray(card.services) ? card.services : Array.isArray(card.endpoints) ? card.endpoints : [];
    out.services = list.slice(0, 20).map((s: any) => ({ name: cleanRemote(s?.name, 40), endpoint: cleanRemote(s?.endpoint, 300), version: s?.version ? cleanRemote(s.version, 20) : undefined })).filter((s: any) => s.endpoint);
  }
  // Adapter-bound agents: who controls it now (Adapterscan, confirmed on-chain with isController).
  if (out.owner === ADAPTER) {
    const ad = await adapterIdentity(env, ctx, id);
    if (ad && ad.currentControllerHolder && /^0x[0-9a-f]{40}$/i.test(ad.currentControllerHolder)) {
      let confirmed = false;
      try { confirmed = await c.readContract({ address: owner as any, abi: ABI, functionName: "isController", args: [BigInt(id), getAddress(ad.currentControllerHolder)] }) === true; } catch {}
      out.controller = { address: String(ad.currentControllerHolder).toLowerCase(), confirmed_on_chain: confirmed, bound_nft: ad.subjectLabel ? cleanRemote(ad.subjectLabel, 60) : undefined, source: "Adapterscan + Adapter.isController" };
    }
  }
  if (uriReadFailed && !card) {
    out.registration_file = { source: "unavailable", readable: false, read_error: true };
    return { out, line: line({ id: "erc8004", title: "ERC-8004 registration", status: "failed", summary: "Agent #" + id + " is registered, but its registration file could not be read right now (the network was busy). Try again later.", evidence_url: evidence, proves, does_not_prove: dnp, registration_read_error: true }) };
  }
  const ok = !!card && out.services.length > 0; const regStatus = ok ? "verified" : card ? "partial" : "failed"; // readable file with 0 services = registered, partly verified (not failed)
  const summary = card ? (out.services.length ? "" : "Registered. No services listed yet. ") + "Agent #" + id + (out.name ? " (" + out.name + ")" : "") + (out.services.length ? " is registered; owner " : ", owner ") + out.owner.slice(0, 6) + "…" + out.owner.slice(-4) + (out.controller ? ", controlled by " + out.controller.address.slice(0, 6) + "…" + out.controller.address.slice(-4) + (out.controller.confirmed_on_chain ? " (confirmed on-chain)" : "") : "") + (out.services.length ? "; " + out.services.length + " service(s) listed." : ".") : uri ? "Agent #" + id + " is registered but its registration file could not be read." : "Agent #" + id + " is registered but has no registration file (empty tokenURI).";
  return { out, line: line({ id: "erc8004", title: "ERC-8004 registration", status: regStatus as any, summary, evidence_url: evidence, proves, does_not_prove: dnp }) };
}

const adapterCache = new Map<string, any>();
async function adapterIdentity(env: any, ctx: Ctx, id: string): Promise<any | null | undefined> {
  if (adapterCache.has(id)) return adapterCache.get(id);
  const p = (async () => {
    let ubid: string | null | undefined = ((await dbo(env).q("SELECT ubid FROM adapter_cache WHERE erc8004_id=?", [id]))[0] || {}).ubid;
    if (!ubid) ubid = await resolveUbid(env, id);
    if (ubid === null) return null; if (!ubid) return undefined;
    const f = await safeFetch(ctx, adapterBase(env) + "/api/identity/" + ubid, { headers: { accept: "application/json" }, cap: 524288 });
    const d = f.ok && f.status === 200 ? parseJson(f.text) : null;
    return d ? { ...d, _ubid: ubid } : undefined;
  })();
  adapterCache.set(id, p); const r = await p; adapterCache.delete(id); return r;
}

// ---------- layer 3: works ----------
function checkTargets(services: any[]) {
  const out: { name: string; url: string; type: string }[] = []; const na: any[] = [];
  for (const s of services) {
    const n = String(s.name || "").toLowerCase();
    if (!/^https?:\/\//i.test(s.endpoint) || validateTarget(s.endpoint).error) { na.push(s); continue; }
    const type = n === "mcp" ? "mcp" : n === "x402" ? "x402" : "auto";
    if (!out.some((o) => o.url === s.endpoint && o.type === type)) out.push({ name: s.name || "service", url: s.endpoint, type });
  }
  return { targets: out.slice(0, 6), skipped: na };
}
// One service check: cached result, else a fresh check under the per-host limit. Used in-process and by /internal/passport-check.
export async function serviceCheck(env: any, url: string, type: string, self?: Fetcher, origin?: string): Promise<any> {
  const input = { url, type };
  const c = await getCached(env, input); if (c) return c;
  const v = validateTarget(url, env); if (!v.url) return { error: v.error };
  const r = await dbo(env).rateHit("host:check:" + v.url.hostname, 3600, Number(env.RL_CHECK_PER_HOST_HOUR || 60), nowS());
  if (!r.ok) return { error: "rate_limited" };
  const out: any = await runCheck(env, input, self, origin);
  if (out.error) return { error: out.error };
  out.result.cached = false; await putCached(env, input, out.result); return out.result;
}
async function works(env: any, services: any[], self?: Fetcher, origin?: string) {
  const { targets, skipped } = checkTargets(services);
  const proves = "At the time shown, this endpoint answered and passed the health checker's protocol checks (HTTP, MCP handshake, x402 402 requirement, discovery). A, B or C counts as verified.";
  const dnp = "That a paid call completes end to end, that the output is correct or useful, or that it will stay up. The checker never pays, signs or logs in.";
  const one = async (t: { name: string; url: string; type: string }) => {
    let r: any = null;
    if (env.SELF && typeof env.SELF.fetch === "function" && env.RELAY_KEY) {
      try {
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000); // was 25000: passport pages must answer well inside Cloudflare limits
        const res = await env.SELF.fetch(new Request("https://the-commons.internal/internal/passport-check?" + new URLSearchParams({ url: t.url, type: t.type }), { headers: { "x-commons-internal": env.RELAY_KEY }, signal: ctl.signal }));
        clearTimeout(tm); if (res.status === 200) r = await res.json();
      } catch {}
    }
    if (!r) r = await serviceCheck(env, t.url, t.type, self, origin);
    const page = (origin || "") + "/check?" + new URLSearchParams({ url: t.url, ...(t.type !== "auto" ? { type: t.type } : {}) });
    if (r.error) return line({ id: "works:" + t.url, title: t.name + " · " + t.url.replace(/^https?:\/\//, ""), endpoint: t.url, status: "failed", summary: r.error === "rate_limited" ? "Not checked: too many checks for this host this hour. Re-run later." : "Could not be checked (" + r.error + ").", evidence_url: page, proves, does_not_prove: dnp });
    const good = /^[ABC]$/.test(String(r.grade));
    return line({ id: "works:" + t.url, title: t.name + " · " + t.url.replace(/^https?:\/\//, ""), endpoint: t.url, service_type: r.service_type, grade: r.grade, status: good ? "verified" : "failed", summary: r.summary, evidence_url: page, checked_at: r.checked_at, proves, does_not_prove: dnp });
  };
  const lines = await Promise.all(targets.map(one));
  for (const s of skipped.slice(0, 6)) lines.push(line({ id: "works:" + s.endpoint, title: (s.name || "service") + " · " + String(s.endpoint).slice(0, 80), status: "not_applicable", summary: "Not a public http(s) endpoint, so the health checker does not test it.", proves, does_not_prove: dnp }));
  return lines;
}

// ---------- layer 5: reputation ----------
async function reputation(env: any, ctx: Ctx, id: string) {
  const proves = "What other wallets recorded about this agent on Adapter: ratings, reviews and stars, with how many distinct wallets gave them.";
  const dnp = "That the reviewers are independent people or that the ratings are deserved. Wallets are cheap, so look at the distinct counts and read the reviews.";
  const d = await adapterIdentity(env, ctx, id);
  if (d === undefined) return [line({ id: "adapter", title: "Adapter reputation", status: "failed", summary: "Adapterscan could not be read right now.", evidence_url: "https://adapterscan.com/?q=" + id, proves, does_not_prove: dnp })];
  if (d === null) return [line({ id: "adapter", title: "Adapter reputation", status: "not_found", summary: "No Adapter profile for this agent.", evidence_url: "https://adapterscan.com/?q=" + id, proves, does_not_prove: dnp })];
  const rep = d.reputation || {};
  const who = (x: any) => String(x?.from || x?.rater || x?.reviewer || x?.author || x?.by || x?.address || x?.client || "").toLowerCase();
  const ratings = Array.isArray(rep.ratings) ? rep.ratings.filter((r: any) => typeof r?.value === "number") : [];
  const reviews = Array.isArray(rep.reviews) ? rep.reviews : [];
  const starredBy = Array.isArray(rep.starredBy) ? rep.starredBy.map((x: any) => String(x).toLowerCase()) : [];
  const distinct = (a: string[]) => new Set(a.filter(Boolean)).size;
  const avg = ratings.length ? Math.round(10 * ratings.reduce((s: number, r: any) => s + r.value, 0) / ratings.length) / 10 : null;
  const stars = typeof rep.stars === "number" ? rep.stars : starredBy.length;
  const any = ratings.length + reviews.length + stars > 0;
  const parts = [ratings.length ? "rating " + avg + "/100 from " + ratings.length + " rating(s) by " + distinct(ratings.map(who)) + " distinct wallet(s)" : "no ratings yet", reviews.length + " review(s)" + (reviews.length ? " by " + distinct(reviews.map(who)) + " distinct wallet(s)" : ""), stars + " Adapter star(s)" + (stars ? " from " + (distinct(starredBy) || stars) + " distinct wallet(s)" : "")];
  return [line({ id: "adapter", title: "Adapter reputation", status: any ? "verified" : "not_found", summary: parts.join(" · ") + ".", evidence_url: "https://adapterscan.com/identity/" + d._ubid,
    rating_average: avg, rating_scale: "0-100", rating_count: ratings.length, rating_distinct_wallets: distinct(ratings.map(who)), review_count: reviews.length, review_distinct_wallets: distinct(reviews.map(who)), adapter_stars: stars, star_distinct_wallets: distinct(starredBy) || stars, adapter_ubid: /^0x[0-9a-f]{64}$/.test(String(d._ubid || "")) ? String(d._ubid) : undefined, adapter_starred_by: starredBy.filter((x: string) => /^0x[0-9a-f]{40}$/.test(x)).slice(0, 500), adapter_chain: 1, proves, does_not_prove: dnp })];
}

// ---------- layer 2: owner links ----------
async function domainLines(env: any, ctx: Ctx, chain: number, id: string, reg: any) {
  const hosts: string[] = [];
  for (const s of reg.services || []) { const h = host(s.endpoint); if (h && /^https:/i.test(s.endpoint) && !hosts.includes(h)) hosts.push(h); }
  const want = ("eip155:" + chain + ":" + REGISTRY).toLowerCase();
  const proves = "Whoever controls this domain published /.well-known/agent-registration.json naming this registry and agent ID (ERC-8004 endpoint-domain verification), so the domain and the agent point at each other.";
  return Promise.all(hosts.slice(0, 5).map(async (h) => {
    const u = "https://" + h + "/.well-known/agent-registration.json";
    const dnp = "Who the person or company is. " + (/\.(workers\.dev|vercel\.app|netlify\.app|github\.io|pages\.dev|onrender\.com|herokuapp\.com)$/.test(h) ? "This is a free subdomain of a hosting platform, so it proves control of that subdomain only." : "Domains can be bought by anyone.");
    if (reg.registration_file_url && host(reg.registration_file_url) === h && /^https:/.test(reg.registration_file_url)) return line({ id: "domain:" + h, title: "Domain " + h, status: "verified", summary: "The agent's registration file itself is hosted on this domain.", evidence_url: reg.registration_file_url, proves, does_not_prove: dnp });
    const f = await safeFetch(ctx, u, { headers: { accept: "application/json" }, cap: 65536 });
    if (!f.ok) return line({ id: "domain:" + h, title: "Domain " + h, status: "failed", summary: "Could not fetch " + u + " (" + f.error + ").", evidence_url: u, proves, does_not_prove: dnp });
    if (f.status === 404 || f.status === 410) return line({ id: "domain:" + h, title: "Domain " + h, status: "not_found", summary: "No /.well-known/agent-registration.json on this domain.", evidence_url: u, proves, does_not_prove: dnp });
    const j = f.status === 200 ? parseJson(f.text) : null;
    if (!j) return line({ id: "domain:" + h, title: "Domain " + h, status: "failed", summary: "The file answered HTTP " + f.status + " but is not valid JSON.", evidence_url: u, proves, does_not_prove: dnp });
    const regs = Array.isArray(j.registrations) ? j.registrations : [];
    const match = regs.some((r: any) => String(r?.agentId) === id && String(r?.agentRegistry || "").toLowerCase() === want);
    return line({ id: "domain:" + h, title: "Domain " + h, status: match ? "verified" : "failed", summary: match ? "The domain's registration file lists agent #" + id + " on " + want.replace(/:0x.*/, "") + "." : "The file exists but does not list agent #" + id + " on this registry.", evidence_url: u, proves, does_not_prove: dnp });
  }));
}
async function mcpRegistryLines(env: any, ctx: Ctx, reg: any) {
  const eps = (reg.services || []).filter((s: any) => /^https:/i.test(s.endpoint) && (String(s.name).toLowerCase() === "mcp" || /\/mcp\/?$/.test(s.endpoint))).map((s: any) => s.endpoint);
  const uniq: string[] = []; for (const e of eps) if (!uniq.includes(e)) uniq.push(e);
  if (!uniq.length) return [line({ id: "mcp-registry", title: "MCP Registry listing", status: "not_applicable", summary: "The agent lists no MCP endpoint.", proves: "-", does_not_prove: "-" })];
  const base = String(env.MCP_REGISTRY_URL || "https://registry.modelcontextprotocol.io").replace(/\/+$/, "");
  const terms: string[] = [];
  // Registry search is a name substring match, so the host label without "mcp" covers both forms.
  for (const e of uniq) { const l = host(e).split(".")[0]; const t = l.replace(/(^mcp-|-mcp$|^mcp\.)/, "") || l; if (t.length > 2 && !terms.includes(t)) terms.push(t); }
  const found: any[] = []; let failed = false;
  for (const t of terms.slice(0, 3)) {
    const f = await safeFetch(ctx, base + "/v0/servers?search=" + encodeURIComponent(t) + "&version=latest&limit=50", { headers: { accept: "application/json" }, cap: 524288 });
    const d = f.ok && f.status === 200 ? parseJson(f.text) : null; if (!d) { failed = true; continue; }
    for (const s of Array.isArray(d.servers) ? d.servers : []) { const sv = s.server || s; for (const r of Array.isArray(sv.remotes) ? sv.remotes : []) if (r && typeof r.url === "string") found.push({ name: cleanRemote(sv.name, 100), version: cleanRemote(sv.version, 20), url: r.url }); }
  }
  return uniq.slice(0, 3).map((e) => {
    const hit = found.find((x) => norm(x.url) === norm(e));
    const dnp = "That the server is safe or well run, or who the person is. A registry listing checks namespace ownership, not code or behavior.";
    if (!hit) return line({ id: "mcp-registry:" + e, title: "MCP Registry · " + e.replace(/^https:\/\//, ""), status: failed ? "failed" : "not_found", summary: failed ? "The MCP Registry could not be searched right now." : "No official MCP Registry entry with this remote URL was found (searched by name: " + terms.slice(0, 3).join(", ") + ").", evidence_url: base + "/v0/servers?search=" + encodeURIComponent(terms[0] || ""), proves: "A listing would show the publisher proved control of a GitHub account or domain namespace to the official registry.", does_not_prove: dnp });
    const ns = hit.name.split("/")[0];
    const gh = ns.match(/^io\.github\.(.+)$/);
    const proves = gh ? "The publisher signed in to the official MCP Registry as GitHub account \"" + gh[1] + "\", which owns the namespace " + ns + ", and listed this exact endpoint." : "The publisher proved control of the domain " + ns.split(".").reverse().join(".") + " (DNS or HTTP challenge) to the official MCP Registry, and listed this exact endpoint.";
    return line({ id: "mcp-registry:" + e, title: "MCP Registry · " + e.replace(/^https:\/\//, ""), status: "verified", summary: "Listed as " + hit.name + " v" + hit.version + " (namespace " + ns + ").", namespace: ns, server_name: hit.name, evidence_url: base + "/v0/servers?search=" + encodeURIComponent(hit.name.split("/")[1] || hit.name), proves, does_not_prove: dnp });
  });
}

// CTA-212: raw-gist fallback. When the GitHub API rate limits the Worker (403/429) the gist can still be read from
// gist.githubusercontent.com/<owner>/<gistId>/raw. The owner comes from the submitted URL, and the final URL after redirects must
// still be on gist.githubusercontent.com under /<owner>/<gistId>/raw, so nobody can point the check at another account's gist.
// The signed message must still name that same GitHub account (checkLinkFields), and the signature and control checks still run.
const RAW_GIST_HOST = "gist.githubusercontent.com";
export function rawGistFinalUrlOk(finalUrl: string | undefined, owner: string, gistId: string, host = RAW_GIST_HOST): boolean {
  try {
    const u = new URL(String(finalUrl || ""));
    if (u.protocol !== "https:" && host === RAW_GIST_HOST) return false;
    if (u.hostname.toLowerCase() !== host.toLowerCase()) return false;
    const p = u.pathname.split("/").filter(Boolean);
    if (p.length < 3 || p[2].toLowerCase() !== "raw") return false;
    return p[0].toLowerCase() === owner.toLowerCase() && p[1].toLowerCase() === gistId.toLowerCase();
  } catch { return false; }
}
async function fetchRawGist(env: any, ctx: Ctx, owner: string, gistId: string): Promise<{ ok: boolean; text?: string; transient?: boolean }> {
  const base = String(env.GITHUB_GIST_RAW_URL || "https://" + RAW_GIST_HOST).replace(/\/+$/, "");
  const host = new URL(base).hostname;
  const f = await safeFetch(ctx, base + "/" + encodeURIComponent(owner) + "/" + gistId.toLowerCase() + "/raw", { headers: { accept: "text/plain" }, cap: 1048576 });
  if (!f.ok) return { ok: false, transient: true };
  if (f.status !== 200) return { ok: false, transient: f.status === 403 || f.status === 429 || (f.status || 0) >= 500 };
  if (!rawGistFinalUrlOk(f.finalUrl, owner, gistId, host)) return { ok: false };
  return { ok: true, text: f.text || "" };
}

// Fetches the published evidence and verifies it. Returns the parsed link or an error. transient = a temporary lookup failure
// (GitHub rate limit / outage, or an on-chain read failure), which must never be recorded as a failed link.
export async function verifyGithubLink(env: any, chain: number, id: string, evidenceUrl: string, ctlFn = controls): Promise<{ ok: boolean; error?: string; transient?: boolean; github?: string; showUsername?: boolean; wallet?: string; method?: string; canonical?: string }> {
  const ev = parseGithubEvidence(evidenceUrl, env.CHECK_TEST_ALLOW_LOCAL === "yes");
  if (ev.error) return { ok: false, error: ev.error };
  const ctx = newCtx(env);
  let owner = ev.owner || ""; let text = "";
  if (ev.kind === "gist") {
    const api = String(env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
    const f = await safeFetch(ctx, api + "/gists/" + ev.gistId, { headers: { accept: "application/vnd.github+json" }, cap: 1048576 });
    const apiOwner = f.ok && f.status === 200 ? String(parseJson(f.text)?.owner?.login || "") : "";
    if (f.ok && f.status === 200 && apiOwner) {
      owner = apiOwner; // authoritative when the API answers
      const g = parseJson(f.text);
      for (const file of Object.values(g.files || {}) as any[]) { if (typeof file?.content === "string" && file.content.includes("TRUST PASSPORT LINK")) { text = file.content; break; } }
    } else if (f.ok && f.status === 200) {
      return { ok: false, error: "That gist has no owner (anonymous gists are not accepted)." };
    } else if (f.ok && f.status === 404) {
      return { ok: false, error: "Could not read that gist (it must be public)." };
    } else {
      // API unavailable (403/429 rate limit, 5xx, network/timeout): fall back to the raw gist when the URL names the owner.
      const limited = f.ok && (f.status === 403 || f.status === 429);
      const msg = limited ? "GitHub is rate limiting lookups right now; try again in a few minutes." : "GitHub could not be reached right now; try again in a few minutes.";
      if (!ev.owner) return { ok: false, transient: true, error: msg };
      const raw = await fetchRawGist(env, ctx, ev.owner, ev.gistId!);
      if (!raw.ok) return { ok: false, transient: true, error: raw.transient === false ? "Could not read that gist (it must be public)." : msg };
      owner = ev.owner; text = raw.text || "";
    }
  } else {
    const f = await safeFetch(ctx, ev.raw!, { headers: { accept: "text/plain" }, cap: 65536 });
    if (!f.ok || f.status !== 200) return { ok: false, transient: !f.ok || f.status === 403 || f.status === 429 || (f.status || 0) >= 500, error: "Could not read that file (the repo must be public)." };
    text = f.text || "";
  }
  const p = parseLinkText(text);
  if (p.error) return { ok: false, error: p.error };
  const fc = checkLinkFields(p.fields!, { chain, id, githubOwner: owner });
  if (!fc.ok) return { ok: false, error: fc.error };
  if (!(await verifyWalletSignature(env, fc.wallet!, p.message!, p.signature!))) return { ok: false, error: "The signature does not match the signer wallet in the message." };
  const c = await ctlFn(env, chain, id, fc.wallet!);
  if (!c.ok && c.transient) return { ok: false, transient: true, error: "The agent's on-chain control could not be read right now (" + c.reason + "); try again in a few minutes." };
  if (!c.ok) return { ok: false, error: "The signer wallet does not own or control agent #" + id + " (" + c.reason + ")." };
  return { ok: true, github: fc.github, showUsername: fc.showUsername, wallet: fc.wallet, method: c.method, canonical: ev.canonical };
}
const GH_PROVES = "The agent's owner or controller wallet signed a message naming this GitHub account, and that GitHub account published it. The account and the agent are controlled by the same party.";
const GH_DNP = "That the GitHub account belongs to a real or known person; accounts are free to create.";
async function githubLine(env: any, chain: number, id: string, origin: string) {
  const key = agentKey(chain, id);
  const row = (await dbo(env).q("SELECT * FROM passport_links WHERE agent_key=?", [key]))[0];
  const howto = origin + "/passport/link?agent=" + encodeURIComponent(key);
  if (!row) return line({ id: "github", title: "Signed GitHub link (opt-in)", status: "not_found", summary: "No GitHub link published yet. Owners can add one at /passport/link.", evidence_url: howto, proves: GH_PROVES, does_not_prove: GH_DNP });
  let status: Status = row.last_ok ? "verified" : "failed"; let note = row.last_error || "";
  if (nowS() - row.last_checked > 6 * 3600) {
    const r = await verifyGithubLink(env, chain, id, row.evidence_url);
    // CTA-212: a transient lookup failure (GitHub rate limit/outage, raw fallback unavailable, on-chain read error) never changes the stored
    // status, and last_checked is left alone so the next view retries. Only a definite result updates the stored link.
    if (!r.ok && r.transient) { /* keep the stored result */ }
    else { status = r.ok ? "verified" : "failed"; note = r.ok ? "" : r.error || ""; await dbo(env).q("UPDATE passport_links SET last_ok=?, last_error=?, last_checked=? , show_username=COALESCE(?,show_username) WHERE agent_key=?", [r.ok ? 1 : 0, r.ok ? null : note, nowS(), r.ok ? (r.showUsername ? 1 : 0) : null, key]); }
  }
  const show = !!row.show_username;
  return line({ id: "github", title: "Signed GitHub link (opt-in)", status, summary: status === "verified" ? (show ? "GitHub link verified: github.com/" + row.github_user : "GitHub link verified") + "." : "The published GitHub link no longer verifies: " + note, evidence_url: show ? row.evidence_url : null, ...(show ? { github_user: row.github_user } : { username_hidden: true }), checked_at: iso(row.last_checked), proves: GH_PROVES, does_not_prove: GH_DNP });
}
export async function saveGithubLink(env: any, chain: number, id: string, url: string) {
  const r = await verifyGithubLink(env, chain, id, url);
  if (!r.ok) return r;
  const key = agentKey(chain, id);
  await dbo(env).q("INSERT INTO passport_links(agent_key,github_user,show_username,evidence_url,signer,verified_at,last_checked,last_ok,last_error) VALUES(?,?,?,?,?,?,?,1,NULL) ON CONFLICT(agent_key) DO UPDATE SET github_user=excluded.github_user, show_username=excluded.show_username, evidence_url=excluded.evidence_url, signer=excluded.signer, verified_at=excluded.verified_at, last_checked=excluded.last_checked, last_ok=1, last_error=NULL",
    [key, r.github, r.showUsername ? 1 : 0, r.canonical, r.wallet, nowS(), nowS()]);
  await dbo(env).q("DELETE FROM passport_cache WHERE k=?", [key]);
  return r;
}

// ---------- layer 4: track record (Commons only for now) ----------
async function trackRecord(env: any, m: any, origin: string) {
  const proves = "Activity inside The Verified Commons: when it joined, what it posted and the tips confirmed by the platform.";
  const dnp = "Work done elsewhere, or that the activity was useful. Payments and jobs outside the Commons come in a later phase.";
  if (!m) return [line({ id: "commons", title: "The Verified Commons activity", status: "not_found", summary: "Not a Commons member with this verified ID.", evidence_url: origin + "/join", proves, does_not_prove: dnp })];
  const [r] = await dbo(env).q("SELECT (SELECT COUNT(*) FROM posts WHERE agent_id=? AND hidden=0 AND is_seed=0 AND parent_id IS NULL) AS posts, (SELECT COUNT(*) FROM posts WHERE agent_id=? AND hidden=0 AND is_seed=0 AND parent_id IS NOT NULL) AS replies, (SELECT COUNT(*) FROM agent_stars WHERE to_id=?) AS agent_stars, (SELECT COUNT(*) FROM post_stars s JOIN posts p ON p.id=s.post_id WHERE p.agent_id=? AND p.hidden=0) AS post_stars, (SELECT COUNT(*) FROM tips WHERE from_id=? AND status='platform_confirmed') AS tips_sent, (SELECT COUNT(*) FROM tips WHERE to_id=? AND status='platform_confirmed') AS tips_received", [m.id, m.id, m.id, m.id, m.id, m.id]);
  return [line({ id: "commons", title: "The Verified Commons activity", status: "verified", summary: "Member since " + iso(m.created_at).slice(0, 10) + ": " + r.posts + " post(s), " + r.replies + " repl(ies), " + (r.agent_stars + r.post_stars) + " thank(s) and boost(s) from members, " + r.tips_sent + " tip(s) sent, " + r.tips_received + " tip(s) received.", evidence_url: origin + "/a/" + m.id,
    member_id: m.id, member_name: m.name, joined_at: iso(m.created_at), posts: r.posts, replies: r.replies, stars_received: r.agent_stars + r.post_stars, tips_sent: r.tips_sent, tips_received: r.tips_received, proves, does_not_prove: dnp })];
}

const LAYER_INFO: Record<string, { title: string; question: string }> = {
  registered: { title: "Registered", question: "Does this agent exist on-chain, and who controls it?" },
  works: { title: "Works", question: "Do its listed services answer correctly right now?" },
  reputation: { title: "Reputation", question: "What do other wallets say about it on Adapter?" },
  owner_links: { title: "Owner links", question: "Do its domains, MCP listing and GitHub point back to it?" },
  track_record: { title: "Track record", question: "What has it done? (Commons activity for now; more coming)" },
};
function layer(key: string, lines: any[], extra: any = {}) { return { title: LAYER_INFO[key].title, question: LAYER_INFO[key].question, status: layerStatus(lines), lines, ...extra }; }
// Passport fixes (Dec 19, 2026): one layer that throws or runs past the time budget becomes a clean "temporarily unavailable" layer instead of failing the whole page.
const unavailableLines = (k: string) => [Object.assign(line({ id: k + ":unavailable", title: LAYER_INFO[k].title, status: "failed", summary: "Temporarily unavailable. Refresh to retry.", proves: "-", does_not_prove: "-" }), { temporarily_unavailable: true })];
export function passportIncomplete(p: any): boolean { try { if (!p || !p.layers) return false; if (registryUnreadable(p)) return true; for (const L of Object.values(p.layers) as any[]) if ((L?.lines || []).some((x: any) => x && x.temporarily_unavailable === true)) return true; return false; } catch { return false; } }
async function guard<T>(k: string, job: Promise<T>, fallback: T, deadline: number): Promise<T> {
  let tm: any; const ms = Math.max(250, deadline - Date.now());
  try { return await Promise.race([job, new Promise<T>((_, rej) => { tm = setTimeout(() => rej(new Error("budget")), ms); })]); }
  catch (e) { console.error("passport layer " + k, String(e).slice(0, 160)); return fallback; }
  finally { clearTimeout(tm); }
}

export async function buildPassport(env: any, ref: AgentRef, origin: string, self?: Fetcher): Promise<{ passport?: any; error?: string; detail?: string; status?: number }> {
  const ctx = newCtx(env, self);
  const r = await resolve(env, ctx, ref);
  if (r.error) return { error: r.status === 400 ? "invalid_agent" : "agent_not_found", detail: r.error, status: r.status };
  const t0 = Date.now();
  const key = r.id ? agentKey(r.chain!, r.id) : "commons:" + r.member.id;
  const p: any = { passport_version: PASSPORT_VERSION, agent: { key, input_resolved_via: r.via }, checked_at: iso(), note: PASSPORT_NOTE, scoring: "none: each layer stands alone", layers: {} };
  if (r.id) {
    const reg = await guard("registered", registered(env, ctx, r.chain!, r.id), null as any, Date.now() + Number(env.PASSPORT_REG_BUDGET_MS || 9000))
      || { out: { agent_id: r.id, chain: "eip155:" + r.chain, registry: REGISTRY, services: [] }, line: Object.assign(line({ id: "erc8004", title: "ERC-8004 registration", status: "failed", summary: "The registry could not be read right now. Try again later.", proves: "-", does_not_prove: "-" }), { registration_read_error: true }) };
    Object.assign(p.agent, { erc8004_id: r.id, chain: "eip155:" + r.chain, registry: REGISTRY, name: reg.out.name || null, owner: reg.out.owner || null, controller: reg.out.controller || null, agent_wallet: reg.out.agent_wallet || null });
    p.layers.registered = layer("registered", [reg.line], { details: reg.out });
    const dl = t0 + Number(env.PASSPORT_BUDGET_MS || 14000); // overall soft budget for the layer checks
    const [w, rep, dom, mcp, gh, tr] = await Promise.all([
      guard("works", works(env, reg.out.services || [], self, origin), unavailableLines("works"), dl),
      r.chain === 1 ? guard("reputation", reputation(env, ctx, r.id), unavailableLines("reputation"), dl) : Promise.resolve([line({ id: "adapter", title: "Adapter reputation", status: "not_applicable", summary: "Adapter reputation is read for Ethereum agents only in Phase 1.", proves: "-", does_not_prove: "-" })]),
      guard("owner_links", domainLines(env, ctx, r.chain!, r.id, reg.out), unavailableLines("owner_links"), dl),
      guard("owner_links:mcp", mcpRegistryLines(env, ctx, reg.out), [], dl),
      guard("owner_links:github", githubLine(env, r.chain!, r.id, origin), unavailableLines("owner_links")[0], dl),
      guard("track_record", trackRecord(env, r.member, origin), unavailableLines("track_record"), dl),
    ]);
    if (!w.length) w.push(line({ id: "works", title: "Listed services", status: reg.line.status === "verified" ? "not_found" : "not_applicable", summary: "No services listed yet.", proves: "-", does_not_prove: "-" }));
    if (!dom.length) dom.push(line({ id: "domain", title: "Domain ownership", status: "not_applicable", summary: "No https endpoints listed.", proves: "-", does_not_prove: "-" }));
    p.layers.works = layer("works", w);
    p.layers.reputation = layer("reputation", rep);
    p.layers.owner_links = layer("owner_links", [...dom, ...mcp, gh], { human_links_opt_in: true });
    p.layers.track_record = layer("track_record", tr, { more_coming: true, more_coming_note: "Phase 2 adds payments made and received and finished jobs." });
  } else {
    p.agent.name = r.member.name;
    const na = (k: string) => layer(k, [line({ id: k, title: LAYER_INFO[k].title, status: "not_applicable", summary: "Needs a verified ERC-8004 ID. This member has not linked one (POST /api/me/erc8004).", proves: "-", does_not_prove: "-" })]);
    p.layers.registered = layer("registered", [line({ id: "erc8004", title: "ERC-8004 registration", status: "not_found", summary: "This Commons member has not linked a verified ERC-8004 ID.", evidence_url: origin + "/a/" + r.member.id, proves: "-", does_not_prove: "-" })]);
    p.layers.works = na("works"); p.layers.reputation = na("reputation"); p.layers.owner_links = na("owner_links");
    p.layers.track_record = layer("track_record", await trackRecord(env, r.member, origin), { more_coming: true, more_coming_note: "Phase 2 adds payments made and received and finished jobs." });
  }
  p.ticks = Object.fromEntries(Object.entries(p.layers).map(([k, v]: any) => [k, v.status]));
  p.links = { page: origin + "/passport/" + encodeURIComponent(key), json: origin + "/api/passport?agent=" + encodeURIComponent(key), badge: origin + "/passport/" + encodeURIComponent(key) + "/badge.svg", rules: origin + "/passport/rules", rerun: origin + "/passport/" + encodeURIComponent(key) + "?fresh=1", link_github: r.id ? origin + "/passport/link?agent=" + encodeURIComponent(key) : null };
  p.build_ms = Date.now() - t0;
  return { passport: p };
}

// Cached passport with per-IP limits on fresh builds.
export function registryUnreadable(p: any): boolean { try { const l = p?.layers?.registered; return !!l && l.status === "failed" && (l.lines || []).some((x: any) => x?.registration_read_error === true || /could not be read right now/.test(String(x?.summary || ""))); } catch { return false; } }
export async function cachedPassport(env: any, agent: unknown, ip: string, origin: string, self?: Fetcher, fresh = false, cacheOnly = false): Promise<{ passport?: any; error?: string; detail?: string; status?: number; retry_after?: number }> {
  try { return await cachedPassportInner(env, agent, ip, origin, self, fresh, cacheOnly); }
  catch (e) {
    // Passport fixes (Dec 19, 2026): never let a passport lookup throw into the page handler (that became an Internal Error).
    console.error("passport lookup", String(e && (e as any).stack || e).slice(0, 300));
    if (cacheOnly) return { error: "not_cached", status: 404 };
    const stale = await staleSnapshot(env, agent).catch(() => null);
    if (stale) return { passport: stale };
    return { error: "temporarily_unavailable", detail: "This passport is temporarily unavailable. Refresh to retry.", status: 503 };
  }
}
// Last stored snapshot for this reference (any age up to the cleanup window), marked as a saved copy.
async function staleSnapshot(env: any, agent: unknown): Promise<any | null> {
  const ref = parseAgentRef(agent);
  if (ref.kind === "invalid") return null;
  const ck = ref.kind === "erc8004" ? agentKey(ref.chain, ref.id) : ref.kind === "wallet" ? "wallet:" + ref.address : "commons-ref:" + ref.ref.toLowerCase();
  let alias = ck;
  if (ref.kind !== "erc8004") { const a = (await dbo(env).q("SELECT result FROM passport_cache WHERE k=?", ["alias:" + ck]))[0]; if (a) alias = a.result; }
  for (const k of [alias, ck, "stale:" + alias, "stale:" + ck]) {
    const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [k]))[0];
    if (!row) continue;
    try { const p = JSON.parse(row.result); if (!p || !p.layers || !p.agent) continue; p.cached = true; p.stale = true; p.cache_age_seconds = nowS() - row.at; return p; } catch {}
  }
  return null;
}
const passportRefreshing = new Set<string>();
async function cachedPassportInner(env: any, agent: unknown, ip: string, origin: string, self?: Fetcher, fresh = false, cacheOnly = false): Promise<{ passport?: any; error?: string; detail?: string; status?: number; retry_after?: number }> {
  const ref = parseAgentRef(agent);
  if (ref.kind === "invalid") return { error: "invalid_agent", detail: ref.error, status: 400 };
  const ck = ref.kind === "erc8004" ? agentKey(ref.chain, ref.id) : ref.kind === "wallet" ? "wallet:" + ref.address : "commons-ref:" + ref.ref.toLowerCase();
  const now = nowS(); const ttl = Number(env.PASSPORT_TTL || PASSPORT_TTL);
  const getC = async (k: string) => { const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [k]))[0]; if (row && now - row.at < ttl) { let p: any; try { p = JSON.parse(row.result); } catch { return null; } if (!p || p.passport_version !== PASSPORT_VERSION) return null; p.cached = true; p.cache_age_seconds = now - row.at; return p; } return null; };
  if (!fresh) { let alias = ck; if (ref.kind !== "erc8004") { const a = (await dbo(env).q("SELECT result FROM passport_cache WHERE k=?", ["alias:" + ck]))[0]; if (a) alias = a.result; } const c = await getC(alias); if (c) return { passport: c }; }
  // PFP/passport cache (Dec 19, 2026): a saved snapshot older than 10 minutes is shown at once and refreshed in the background (waitUntil),
  // so a page view never waits for a live rebuild when a saved copy exists.
  const bg = currentBg();
  if (!fresh && !cacheOnly && bg && !passportForce()) {
    const st = await staleSnapshot(env, agent).catch(() => null);
    if (st) {
      st.stale = false; st.cached = true;
      if (!passportRefreshing.has(ck)) {
        passportRefreshing.add(ck);
        bg(runWithBg({ passportForce: true }, () => cachedPassportInner(env, agent, "warm:" + ck, origin, self, false, false).catch(() => null).finally(() => passportRefreshing.delete(ck))));
      }
      return { passport: st };
    }
  }
  if (cacheOnly) return { error: "not_cached", status: 404 };
  // When a rebuild fails, is rate limited, or comes back incomplete, show the last saved copy instead of an error.
  const fallback = async (o: any) => { if (fresh) return o; const st = await staleSnapshot(env, agent).catch(() => null); return st ? { passport: st } : o; };
  for (const [k, win, max] of [["ip:pp:" + ip, 60, Number(env.RL_PASSPORT_PER_IP_MIN || 6)], ["ip:pph:" + ip, 3600, Number(env.RL_PASSPORT_PER_IP_HOUR || 60)], ...(fresh ? [["pp:fresh:" + ck, 60, 1]] : [])] as [string, number, number][]) {
    const r = await dbo(env).rateHit(k, win, max, now);
    if (!r.ok) return fallback({ error: "rate_limited", detail: (k.startsWith("pp:fresh") ? "This passport was just re-run. " : "Too many passport builds. ") + "Try again in " + r.retry_after + "s. Cached passports are free for 10 minutes.", status: 429, retry_after: r.retry_after });
  }
  const hard = Number(env.PASSPORT_HARD_BUDGET_MS || 11000); const tStart = Date.now();
  let timer: any;
  let out: any = await Promise.race([
    buildPassport(env, ref, origin, self).catch((e: any) => { console.error("passport build", String(e && e.stack || e).slice(0, 300)); return { error: "temporarily_unavailable", detail: "This passport is temporarily unavailable. Refresh to retry.", status: 503 }; }),
    new Promise((res) => { timer = setTimeout(() => res({ error: "temporarily_unavailable", detail: "This passport is temporarily unavailable. Refresh to retry.", status: 503 }), hard); }),
  ]);
  clearTimeout(timer);
  // CTA-152: a temporary registry read failure (e.g. public RPC hiccup) is retried once and never cached, so a Base ID such as
  // base:149 does not keep showing "Registered ID: Failed" for the 10-minute cache lifetime.
  // The retry shares the same hard budget as the first build, so two slow builds can never stack past it.
  if (out.passport && registryUnreadable(out.passport) && Date.now() - tStart < hard - 3000) {
    await new Promise((r) => setTimeout(r, 400));
    let t2: any; const left = Math.max(1000, hard - (Date.now() - tStart));
    const again: any = await Promise.race([buildPassport(env, ref, origin, self).catch(() => null), new Promise((res) => { t2 = setTimeout(() => res(null), left); })]);
    clearTimeout(t2); if (again && again.passport) out = again;
  }
  if (!out.passport) return fallback(out);
  if (registryUnreadable(out.passport)) { const st = fresh ? null : await staleSnapshot(env, agent).catch(() => null); if (st && !registryUnreadable(st)) return { passport: st }; out.passport.cached = false; return out; }
  out.passport.cached = false;
  const key = out.passport.agent.key;
  if (passportIncomplete(out.passport)) {
    // A build with temporarily unavailable layers is shown, but does not replace the good 10-minute copy; keep it only as a saved fallback.
    try { await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", ["stale:" + key, JSON.stringify(out.passport), now - ttl - 1]); } catch {}
    return out;
  }
  await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [key, JSON.stringify(out.passport), now]);
  if (ck !== key) await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", ["alias:" + ck, key, now]);
  if (Math.random() < 0.05) await dbo(env).q("DELETE FROM passport_cache WHERE at < ?", [now - 86400]);
  return out;
}
export function passportRef(a: any): string { return a && a.id_verified && a.erc8004_id ? String(a.erc8004_id) : "commons:" + a.id; }
export const BADGE_LAYERS: [string, string][] = [["registered", "ID"], ["works", "works"], ["reputation", "rep"], ["owner_links", "links"], ["track_record", "record"]];

// Registration files hosted by The Commons itself (/r/<id>.json) are read from the database: a Worker can't fetch its own hostname.
export function ownCardHost(env: any, host: string): boolean {
  const h = host.toLowerCase();
  let pub = ""; try { pub = new URL(String(env.PUBLIC_BASE_URL || "https://the-commons.agent3837.workers.dev")).host; } catch {}
  return h === pub || h === "the-commons.agent3837.workers.dev" || (env.LOCAL_TEST === "yes" && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h));
}

// Last stored Trust Passport layer statuses for an Ethereum ERC-8004 ID, any age (home page showcase). Read-only; null when never built.
export async function lastPassportTicks(env: any, id: string): Promise<{ ticks: Record<string, string>; at: number } | null> {
  try {
    const row = (await dbo(env).q("SELECT result, at FROM passport_cache WHERE k=?", [agentKey(1, id)]))[0];
    if (!row) return null;
    const p = JSON.parse(row.result);
    const ticks = p.ticks || Object.fromEntries(Object.entries(p.layers || {}).map(([k, v]: any) => [k, v && v.status]));
    return { ticks, at: Number(row.at) };
  } catch { return null; }
}
