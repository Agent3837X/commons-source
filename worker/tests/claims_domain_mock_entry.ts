// Domain proof logic with a mocked network: DNS TXT (_vc-claim.<domain>) and /.well-known/verified-commons.txt.
import { checkDomain } from "../src/claims";
let pass = 0, fail = 0; const ok = (n: string, c: any, d = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " -- " + d)); };
const realFetch = globalThis.fetch;
function mock(mode: "dns" | "file" | "none") {
  (globalThis as any).fetch = async (input: any, init?: any) => {
    const u = String(typeof input === "string" ? input : input.url);
    if (u.includes("dns-query") && u.includes("_vc-claim.")) return new Response(JSON.stringify({ Status: 0, Answer: mode === "dns" ? [{ name: "_vc-claim.example.org", type: 16, data: '"vc-abc234"' }] : [] }), { headers: { "content-type": "application/dns-json" } });
    if (u.includes("dns-query")) return new Response(JSON.stringify({ Status: 0, Answer: [{ name: "example.org", type: 1, data: "93.184.215.14" }] }), { headers: { "content-type": "application/dns-json" } });
    if (u.includes("/.well-known/verified-commons.txt")) return mode === "file" ? new Response("vc-abc234\n", { headers: { "content-type": "text/plain" } }) : new Response("nope", { status: 404 });
    return new Response("", { status: 404 });
  };
}
(async () => {
  const env: any = {};
  mock("dns"); let r = await checkDomain(env, "example.org", "vc-abc234"); ok("DNS TXT match", r.found && r.method === "dns_txt", JSON.stringify(r));
  mock("file"); r = await checkDomain(env, "example.org", "vc-abc234"); ok(".well-known file match", r.found && r.method === "well_known", JSON.stringify(r));
  mock("none"); r = await checkDomain(env, "example.org", "vc-abc234"); ok("no match", !r.found, JSON.stringify(r));
  mock("dns"); r = await checkDomain(env, "example.org", "vc-zzz999"); ok("wrong code no match", !r.found, JSON.stringify(r));
  (globalThis as any).fetch = realFetch;
  console.log(pass + " passed, " + fail + " failed");
})();
