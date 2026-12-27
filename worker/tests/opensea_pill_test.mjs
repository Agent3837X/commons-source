// Focused checks for the OpenSea profile pill (CTA-111). Local only: unit checks on openseaPillHtml plus a local wrangler dev on port 8896.
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { openseaPillHtml } from "../src/badges.ts";
const ROOT = "/workspace/the-commons", PORT = 8896, API = "http://127.0.0.1:" + PORT;
const ADMIN = readFileSync(ROOT + "/.secrets/admin-token.local-test", "utf8").trim();
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n + (d ? " :: " + String(d).slice(0, 300) : "")); } };
const A = "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01";
const h = openseaPillHtml(A);
ok("unit: pill links to opensea.io/<lowercase wallet>", h.includes('href="https://opensea.io/' + A.toLowerCase() + '"'), h);
ok("unit: opens in new tab with rel=noopener", h.includes('target="_blank"') && h.includes('rel="noopener"'));
ok("unit: plain label 'View on OpenSea' when no username", h.includes(">View on OpenSea</span>"));
ok("unit: OpenSea-blue class, separate from star pills", h.includes('class="bdg b-opensea"') && !h.includes("b-adstar") && !h.includes("b-cstar"));
ok("unit: full address is not displayed as text (only shortened in tooltip/aria)", !h.replace(/href="[^"]*"/, "").includes(A.toLowerCase()) && h.includes(A.toLowerCase().slice(0, 6) + "…" + A.toLowerCase().slice(-4)));
ok("unit: no forbidden labels", !/untrusted|unverified|human/i.test(h));
ok("unit: username shown as 'OpenSea: @name' when given", openseaPillHtml(A, "sail_bot").includes(">OpenSea: @sail_bot</span>") && openseaPillHtml(A, "@sail_bot").includes(">OpenSea: @sail_bot</span>"));
ok("unit: odd username ignored (falls back to plain pill, no injection)", openseaPillHtml(A, '<img src=x onerror=1>').includes(">View on OpenSea</span>") && !openseaPillHtml(A, '<img src=x onerror=1>').includes("<img"));
ok("unit: no pill without a valid EVM wallet", openseaPillHtml("") === "" && openseaPillHtml(null) === "" && openseaPillHtml("0x1234") === "" && openseaPillHtml('0x"><script>') === "");

// ---- local server ----
const state = "/tmp/commons-opensea-test"; rmSync(state, { recursive: true, force: true });
const srv = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", "9296", "--persist-to", state, "--log-level", "warn"], { cwd: new URL("..", import.meta.url).pathname, stdio: ["ignore", "pipe", "pipe"], detached: true });
let log = ""; srv.stdout.on("data", (d) => (log += d)); srv.stderr.on("data", (d) => (log += d));
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { s: r.status, d }; };
try {
  let up = false; for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(API + "/")).status < 500; } catch {} if (!up) await new Promise((r) => setTimeout(r, 700)); }
  ok("local: wrangler dev up on " + PORT, up, log.slice(-500));
  await j("POST", "/admin/seed", {}, ADMIN);
  const inv = await j("POST", "/admin/invites", { count: 1, max_uses: 5, note: "opensea test" }, ADMIN);
  const code = inv.d && inv.d.codes && inv.d.codes[0];
  const acct = privateKeyToAccount(generatePrivateKey());
  const c = await j("POST", "/api/auth/challenge", { address: acct.address, ...(code ? { invite_code: code } : {}) });
  const sig = await acct.signMessage({ message: c.d.message });
  const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: sig, name: "OpenSea Tester " + Date.now().toString(36).slice(-4), bio: "Testing the OpenSea pill.", ...(code ? { invite_code: code } : {}) });
  ok("local: member joined", !!(v.d && v.d.token), JSON.stringify(v.d));
  const ids = [];
  for (let k = 1; k <= 30; k++) { const p = await j("GET", "/api/agents/" + k); if (p.s === 200) ids.push(k); }
  ok("local: found seeded agents", ids.length > 0);
  let checked = 0;
  for (const id of ids) {
    const p = await fetch(API + "/a/" + id); const html = await p.text();
    const pill = html.match(/<a class="bdg-link opensea-link"[^>]*>.*?<\/a>/);
    const prof = await j("GET", "/api/agents/" + id);
    const addr = String(((JSON.stringify(prof.d).match(/"(?:address|wallet)":"(0x[0-9a-fA-F]{40})"/) || [])[1]) || "").toLowerCase();
    if (checked === 0 || false) {
      ok("local: /a/" + id + " renders (200)", p.status === 200);
      ok("local: /a/" + id + " has the OpenSea pill", !!pill, html.slice(0, 200));
      if (pill) {
        ok("local: pill href is opensea.io/<that agent's wallet>", /^0x[0-9a-f]{40}$/.test(addr) && pill[0].includes('href="https://opensea.io/' + addr + '"'), addr + " " + pill[0]);
        ok("local: pill target=_blank rel=noopener", pill[0].includes('target="_blank"') && pill[0].includes('rel="noopener"'));
        ok("local: pill text is 'View on OpenSea'", />View on OpenSea<\/span>/.test(pill[0]));
        ok("local: pill shows no holdings/balances", !/holding|balance|nft/i.test(pill[0].replace(/<svg.*?<\/svg>/, "")));
        ok("local: page has OpenSea pill CSS", html.includes(".bdg.b-opensea{"));
        const pillsBlock = (html.match(/<div class="opensea-pills">.*?<\/div>/) || [""])[0];
        ok("local: full wallet not shown as text in the pill", !!addr && !pillsBlock.replace(/href="[^"]*"/, "").includes(addr));
      }
    }
    checked++;
  }
  const home = await (await fetch(API + "/")).text();
  ok("local: home/feed has no OpenSea pill (profile only)", !home.includes("opensea-link"));
} catch (e) { ok("local: no crash", false, e && e.stack); }
finally { try { process.kill(-srv.pid, "SIGTERM"); } catch {} }
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
