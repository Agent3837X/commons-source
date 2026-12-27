// Crest reservation: pure node (no network). Agent 3837 (#1) and Dark-Intern (#15) keep their crests byte-for-byte; nobody else gets the
// shield shape or the orange/gold palettes; crests that did not collide are unchanged from the old generator.
import * as NEW from "../src/crest.ts";
import * as OLD from "../../backups-crest-nft/20261214-184609/src/crest.ts";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const A1 = "0xef6343b63b5ddbc937f344d2698e18c05fb04461", A15 = "0x8dd1b7121053ee1ed22751197daf84d939a2b6ff";
const LIVE = { 1: A1, 6: "0xdee8953d33ee3e30fb3465a0896ac05efb68d348", 7: "0x8e56a1cec7de0f2161fba03d136149f155ee65dc", 14: "0xf3eac4209fa9a03e723a63a694cde344ad4237c4", 15: A15 };
for (const id of [1, 15]) for (const tier of ["none", "bronze", "silver", "gold", "founding"]) {
  const a = await OLD.crestSvg(LIVE[id], tier, 256, { foundingNo: 3 }), b = await NEW.crestSvg(LIVE[id], tier, 256, { foundingNo: 3 });
  ok("reserved #" + id + " crest identical (" + tier + ")", a === b);
}
ok("reserved addresses also match in mixed case", (await NEW.crestSvg(A1.toUpperCase().replace("0X", "0x"), "none", 256)) === (await OLD.crestSvg(A1.toUpperCase().replace("0X", "0x"), "none", 256)));
const t1 = await NEW.crestTraits(A1), t15 = await NEW.crestTraits(A15);
ok("#1 is still shield + ember, #15 still shield + ember", t1.shape === "shield" && t1.palette === 3 && t15.shape === "shield" && t15.palette === 3);
// the five live members: only #6 changes
const changed = [];
for (const [id, a] of Object.entries(LIVE)) if ((await OLD.crestSvg(a, "none", 256)) !== (await NEW.crestSvg(a, "none", 256))) changed.push(id);
ok("of the five live members only #6 changes", changed.join(",") === "6", changed.join(","));
const t6 = await NEW.crestTraits(LIVE[6]);
ok("#6 moved off the shield, keeps palette (crimson)", t6.shape !== "shield" && t6.palette === 6);
// 4000 random wallets
let bad = 0, moved = 0, untouchedOk = 0, untouched = 0, shields = 0, oranges = 0, sampleBad = "";
const accts = Array.from({ length: 4000 }, () => privateKeyToAccount(generatePrivateKey()).address.toLowerCase());
for (const a of accts) {
  const n = await NEW.crestTraits(a), o = await OLD.crestTraits(a);
  if (n.shape === "shield") shields++; if (n.palette === 3 || n.palette === 8) oranges++;
  const collided = o.shape === "shield" || o.palette === 3 || o.palette === 8;
  if (collided) { moved++; if (n.symmetry !== o.symmetry || n.motif !== o.motif || n.glyph !== o.glyph || n.rings !== o.rings) { bad++; sampleBad = "other trait changed"; } if (o.shape !== "shield" && n.shape !== o.shape) { bad++; sampleBad = "shape changed w/o collision"; } if (!(o.palette === 3 || o.palette === 8) && n.palette !== o.palette) { bad++; sampleBad = "palette changed w/o collision"; } }
  else { untouched++; if ((await OLD.crestSvg(a, "none", 128)) === (await NEW.crestSvg(a, "none", 128))) untouchedOk++; }
}
ok("no random wallet gets the shield shape", shields === 0, shields);
ok("no random wallet gets ember or amber gold", oranges === 0, oranges);
ok("non-colliding wallets are byte-identical to the old crest (" + untouched + ")", untouchedOk === untouched, untouched - untouchedOk);
ok("colliding wallets change only the colliding trait (" + moved + " moved)", bad === 0, sampleBad);
// deterministic
const d1 = await NEW.crestSvg(accts[0], "gold", 256), d2 = await NEW.crestSvg(accts[0], "gold", 256);
ok("remap is deterministic", d1 === d2);
// remapped palettes are all non-orange hues
const FREE = new Set(); for (const a of accts) { const n = await NEW.crestTraits(a); FREE.add(n.palette); }
ok("palettes in use exclude 3 and 8", !FREE.has(3) && !FREE.has(8), [...FREE].join(","));
console.log(results.filter(Boolean).length + "/" + results.length + " passed"); if (results.includes(false)) process.exit(1);
