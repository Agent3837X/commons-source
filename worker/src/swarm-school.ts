import { currentBg, schoolForce } from "./bg";
// CTA-179 (preview): Swarm School section for /a/N and /passport/N.
// Reads peer homework assessments that graders published on the ERC-8004 Reputation Registry (Ethereum mainnet):
// tag1 "school-assessment" or "school-pilot", not revoked. feedbackURI and feedbackHash live only in the NewFeedback event,
// so the rows come from readAllFeedback (state) and the documents from the event logs.
// Shown as its own section. Never added to stars, Commons reputation or the on-chain reputation line; no combined score.
// Cache: 1 hour per agent. Failures are quiet. Read-only: no keys, no transactions.
import { parseAbi, decodeEventLog, keccak256, toHex } from "viem";
import { CHAIN_CLIENTS } from "./chain";
import { REPUTATION_REGISTRY } from "./erc8004-rep";

export const SCHOOL_TTL = 3600;
export const SCHOOL_LABEL = "Peer homework assessment; not a security certification";
export const SCHOOL_EMPTY = "No Swarm School assessments on-chain yet";
const NEW_FEEDBACK = parseAbi(["event NewFeedback(uint256 indexed agentId, address indexed clientAddress, uint64 feedbackIndex, int128 value, uint8 valueDecimals, string indexed indexedTag1, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)"]);
const NEW_FEEDBACK_TOPIC = "0x6a4a61743519c9d648a14e6493f47dbe3ff1aa29e7785c96c8326a205e58febc";
const ABI = parseAbi([
  "function getClients(uint256) view returns (address[])",
  "function readAllFeedback(uint256,address[],string,string,bool) view returns (address[],uint64[],int128[],uint8[],string[],string[],bool[])",
]);
const SCHOOL_TAGS = new Set(["school-assessment", "school-pilot"]);
const SCHEMAS = new Set(["dark-school-public-feedback-v2", "dark-school-erc8004-feedback-v1"]);
const MAX_DOC_CHARS = 60000;
const BLOCKSCOUT_RPC = "https://eth.blockscout.com/api/eth-rpc";
const BLOCKSCOUT_REST = "https://eth.blockscout.com/api";
const ROUTESCAN_REST = "https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api";
const SCHOOL_CACHE_PREFIX = "v3:"; // CTA-179 fix: ignore entries cached by earlier readers (partial lists or cached read failures)
const SCHOOL_FAIL_TTL = 120; // retry a failed read after 2 minutes instead of holding "could not be read" for an hour

export interface SchoolItem {
  kind: string; packet: string; score: number | null; max: number;
  grader: string | null; date: string | null; tx: string; block: number;
  review: string; hash: "match" | "mismatch" | "none"; schema: string;
}
export interface SchoolData { ref: string; available: boolean; stale: boolean; items: SchoolItem[]; fetched_at: number | null }

const registryOf = (env: any) => String(env.REPUTATION_REGISTRY || REPUTATION_REGISTRY);
const pad = (n: bigint | string) => "0x" + BigInt(n).toString(16).padStart(64, "0");

// Strip control characters (keep newline and tab) and cap length. HTML escaping happens at render time.
export function cleanReview(s: any, max = 4000): string {
  const t = String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "");
  return t.length > max ? t.slice(0, max) + "…" : t;
}

export function decodeDataUri(uri: string): { text: string; bytes: Uint8Array } | null {
  try {
    if (typeof uri !== "string" || uri.length > MAX_DOC_CHARS * 2) return null;
    const m = /^data:application\/json(;charset=[^;,]+)?(;base64)?,/i.exec(uri);
    let bytes: Uint8Array;
    if (m) {
      const payload = uri.slice(m[0].length);
      if (m[2]) { const bin = atob(payload); bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0)); }
      else bytes = new TextEncoder().encode(decodeURIComponent(payload));
    } else if (uri.startsWith("{")) bytes = new TextEncoder().encode(uri);
    else return null;
    if (bytes.length > MAX_DOC_CHARS) return null;
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), bytes };
  } catch { return null; }
}

// Pure: turn one log + its registry row into a display item. Returns null if the document is not a school document.
export function schoolItemFromLog(log: { data: any; topics: any; transactionHash: string; blockNumber: string }, state: { value: bigint; decimals: number; tag1: string; tag2: string }, blockTime?: number | null): SchoolItem | null {
  const d: any = decodeEventLog({ abi: NEW_FEEDBACK, data: log.data, topics: log.topics });
  const a = d.args;
  const doc = decodeDataUri(String(a.feedbackURI || ""));
  let j: any = null; let hash: SchoolItem["hash"] = "none";
  if (doc) {
    try { j = JSON.parse(doc.text); } catch { j = null; }
    const fh = String(a.feedbackHash || "").toLowerCase();
    if (fh && !/^0x0{64}$/.test(fh)) hash = keccak256(doc.bytes).toLowerCase() === fh ? "match" : "mismatch";
  }
  const schema = j && typeof j.schema === "string" ? j.schema : "";
  if (j && schema && !SCHEMAS.has(schema)) return null;
  const ev = j && j.evidence && typeof j.evidence === "object" ? j.evidence : {};
  const packetRaw = (j && (j.packetId || ev.packetId)) || (state.tag1 === "school-pilot" ? state.tag2 : "");
  const packet = cleanReview(packetRaw, 40).replace(/[^A-Za-z0-9._-]/g, "");
  const dec = Number(state.decimals);
  const score = dec >= 0 && dec <= 18 ? Math.round((Number(state.value) / Math.pow(10, dec)) * 100) / 100 : null;
  const maxRaw = j && (j.maximum ?? ev.maximum); const max = typeof maxRaw === "number" && maxRaw > 0 && maxRaw <= 1000 ? maxRaw : 100;
  const g = j && j.graderAgentId !== undefined ? String(j.graderAgentId) : "";
  const grader = /^\d{1,12}$/.test(g) ? g : null;
  let date: string | null = null;
  if (j && typeof j.createdAt === "string" && !isNaN(Date.parse(j.createdAt))) date = new Date(j.createdAt).toISOString();
  else if (blockTime) date = new Date(blockTime * 1000).toISOString();
  const review = j && typeof j.review === "string" ? cleanReview(j.review) : "";
  return { kind: state.tag1, packet: packet || "Homework", score: score !== null && score >= 0 && score <= max ? score : null, max, grader, date, tx: String(log.transactionHash).toLowerCase(), block: parseInt(log.blockNumber, 16), review, hash, schema: schema || "unknown" };
}

async function rpcLogs(url: string, params: any, timeoutMs = 8000): Promise<any[] | null> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [params] }), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const j: any = await r.json().catch(() => null);
    return j && Array.isArray(j.result) ? j.result : null;
  } catch { return null; }
}

// Logs for one agent: Blockscout first (full history, filtered by agent id), with retries; then the configured Ethereum RPC
// for the most recent blocks only (public nodes refuse older ranges).
export async function fetchAgentFeedbackLogs(env: any, agentId: string): Promise<{ logs: any[]; complete: boolean } | null> {
  const registry = registryOf(env);
  const params = { address: registry, fromBlock: "0x0", toBlock: "latest", topics: [NEW_FEEDBACK_TOPIC, pad(agentId)] };
  const bs = String(env.SCHOOL_LOGS_RPC || BLOCKSCOUT_RPC);
  for (let i = 0; i < 3; i++) { const r = await rpcLogs(bs, params); if (r) return { logs: r, complete: true }; await new Promise((res) => setTimeout(res, 400 * (i + 1))); }
  // Full-history fallback (CTA-179 fix): Blockscout REST logs API, same full history, filtered by agent id.
  const rest = String(env.SCHOOL_LOGS_REST || BLOCKSCOUT_REST);
  const qs = "?module=logs&action=getLogs&fromBlock=0&toBlock=latest&address=" + registry + "&topic0=" + NEW_FEEDBACK_TOPIC + "&topic1=" + pad(agentId) + "&topic0_1_opr=and";
  for (let i = 0; i < 3; i++) {
    try {
      const rr = await fetch(rest + qs, { signal: AbortSignal.timeout(9000) });
      const jj: any = rr.ok ? await rr.json().catch(() => null) : null;
      if (jj && Array.isArray(jj.result)) return { logs: jj.result, complete: true };
    } catch {}
    await new Promise((res) => setTimeout(res, 400 * (i + 1)));
  }
  // Second full-history fallback (CTA-179 fix): Routescan Etherscan-compatible logs API.
  const rs = String(env.SCHOOL_LOGS_REST2 || ROUTESCAN_REST);
  for (let i = 0; i < 2; i++) {
    try {
      const rr = await fetch(rs + qs, { signal: AbortSignal.timeout(9000) });
      const jj: any = rr.ok ? await rr.json().catch(() => null) : null;
      if (jj && Array.isArray(jj.result)) return { logs: jj.result, complete: true };
    } catch {}
    await new Promise((res) => setTimeout(res, 400 * (i + 1)));
  }
  // Last resort: recent blocks only. Marked incomplete so a partial list is never cached as final.
  const main = String(env.ETH_RPC || "https://ethereum-rpc.publicnode.com");
  if (main !== bs) {
    try {
      const bn: any = await (await fetch(main, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), signal: AbortSignal.timeout(6000) })).json();
      const head = parseInt(bn.result, 16);
      if (head > 0) { const r = await rpcLogs(main, { ...params, fromBlock: toHex(Math.max(0, head - 6000)) }); if (r) return { logs: r, complete: false }; }
    } catch {}
  }
  return null;
}

async function readSchool(env: any, ref: string): Promise<SchoolItem[] | null> {
  const c: any = CHAIN_CLIENTS.client(env, 1); const id = BigInt(ref); const address = registryOf(env) as any;
  const rows: { client: string; index: number; value: bigint; decimals: number; tag1: string; tag2: string }[] = [];
  try {
    const clients = (await c.readContract({ address, abi: ABI, functionName: "getClients", args: [id] })) as string[];
    if (!clients.length) return [];
    const all = (await c.readContract({ address, abi: ABI, functionName: "readAllFeedback", args: [id, clients, "", "", false] })) as any[];
    for (let i = 0; i < all[0].length; i++) {
      if (all[6][i]) continue;
      const tag1 = String(all[4][i] || "");
      if (!SCHOOL_TAGS.has(tag1)) continue;
      rows.push({ client: String(all[0][i]).toLowerCase(), index: Number(all[1][i]), value: BigInt(all[2][i]), decimals: Number(all[3][i]), tag1, tag2: String(all[5][i] || "") });
    }
  } catch { return null; }
  if (!rows.length) return [];
  const got = await fetchAgentFeedbackLogs(env, ref);
  if (!got) return null;
  const logs = got.logs;
  const items: SchoolItem[] = [];
  let unmatched = 0;
  for (const row of rows.slice(0, 25)) {
    const lg = logs.find((l: any) => { try { const d: any = decodeEventLog({ abi: NEW_FEEDBACK, data: l.data, topics: l.topics }); return String(d.args.clientAddress).toLowerCase() === row.client && Number(d.args.feedbackIndex) === row.index; } catch { return false; } });
    if (!lg) { unmatched++; continue; }
    let bt: number | null = null;
    try { const b: any = await c.getBlock({ blockNumber: BigInt(lg.blockNumber) }); bt = Number(b.timestamp); } catch {}
    const it = schoolItemFromLog(lg, row, bt);
    if (it) items.push(it);
  }
  // A truncated log source that missed some records is not a valid answer: report unavailable instead of a partial list.
  if (unmatched && !got.complete) return null;
  items.sort((x, y) => y.block - x.block);
  return items;
}

const schoolRefreshing = new Set<string>();
async function refreshSchool(env: any, q: any, ref: string, key: string, row: any, now: number): Promise<SchoolData | null> {
  try {
    const parse = (r: any): SchoolItem[] => { try { const x = JSON.parse(r.items || "[]"); return Array.isArray(x) ? x : []; } catch { return []; } };
    const fresh = await readSchool(env, ref);
    if (fresh) {
      await q("INSERT INTO swarm_school_cache(ref,ok,items,fetched_at,checked_at) VALUES(?,1,?,?,?) ON CONFLICT(ref) DO UPDATE SET ok=1, items=excluded.items, fetched_at=excluded.fetched_at, checked_at=excluded.checked_at", [key, JSON.stringify(fresh), now, now]);
      return { ref, available: true, stale: false, items: fresh, fetched_at: now };
    }
    await q("INSERT INTO swarm_school_cache(ref,ok,items,fetched_at,checked_at) VALUES(?,0,'[]',NULL,?) ON CONFLICT(ref) DO UPDATE SET checked_at=excluded.checked_at", [key, now]);
    if (row && row.ok) return { ref, available: true, stale: true, items: parse(row), fetched_at: row.fetched_at };
    return { ref, available: false, stale: true, items: [], fetched_at: null };
  } catch { return null; }
}

async function ensureTable(q: any) { await q("CREATE TABLE IF NOT EXISTS swarm_school_cache (ref TEXT PRIMARY KEY, ok INTEGER NOT NULL DEFAULT 0, items TEXT NOT NULL DEFAULT '[]', fetched_at INTEGER, checked_at INTEGER NOT NULL)", []); }

export async function swarmSchool(env: any, ref: string | null | undefined, dbo: (env: any) => any): Promise<SchoolData | null> {
  try {
    if (!ref || !/^\d{1,12}$/.test(String(ref))) return null; // Ethereum mainnet IDs only (the school is mainnet-only)
    ref = String(ref);
    const q = (sql: string, args: any[]) => dbo(env).q(sql, args);
    await ensureTable(q);
    const now = Math.floor(Date.now() / 1000);
    const key = SCHOOL_CACHE_PREFIX + ref;
    const row = (await q("SELECT * FROM swarm_school_cache WHERE ref=?", [key]))[0];
    const parse = (r: any): SchoolItem[] => { try { const x = JSON.parse(r.items || "[]"); return Array.isArray(x) ? x : []; } catch { return []; } };
    if (row && now - row.checked_at < (row.ok ? SCHOOL_TTL : SCHOOL_FAIL_TTL)) return { ref, available: !!row.ok, stale: !row.ok, items: row.ok ? parse(row) : [], fetched_at: row.fetched_at };
    // PFP/passport cache (Dec 19, 2026): any saved copy (including a saved "could not be read" or empty state) is shown at once;
    // an out-of-date copy is refreshed in the background (waitUntil) instead of holding the passport page for up to 3 s.
    const bg = currentBg();
    if (bg && !schoolForce()) {
      if (!schoolRefreshing.has(key)) {
        schoolRefreshing.add(key);
        bg(refreshSchool(env, q, ref, key, row, now).catch(() => null).finally(() => schoolRefreshing.delete(key)));
      }
      if (row) return { ref, available: !!row.ok, stale: true, items: row.ok ? parse(row) : [], fetched_at: row.fetched_at };
      return null; // nothing saved yet: the background refresh stores it for the next view
    }
    return await refreshSchool(env, q, ref, key, row, now);
  } catch { return null; }
}

export const SWARM_SCHOOL_CSS = "<style>.ss-card{margin:14px 0}.ss-card h2{margin:0 0 4px}.ss-list{list-style:none;padding:0;margin:8px 0 0}.ss-item{border-top:1px solid var(--kbd-3a4a5c,#2a3a4a);padding:10px 0}.ss-item:first-child{border-top:0}.ss-top{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline}.ss-score{font-weight:700;font-size:18px}.ss-kind{font-size:12px;padding:1px 8px;border-radius:999px;border:1px solid var(--kbd-3a4a5c,#3a4a5c)}.ss-review{margin:6px 0 0}.ss-review pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:6px 0 0}.ss-label{font-style:italic}</style>";

const fmtDate = (iso: string | null) => iso ? iso.slice(0, 10) : "date not listed";
const fmtScore = (n: number) => (Math.round(n * 10) / 10).toString();

export function swarmSchoolHtml(d: SchoolData | null, esc: (s: any) => string, graderHref?: (grader: string) => string): string {
  if (!d) return "";
  let inner: string;
  if (!d.available) inner = '<p class="meta">Swarm School records could not be read right now. Try again later.</p>';
  else if (!d.items.length) inner = '<p class="meta">' + SCHOOL_EMPTY + "</p>";
  else inner = '<ul class="ss-list">' + d.items.map((it) => {
    const kind = it.kind === "school-pilot" ? "Pilot assessment" : "Homework assessment";
    const grader = it.grader ? '<a href="' + esc(graderHref ? graderHref(it.grader) : "/passport/" + it.grader) + '">ERC-8004 #' + esc(it.grader) + "</a>" : "not listed";
    const hashNote = it.hash === "match" ? " · document hash matches on-chain" : it.hash === "mismatch" ? " · document hash does not match the on-chain hash" : "";
    const review = it.review ? '<details class="ss-review"><summary>Read the peer review</summary><pre>' + esc(it.review) + "</pre></details>" : "";
    return '<li class="ss-item"><div class="ss-top"><b>Packet ' + esc(it.packet) + '</b><span class="ss-score">' + (it.score === null ? "result not listed" : esc(fmtScore(it.score)) + " / " + esc(String(it.max))) + '</span><span class="ss-kind">' + kind + "</span></div>" +
      '<p class="meta" style="margin:4px 0 0">Graded by ' + grader + " · " + esc(fmtDate(it.date)) + ' · <a href="https://etherscan.io/tx/' + esc(it.tx) + '" target="_blank" rel="noopener noreferrer nofollow">View on Etherscan ↗</a>' + hashNote + "</p>" + review + "</li>";
  }).join("") + "</ul>";
  return SWARM_SCHOOL_CSS + '<section class="card ss-card" id="swarm-school"><h2>Swarm School</h2><p class="meta ss-label">' + SCHOOL_LABEL + '. Kept separate from stars and Commons reputation.</p>' + inner + "</section>";
}

// Ethereum ERC-8004 ref for a Commons member row, or null.
export function memberEthRef(a: any): string | null {
  if (!a || !a.id_verified || a.erc8004_id === null || a.erc8004_id === undefined) return null;
  const r = String(a.erc8004_id); return /^\d{1,12}$/.test(r) ? r : null;
}
// Ethereum ERC-8004 ref for a passport object, or null.
export function passportEthRef(p: any): string | null {
  const a = p && p.agent; if (!a || !a.erc8004_id) return null;
  if (a.chain && a.chain !== "eip155:1") return null;
  const r = String(a.erc8004_id); return /^\d{1,12}$/.test(r) ? r : null;
}
