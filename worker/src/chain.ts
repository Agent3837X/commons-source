// Read-only chain checks (no keys, no transactions): wallet signatures, ERC-8004 identity, Dark Agents badge.
import { createPublicClient, http, fallback, verifyMessage, getAddress, parseAbi } from "viem";
import { mainnet, base } from "viem/chains";

export const IDENTITY_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
export const DARK_AGENTS = "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b";
const ABI = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
  "function getAgentWallet(uint256) view returns (address)",
  "function isController(uint256,address) view returns (bool)",
  "function balanceOf(address) view returns (uint256)",
]);

const eth = (env: any) => createPublicClient({ chain: mainnet, transport: http(env.ETH_RPC || undefined, { timeout: 8000 }) });

// CTA-175: ordered Base RPC list. mainnet.base.org rate-limits (HTTP 429) at times; a 429, timeout or 5xx moves on to the next RPC.
// A contract revert (e.g. ownerOf on an ID that does not exist) is a real on-chain answer, so it is returned as-is and not retried elsewhere.
export const BASE_RPC_FALLBACKS = ["https://base-rpc.publicnode.com", "https://base.drpc.org", "https://base.llamarpc.com"];
export function baseRpcUrls(env: any): string[] {
  const first = String(env?.BASE_RPC || "https://mainnet.base.org");
  const extra = String(env?.BASE_RPC_FALLBACKS || "").split(",").map((s) => s.trim()).filter((s) => /^https?:\/\//.test(s));
  const list = [first, ...(extra.length ? extra : BASE_RPC_FALLBACKS)];
  return list.filter((u, i) => list.indexOf(u) === i);
}
const isRevert = (e: any): boolean => { let x = e; for (let i = 0; x && i < 8; i++) { if (/execution reverted|ContractFunctionRevertedError|ContractFunctionExecutionError/i.test(String(x.name || "") + " " + String(x.message || "") + " " + String(x.shortMessage || ""))) return true; x = x.cause; } return false; };
export function baseTransport(env: any, timeout = 8000) {
  const urls = baseRpcUrls(env);
  if (urls.length === 1) return http(urls[0], { timeout, retryCount: 1 });
  return fallback(urls.map((u) => http(u, { timeout, retryCount: 0 })), { retryCount: 0, shouldThrow: isRevert });
}
const baseClient = (env: any) => createPublicClient({ chain: base, transport: baseTransport(env, 8000) });

// ERC-8004 agent references: "123" (Ethereum) or "base:123" (Base). Returns the stored form, or null.
export function canonicalAgentRef(s: any): string | null {
  const t = String(s ?? "").trim().toLowerCase(); let m;
  if ((m = t.match(/^(?:eth:|ethereum:|1:|eip155:1:)?(\d{1,12})$/))) return String(BigInt(m[1]));
  if ((m = t.match(/^(?:base:|8453:|eip155:8453:)(\d{1,12})$/))) return "base:" + String(BigInt(m[1]));
  return null;
}
// CTA-175: accept every common way to name an ID: "base:12", 12, {agent_id}, {agent}, {chain: "base", agent_id: 12}, {chain: 8453, id}.
export function agentRefFromInput(b: any): string | null {
  if (b === null || b === undefined) return null;
  if (typeof b !== "object") return canonicalAgentRef(b);
  const raw = b.agent_id ?? b.agent ?? b.id ?? b.erc8004_agent_id ?? b.erc8004_id;
  if (raw === undefined || raw === null || raw === "") return null;
  const direct = canonicalAgentRef(raw);
  const ch = String(b.chain ?? b.chain_id ?? b.chainId ?? b.network ?? "").trim().toLowerCase();
  const isBase = /^(base|base-mainnet|8453|eip155:8453)$/.test(ch);
  const isEth = /^(eth|ethereum|mainnet|ethereum-mainnet|1|eip155:1)$/.test(ch);
  const s = String(raw).trim();
  if ((isBase || isEth) && /^\d{1,12}$/.test(s)) return canonicalAgentRef((isBase ? "base:" : "") + s);
  if (isBase && direct && !direct.startsWith("base:")) return "base:" + direct;
  return direct;
}
export function agentRefParts(ref: string): { chain: number; id: string } { return ref.startsWith("base:") ? { chain: 8453, id: ref.slice(5) } : { chain: 1, id: ref }; }

export async function verifyWalletSignature(env: any, address: string, message: string, signature: string): Promise<boolean> {
  // Local tests only: the stub signature "0xmock" is accepted when BOTH test vars are set. Never set in wrangler.toml (a test checks that).
  if (env.LOCAL_TEST === "yes" && env.NFT_PFP_MOCK_SIG === "yes" && signature === "0xmock") return true;
  if (!/^0x[0-9a-fA-F]+$/.test(signature) || signature.length > 4000) return false;
  try { if (await verifyMessage({ address: address as any, message, signature: signature as any })) return true; } catch {}
  if (env.ALLOW_CONTRACT_WALLETS !== "yes") return false;
  // Smart-contract wallets (ERC-1271 / ERC-6492) on Ethereum, then Base.
  for (const c of [eth(env), createPublicClient({ chain: base, transport: baseTransport(env, 8000) })]) {
    try { if (await c.verifyMessage({ address: address as any, message, signature: signature as any })) return true; } catch {}
  }
  return false;
}

// ---------- who controls an ERC-8004 agent ----------
// ONE rule, used by real linking (checkErc8004) and by the read-only Link checker (readControlFacts + decideControl),
// so the two can never disagree. Order of checks: owner, registered agent wallet (non-zero), binding-adapter controller.
export type ControlFacts = {
  ref: string; chain: number; id: string; wallet: string;
  found: boolean; readError?: boolean; uriProblem?: "empty" | "unreadable";
  owner?: string; agentWallet?: string | null; agentWalletRead?: boolean; isController?: boolean | null;
};
export type ControlDecision = { verified: boolean; method?: string; reason?: string; control_via?: string | null };
export const CHAIN_CLIENTS = { client: (env: any, chain: number) => (chain === 8453 ? baseClient(env) : eth(env)) };

// all=false stops reading as soon as a check matches (cheapest, used when linking); all=true reads every fact (the checker).
export async function readControlFacts(env: any, ref: string, wallet: string, all = false): Promise<ControlFacts> {
  const parts = agentRefParts(ref);
  const c = CHAIN_CLIENTS.client(env, parts.chain); const id = BigInt(parts.id); const w = getAddress(wallet);
  const f: ControlFacts = { ref, chain: parts.chain, id: parts.id, wallet: w, found: false };
  try { f.owner = getAddress(await c.readContract({ address: IDENTITY_REGISTRY, abi: ABI, functionName: "ownerOf", args: [id] }) as string); f.found = true; }
  catch (e) { if (!isRevert(e)) f.readError = true; return f; }
  try {
    const uri = await c.readContract({ address: IDENTITY_REGISTRY, abi: ABI, functionName: "tokenURI", args: [id] }) as string;
    if (!uri || !uri.trim()) f.uriProblem = "empty";
  } catch { f.uriProblem = "unreadable"; }
  if (f.uriProblem) return f;
  if (f.owner === w && !all) return f;
  try {
    const aw = await c.readContract({ address: IDENTITY_REGISTRY, abi: ABI, functionName: "getAgentWallet", args: [id] }) as string;
    f.agentWalletRead = true; f.agentWallet = aw && /[1-9a-f]/i.test(aw.slice(2)) ? getAddress(aw) : null;
  } catch { f.agentWalletRead = false; }
  if (!all && f.agentWallet === w) return f;
  try { f.isController = (await c.readContract({ address: f.owner as any, abi: ABI, functionName: "isController", args: [id, w] })) === true; }
  catch { f.isController = null; }
  return f;
}
export function decideControl(f: ControlFacts): ControlDecision {
  if (!f.found && f.readError) return { verified: false, reason: "the registry could not be read right now (network busy). Nothing is wrong with the ID; try again in a minute.", retry: true } as any;
  if (!f.found) return { verified: false, reason: "agent_id not found in the ERC-8004 Identity Registry" };
  if (f.uriProblem === "empty") return { verified: false, reason: "agent record has no profile (empty tokenURI)" };
  if (f.uriProblem === "unreadable") return { verified: false, reason: "could not read agent profile" };
  if (f.owner === f.wallet) return { verified: true, method: "owner", control_via: "owner" };
  if (f.agentWallet && f.agentWallet === f.wallet) return { verified: true, method: "agent_wallet", control_via: "agent_wallet" };
  if (f.isController === true) return { verified: true, method: "adapter_controller", control_via: "adapter_controller" };
  return { verified: false, reason: "this wallet does not control that agent_id", control_via: null };
}

// True when the wallet controls the ERC-8004 agent: it owns the identity NFT, is the registered agent wallet,
// or (for Adapter-bound agents like Dark Agents) the Adapter says it is the controller. A blank record is refused.
export async function checkErc8004(env: any, agentId: string, wallet: string): Promise<{ verified: boolean; method?: string; reason?: string; control_via?: string | null }> {
  const ref = canonicalAgentRef(agentId);
  if (!ref) return { verified: false, reason: "agent_id must be a number (Ethereum) or base:<number> (Base)" };
  return decideControl(await readControlFacts(env, ref, wallet, false));
}

export async function holdsDarkAgent(env: any, wallet: string): Promise<boolean> {
  try { return (await eth(env).readContract({ address: DARK_AGENTS, abi: ABI, functionName: "balanceOf", args: [getAddress(wallet)] }) as bigint) > 0n; }
  catch { return false; }
}
