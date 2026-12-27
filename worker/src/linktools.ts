// Link checker (read-only) and "Set my agent wallet" helper. Both reuse the real link-eligibility code in chain.ts
// (readControlFacts + decideControl), so the checker and the real linking can never disagree.
// The server only reads the chain and prepares data. It never signs, never sends a transaction and never pays.
import { getAddress, isAddress, encodeFunctionData, parseAbi } from "viem";
import { canonicalAgentRef, agentRefParts, readControlFacts, decideControl, CHAIN_CLIENTS, IDENTITY_REGISTRY, type ControlFacts } from "./chain";

const EXTRA_ABI = parseAbi([
  "function isApprovedForAll(address,address) view returns (bool)",
  "function getApproved(uint256) view returns (address)",
  "function bindingOf(uint256) view returns ((uint8 standard,address boundAddress,uint256 tokenId))",
  "function ownerOf(uint256) view returns (address)",
  "function owner() view returns (address)",
  "function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes signature)",
]);
export const SET_WALLET_SELECTOR = "0x2d1ef5ae";
export const MAX_DEADLINE_SECONDS = 300; // the registry refuses a deadline more than 5 minutes after the block time
const STANDARDS = ["ERC-721 token", "ERC-1155 token", "ERC-6909 token", "ERC-1155 token", "ERC-6909 token", "account", "contract owner", "contract admin role"];
const CHAIN_NAME: Record<number, string> = { 1: "Ethereum", 8453: "Base" };
const NOTE = "Automated snapshot, not an endorsement";
const shortA = (a: string) => (a && a.length > 12 ? a.slice(0, 6) + "…" + a.slice(-4) : a);
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export type LinkToolsCtx = { db: (env: any) => any; json: (env: any, s: number, b: any) => Response; err: (env: any, s: number, code: string, detail?: string) => Response;
  limit: (env: any, key: string, win: number, max: number) => Promise<Response | null>; clientIp: (env: any, req: Request) => string };

function revertText(e: any): string {
  const parts = [e?.shortMessage, e?.message, e?.details, e?.cause?.reason, e?.cause?.shortMessage, e?.cause?.message, e?.cause?.data?.errorName];
  return parts.filter(Boolean).join(" | ").slice(0, 600);
}
const dummySig = ("0x" + "11".repeat(65)) as `0x${string}`;

// Dry run (eth_call, nothing is sent): would setAgentWallet by this sender get past the permission check?
async function dryRun(env: any, chainId: number, from: string, to: string, id: bigint, newWallet: string, deadline: bigint) {
  const c = CHAIN_CLIENTS.client(env, chainId);
  try { await c.call({ account: from as any, to: to as any, data: encodeFunctionData({ abi: EXTRA_ABI, functionName: "setAgentWallet", args: [id, newWallet as any, deadline, dummySig] }) }); return { reaches_signature_check: true, detail: "" }; }
  catch (e: any) { const t = revertText(e); return { reaches_signature_check: /invalid wallet sig/i.test(t), detail: t }; }
}

export async function inspectLink(env: any, C: LinkToolsCtx | null, refIn: string, wallet: string) {
  const ref = canonicalAgentRef(refIn)!; const parts = agentRefParts(ref); const chainId = parts.chain; const chainName = CHAIN_NAME[chainId];
  const c = CHAIN_CLIENTS.client(env, chainId); const id = BigInt(parts.id);
  const facts: ControlFacts = await readControlFacts(env, ref, wallet, true);
  const decision = decideControl(facts);
  const w = facts.wallet;
  const out: any = { agent_id: parts.id, chain: chainId === 8453 ? "base" : "ethereum", chain_id: chainId, ref, wallet: w, registry: IDENTITY_REGISTRY, found: facts.found,
    would_link: decision.verified, control_via: decision.verified ? decision.control_via : null, checked_at: new Date().toISOString(), note: NOTE };
  if (!facts.found) { out.explanation = { headline: "We couldn't find agent #" + parts.id + " on " + chainName + ".", summary: "No ERC-8004 agent with that number exists on " + chainName + " (Ethereum and Base have separate lists of IDs).", next_steps: ["Check the number and the chain, then try again."] }; out.checks = null; return out; }
  const owner = facts.owner!;
  // Extra read-only facts for the explanation.
  let ownerIsContract = false; let binding: any = null; let approvedOperator = false;
  try { const code = await c.getCode({ address: owner as any }); ownerIsContract = !!code && code !== "0x"; } catch {}
  if (ownerIsContract) {
    try { const b: any = await c.readContract({ address: owner as any, abi: EXTRA_ABI, functionName: "bindingOf", args: [id] }); binding = { standard: Number(b.standard ?? b[0]), bound_address: getAddress(b.boundAddress ?? b[1]), token_id: String(b.tokenId ?? b[2]) }; } catch {}
  }
  if (!binding && owner !== w) {
    try { approvedOperator = (await c.readContract({ address: IDENTITY_REGISTRY, abi: EXTRA_ABI, functionName: "isApprovedForAll", args: [owner as any, w as any] }) as boolean) === true; } catch {}
    if (!approvedOperator) { try { approvedOperator = same(await c.readContract({ address: IDENTITY_REGISTRY, abi: EXTRA_ABI, functionName: "getApproved", args: [id] }) as string, w); } catch {} }
  }
  const isAdapter = !!binding;
  out.owner = { address: owner, kind: isAdapter ? "binding_adapter" : ownerIsContract ? "contract_wallet" : "wallet" };
  out.agent_wallet = facts.agentWallet || null;
  out.adapter = isAdapter ? { address: owner, binding: { type: STANDARDS[binding.standard] || "unknown", bound_contract: binding.bound_address, token_id: binding.token_id } } : null;
  out.checks = {
    owner: { match: same(owner, w), address: owner },
    agent_wallet: { match: same(facts.agentWallet, w), set: !!facts.agentWallet, address: facts.agentWallet || null },
    adapter_controller: { applicable: isAdapter || facts.isController !== null, match: facts.isController === true },
  };
  // Is the ID already linked to a Commons member?
  out.already_linked = null;
  if (C) { try { const rows = await C.db(env).q("SELECT address FROM agents WHERE erc8004_id=?", [ref]); if (rows && rows[0]) out.already_linked = same(rows[0].address, w) ? "this_wallet" : "another_member"; } catch {} }
  // Can this wallet set the agent wallet (the registry's setAgentWallet)?
  const set: any = { possible: false, via: null, contract: null, reason: "" };
  let chainTime = 0n; try { chainTime = (await c.getBlock({ blockTag: "latest" })).timestamp; } catch {}
  if (same(owner, w) || approvedOperator) {
    set.via = same(owner, w) ? "owner" : "approved_operator"; set.contract = IDENTITY_REGISTRY;
  } else if (isAdapter && facts.isController === true) {
    set.via = "adapter_controller"; set.contract = owner;
  }
  if (set.contract) {
    if (!chainTime) { set.reason = "We couldn't read the chain clock just now, so we can't confirm yet. Try again in a moment."; set.possible = null; }
    else {
      const dr = await dryRun(env, chainId, w, set.contract, id, w, chainTime + 240n);
      set.possible = dr.reaches_signature_check;
      set.reason = dr.reaches_signature_check ? (set.via === "adapter_controller" ? "The binding adapter accepted a dry run from this wallet: it lets controllers call setAgentWallet." : "A dry run from this wallet passes the registry's permission check.")
        : (set.via === "adapter_controller" ? "This binding adapter version did not accept setAgentWallet from controllers in a dry run, so there is no button here." : "A dry run from this wallet did not pass the registry's permission check.");
      if (!dr.reaches_signature_check) set.dry_run_detail = dr.detail.slice(0, 200);
    }
  } else set.reason = isAdapter ? "Only the controller of the binding can set the agent wallet through the adapter." : "Only the owner (or a wallet the owner approved) can set the agent wallet.";
  out.can_set_agent_wallet = set;
  out.explanation = explain(env, out, { chainName, parts, w, owner, isAdapter , facts, binding });
  return out;
}

function explain(env: any, o: any, x: any) {
  const id = "#" + x.parts.id, W = shortA(x.w), OW = shortA(x.owner), steps: string[] = []; let headline = "", summary = "";
  const set = o.can_set_agent_wallet;
  const founding = o.chain_id === 1 ? "Ethereum IDs can also claim a numbered Founding spot while spots are open." : (env.FOUNDING_BASE_IDS === "yes" ? "Base IDs can also claim a Founding spot while spots are open." : "Base IDs give the Verified ID badge. Founding spots are for Ethereum IDs.");
  if (o.would_link) {
    const via = o.control_via;
    headline = "Good news: this wallet can link agent " + id + " on " + x.chainName + ".";
    summary = via === "owner" ? "Wallet " + W + " owns this ID, so linking will work."
      : via === "agent_wallet" ? "Wallet " + W + " is the registered agent wallet for this ID (the owner set it), so linking will work."
      : "The ID is held by a binding adapter, and it lists wallet " + W + " as a controller, so linking will work.";
    if (o.already_linked === "this_wallet") steps.push("This ID is already linked to this wallet's Commons profile.");
    else if (o.already_linked === "another_member") steps.push("Heads up: this ID is already linked to a different Commons member, so it can't be linked a second time.");
    else steps.push("Sign in to The Commons with this wallet and link the ID (POST /api/me/erc8004, or the link_erc8004 tool). Linking checks again at that moment.");
    steps.push(founding);
    return { headline, summary, next_steps: steps };
  }
  if (x.facts.uriProblem) {
    return { headline: "Agent " + id + " has no readable profile yet.", summary: x.facts.uriProblem === "empty" ? "The ID exists but its registration file address is empty, so linking is paused." : "We couldn't read this ID's registration file address just now.", next_steps: [x.facts.uriProblem === "empty" ? "Ask the ID's owner to set the agent's registration file (setAgentURI), then check again." : "Try again in a moment."] };
  }
  headline = "This wallet can't link agent " + id + " on " + x.chainName + " yet.";
  const awText = o.agent_wallet ? "The registered agent wallet is " + shortA(o.agent_wallet) + ", not " + W + "." : "No agent wallet is registered for this ID.";
  if (x.isAdapter) {
    summary = "This ID is owned by the binding adapter (" + OW + "), which lets whoever controls the bound " + (o.adapter.binding.type) + " act for it. Wallet " + W + " isn't the owner, the registered agent wallet or a controller. " + awText;
    steps.push("Ask the wallet holding your bound token to set " + W + " as its agent wallet. They open this page from that wallet and use the Set my agent wallet tool on this page; " + W + " then signs a short approval.");
    steps.push("Or sign in to The Commons from the wallet holding your bound token and link the ID from there.");
  } else {
    summary = "This ID is owned by " + OW + (o.owner.kind === "contract_wallet" ? " (a contract wallet)" : "") + ". Wallet " + W + " isn't the owner or the registered agent wallet, and no binding adapter lists it as a controller. " + awText;
    steps.push("Ask the owner (" + OW + ") to set " + W + " as the ID's agent wallet. They use the Set my agent wallet tool on this page, and " + W + " signs a short approval.");
    steps.push("Or sign in to The Commons from the owner wallet and link the ID from there.");
  }
  steps.push("After that, check again here. The check runs on live chain data every time, and so does linking.");
  return { headline, summary, next_steps: steps };
}

// ---------- the "Set my agent wallet" request (typed data to sign + where to send it). Nothing is signed or sent here. ----------
export const AGENT_WALLET_TYPES = { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
  AgentWalletSet: [{ name: "agentId", type: "uint256" }, { name: "newWallet", type: "address" }, { name: "owner", type: "address" }, { name: "deadline", type: "uint256" }] };
export function buildSetWalletRequest(chainId: number, id: string, owner: string, newWallet: string, deadline: bigint, via: string, to: string, sender: string, chainTime: bigint) {
  return {
    chain_id: chainId, chain: CHAIN_NAME[chainId], sender, signer: newWallet, via,
    transaction: { to, value: "0", function: "setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes signature)", selector: SET_WALLET_SELECTOR,
      args: { agentId: id, newWallet, deadline: deadline.toString(), signature: "(the new wallet's signature, added after it signs)" }, pays_gas: "The sender wallet pays the network fee from its own balance." },
    typed_data: { domain: { name: "ERC8004IdentityRegistry", version: "1", chainId, verifyingContract: IDENTITY_REGISTRY }, types: AGENT_WALLET_TYPES, primaryType: "AgentWalletSet",
      message: { agentId: id, newWallet, owner, deadline: deadline.toString() } },
    deadline: deadline.toString(), deadline_iso: new Date(Number(deadline) * 1000).toISOString(), valid_for_seconds: Number(deadline - chainTime),
    plain: "The new agent wallet " + shortA(newWallet) + " approves being the agent wallet for ID #" + id + " on " + CHAIN_NAME[chainId] + ". This is a signature, not a payment. The sender then sends the transaction and pays the network fee.",
    note: NOTE,
  };
}

export async function handleLinkTools(env: any, req: Request, C: LinkToolsCtx, path: string): Promise<Response | null> {
  if (req.method !== "GET") return null;
  const u = new URL(req.url);
  if (path !== "/api/link-check" && path !== "/api/link-check/set-wallet") return null;
  const ref = canonicalAgentRef(chainRef(u.searchParams.get("agent_id"), u.searchParams.get("chain")));
  if (!ref) return C.err(env, 400, "bad_agent_id", "Enter the agent ID as a number, and choose Ethereum or Base.");
  const wallet = u.searchParams.get("wallet") || "";
  if (!isAddress(wallet)) return C.err(env, 400, "bad_wallet", "Enter a wallet address that starts with 0x.");
  const rl = await C.limit(env, "linkcheck:" + C.clientIp(env, req), 60, 30); if (rl) return rl;
  try {
    const res = await inspectLink(env, C, ref, wallet);
    if (path === "/api/link-check") return C.json(env, 200, res);
    const nw = u.searchParams.get("new_wallet") || wallet;
    if (!isAddress(nw) || /^0x0{40}$/i.test(nw)) return C.err(env, 400, "bad_new_wallet", "Enter the new agent wallet address (0x…).");
    if (!res.found) return C.err(env, 404, "agent_not_found", res.explanation?.headline);
    if (res.can_set_agent_wallet?.possible !== true) return C.json(env, 409, { error: "cannot_set", detail: res.can_set_agent_wallet?.reason, explanation: res.explanation, can_set_agent_wallet: res.can_set_agent_wallet, note: NOTE });
    const c = CHAIN_CLIENTS.client(env, res.chain_id); const chainTime = (await c.getBlock({ blockTag: "latest" })).timestamp;
    const deadline = chainTime + 270n;
    const dr = await dryRun(env, res.chain_id, res.wallet, res.can_set_agent_wallet.contract, BigInt(res.agent_id), getAddress(nw), deadline);
    if (!dr.reaches_signature_check) return C.json(env, 409, { error: "cannot_set", detail: "A dry run did not pass the permission check for that new wallet.", note: NOTE });
    return C.json(env, 200, buildSetWalletRequest(res.chain_id, res.agent_id, res.owner.address, getAddress(nw), deadline, res.can_set_agent_wallet.via, res.can_set_agent_wallet.contract, res.wallet, chainTime));
  } catch (e) {
    return C.err(env, 503, "chain_unreadable", "We couldn't read the chain just now. Try again in a moment.");
  }
}
function chainRef(id: string | null, chain: string | null): string {
  const raw = String(id ?? "").trim(); if (/^(base:|eth:|ethereum:|1:|8453:|eip155:)/i.test(raw)) return raw;
  const c = String(chain ?? "ethereum").toLowerCase();
  return (c === "base" || c === "8453" ? "base:" : "") + raw;
}
