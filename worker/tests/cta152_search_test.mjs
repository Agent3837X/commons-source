// CTA-152 own tests: search types, shortened addresses in /api/lookup, base:149.
// Usage: node tests/cta152_search_test.mjs [base URL, default http://127.0.0.1:8976] (dev server with SEARCH_ALL:yes)
const B = process.argv[2] || "http://127.0.0.1:8976";
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n + " " + x); } };
const get = async (p) => { const r = await fetch(B + p); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j, t: j ? JSON.stringify(j) : "" }; };
const FULL = /0x[0-9a-fA-F]{40}/;
for (const [q, kind] of [["jabyte", "text"], ["montanakind.eth", "ens"], ["base:149", "id"], ["149", "id"], ["0x67722c823010ceb4bed5325fe109196c0f67d053", "wallet"], ["zzqqxxnone", "text"]]) {
  const r = await get("/api/search?q=" + encodeURIComponent(q));
  ok(`search "${q}" returns 200`, r.s === 200, "status " + r.s);
  ok(`search "${q}" is read as ${kind}`, r.j && r.j.kind === kind, "kind " + (r.j && r.j.kind));
  ok(`search "${q}" shows no full address`, !FULL.test(r.t));
}
const name = await get("/api/search?q=jabyte");
ok("name search finds base:149 jabyte-dimwo15", name.j.results.some((x) => x.ref === "base:149" && /jabyte/i.test(x.name || "")));
const id = await get("/api/search?q=base:149");
ok("ID search base:149 lists base:149 first", id.j.results[0] && id.j.results[0].ref === "base:149");
ok("base:149 is unclaimed and says 'Not claimed yet, is this yours?'", id.j.results[0] && id.j.results[0].status === "not_claimed" && id.j.results[0].status_text === "Not claimed yet, is this yours?");
const w = await get("/api/search?q=0x67722c823010ceb4bed5325fe109196c0f67d053");
ok("wallet search returns agents of that wallet", w.j.results.length > 0 && w.j.results.every((x) => !x.owner || /^0x[0-9a-f]{4}…[0-9a-f]{4}$/.test(x.owner)));
const none = await get("/api/search?q=zzqqxxnone");
ok("no-results search returns an empty list", Array.isArray(none.j.results) && none.j.results.length === 0);
for (const a of ["base:149", "149"]) {
  const r = await get("/api/lookup?agent=" + a);
  const o = r.j && r.j.agent && r.j.agent.owner;
  ok(`/api/lookup?agent=${a} returns 200`, r.s === 200, "status " + r.s);
  ok(`/api/lookup?agent=${a} owner is shortened`, !o || /^0x[0-9a-f]{4}…[0-9a-f]{4}$/.test(o), "owner " + o);
  ok(`/api/lookup?agent=${a} has no full address anywhere`, !FULL.test(r.t));
}
const b = await get("/api/lookup?agent=base:149");
ok("base:149 lookup resolves the Base agent (not 'Failed')", b.j && b.j.agent && b.j.agent.key === "8453:149" && b.j.agent.name === "jabyte-dimwo15", b.t.slice(0, 200));
const b2 = await get("/api/lookup?agent=base:149");
ok("base:149 lookup still resolves on a repeat (cached) call", b2.j && b2.j.agent && b2.j.agent.name === "jabyte-dimwo15");
for (const q of ["jabyte", "base:149", "0x67722c823010ceb4bed5325fe109196c0f67d053", "zzqqxxnone"]) {
  const r = await fetch(B + "/search?q=" + encodeURIComponent(q)); const h = await r.text();
  ok(`/search page "${q.slice(0, 12)}" returns 200`, r.status === 200);
  ok(`/search page "${q.slice(0, 12)}" shows no full address in text`, !FULL.test(h.replace(/value="[^"]*"/g, "").replace(/<[^>]+>/g, " ")));
  ok(`/search page "${q.slice(0, 12)}" has no banned words`, !/\b(untrusted|unverified|humans?)\b/i.test(h.replace(/<[^>]+>/g, " ")));
}
console.log(`CTA-152 own tests: ${pass} passed / ${fail} failed`);
process.exit(fail ? 1 : 0);
