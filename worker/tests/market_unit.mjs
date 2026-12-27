// Marketplace order validation, unit tests (no network): exact 2.5% fee to Wallet 1, owner/approval/status verdicts,
// expiry limits, wrong chain, tampered orders and signatures. Throwaway keys generated here; nothing is sent anywhere.
import { readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import * as M from "../src/market-core.ts";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const env = {}; const now = 1_800_000_000;
const sep = M.chainByKey(env, "sepolia"), bsep = M.chainByKey(env, "base-sepolia");
const seller = privateKeyToAccount(generatePrivateKey()), other = privateKeyToAccount(generatePrivateKey());
const W1 = "0xef6343b63b5ddbc937f344d2698e18c05fb04461";
const base = (o = {}) => M.orderJson(M.buildOrder({ offerer: seller.address, token: sep.registry, tokenId: "42", price: M.parseEthPrice("0.05"), counter: 0n, now, days: 30, salt: 7n, ...o }));
const check = (j, tokens = [sep.registry], e = env) => M.checkOrderShape(e, sep, j, now, tokens);
const mut = (f) => { const j = base(); f(j); return j; };
const err = (r) => (r.ok ? "ok" : r.error);

// ---- constants ----
ok("Seaport 1.6 address is the verified one", M.SEAPORT === "0x0000000000000068F116a894984e2DB1123eB395");
ok("fee recipient is Wallet 1 and the fee is 250 bps", M.FEE_TO.toLowerCase() === W1 && M.FEE_BPS === 250n);
ok("default chains are test networks only", JSON.stringify(M.enabledChains({}).map((c) => c.key)) === '["sepolia","base-sepolia"]');
ok("mainnet chains stay off unless MARKET_MAINNET=yes", M.chainByKey({ MARKET_CHAINS: "ethereum,base,sepolia" }, "ethereum") === null && M.chainByKey({ MARKET_CHAINS: "ethereum,base" }, "base") === null);
ok("unknown chain is refused", M.chainByKey(env, "polygon") === null && M.chainByKey(env, "") === null);
ok("test adapters ignored without LOCAL_TEST", M.chainByKey({ MARKET_TEST_ADAPTERS: "sepolia:0x" + "11".repeat(20) }, "sepolia").adapters.length === 0 && M.chainByKey({ LOCAL_TEST: "yes", MARKET_TEST_ADAPTERS: "sepolia:0x" + "11".repeat(20) }, "sepolia").adapters.length === 1);

// ---- happy path ----
const g = check(base());
ok("well-formed listing passes", g.ok, g.ok ? "" : JSON.stringify(g));
ok("fee is exactly 2.5% (0.05 ETH -> 0.00125 fee, 0.04875 to seller)", g.ok && M.formatEth(g.shape.fee) === "0.00125" && M.formatEth(g.shape.sellerGets) === "0.04875" && M.formatEth(g.shape.price) === "0.05");
ok("default expiry 30 days", g.ok && g.shape.endTime - now === 30 * 86400);
ok("180 days is allowed", check(base({ days: 180 })).ok);

// ---- fee ----
ok("fee 1 wei short is refused", err(check(mut((j) => { j.consideration[1].startAmount = j.consideration[1].endAmount = String(BigInt(j.consideration[1].startAmount) - 1n); j.consideration[0].startAmount = j.consideration[0].endAmount = String(BigInt(j.consideration[0].startAmount) + 1n); })) ) === "bad_fee");
ok("fee 2.4% is refused", err(check(mut((j) => { const p = 50_000_000_000_000_000n; const f = p * 240n / 10000n; j.consideration[1].startAmount = j.consideration[1].endAmount = String(f); j.consideration[0].startAmount = j.consideration[0].endAmount = String(p - f); }))) === "bad_fee");
ok("fee 2.6% is refused", err(check(mut((j) => { const p = 50_000_000_000_000_000n; const f = p * 260n / 10000n; j.consideration[1].startAmount = j.consideration[1].endAmount = String(f); j.consideration[0].startAmount = j.consideration[0].endAmount = String(p - f); }))) === "bad_fee");
ok("fee to another wallet is refused", err(check(mut((j) => { j.consideration[1].recipient = other.address; }))) === "bad_fee");
ok("fee recipient can't be redirected by env (PAY_TO ignored)", err(check(mut((j) => { j.consideration[1].recipient = other.address; }), [sep.registry], { PAY_TO: other.address, MARKET_FEE_TO: other.address })) === "bad_fee");
ok("missing fee item (one payment) is refused", err(check(mut((j) => { j.consideration = [j.consideration[0]]; }))) === "bad_consideration");
ok("extra third payment is refused", err(check(mut((j) => { j.consideration.push({ ...j.consideration[1], recipient: other.address }); }))) === "bad_consideration");
ok("fee listed first / seller second is refused", err(check(mut((j) => { j.consideration.reverse(); }))) === "bad_consideration");
ok("seller payment to a different wallet is refused", err(check(mut((j) => { j.consideration[0].recipient = other.address; }))) === "bad_consideration");
ok("ERC-20 payment is refused (native ETH only)", err(check(mut((j) => { j.consideration.forEach((c) => { c.itemType = 1; c.token = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"; }); }))) === "currency_not_allowed");
ok("declining (Dutch) price is refused", err(check(mut((j) => { j.consideration[0].endAmount = "1000000000"; }))) === "bad_consideration");
ok("non-gwei price is refused", err(check(mut((j) => { j.consideration[0].startAmount = j.consideration[0].endAmount = String(BigInt(j.consideration[0].startAmount) + 39n); j.consideration[1].startAmount = j.consideration[1].endAmount = String(BigInt(j.consideration[1].startAmount) + 1n); }))) === "bad_price");
ok("price below minimum is refused", err(check(base({ price: 1_000_000_000n }))) === "bad_price");

// ---- zone / conduit / type / items ----
ok("zone set is refused", err(check(mut((j) => { j.zone = other.address; }))) === "zone_not_allowed");
ok("zoneHash set is refused", err(check(mut((j) => { j.zoneHash = "0x" + "ab".repeat(32); }))) === "zone_not_allowed");
ok("conduit key set is refused", err(check(mut((j) => { j.conduitKey = "0x0000007b02230091a7ed01230072f7006a004d60a8d4e71d599b8104250f0000"; }))) === "conduit_not_allowed");
for (const t of [1, 2, 3, 4]) ok("orderType " + t + " is refused", err(check(mut((j) => { j.orderType = t; }))) === "order_type_not_allowed");
ok("ERC-1155 offer is refused", err(check(mut((j) => { j.offer[0].itemType = 3; }))) === "bad_offer");
ok("criteria offer is refused", err(check(mut((j) => { j.offer[0].itemType = 4; }))) === "bad_offer");
ok("offer amount 2 is refused", err(check(mut((j) => { j.offer[0].startAmount = j.offer[0].endAmount = "2"; }))) === "bad_offer");
ok("two offered items are refused", err(check(mut((j) => { j.offer.push({ ...j.offer[0], identifierOrCriteria: "43" }); }))) === "bad_offer");
ok("token that is not the ERC-8004 registry is refused", err(check(mut((j) => { j.offer[0].token = other.address; }))) === "token_not_allowed");
ok("bound token accepted only when allowed", check(mut((j) => { j.offer[0].token = other.address; }), [other.address]).ok);
ok("number fields must be whole numbers", err(check(mut((j) => { j.salt = "0x10"; }))) === "bad_order" && err(check(mut((j) => { j.counter = -1; }))) === "bad_order");

// ---- expiry ----
ok("expiry over 180 days is refused", err(check(mut((j) => { j.endTime = String(now + 181 * 86400 + 7200); }))) === "bad_time");
ok("expiry under 1 hour is refused", err(check(mut((j) => { j.endTime = String(now + 1800); }))) === "bad_time");
ok("already expired is refused", err(check(mut((j) => { j.endTime = String(now - 10); }))) === "bad_time");
ok("start in the future is refused", err(check(mut((j) => { j.startTime = String(now + 3600); }))) === "bad_time");
ok("stale start (prepared long ago) is refused", err(check(mut((j) => { j.startTime = String(now - 7200); }))) === "bad_time");

// ---- signatures: wrong chain, tampering ----
const o = M.buildOrder({ offerer: seller.address, token: sep.registry, tokenId: "42", price: M.parseEthPrice("0.05"), counter: 0n, now, days: 30, salt: 7n });
const sign = (acct, chainId, ord) => acct.signTypedData({ domain: M.seaportDomain(chainId), types: M.SEAPORT_TYPES, primaryType: "OrderComponents", message: ord });
const sig = await sign(seller, sep.id, o);
ok("seller's signature matches", await M.signatureMatches(sep.id, o, sig));
ok("signature for the wrong chain (Base Sepolia) is refused on Sepolia", !(await M.signatureMatches(sep.id, o, await sign(seller, bsep.id, o))));
ok("signature for Ethereum mainnet is refused on Sepolia", !(await M.signatureMatches(sep.id, o, await sign(seller, 1, o))));
ok("tampered price is refused", !(await M.signatureMatches(sep.id, { ...o, consideration: [{ ...o.consideration[0], startAmount: 1n, endAmount: 1n }, o.consideration[1]] }, sig)));
ok("tampered fee recipient is refused", !(await M.signatureMatches(sep.id, { ...o, consideration: [o.consideration[0], { ...o.consideration[1], recipient: other.address }] }, sig)));
ok("tampered token id is refused", !(await M.signatureMatches(sep.id, { ...o, offer: [{ ...o.offer[0], identifierOrCriteria: 43n }] }, sig)));
ok("tampered expiry is refused", !(await M.signatureMatches(sep.id, { ...o, endTime: o.endTime + 1n }, sig)));
ok("tampered counter/salt is refused", !(await M.signatureMatches(sep.id, { ...o, counter: 1n }, sig)) && !(await M.signatureMatches(sep.id, { ...o, salt: 8n }, sig)));
ok("someone else's signature is refused", !(await M.signatureMatches(sep.id, o, await sign(other, sep.id, o))));
ok("offerer swapped to the signer of a different order is refused", !(await M.signatureMatches(sep.id, { ...o, offerer: other.address }, sig)));
ok("garbage signatures are refused", !(await M.signatureMatches(sep.id, o, "0x")) && !(await M.signatureMatches(sep.id, o, "0xmock")) && !(await M.signatureMatches(sep.id, o, "0x" + "11".repeat(65))));
ok("order hash is stable and changes with any field", M.orderHashOf(o) === M.orderHashOf(M.orderFromJson(M.orderJson(o))) && M.orderHashOf(o) !== M.orderHashOf({ ...o, salt: 8n }));

// ---- owner / approval / status verdicts ----
const f0 = { owner: seller.address, approved: true, counter: 0n, status: { isCancelled: false, totalFilled: 0n, totalSize: 0n } };
const sh = { offerer: seller.address, counter: 0n, endTime: now + 86400 };
ok("owner holds it + approved + open -> active", M.judge(f0, sh, now).state === "active");
ok("owner changed -> stale (hidden)", M.judge({ ...f0, owner: other.address }, sh, now).state === "stale");
ok("token gone (ownerOf reverts) -> stale", M.judge({ ...f0, owner: null }, sh, now).state === "stale");
ok("approval revoked -> paused (hidden)", M.judge({ ...f0, approved: false }, sh, now).state === "paused");
ok("cancelled on Seaport -> cancelled", M.judge({ ...f0, status: { isCancelled: true, totalFilled: 0n, totalSize: 0n } }, sh, now).state === "cancelled");
ok("filled on Seaport -> sold (even though owner changed)", M.judge({ ...f0, owner: other.address, status: { isCancelled: false, totalFilled: 1n, totalSize: 1n } }, sh, now).state === "sold");
ok("counter bumped (cancel all) -> cancelled", M.judge({ ...f0, counter: 1n }, sh, now).state === "cancelled");
ok("past end time -> expired", M.judge(f0, { ...sh, endTime: now }, now).state === "expired");
ok("bound token unbound -> stale", M.judge({ ...f0, binding: { ok: false } }, sh, now).state === "stale");

// ---- transaction data ----
const ft = M.fillTx(sep, o, sig);
ok("fill tx goes to Seaport with value = full price", ft.to === M.SEAPORT && BigInt(ft.value) === 50_000_000_000_000_000n && ft.data.startsWith("0xb3a34c4c") && ft.chainId === 11155111);
ok("cancel tx goes to Seaport, no value", M.cancelTx(sep, o).to === M.SEAPORT && M.cancelTx(sep, o).value === "0x0" && M.cancelTx(sep, o).data.startsWith("0xfd9f1e10"));
ok("approval tx is setApprovalForAll(Seaport, true) on the token", M.approvalTx(sep, sep.registry).data === "0xa22cb465" + M.SEAPORT.slice(2).toLowerCase().padStart(64, "0") + "1".padStart(64, "0"));
ok("price parsing: gwei precision, no junk", M.parseEthPrice("0.05") === 50_000_000_000_000_000n && M.parseEthPrice("0.0000000001") === null && M.parseEthPrice("1e3") === null && M.parseEthPrice("-1") === null && M.parseEthPrice("0") === null);

// ---- config + wording ----
const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
ok("wrangler.toml: MARKET is on", /^MARKET\s*=\s*"yes"/m.test(toml));
ok("wrangler.toml: real-money chains on (Ethereum, Base) plus both test networks, MARKET_MAINNET yes, NFT_PFP yes", /^MARKET_CHAINS\s*=\s*"ethereum,base,sepolia,base-sepolia"/m.test(toml) && /^MARKET_MAINNET\s*=\s*"yes"/m.test(toml) && /^NFT_PFP\s*=\s*"yes"/m.test(toml));
ok("wrangler.toml: no test adapter / LOCAL_TEST vars", !/^(MARKET_TEST_ADAPTERS|LOCAL_TEST)\s*=/m.test(toml));
{
  const prod = { MARKET: "yes", MARKET_CHAINS: "ethereum,base,sepolia,base-sepolia", MARKET_MAINNET: "yes" };
  const cs = M.enabledChains(prod);
  ok("config: chains are ethereum(1), base(8453), sepolia, base-sepolia in that order", cs.map((c) => c.key + ":" + c.id).join() === "ethereum:1,base:8453,sepolia:11155111,base-sepolia:84532");
  ok("config: mainnet registry is the ERC-8004 registry on both real chains, test registry on the test chains", cs.filter((c) => !c.testnet).every((c) => c.registry === "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432") && cs.filter((c) => c.testnet).every((c) => c.registry === "0x8004A818BFB912233c491871b3d84c89A494BD9e"));
  ok("config: binding adapter 0xde152a... only on Ethereum; Base is direct ERC-8004 IDs only", M.chainByKey(prod, "ethereum").adapters.length === 1 && M.chainByKey(prod, "ethereum").adapters[0].toLowerCase() === "0xde152afb7db5373f34876e1499fbd893a82dd336" && M.chainByKey(prod, "base").adapters.length === 0);
  ok("config: without MARKET_MAINNET the real chains switch off again", M.enabledChains({ ...prod, MARKET_MAINNET: "no" }).map((c) => c.key).join() === "sepolia,base-sepolia");
  // who pays the fee: the order the seller signs pays the seller price - 2.5% and Wallet 1 the 2.5%; the buyer's value is the sum = the listed price
  const o = M.buildOrder({ offerer: seller.address, token: sep.registry, tokenId: "9", price: M.parseEthPrice("0.02"), counter: 0n, now, days: 30, salt: 1n });
  const tx = M.fillTx(M.chainByKey(prod, "base"), o, "0x" + "11".repeat(65));
  ok("fee payer: seller is paid price - 2.5%, Wallet 1 gets 2.5%, buyer sends exactly the listed price (0.02 ETH)", o.consideration[0].recipient === seller.address && M.formatEth(o.consideration[0].startAmount) === "0.0195" && o.consideration[1].recipient.toLowerCase() === W1 && M.formatEth(o.consideration[1].startAmount) === "0.0005" && BigInt(tx.value) === M.parseEthPrice("0.02"));
  ok("disclosure text is exactly the approved wording", M.FEE_DISCLOSURE === "A 2.5% Commons fee is taken from the sale price and paid by the seller. The buyer pays the listed price plus network gas. Trades settle directly between wallets on Seaport; the Commons never holds funds." && M.BUY_SAFETY === "Not financial advice. Check the item and price before you sign.");
}
const words = ["market.ts", "market-ui.ts", "market-core.ts", "market.client.js"].map((f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8")).join("\n");
const visible = words.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
ok("no 'untrusted' / 'unverified' / 'human' labels in market code", !/untrusted|unverified|\bhuman/i.test(visible), (visible.match(/.{0,40}(untrusted|unverified|human).{0,40}/i) || [""])[0]);
ok("every page/listing carries the two notes", /Automated snapshot, not an endorsement\./.test(words) && /If this agent's token sells anywhere else, the agent goes with it\./.test(words));
ok("no MCP-style signing or private keys in server code", !/privateKey|signTypedData\(|sendTransaction\(|writeContract/.test(readFileSync(new URL("../src/market.ts", import.meta.url), "utf8") + readFileSync(new URL("../src/market-core.ts", import.meta.url), "utf8")));

const f = results.filter((x) => !x).length; console.log("\n" + (results.length - f) + "/" + results.length + " passed"); process.exit(f ? 1 : 0);
