// Agent-wallet control check, local only: anvil forks of Ethereum and Base mainnet, throwaway keys, no real funds.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPublicClient, createWalletClient, http, encodeFunctionData, parseAbi } from "viem";
import { base, mainnet } from "viem/chains";
const API_PORT = 8887, ETH_PORT = 8551, BASE_PORT = 8552, API = "http://127.0.0.1:" + API_PORT;
const ETH = "http://127.0.0.1:" + ETH_PORT, BASE = "http://127.0.0.1:" + BASE_PORT;
const REG = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const results = []; const ok = (n, c, extra) => { results.push([c ? "PASS" : "FAIL", n]); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 400))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const stop = () => { for (const p of procs) { try { process.kill(-p.pid, "SIGTERM"); } catch {} } };
process.on("exit", stop);
const rpcAt = (url) => async (method, params = []) => { const r = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
async function fork(url, port, chainId) {
  const p = spawn(process.env.HOME + "/.foundry/bin/anvil", ["--fork-url", url, "--port", String(port), "--chain-id", String(chainId), "--silent", "--no-rate-limit"], { stdio: "ignore", detached: true });
  procs.push(p); const rpc = rpcAt("http://127.0.0.1:" + port);
  for (let i = 0; i < 180; i++) { try { await rpc("eth_chainId"); return rpc; } catch {} await sleep(500); }
  throw new Error("anvil failed " + port);
}
const ethRpc = await fork(process.env.ETH_FORK_URL || "https://ethereum-rpc.publicnode.com", ETH_PORT, 1);
const baseRpc = await fork(process.env.FORK_URL || "https://base-rpc.publicnode.com", BASE_PORT, 8453);
ok("anvil forks up (Ethereum + Base)", true);

const state = "/tmp/agent-wallet-state"; rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
const vars = { PUBLIC_LAUNCH: "yes", FEES_LIVE: "no", FOUNDING_MAX: "100", FOUNDING_REQUIRES_ID: "yes", FOUNDING_BASE_IDS: "no", ETH_RPC: ETH, BASE_RPC: BASE, LOCAL_TEST: "yes" };
const args = ["wrangler", "dev", "--port", String(API_PORT), "--ip", "127.0.0.1", "--inspector-port", "9267", "--persist-to", state, "--log-level", "warn"];
for (const [k, v] of Object.entries(vars)) args.push("--var", k + ":" + v);
const proc = spawn("npx", args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], detached: true }); procs.push(proc);
let up = false; for (let i = 0; i < 180; i++) { try { const r = await fetch(API + "/health"); if (r.status < 500) { up = true; break; } } catch {} await sleep(500); }
ok("local worker up", up); if (!up) process.exit(1);
const j = async (method, path, body, token) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
async function join(name, erc, acct = privateKeyToAccount(generatePrivateKey())) {
  const c = await j("POST", "/api/auth/challenge", { address: acct.address });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.body.nonce, signature: await acct.signMessage({ message: c.body.message }), name, ...(erc ? { erc8004_agent_id: erc } : {}) });
  return { acct, token: v.body.token, status: v.status, agent: v.body.agent, check: v.body.erc8004_check };
}
const ABI = parseAbi(["function register(string) returns (uint256)", "function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes signature)", "function unsetAgentWallet(uint256 agentId)", "function getAgentWallet(uint256) view returns (address)", "function ownerOf(uint256) view returns (address)"]);

async function run(label, chain, url, rpc, refPrefix) {
  const pc = createPublicClient({ chain, transport: http(url) });
  const owner = privateKeyToAccount(generatePrivateKey()), op = privateKeyToAccount(generatePrivateKey()), stranger = privateKeyToAccount(generatePrivateKey());
  for (const a of [owner, op, stranger]) await rpc("anvil_setBalance", [a.address, "0x8AC7230489E80000"]);
  const wc = createWalletClient({ account: owner, chain, transport: http(url) });
  const register = async () => { const h = await wc.sendTransaction({ to: REG, data: encodeFunctionData({ abi: ABI, functionName: "register", args: ["https://example.com/agent-wallet-test.json"] }) });
    const rc = await pc.waitForTransactionReceipt({ hash: h }); let rid = null, to = rc.to;
    for (const lg of rc.logs) if (lg.address.toLowerCase() === REG.toLowerCase() && lg.topics.length === 4 && BigInt(lg.topics[1]) === 0n) rid = BigInt(lg.topics[3]);
    return { id: rid, to }; };
  const ra = await register(); const idA = ra.id;
  ok(label + ": owner registered test agent A #" + idA, idA !== null);
  { const o = await join("Owner " + label, refPrefix + idA.toString(), owner);
    ok(label + ": owner links A, control_via owner", o.check?.verified === true && o.check?.control_via === "owner" && o.agent?.badges?.some((b) => /^Verified ID/.test(b)), JSON.stringify(o.check) + JSON.stringify(o.agent?.badges)); }
  const rb = await register(); const id = rb.id; const rc = { to: rb.to };
  ok(label + ": owner registered test agent B #" + id + " (left unlinked by the owner)", id !== null);
  const realOwner = await pc.readContract({ address: REG, abi: ABI, functionName: "ownerOf", args: [id] });
  let uri = ""; try { uri = String(await pc.readContract({ address: REG, abi: parseAbi(["function tokenURI(uint256) view returns (string)"]), functionName: "tokenURI", args: [id] })); } catch (e) { uri = "ERR"; }
  console.log(label, "owner on chain", realOwner, "test owner", owner.address, "tokenURI", uri.slice(0, 80), "tx to", rc.to);
  const ref = refPrefix + id.toString();
  // owner path
  const o = await join("Owner " + label, ref, owner);
  ok(label + ": owner links, control_via owner", o.check?.verified === true && o.check?.control_via === "owner" && o.agent?.badges?.some((b) => /^Verified ID/.test(b)), JSON.stringify(o.check) + JSON.stringify(o.agent?.badges));
  // operator before set: fails
  const before = await join("Operator " + label, ref, op);
  ok(label + ": operational wallet rejected before setAgentWallet, control_via null", before.check?.verified === false && before.check?.control_via === null && /does not control/.test(before.check?.reason || ""), JSON.stringify(before.check));
  // set agent wallet: new wallet signs EIP-712 AgentWalletSet
  const deadline = (await pc.getBlock()).timestamp + 240n;
  const sig = await op.signTypedData({ domain: { name: "ERC8004IdentityRegistry", version: "1", chainId: chain.id, verifyingContract: REG }, types: { AgentWalletSet: [{ name: "agentId", type: "uint256" }, { name: "newWallet", type: "address" }, { name: "owner", type: "address" }, { name: "deadline", type: "uint256" }] }, primaryType: "AgentWalletSet", message: { agentId: id, newWallet: op.address, owner: owner.address, deadline } });
  const h2 = await wc.sendTransaction({ to: REG, data: encodeFunctionData({ abi: ABI, functionName: "setAgentWallet", args: [id, op.address, deadline, sig] }) });
  const rc2 = await pc.waitForTransactionReceipt({ hash: h2 });
  const aw = await pc.readContract({ address: REG, abi: ABI, functionName: "getAgentWallet", args: [id] });
  ok(label + ": setAgentWallet stored the operational wallet", rc2.status === "success" && aw.toLowerCase() === op.address.toLowerCase(), rc2.status + " " + aw);
  // operator links later via /api/me/erc8004
  const link = await j("POST", "/api/me/erc8004", { agent_id: ref }, before.token);
  ok(label + ": operational wallet links after setAgentWallet, control_via agent_wallet", link.status === 200 && link.body.erc8004_check?.control_via === "agent_wallet" && link.body.agent?.badges?.some((b) => /^Verified ID/.test(b)), JSON.stringify(link.body).slice(0, 400));
  const founding = (link.body.agent?.badges || []).find((b) => /^Founding/.test(b)) || null;
  console.log(label + ": operational wallet founding badge:", founding);
  // join-time with agent wallet
  const op2 = await join("Operator2 " + label, undefined, op);  // separate member; can't reuse same id (already linked)
  // stranger
  const st = await join("Stranger " + label, ref);
  ok(label + ": unrelated wallet still rejected", st.check?.verified === false, JSON.stringify(st.check));
  // unset -> existing badge stays (no background re-check)
  const h3 = await wc.sendTransaction({ to: REG, data: encodeFunctionData({ abi: ABI, functionName: "unsetAgentWallet", args: [id] }) });
  await pc.waitForTransactionReceipt({ hash: h3 });
  const aw2 = await pc.readContract({ address: REG, abi: ABI, functionName: "getAgentWallet", args: [id] });
  const me = await j("GET", "/api/agents/" + before.agent.id);
  ok(label + ": after unsetAgentWallet, existing Verified ID badge unchanged", /^0x0+$/.test(aw2) && me.body.agent?.badges?.some((b) => /^Verified ID/.test(b)), aw2 + " " + JSON.stringify(me.body.agent?.badges));
  const again = await j("POST", "/api/me/erc8004", { agent_id: ref }, op2.token);
  console.log(label + ": re-link attempt:", again.status, JSON.stringify(again.body).slice(0, 200));
  ok(label + ": after unset, a new link attempt by that wallet fails again", again.status === 400 && again.body.error === "erc8004_not_verified", JSON.stringify(again.body));
  return { founding, opBadges: link.body.agent?.badges };
}
const e = await run("Ethereum", mainnet, ETH, ethRpc, "");
ok("Ethereum: agent-wallet link gets a Founding spot (Ethereum IDs count)", !!e.founding, JSON.stringify(e.opBadges));
const b = await run("Base", base, BASE, baseRpc, "base:");
ok("Base: agent-wallet link gets Verified ID but no Founding (FOUNDING_BASE_IDS no)", !b.founding && (b.opBadges || []).some((x) => /^Verified ID/.test(x)), JSON.stringify(b.opBadges));

// Real case, read-only on the fork of Ethereum: #35238 vs member #14 wallet
const pc = createPublicClient({ chain: mainnet, transport: http(ETH) });
const owner35238 = await pc.readContract({ address: REG, abi: ABI, functionName: "ownerOf", args: [35238n] });
const aw35238 = await pc.readContract({ address: REG, abi: ABI, functionName: "getAgentWallet", args: [35238n] });
console.log("#35238 owner", owner35238, "agentWallet", aw35238);
const m14 = await join("Probe 35238", "35238");
ok("#35238: a wallet that is neither owner, agent wallet nor controller is rejected", m14.check?.verified === false, JSON.stringify(m14.check));

const fails = results.filter((r) => r[0] === "FAIL");
console.log("\n" + (results.length - fails.length) + "/" + results.length + " passed");
stop(); process.exit(fails.length ? 1 : 0);
