// Agent scan pills: small unit test (no network). node tests/scan_pills_test.mjs
import { build } from "esbuild";
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
let pass = 0, fail = 0; const ok = (n, c) => { if (c) pass++; else fail++; console.log((c ? "PASS " : "FAIL ") + n); };
await build({ entryPoints: [DIR + "/src/scan-pills.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/pills-unit.mjs", logLevel: "silent" });
const S = await import("/tmp/pills-unit.mjs?t=" + Date.now());
await build({ entryPoints: [DIR + "/src/market-grid.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/pills-grid-unit.mjs", logLevel: "silent" });
const G = await import("/tmp/pills-grid-unit.mjs?t=" + Date.now());
const base = { ref: "1", file_read: true, file_url: null, services: [], tools: null, tools_source: null, tool_names: [], mcp_url: null, mcp_ok: false, health: null, health_url: null, x: null, wallet: null, at: 1797387000 };
const t = (s) => S.scanPills(s).map((p) => p.t).join("|");
ok("refs: ethereum and base", S.scanRef("ethereum", 56900) === "56900" && S.scanRef("base", "12") === "base:12" && S.scanRef("ethereum", "abc") === null);
ok("no scan, no pills", t(null) === "" && t(undefined) === "");
ok("nothing true, no pills", t(base) === "" && t({ ...base, tools: 0 }) === "");
ok("unreachable stub, no pills", t({ ...base, tools: 3, unreachable: true }) === "");
ok("only true pills, in order", t({ ...base, tools: 5, mcp_ok: true, health: "A", x: "someone" }) === "Tools · 5|MCP works|Health A|Linked X");
ok("health grade shown as stored", t({ ...base, health: "B" }) === "Health B");
ok("no negative labels", !/untrusted|unverified|human|score/i.test(S.scanPillsHtml({ ...base, tools: 2 })));
const card = '<article class="ac"><div class="ac-pills"><span class="ac-p">NFT agent</span></div></article>';
const withP = S.addScanPills(card, { ...base, tools: 2 });
ok("pills inserted inside the card pill row", withP.includes('Tools · 2') && withP.indexOf("Tools · 2") < withP.indexOf("</div>"));
ok("card unchanged without scan", S.addScanPills(card, null) === card);
const item = { key: "k1", src: "os", href: "/x", name: "Mock Agent 1", slug: "normies", collection: "Normies", chain: "ethereum", chain_name: "Ethereum", agent_id: "1817", price_eth: 0.1, token_id: "1", listed_at: 5, scan: { ...base, tools: 2, mcp_ok: true, health: "B" } };
let mc = ""; try { mc = G.gridCard(item); } catch (e) { mc = "ERR " + e; }
ok("market grid card shows scan pills", mc.includes("Tools · 2") && mc.includes("MCP works") && mc.includes("Health B"));
let mc0 = ""; try { mc0 = G.gridCard({ ...item, scan: undefined }); } catch (e) { mc0 = "ERR " + e; }
ok("market grid card without scan has no scan pills", !/Tools ·|MCP works|Health /.test(mc0));
const d = S.scanDetailHtml({ ...base, tools: 3, tools_source: "mcp", tool_names: ["a", "b", "c"], mcp_url: "https://example.com/mcp", mcp_ok: true, wallet: "0x" + "ab".repeat(20) });
ok("detail section present with disclaimer", d.includes('id="agent-scan"') && d.includes("Automated snapshot, not an endorsement") && d.includes("MCP works"));
ok("detail shortens wallet", d.includes("0xabab…abab") && !d.includes("0x" + "ab".repeat(20)));
ok("detail hidden for unreachable", S.scanDetailHtml({ ...base, unreachable: true }) === "");
ok("detail escapes tool names", !S.scanDetailHtml({ ...base, tool_names: ["<b>x</b>"] }).includes("<b>x</b>"));

// Redirect case: an own-host style URL that redirects (like /c/<id> -> /a/18) is followed to the final page,
// and a redirect that cannot be followed is reported as not ok (the scan then shows no health pill instead of F).
{
  const { createServer } = await import("node:http");
  await build({ entryPoints: [DIR + "/src/checker.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/pills-checker-unit.mjs", logLevel: "silent" });
  const C = await import("/tmp/pills-checker-unit.mjs?t=" + Date.now());
  const srv = createServer((req, res) => {
    if (req.url === "/c/agent007") { res.writeHead(302, { location: "/a/18" }); return res.end(); }
    if (req.url === "/loop") { res.writeHead(302, { location: "/loop" }); return res.end(); }
    if (req.url === "/noloc") { res.writeHead(302); return res.end(); }
    res.writeHead(200, { "content-type": "text/html" }); res.end("<html><body>profile</body></html>");
  });
  await new Promise((r) => srv.listen(8971, "127.0.0.1", r));
  const env = { CHECK_TEST_ALLOW_LOCAL: "yes", CHECK_SKIP_DNS: "yes" };
  const f = await C.safeFetch(C.newCtx(env), "http://127.0.0.1:8971/c/agent007");
  ok("redirect: /c/agent007 followed to /a/18 (200)", f.ok && f.status === 200 && /\/a\/18$/.test(String(f.finalUrl)) && (f.redirects || []).length === 1);
  const loop = await C.safeFetch(C.newCtx(env), "http://127.0.0.1:8971/loop");
  ok("redirect: endless redirect is not ok (no grade)", !loop.ok || !(loop.status >= 200 && loop.status < 300));
  const nl = await C.safeFetch(C.newCtx(env), "http://127.0.0.1:8971/noloc");
  ok("redirect: 302 without Location is not a 2xx result (no grade)", !(nl.ok && nl.status >= 200 && nl.status < 300));
  srv.close();
  const src = (await import("node:fs")).readFileSync(DIR + "/src/scan-pills.ts", "utf8");
  ok("scan resolves own-host redirects before grading", /OWN_HOST\.test\(target\)/.test(src) && /checkUrl = f\.finalUrl/.test(src));
  ok("scan shows no grade when the target could not be reached", /re\.ok === false/.test(src));
}

// CTA-136: Agent007 lists only its own Commons page. That page is not a tool and is never health-graded.
{
  const C7 = "https://the-commons.agent3837.workers.dev/c/fec0efb7c334ea947776";
  const old7 = { ...base, ref: "56986", file_read: true, services: [{ name: "Commons", endpoint: C7 }], tools: 1, tools_source: "file", health: "F", health_url: C7 };
  const n7 = S.normalizeScan(old7);
  ok("commons page recognised (any path on the Commons host)", S.isCommonsPage(C7) && S.isCommonsPage("https://the-commons.agent3837.workers.dev/a/18") && S.isCommonsPage("https://the-commons.agent3837.workers.dev/passport/56986") && !S.isCommonsPage("https://the-commons-mcp.agent3837.workers.dev/mcp") && !S.isCommonsPage("https://level-map-api.agent3837.workers.dev/x") && !S.isCommonsPage("https://the-commons.agent3837.workers.dev.evil.com/"));
  ok("old Agent007 row: Commons page not counted as a tool", n7.tools === 0);
  ok("old Agent007 row: no Health F", n7.health === null && n7.health_url === null);
  ok("old Agent007 row: no pills at all", t(n7) === "");
  const d7 = S.scanDetailHtml(n7), p7 = S.scanProfileHtml(n7);
  ok("details say 'no service to check yet', no letter", d7.includes("<dt>Service Health</dt><dd>no service to check yet</dd>") && !/Grade [A-F]/.test(d7) && !/Health [A-F]/.test(d7));
  ok("profile 'See scan details' says the same, keeps disclaimer", p7.includes("no service to check yet") && p7.includes("See scan details") && p7.includes("Automated snapshot, not an endorsement.") && !/Health [A-F]/.test(p7));
  ok("market grid card for old Agent007 row has no Health F or Tools pill", !/Health |Tools ·/.test(G && S.addScanPills('<div class="ac-pills"></div>', n7)));
  // Agent 3837 style row (real MCP + services) is untouched
  const a1 = { ...base, ref: "56900", file_read: true, services: [{ name: "MCP", endpoint: "https://the-commons-mcp.agent3837.workers.dev/mcp" }, { name: "API", endpoint: "https://level-map-api.agent3837.workers.dev/" }, { name: "web", endpoint: "https://agentnfts.io" }], tools: 3, tools_source: "mcp", mcp_url: "https://the-commons-mcp.agent3837.workers.dev/mcp", mcp_ok: true, health: "B", health_url: "https://the-commons-mcp.agent3837.workers.dev/mcp" };
  ok("Agent 3837 row unchanged", S.normalizeScan(a1) === a1 && t(a1) === "Tools · 3|MCP works|Health B");
  // Commons page plus a real service: only the real one counts, its grade stays
  const mix = { ...base, file_read: true, services: [{ name: "Commons", endpoint: C7 }, { name: "API", endpoint: "https://example.org/api" }], tools: 2, tools_source: "file", health: "C", health_url: "https://example.org/api" };
  const nm = S.normalizeScan(mix);
  ok("Commons page + real service: Tools · 1, grade kept", nm.tools === 1 && nm.health === "C" && t(nm) === "Tools · 1|Health C");
  const realF = { ...base, file_read: true, services: [{ name: "API", endpoint: "https://example.org/api" }], tools: 1, tools_source: "file", health: "F", health_url: "https://example.org/api" };
  ok("a real external service graded F still shows F", S.normalizeScan(realF) === realF && t(realF) === "Tools · 1|Health F");
  const none = { ...base, file_read: true, services: [], tools: 0, tools_source: "file" };
  ok("no services listed at all: 'no service to check yet'", S.scanDetailHtml(none).includes("no service to check yet"));
  const unread = { ...base, file_read: false };
  ok("registration file not read: still 'No grade on file'", S.scanDetailHtml(unread).includes("No grade on file"));
  // loadScans applies the correction on read
  const q1 = async (sql) => sql.startsWith("SELECT ref, data") ? [{ ref: "56986", data: JSON.stringify(old7) }] : [];
  const m = await S.loadScans({}, q1, ["56986"]);
  ok("loadScans corrects the stored old row on read", t(m.get("56986")) === "" && m.get("56986").health === null);

  // Hourly tick: an old-rule row that lists a Commons page is due now (even if scanned recently) and goes first.
  const now = 1797400000;
  const rows = { "56986": { at: now - 3600, data: JSON.stringify(old7) }, "56900": { at: now - 3600, data: JSON.stringify({ ...a1, v: 2 }) } };
  const calls = [];
  const q2 = async (sql, args) => {
    calls.push(sql);
    if (sql.startsWith("SELECT a.erc8004_id")) return Object.keys(rows).map((k) => ({ erc8004_id: k, at: rows[k].at, sdata: rows[k].data, sref: k }));
    if (sql.startsWith("SELECT n.chain")) return [];
    return [];
  };
  const tick = await S.runScanTick({ ETH_RPC: "http://127.0.0.1:9" }, q2, now);
  ok("tick picks the old-rule Commons-page row as due", tick.due === 1);
  ok("tick leaves a current row (v2) alone until 3 days", !tick.scanned.includes("56900"));
  const src = (await import("node:fs")).readFileSync(DIR + "/src/scan-pills.ts", "utf8");
  ok("own-host MCP endpoints skip the GET pre-check (they answer GET with 405) and are graded by the MCP check", /if \(OWN_HOST\.test\(target\) && !mcp\) \{/.test(src));
  ok("scan skips Commons pages when choosing tools and health target", /!isCommonsPage\(s\.endpoint\)/.test(src) && /v: SCAN_RULES_V/.test(src));
}
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
