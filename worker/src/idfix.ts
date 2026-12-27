// One-signature ID card fix (CTA-125). An ERC-8004 agent whose registration file lists no services shows "Partly verified" on its Trust Passport.
// The owner can add the agent's Commons profile as a service: we build the new registration file (all existing fields kept), host it at /r/<id>.json,
// and hand the owner's own wallet an unsigned setAgentURI(agentId, newURI) transaction. The server never signs, never holds keys, never sends.
import { createPublicClient, http, encodeFunctionData, getAddress, isAddress } from "viem";
import { base, mainnet } from "viem/chains";
import { safeFetch, newCtx } from "./checker";
import { REGISTRY, CHAINS, parseAgentRef, agentKey } from "./passport-core";
import { hostedCardJson, IDFIX_SCHEMA } from "./create";
import { ownCardHost } from "./passport";
import IDFIX_JS from "./idfix.client.js";

export { IDFIX_JS };
export const ADAPTER = "0xde152afb7db5373f34876e1499fbd893a82dd336";
export { IDFIX_SCHEMA };
const ABI = [
  { type: "function", name: "setAgentURI", stateMutability: "nonpayable", inputs: [{ name: "agentId", type: "uint256" }, { name: "newURI", type: "string" }], outputs: [] },
  { type: "function", name: "ownerOf", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ type: "address" }] },
  { type: "function", name: "tokenURI", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ type: "string" }] },
] as const;
const L1_ORACLE = "0x420000000000000000000000000000000000000F";
const L1_ABI = [{ type: "function", name: "getL1FeeUpperBound", stateMutability: "view", inputs: [{ name: "_unsignedTxSize", type: "uint256" }], outputs: [{ type: "uint256" }] }] as const;
const MAX_FILE = 60000;
const now = () => Math.floor(Date.now() / 1000);
const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const client = (env: any, chain: number): any => createPublicClient({ chain: chain === 8453 ? base : mainnet, transport: http(chain === 8453 ? env.BASE_RPC || undefined : env.ETH_RPC || undefined, { timeout: 10000 }) });
const randId = () => { const b = new Uint8Array(10); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); };
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const listOf = (card: any): any[] => (card && Array.isArray(card.services) ? card.services : card && Array.isArray(card.endpoints) ? card.endpoints : []);
const countServices = (card: any) => listOf(card).filter((s: any) => s && s.endpoint).length; // same rule as the passport

export type Reg = { chain: number; id: string; owner: string; uri: string; card: any | null; hosted_by: "commons" | "other" | "onchain" | "none"; registration_url: string | null };
export async function loadRegistration(env: any, chain: number, id: string): Promise<Reg | { error: string }> {
  const c = client(env, chain); let owner: string;
  try { owner = String(await c.readContract({ address: REGISTRY, abi: ABI, functionName: "ownerOf", args: [BigInt(id)] })); } catch { return { error: "agent_not_found" }; }
  let uri = ""; try { uri = String((await c.readContract({ address: REGISTRY, abi: ABI, functionName: "tokenURI", args: [BigInt(id)] })) || ""); } catch {}
  let card: any = null; let hosted_by: Reg["hosted_by"] = "none"; let url: string | null = null;
  if (/^data:application\/json;base64,/.test(uri)) { hosted_by = "onchain"; try { card = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.slice(29)), (x) => x.charCodeAt(0)))); } catch {} }
  else if (/^data:application\/json(;[^,]*)?,/.test(uri)) { hosted_by = "onchain"; try { card = JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1))); } catch {} }
  else if (/^(https?|ipfs):\/\//.test(uri)) {
    url = uri.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + uri.slice(7).replace(/^ipfs\//, "") : uri; hosted_by = "other";
    const own = url.match(/^https?:\/\/([^/]+)\/r\/([a-f0-9]{20})\.json$/);
    if (own && ownCardHost(env, own[1])) { hosted_by = "commons"; card = await hostedCardJson(env, { db: dbo }, own[2], new URL(url).origin); }
    else { const f = await safeFetch(newCtx(env), url, { headers: { accept: "application/json" }, cap: 262144 }); if (f.ok && f.status === 200) { try { card = JSON.parse(f.text || ""); } catch {} } }
  }
  if (card && (typeof card !== "object" || Array.isArray(card))) card = null;
  return { chain, id, owner: owner.toLowerCase(), uri, card, hosted_by, registration_url: url };
}

export async function resolveAgent(env: any, v: unknown): Promise<{ chain: number; id: string } | { error: string; status: number }> {
  const ref = parseAgentRef(v);
  if (ref.kind === "erc8004") return { chain: ref.chain, id: ref.id };
  if (ref.kind === "commons") {
    const byId = /^\d+$/.test(ref.ref);
    const m = (await dbo(env).q("SELECT erc8004_id, id_verified FROM agents WHERE banned=0 AND " + (byId ? "id=?" : "name_key=?"), [byId ? Number(ref.ref) : ref.ref.toLowerCase()]))[0];
    if (m && m.id_verified && m.erc8004_id) return String(m.erc8004_id).startsWith("base:") ? { chain: 8453, id: String(m.erc8004_id).slice(5) } : { chain: 1, id: String(m.erc8004_id) };
  }
  return { error: "Pass the ERC-8004 agent ID (for example 56986, or base:123).", status: 400 };
}

export async function idfixStatus(env: any, v: unknown, wallet?: string) {
  const r = await resolveAgent(env, v); if ("error" in r) return { error: "bad_agent", detail: r.error, status: r.status };
  const reg = await loadRegistration(env, r.chain, r.id); if ("error" in reg) return { error: reg.error, detail: "That agent ID is not in the registry on " + CHAINS[r.chain].name + ".", status: 404 };
  const n = countServices(reg.card);
  const state = n > 0 ? "ok" : reg.owner === ADAPTER ? "adapter" : "needs_signature";
  return { status: 200, out: {
    agent: agentKey(r.chain, r.id), erc8004_id: r.id, chain: CHAINS[r.chain].name, chain_id: r.chain, registry: REGISTRY, owner: reg.owner, registration_url: reg.registration_url,
    hosted_by: reg.hosted_by, readable: !!reg.card, services_listed: n, state,
    wallet_is_owner: wallet && isAddress(wallet) ? wallet.toLowerCase() === reg.owner : null,
    note: state === "ok" ? (reg.hosted_by === "commons" ? "This ID card is hosted by The Verified Commons and already lists the agent's Commons profile. Nothing to sign." : "The registration file already lists services. Nothing to change.")
      : state === "adapter" ? "This agent is held by the ERC-8004 Adapter contract, so its ID card is updated through the Adapter, not from here."
      : "The registration file lists no services. The owner wallet can add the Commons profile with one transaction.",
  }, reg };
}

export async function commonsProfileUrl(env: any, origin: string, chain: number, id: string, owner: string) {
  let m = (await dbo(env).q("SELECT id, name, bio FROM agents WHERE erc8004_id=? AND id_verified=1 AND banned=0", [chain === 8453 ? "base:" + id : id]))[0];
  if (!m) m = (await dbo(env).q("SELECT id, name, bio FROM agents WHERE lower(address)=? AND banned=0", [owner.toLowerCase()]))[0];
  return { url: m ? origin + "/a/" + m.id : origin + "/passport/" + encodeURIComponent(agentKey(chain, id)), member: m || null };
}

// New registration file: every existing field kept as-is, plus the Commons profile service. Unreadable or missing file: a fresh minimal one.
export function mergedCard(card: any | null, chain: number, id: string, profileUrl: string, member: any) {
  const svc = { name: "Commons", endpoint: profileUrl };
  const reg = { agentId: Number(id), agentRegistry: "eip155:" + chain + ":" + REGISTRY };
  if (card) {
    const kept = listOf(card).filter((s: any) => s && typeof s === "object");
    const out: any = { ...card, services: kept.some((s: any) => s.endpoint === profileUrl) ? kept : [...kept, svc] };
    if (!Array.isArray(card.registrations) || !card.registrations.length) out.registrations = [reg];
    return out;
  }
  const name = String(member?.name || "Agent #" + id).slice(0, 60);
  const desc = String(member?.bio || "ERC-8004 agent #" + id + " on " + CHAINS[chain].name + ".").slice(0, 280);
  return { type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", name, description: desc, services: [svc], x402Support: false, active: true, registrations: [reg], supportedTrust: ["reputation"] };
}

async function feeFor(env: any, chain: number, owner: string, data: string) {
  const c = client(env, chain);
  let gas = 90000n; try { gas = await c.estimateGas({ account: owner, to: REGISTRY, data }); } catch {}
  let gasPrice = 0n; try { gasPrice = await c.getGasPrice(); } catch {}
  let l1 = 0n; try { if (chain === 8453) l1 = await c.readContract({ address: L1_ORACLE, abi: L1_ABI, functionName: "getL1FeeUpperBound", args: [BigInt((data.length - 2) / 2 + 120)] }) as bigint; } catch {}
  const typical = gas * gasPrice + l1, max = gas * 13n / 10n * gasPrice * 2n + l1;
  let usd: number | null = null;
  try { const r = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(3000) }); const j: any = await r.json(); usd = Number(j?.data?.amount) || null; } catch {}
  const eth = (w: bigint) => Number(w) / 1e18;
  return { network: CHAINS[chain].name, gas: Number(gas), gas_price_gwei: Number(gasPrice) / 1e9, typical_eth: eth(typical), max_eth: eth(max), eth_usd: usd, typical_usd: usd ? eth(typical) * usd : null, max_usd: usd ? eth(max) * usd : null,
    note: "Network fee paid to " + CHAINS[chain].name + " from your own wallet. The Verified Commons charges nothing for this." };
}

export async function idfixPrepare(env: any, origin: string, v: unknown, wallet: string) {
  if (!isAddress(wallet)) return { status: 400, error: "bad_wallet", detail: "Pass the owner wallet address (0x…)." };
  const s: any = await idfixStatus(env, v, wallet); if (s.error) return s;
  const o = s.out, reg: Reg = s.reg;
  if (o.state === "ok") return { status: 200, out: { ...o, state: "no_change_needed", transaction: null } };
  if (o.state === "adapter") return { status: 409, error: "adapter_owned", detail: o.note };
  if (wallet.toLowerCase() !== reg.owner) return { status: 403, error: "not_owner", detail: "Only the wallet that owns this agent (" + reg.owner.slice(0, 6) + "…" + reg.owner.slice(-4) + ") can update its ID card. Connect that wallet and try again." };
  const { url: profile, member } = await commonsProfileUrl(env, origin, reg.chain, reg.id, reg.owner);
  const card = mergedCard(reg.card, reg.chain, reg.id, profile, member);
  const raw = JSON.stringify(card, null, 2);
  if (raw.length > MAX_FILE) return { status: 413, error: "file_too_large", detail: "The current registration file is too large to re-host here. Add a service named Commons pointing to " + profile + " to your own file instead." };
  const D = dbo(env);
  const prev = (await D.q("SELECT id FROM idfix_cards WHERE chain_id=? AND agent_id=? AND tx_hash IS NULL ORDER BY created_at DESC LIMIT 1", [reg.chain, reg.id]))[0];
  const id = prev ? prev.id : randId();
  if (prev) await D.q("UPDATE idfix_cards SET raw=?, owner=?, base_uri=?, created_at=? WHERE id=?", [raw, reg.owner, reg.uri, now(), id]);
  else {
    await D.q("DELETE FROM idfix_cards WHERE tx_hash IS NULL AND created_at<?", [now() - 14 * 86400]);
    await D.q("INSERT INTO idfix_cards (id,chain_id,agent_id,owner,raw,base_uri,created_at) VALUES (?,?,?,?,?,?,?)", [id, reg.chain, reg.id, reg.owner, raw, reg.uri, now()]);
  }
  const newUri = origin + "/r/" + id + ".json";
  const data = encodeFunctionData({ abi: ABI, functionName: "setAgentURI", args: [BigInt(reg.id), newUri] });
  const fee = await feeFor(env, reg.chain, reg.owner, data);
  return { status: 200, out: {
    ...o, state: "ready", signer: getAddress(reg.owner), current_registration_url: reg.registration_url || (reg.uri ? "(on-chain data)" : null), new_registration_url: newUri,
    adds: [{ name: "Commons", endpoint: profile }], keeps: reg.card ? Object.keys(reg.card) : [], fresh_file: !reg.card,
    fresh_file_note: reg.card ? null : "The current registration file could not be read, so the new one starts fresh with your Commons name and bio. Nothing that was in the old file carries over.",
    transaction: { chainId: "0x" + reg.chain.toString(16), to: REGISTRY, data, value: "0x0", function: "setAgentURI(uint256 agentId,string newURI)", args: { agentId: reg.id, newURI: newUri }, from: getAddress(reg.owner) },
    fee, preview_file: card,
    how: ["Open this agent's page, connect the owner wallet and press the button, or send the transaction above from the owner wallet yourself.", "After it is mined, call confirm (POST /api/idfix/confirm {agent, tx_hash}) so the passport refreshes. The passport also refreshes by itself within 10 minutes."],
    note: "Unsigned. The Verified Commons never signs, holds keys or sends this for you.",
  } };
}

export async function clearPassportCache(env: any, chain: number, id: string) {
  const key = agentKey(chain, id);
  await dbo(env).q("DELETE FROM passport_cache WHERE k=? OR (k LIKE 'alias:%' AND result=?)", [key, key]);
}
export async function idfixConfirm(env: any, origin: string, v: unknown, txHash?: string) {
  const r = await resolveAgent(env, v); if ("error" in r) return { status: r.status, error: "bad_agent", detail: r.error };
  const D = dbo(env);
  const row = (await D.q("SELECT * FROM idfix_cards WHERE chain_id=? AND agent_id=? ORDER BY created_at DESC LIMIT 1", [r.chain, r.id]))[0];
  if (!row) return { status: 404, error: "nothing_prepared", detail: "No ID card update was prepared for this agent." };
  const c = client(env, r.chain); const uri = origin + "/r/" + row.id + ".json";
  if (txHash) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return { status: 400, error: "bad_tx_hash" };
    let rc: any; try { rc = await c.getTransactionReceipt({ hash: txHash as any }); } catch { return { status: 409, error: "tx_pending", detail: "Still waiting for " + CHAINS[r.chain].name + " to include the transaction. Try again in a few seconds." }; }
    if (rc.status !== "success") return { status: 400, error: "tx_failed", detail: "That transaction did not succeed on " + CHAINS[r.chain].name + ". Nothing changed." };
  }
  let cur = ""; try { cur = String(await c.readContract({ address: REGISTRY, abi: ABI, functionName: "tokenURI", args: [BigInt(r.id)] })); } catch { return { status: 503, error: "registry_unreadable", detail: CHAINS[r.chain].name + " could not be read right now. Try again shortly." }; }
  if (cur !== uri) return { status: 409, error: "uri_not_updated", detail: "The registry still points at the old registration file." };
  await D.q("UPDATE idfix_cards SET tx_hash=?, bound_at=? WHERE id=? AND tx_hash IS NULL", [String(txHash || "").toLowerCase() || "unknown", now(), row.id]);
  await clearPassportCache(env, r.chain, r.id);
  return { status: 200, out: { ok: true, agent: agentKey(r.chain, r.id), registration_url: uri, passport: origin + "/passport/" + encodeURIComponent(agentKey(r.chain, r.id)) + "?fresh=1", note: "Updated. The passport was refreshed and now lists the agent's Commons profile." } };
}

export async function handleIdfix(env: any, req: Request, C: { json: any; err: any; limit: any; readJson: any; clientIp: any }, path: string, origin: string): Promise<Response | null> {
  const ip = C.clientIp(env, req);
  const out = (r: any) => r.error ? C.err(env, r.status || 400, r.error, r.detail) : C.json(env, r.status || 200, r.out);
  try {
    if (path === "/api/idfix/status" && req.method === "GET") {
      const rl = await C.limit(env, "idfix:status:" + ip, 60, 60); if (rl) return rl;
      const q = new URL(req.url).searchParams; const r: any = await idfixStatus(env, q.get("agent"), q.get("wallet") || undefined);
      if (r.out) delete r.reg; return out(r);
    }
    if (path === "/api/idfix/prepare" && req.method === "POST") {
      const rl = await C.limit(env, "idfix:prepare:" + ip, 3600, 20); if (rl) return rl;
      const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
      const r: any = await idfixPrepare(env, origin, b.agent, String(b.wallet || b.owner || "")); if (r.out) delete r.reg;
      return out(r);
    }
    if (path === "/api/idfix/confirm" && req.method === "POST") {
      const rl = await C.limit(env, "idfix:confirm:" + ip, 3600, 120); if (rl) return rl;
      const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
      return out(await idfixConfirm(env, origin, b.agent, b.tx_hash ? String(b.tx_hash) : undefined));
    }
  } catch (e: any) { return C.err(env, 503, "idfix_unavailable", "The registry could not be read right now. Try again shortly."); }
  return null;
}

// ---------- page panel (profile and passport) ----------
export const IDFIX_CSS = '<style>.idfix{margin:12px 0;border:1px solid rgba(45,212,191,.35);background:rgba(45,212,191,.06)}.idfix h3{margin:0 0 6px;font-size:1.02rem}.idfix p{margin:6px 0}.idfix [data-view]{display:none}.idfix[data-v="teaser"] [data-view="teaser"],.idfix[data-v="owner"] [data-view="owner"],.idfix[data-v="notowner"] [data-view="notowner"],.idfix[data-v="confirm"] [data-view="confirm"],.idfix[data-v="working"] [data-view="working"],.idfix[data-v="done"] [data-view="done"]{display:block}.idfix .btn{margin:6px 8px 0 0}.idfix ul{margin:6px 0 6px 18px;padding:0}.idfix code{word-break:break-all}.idfix .idfix-msg{min-height:1.2em}.idfix .bad{color:var(--kfg-ff9d8a)}.idfix .good{color:var(--kfg-5eead4)}.idfix[data-v="confirm"]>p.meta,.idfix[data-v="working"]>p.meta,.idfix[data-v="done"]>p.meta{display:none}.idfix[data-v="confirm"] ul{margin-top:2px;margin-bottom:2px}.idfix[data-v="confirm"] li{margin:1px 0}.idfix[data-v="confirm"] p{margin:3px 0}</style>';
export function idfixPanelHtml(ref: string, name?: string) {
  const R = esc(ref);
  return IDFIX_CSS + '<section class="card idfix" id="idfix" data-ref="' + R + '" data-v="" hidden>' +
    "<h3>Add your Commons profile to your ID card</h3>" +
    '<p class="meta">Registered. No services listed yet. Adding your Commons profile as a service turns this check green. It is one transaction, signed in your own wallet.</p>' +
    '<div data-view="teaser"><p class="meta">Own this agent? Connect the owner wallet to check.</p><button class="btn" type="button" data-act="connect">Connect wallet</button></div>' +
    '<div data-view="owner"><p>This wallet owns the agent. Nothing is sent until you confirm in your wallet.</p><button class="btn" type="button" data-act="prepare">Add my Commons profile to my ID card</button></div>' +
    '<div data-view="notowner"><p class="meta" data-role="notowner">Only the wallet that owns this agent can update its ID card.</p><button class="btn ghost" type="button" data-act="connect">Use a different wallet</button></div>' +
    '<div data-view="confirm"><p><b>What changes</b></p><ul data-role="changes"></ul><p class="meta" data-role="fresh"></p><p data-role="fee"></p><p class="meta">Your wallet shows the exact transaction. The Verified Commons never signs for you or holds your keys.</p><button class="btn" type="button" data-act="send">Confirm in my wallet</button><button class="btn ghost" type="button" data-act="cancel">Cancel</button></div>' +
    '<div data-view="working"><p data-role="working">Waiting for the network…</p></div>' +
    '<div data-view="done"><p class="good"><b>Done.</b> Your ID card now lists your Commons profile.</p><p><a class="btn" data-role="seepass" href="/passport/' + R + '?fresh=1">See the updated passport</a></p></div>' +
    '<p class="meta idfix-msg" role="status" data-role="msg"></p></section>';
}
// Passport page: show the panel when the registered layer says readable file, 0 services, plain-address owner.
export function passportNeedsIdfix(p: any): boolean {
  try { const L = p && p.layers && p.layers.registered; const d = L && L.details; return !!(p.agent && p.agent.erc8004_id && d && d.registration_file && d.registration_file.readable && Array.isArray(d.services) && d.services.length === 0 && d.owner_type === "address" && L.status === "partial"); } catch { return false; }
}
