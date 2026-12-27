// Focused checks for the NFT picker fix (CTA-112). Read-only against a local wrangler dev (PORT env, default 8893) and the source files.
// Uses public wallet addresses only: montanakind.eth (Luke) and Wallet 1. No signing, no transactions.
import { readFileSync } from "node:fs";
const API = "http://127.0.0.1:" + (process.env.PORT || 8893);
const LUKE = "0x517586Dc440CD88dF2cE313C18CCaE0BCDa83668", W1 = "0xef6343b63b5ddbc937f344d2698e18c05fb04461";
const NAKA = "0xd774557b647330c91bf44cfeab205095f7e6c367", DA = "0xfb76734BA3fF2f336894A263fe80FB43e4a6101b";
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n + (d ? " :: " + String(d).slice(0, 300) : "")); } };
const src = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
const get = async (p) => { const r = await fetch(API + p); return { status: r.status, body: await r.json().catch(() => ({})) }; };

// source checks
const ct = src("create.ts"), cc = src("create.client.js"), pc = src("nftpfp.client.js"), ht = src("html.ts");
ok("server: Blockscout follows next_page_params", /next_page_params/.test(ct) && /MAX_PAGES/.test(ct));
ok("server: Alchemy follows pageKey", /pageKey/.test(ct));
ok("server: sources merged, no early break after first source", !/break; \/\/ this source answered/.test(ct) && /merged\.set/.test(ct));
ok("server: Nakamigos in known collections", ct.toLowerCase().includes(NAKA));
ok("server: Dark Agents in known collections", ct.toLowerCase().includes(DA.toLowerCase()));
ok("server: specific-NFT endpoint checks ownerOf", /specificNft/.test(ct) && /not_owner/.test(ct) && /\/api\/create\/nft/.test(ct));
ok("server: output cap raised above 60", !/items\.slice\(0, 60\)/.test(ct));
for (const [n, s] of [["create", cc], ["picture", pc]]) {
  ok(n + " client: broken images no longer remove the tile", !/addEventListener\("error", function \(\) \{ tile\.remove\(\); \}\)/.test(s));
  ok(n + " client: collection filter present", /pk-chip/.test(s) && /pk-coll/.test(s));
  ok(n + " client: Show more present", /pk-more/.test(s));
  ok(n + " client: specific NFT fallback present", /Use a specific NFT/.test(s) && /\/api\/create\/nft\?/.test(s));
  ok(n + " client: Nakamigos + Dark Agents pinned first", s.toLowerCase().includes(NAKA) && s.toLowerCase().includes(DA.toLowerCase()));
}
ok("css: picker styles on create and picture pages", (ht.match(/PICKER_CSS/g) || []).length >= 3);
ok("css: grids are not clipped", /\.cr-grid,\.pfp-grid\{overflow:visible;max-height:none/.test(ht));

// live-data checks (read-only)
const e = await get("/api/create/nfts?address=" + LUKE + "&chain=ethereum");
const items = e.body.items || [];
const naka = items.filter((x) => x.contract.toLowerCase() === NAKA).length, da = items.filter((x) => x.contract.toLowerCase() === DA.toLowerCase()).length;
console.log("Luke ethereum: returned", items.length, "Nakamigos", naka, "Dark Agents", da, JSON.stringify(e.body.sources?.counts));
ok("Luke: more than the old 44 NFTs returned", items.length > 44, items.length);
ok("Luke: all 241 Nakamigos listed", naka === 241, naka);
ok("Luke: all 45 Dark Agents listed", da === 45, da);
ok("Luke: Nakamigos listed first", items.length > 0 && items[0].contract.toLowerCase() === NAKA);
ok("Luke: every item has an image url", items.every((x) => /^https:\/\/|^data:image\//.test(x.image_url)));
ok("Luke: no duplicate items", new Set(items.map((x) => x.contract.toLowerCase() + ":" + x.token_id_full)).size === items.length);
const w1 = await get("/api/create/nfts?address=" + W1 + "&chain=ethereum");
ok("Wallet 1: Dark Agents #3837 and #3290 listed", ["3837", "3290"].every((id) => (w1.body.items || []).some((x) => x.contract.toLowerCase() === DA.toLowerCase() && x.token_id_full === id)), JSON.stringify((w1.body.items || []).map((x) => x.name)));
const s1 = await get("/api/create/nft?address=" + LUKE + "&chain=ethereum&contract=" + NAKA + "&token_id=273");
ok("specific NFT: owned Nakamigos #273 returned", s1.status === 200 && s1.body.item && s1.body.item.token_id_full === "273", JSON.stringify(s1.body).slice(0, 200));
const s2 = await get("/api/create/nft?address=" + W1 + "&chain=ethereum&contract=" + NAKA + "&token_id=273");
ok("specific NFT: not owned -> 403 not_owner", s2.status === 403 && s2.body.error === "not_owner", JSON.stringify(s2.body));
const s3 = await get("/api/create/nft?address=" + LUKE + "&chain=ethereum&contract=" + DA + "&token_id=abc");
ok("specific NFT: bad token id -> 400", s3.status === 400);
const s4 = await get("/api/create/nft?address=" + LUKE + "&chain=ethereum&contract=nope&token_id=1");
ok("specific NFT: bad contract -> 400", s4.status === 400);
const pg = await (await fetch(API + "/create")).text(); const pp = await (await fetch(API + "/picture")).text();
ok("/create serves picker script", pg.includes("pk-more") && pg.includes("pk-coll"));
ok("/picture serves picker script", pp.includes("pk-more") && pp.includes("pk-pfp-tools"));
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
