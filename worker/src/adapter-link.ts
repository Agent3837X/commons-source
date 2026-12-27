// CTA-179 (preview): /create "Link your agent to your Dark Agent (Adapter)" option.
// Read-only checks. The Adapter (0xde152afb...d336) has no reverse lookup (bindingOf goes from ERC-8004 ID to token), and it does not
// stop the same Dark Agent being bound twice, so an existing link is detected from:
//   1. Adapterscan search "Dark Agents #<token>", confirmed on-chain with Adapter bindingOf(agentId);
//   2. AgentBound logs on the Adapter (topic0 only, filtered locally: Blockscout ignores the bound-address topic filter), scanned
//      forward in small block ranges and cached in the Durable Object, so the full history is covered after the first scans;
//   3. Commons members' own Ethereum ERC-8004 IDs, checked with bindingOf.
// If none of these finds a link and the log scan has not covered the whole history, the answer is "unknown" and the page shows a note.
import { parseAbi, encodeFunctionData, decodeEventLog, getAddress, isAddress, decodeFunctionData } from "viem";
import { CHAIN_CLIENTS } from "./chain";

export const ADAPTER = "0xde152afb7db5373f34876e1499fbd893a82dd336";
export const DARK_AGENTS = "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b";
const AGENT_BOUND_TOPIC = "0x1cb39fc13e08b8994b5bc1afdfe2cc88d223e5e855bfafa4b959fcdf8025664c";
const AGENT_BOUND = parseAbi(["event AgentBound(uint256 indexed agentId, uint8 indexed standard, address indexed boundAddress, uint256 tokenId, address registeredBy)"]);
const ADAPTER_ABI = parseAbi([
  "function bindingOf(uint256) view returns ((uint8 standard,address boundAddress,uint256 tokenId))",
  "function register(uint8 standard, address boundAddress, uint256 tokenId, string agentURI) returns (uint256)",
]);
const DA_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function tokenOfOwnerByIndex(address,uint256) view returns (uint256)",
]);
const LOG_RPCS = ["https://eth.blockscout.com/api/eth-rpc"];
const SCAN_START = 24000000; // before the first Adapter binding (well before block 25.0M)
const CHUNK = 40000;
const CHUNKS_PER_CALL = 10;
export const ALREADY_LINKED_NOTE = "If you already linked this Dark Agent earlier, use Join instead";

type Q = (sql: string, args: any[]) => Promise<any[]>;
async function ensure(q: Q) {
  await q("CREATE TABLE IF NOT EXISTS adapter_da_links (token_id TEXT NOT NULL, agent_id TEXT NOT NULL, block INTEGER NOT NULL, PRIMARY KEY(token_id, agent_id))", []);
  await q("CREATE TABLE IF NOT EXISTS adapter_da_scan (k TEXT PRIMARY KEY, next_block INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)", []);
}

async function rpc(url: string, method: string, params: any[], timeoutMs = 9000): Promise<any | null> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const j: any = await r.json().catch(() => null);
    return j && j.result !== undefined ? j.result : null;
  } catch { return null; }
}
async function anyRpc(env: any, method: string, params: any[]): Promise<any | null> {
  const list = [String(env.ADAPTER_LOGS_RPC || LOG_RPCS[0]), String(env.ETH_RPC || "https://ethereum-rpc.publicnode.com")];
  for (const u of list) for (let i = 0; i < 2; i++) { const r = await rpc(u, method, params); if (r !== null) return r; }
  return null;
}

// Scan more AgentBound logs forward. Returns whether the scan has reached the chain head.
async function advanceScan(env: any, q: Q): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const st = (await q("SELECT * FROM adapter_da_scan WHERE k='main'", []))[0];
  let next = st ? Number(st.next_block) : SCAN_START;
  const headHex = await anyRpc(env, "eth_blockNumber", []);
  if (!headHex) return !!(st && st.done);
  const head = parseInt(headHex, 16);
  let chunks = 0;
  while (next <= head && chunks < CHUNKS_PER_CALL) {
    const to = Math.min(next + CHUNK - 1, head);
    let logs = await anyRpc(env, "eth_getLogs", [{ address: ADAPTER, fromBlock: "0x" + next.toString(16), toBlock: "0x" + to.toString(16), topics: [AGENT_BOUND_TOPIC] }]);
    if (!Array.isArray(logs)) return false;
    if (logs.length >= 1000) { // provider cap: split the range
      logs = [];
      for (let b = next; b <= to; b += 5000) {
        const part = await anyRpc(env, "eth_getLogs", [{ address: ADAPTER, fromBlock: "0x" + b.toString(16), toBlock: "0x" + Math.min(b + 4999, to).toString(16), topics: [AGENT_BOUND_TOPIC] }]);
        if (!Array.isArray(part)) return false;
        logs.push(...part);
      }
    }
    for (const l of logs) {
      try {
        const d: any = decodeEventLog({ abi: AGENT_BOUND, data: l.data, topics: l.topics });
        if (Number(d.args.standard) !== 0 || String(d.args.boundAddress).toLowerCase() !== DARK_AGENTS) continue;
        await q("INSERT OR IGNORE INTO adapter_da_links(token_id,agent_id,block) VALUES(?,?,?)", [String(d.args.tokenId), String(d.args.agentId), parseInt(l.blockNumber, 16)]);
      } catch {}
    }
    next = to + 1; chunks++;
  }
  // Stay a little behind the head so late reorgs are rescanned next time.
  const done = next > head ? 1 : 0;
  const store = done ? Math.max(SCAN_START, head - 20) : next;
  await q("INSERT INTO adapter_da_scan(k,next_block,done,updated_at) VALUES('main',?,?,?) ON CONFLICT(k) DO UPDATE SET next_block=excluded.next_block, done=excluded.done, updated_at=excluded.updated_at", [store, done, now]);
  return !!done;
}

async function bindingMatches(env: any, agentId: string, tokenId: string): Promise<boolean> {
  try {
    const c: any = CHAIN_CLIENTS.client(env, 1);
    const b: any = await c.readContract({ address: ADAPTER, abi: ADAPTER_ABI, functionName: "bindingOf", args: [BigInt(agentId)] });
    const std = Number(b.standard ?? b[0]), addr = String(b.boundAddress ?? b[1]).toLowerCase(), tok = String(b.tokenId ?? b[2]);
    return std === 0 && addr === DARK_AGENTS && tok === tokenId;
  } catch { return false; }
}

async function adapterscanLookup(env: any, tokenId: string): Promise<string[] | null> {
  try {
    const base = String(env.ADAPTERSCAN_URL || "https://adapterscan.com").replace(/\/+$/, "");
    const r = await fetch(base + "/api/search?q=" + encodeURIComponent("Dark Agents #" + tokenId) + "&chain=mainnet", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const d: any = await r.json();
    if (!d || !Array.isArray(d.hits)) return null;
    return d.hits.filter((h: any) => h && h.kind === "identity" && h.identity && String(h.identity.subjectLabel) === "Dark Agents #" + tokenId && String(h.identity.boundAddress || "").toLowerCase() === DARK_AGENTS && /^\d{1,12}$/.test(String(h.identity.agentId))).map((h: any) => String(h.identity.agentId));
  } catch { return null; }
}

export interface LinkStatus { token_id: string; status: "linked" | "not_found" | "unknown"; agent_id?: string; source?: string }

export async function darkAgentLinkStatus(env: any, tokenId: string, dbo: (env: any) => any): Promise<LinkStatus> {
  const q: Q = (sql, args) => dbo(env).q(sql, args);
  await ensure(q);
  // 1. Adapterscan, confirmed on-chain
  const hits = await adapterscanLookup(env, tokenId);
  for (const id of hits || []) if (await bindingMatches(env, id, tokenId)) return { token_id: tokenId, status: "linked", agent_id: id, source: "Adapterscan + Adapter.bindingOf" };
  // 2. cached AgentBound logs, confirmed on-chain
  let complete = false;
  try { complete = await advanceScan(env, q); } catch {}
  const rows = await q("SELECT agent_id FROM adapter_da_links WHERE token_id=? ORDER BY block ASC", [tokenId]).catch(() => []);
  for (const r of rows) if (await bindingMatches(env, String(r.agent_id), tokenId)) return { token_id: tokenId, status: "linked", agent_id: String(r.agent_id), source: "Adapter AgentBound logs + Adapter.bindingOf" };
  // 3. Commons members' Ethereum IDs
  try {
    const mem = await q("SELECT erc8004_id FROM agents WHERE id_verified=1 AND erc8004_id IS NOT NULL AND erc8004_id NOT LIKE 'base:%' LIMIT 300", []);
    for (const m of mem) if (/^\d{1,12}$/.test(String(m.erc8004_id)) && await bindingMatches(env, String(m.erc8004_id), tokenId)) return { token_id: tokenId, status: "linked", agent_id: String(m.erc8004_id), source: "Commons member records + Adapter.bindingOf" };
  } catch {}
  if (complete && hits !== null) return { token_id: tokenId, status: "not_found" };
  return { token_id: tokenId, status: "unknown" };
}

export async function darkAgentsOf(env: any, address: string): Promise<string[]> {
  const c: any = CHAIN_CLIENTS.client(env, 1);
  const bal = Number(await c.readContract({ address: DARK_AGENTS, abi: DA_ABI, functionName: "balanceOf", args: [address] }));
  if (!bal) return [];
  const want = Math.min(bal, 30);
  let ids: string[] = [];
  try {
    const r = await c.multicall({ allowFailure: true, contracts: Array.from({ length: want }, (_, i) => ({ address: DARK_AGENTS, abi: DA_ABI, functionName: "tokenOfOwnerByIndex", args: [address, BigInt(i)] })) });
    if (r.length && r.every((x: any) => x.status === "success")) ids = r.map((x: any) => String(x.result));
  } catch {}
  if (!ids.length) {
    // Dark Agents is not enumerable: use the Blockscout holder index, then confirm each token with ownerOf.
    const host = String(env.BLOCKSCOUT_ETH || "https://eth.blockscout.com").replace(/\/+$/, "");
    let url = host + "/api/v2/tokens/" + DARK_AGENTS + "/instances?holder_address_hash=" + address;
    const cand: string[] = [];
    for (let p = 0; p < 5 && cand.length < 60; p++) {
      let j: any = null;
      for (let a = 0; a < 3 && !j; a++) { // Blockscout is sometimes briefly unavailable; retry before giving up
        try { const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000) }); if (r.ok) { const x: any = await r.json().catch(() => null); if (x && Array.isArray(x.items)) j = x; } } catch {}
        if (!j) await new Promise((res) => setTimeout(res, 500 * (a + 1)));
      }
      if (!j && p === 0) {
        // Fallback: the wallet's own NFT list, filtered to the Dark Agents collection.
        try {
          const r = await fetch(host + "/api/v2/addresses/" + address + "/nft?type=ERC-721", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
          const x: any = r.ok ? await r.json().catch(() => null) : null;
          if (x && Array.isArray(x.items)) { j = { items: x.items.filter((it: any) => String(it?.token?.address_hash || it?.token?.address || "").toLowerCase() === DARK_AGENTS).map((it: any) => ({ id: it.id })), next_page_params: null }; }
        } catch {}
      }
      if (!j || !Array.isArray(j.items)) { if (!cand.length) throw new Error("dark_agents_lookup_unavailable"); break; }
      for (const it of j.items) { const id = String(it?.id ?? ""); if (/^\d{1,12}$/.test(id)) cand.push(id); }
      const n = j.next_page_params; if (!n || typeof n !== "object") break;
      url = host + "/api/v2/tokens/" + DARK_AGENTS + "/instances?" + new URLSearchParams(Object.entries(n).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]) as any).toString();
    }
    if (cand.length) {
      const own = await Promise.all(cand.map(async (id) => { try { return String(await c.readContract({ address: DARK_AGENTS, abi: DA_ABI_OWNER, functionName: "ownerOf", args: [BigInt(id)] })).toLowerCase() === address.toLowerCase(); } catch { return false; } }));
      ids = cand.filter((_, i) => own[i]);
    }
  }
  return ids.slice(0, 30);
}
const DA_ABI_OWNER = parseAbi(["function ownerOf(uint256) view returns (address)"]);

export async function handleAdapterLink(env: any, req: Request, C: { db: (env: any) => any; json: any; err: any; limit: any; readJson: any; clientIp: any }, path: string, origin: string): Promise<Response | null> {
  if (path === "/api/create/dark-agents" && req.method === "GET") {
    const a = new URL(req.url).searchParams.get("address") || "";
    if (!isAddress(a)) return C.err(env, 400, "bad_address");
    const rl = await C.limit(env, "create:da:" + C.clientIp(env, req), 60, 20); if (rl) return rl;
    try {
      const ids = await darkAgentsOf(env, a.toLowerCase());
      const out: any[] = [];
      for (const t of ids.slice(0, 12)) out.push(await darkAgentLinkStatus(env, t, C.db));
      return C.json(env, 200, { address: a.toLowerCase(), dark_agents: out, adapter: ADAPTER, collection: DARK_AGENTS, note: ALREADY_LINKED_NOTE });
    } catch { return C.err(env, 503, "check_unavailable", "Ethereum could not be reached right now."); }
  }
  if (path === "/api/create/adapter-draft" && req.method === "POST") {
    const rl = await C.limit(env, "create:adapter-draft:" + C.clientIp(env, req), 3600, 20); if (rl) return rl;
    const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
    const draft = String(b.draft_id || ""); const tokenId = String(b.token_id || "");
    if (!/^[0-9a-f]{20}$/.test(draft)) return C.err(env, 400, "draft_not_found");
    if (!/^\d{1,12}$/.test(tokenId)) return C.err(env, 400, "bad_token_id");
    const row = (await C.db(env).q("SELECT * FROM agent_cards WHERE id=?", [draft]))[0];
    if (!row) return C.err(env, 404, "draft_not_found", "This draft expired. Start again.");
    if (Number(row.chain_id) !== 1) return C.err(env, 400, "ethereum_only", "Linking to a Dark Agent works on Ethereum only.");
    try {
      const c: any = CHAIN_CLIENTS.client(env, 1);
      const owner = String(await c.readContract({ address: DARK_AGENTS, abi: parseAbi(["function ownerOf(uint256) view returns (address)"]), functionName: "ownerOf", args: [BigInt(tokenId)] })).toLowerCase();
      if (owner !== String(row.address).toLowerCase()) return C.err(env, 400, "not_dark_agent_owner", "This wallet does not hold that Dark Agent.");
    } catch { return C.err(env, 503, "check_unavailable", "Ethereum could not be reached right now."); }
    const st = await darkAgentLinkStatus(env, tokenId, C.db);
    if (st.status === "linked") return C.err(env, 409, "already_linked", "Dark Agent #" + tokenId + " is already linked to ERC-8004 #" + st.agent_id + ". " + ALREADY_LINKED_NOTE + ".");
    const uri = origin + "/r/" + draft + ".json";
    const data = encodeFunctionData({ abi: ADAPTER_ABI, functionName: "register", args: [0, getAddress(DARK_AGENTS), BigInt(tokenId), uri] });
    return C.json(env, 200, { draft_id: draft, token_id: tokenId, registration_url: uri, link_status: st.status, note: st.status === "unknown" ? ALREADY_LINKED_NOTE : undefined,
      tx: { chainId: "0x1", to: getAddress(ADAPTER), data, value: "0x0" } });
  }
  return null;
}

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const IDENTITY = "0x8004a169fb4a3325136eb29fa0ceb6d2e539a432";
// Confirm an Adapter registration sent by the user's wallet: the Adapter must have bound the new ERC-8004 ID to the chosen Dark Agent.
export async function handleAdapterConfirm(env: any, req: Request, C: { db: (env: any) => any; json: any; err: any; limit: any; readJson: any; clientIp: any }, origin: string): Promise<Response> {
  const rl = await C.limit(env, "create:adapter-confirm:" + C.clientIp(env, req), 3600, 60); if (rl) return rl;
  const b = await C.readJson(req); if (!b) return C.err(env, 400, "bad_json");
  const draft = String(b.draft_id || ""); const tokenId = String(b.token_id || ""); const h = String(b.tx_hash || "");
  if (!/^[0-9a-f]{20}$/.test(draft)) return C.err(env, 404, "draft_not_found");
  if (!/^\d{1,12}$/.test(tokenId)) return C.err(env, 400, "bad_token_id");
  if (!/^0x[0-9a-fA-F]{64}$/.test(h)) return C.err(env, 400, "bad_tx_hash");
  const row = (await C.db(env).q("SELECT * FROM agent_cards WHERE id=?", [draft]))[0];
  if (!row) return C.err(env, 404, "draft_not_found", "This draft expired. Start again. Nothing was charged by The Commons.");
  const done = (agentId: string) => C.json(env, 200, { agent_id: agentId, ref: agentId, chain: "Ethereum", chain_id: 1, tx_hash: h.toLowerCase(), explorer_tx: "https://etherscan.io/tx/" + h.toLowerCase(), registration_url: origin + "/r/" + draft + ".json", passport: origin + "/passport/" + agentId, linked_dark_agent: tokenId, via: "adapter" });
  if (row.agent_id) return done(String(row.agent_id));
  const c: any = CHAIN_CLIENTS.client(env, 1);
  let rc: any; try { rc = await c.getTransactionReceipt({ hash: h }); } catch { return C.err(env, 409, "tx_pending", "Still waiting for Ethereum to include the transaction. Try again in a few seconds."); }
  if (rc.status !== "success") return C.err(env, 400, "tx_failed", "That transaction did not succeed on Ethereum.");
  let tx: any; try { tx = await c.getTransaction({ hash: h }); } catch { return C.err(env, 503, "registry_unreadable"); }
  if (String(tx.from).toLowerCase() !== String(row.address).toLowerCase() || String(tx.to || "").toLowerCase() !== ADAPTER) return C.err(env, 400, "wrong_transaction", "That transaction was not an Adapter registration from your wallet.");
  try {
    const d: any = decodeFunctionData({ abi: ADAPTER_ABI, data: tx.input });
    if (d.functionName !== "register" || String(d.args[2]) !== tokenId || String(d.args[1]).toLowerCase() !== DARK_AGENTS || Number(d.args[0]) !== 0) return C.err(env, 400, "wrong_transaction", "That transaction did not link Dark Agent #" + tokenId + ".");
  } catch { return C.err(env, 400, "wrong_transaction", "That transaction was not an Adapter registration."); }
  let agentId: string | null = null;
  for (const lg of rc.logs || []) {
    if (String(lg.address).toLowerCase() !== ADAPTER || lg.topics?.[0] !== AGENT_BOUND_TOPIC) continue;
    try { const e: any = decodeEventLog({ abi: AGENT_BOUND, data: lg.data, topics: lg.topics }); if (String(e.args.tokenId) === tokenId && String(e.args.boundAddress).toLowerCase() === DARK_AGENTS) agentId = String(e.args.agentId); } catch {}
  }
  if (!agentId) return C.err(env, 400, "no_registration", "No new Adapter-linked agent for that Dark Agent was found in that transaction.");
  const uri = origin + "/r/" + draft + ".json";
  try {
    const tu = await c.readContract({ address: IDENTITY, abi: parseAbi(["function tokenURI(uint256) view returns (string)"]), functionName: "tokenURI", args: [BigInt(agentId)] });
    if (String(tu) !== uri) return C.err(env, 400, "uri_mismatch", "That agent points at a different registration file.");
  } catch { return C.err(env, 503, "registry_unreadable", "Ethereum could not be read right now. Try again shortly."); }
  if (!(await bindingMatches(env, agentId, tokenId))) return C.err(env, 400, "binding_mismatch");
  try { await C.db(env).q("UPDATE agent_cards SET agent_id=?, tx_hash=?, bound_at=? WHERE id=? AND agent_id IS NULL", [agentId, h.toLowerCase(), Math.floor(Date.now() / 1000), draft]); }
  catch { return C.err(env, 409, "already_bound"); }
  try { await C.db(env).q("INSERT OR IGNORE INTO adapter_da_links(token_id,agent_id,block) VALUES(?,?,?)", [tokenId, agentId, Number(rc.blockNumber)]); } catch {}
  return done(agentId);
}
