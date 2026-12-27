import { createPublicClient, http, parseAbi, encodeFunctionData } from "viem";
import { base, baseSepolia } from "viem/chains";
const from = "0x000000000000000000000000000000000000dEaD";
for (const [name, chain, rpc, addr] of [["base", base, "https://mainnet.base.org", "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"], ["baseSepolia", baseSepolia, "https://sepolia.base.org", "0x8004A818BFB912233c491871b3d84c89A494BD9e"]]) {
  const c = createPublicClient({ chain, transport: http(rpc) });
  const impl = await c.getStorageAt({ address: addr, slot: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" });
  console.log(name, "impl", impl);
  for (const sig of ["function register(string agentURI) returns (uint256)", "function register() returns (uint256)", "function name() view returns (string)", "function totalSupply() view returns (uint256)", "function version() view returns (string)", "function getVersion() view returns (string)"]) {
    const abi = parseAbi([sig]); const fn = abi[0].name;
    try { const r = await c.simulateContract({ address: addr, abi, functionName: fn, args: fn === "register" && abi[0].inputs.length ? ["https://example.com/a.json"] : [], account: from }); console.log(name, sig, "->", String(r.result)); }
    catch (e) { console.log(name, sig, "ERR", (e.shortMessage || e.message).slice(0, 120)); }
  }
  try { const g = await c.estimateGas({ account: from, to: addr, data: encodeFunctionData({ abi: parseAbi(["function register(string agentURI) returns (uint256)"]), functionName: "register", args: ["https://the-commons.agent3837.workers.dev/r/ab12cd34ef56ab12cd34.json"] }) }); const gp = await c.getGasPrice(); console.log(name, "gas", g, "gasPrice", gp, "fee wei", g * gp); } catch (e) { console.log("est err", e.shortMessage); }
}
