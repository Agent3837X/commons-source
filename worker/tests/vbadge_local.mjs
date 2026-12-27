// CTA-124 ideas 1 + 4: embeddable "Checked by The Commons" badge and free one-call lookup. Local copy only, MOCK data.
// MOCK_PORT=8896 node tests/vbadge_local.mjs   (SHOTS=1 writes phone 390 + desktop screenshots)
import { boot } from "./profile_env.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 300))); };
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const OUT = "/workspace/the-commons/vbadge-work/screens/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BANNED = /\b(untrusted|unverified|humans?)\b/i;
const visible = (h) => h.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");

{ // unit: SVG
  await build({ entryPoints: [DIR + "/src/vbadge.ts"], bundle: true, format: "esm", platform: "node", outfile: "/tmp/vb-unit.mjs", logLevel: "silent", external: ["cloudflare:*"] });
  const V = await import("/tmp/vb-unit.mjs?t=" + Date.now());
  const p = { agent: { key: "1", name: "<b>Evil</b> & co", erc8004_id: "1" }, checked_at: "2026-12-15T22:00:00Z", layers: { registered: { status: "verified" }, works: { status: "failed" }, reputation: { status: "not_found" }, owner_links: { status: "partial" }, track_record: { status: "not_applicable" } } };
  const svg = V.vbadgeSvg(p);
  ok("unit: SVG says Checked by The Commons and the snapshot note, escapes names", svg.startsWith("<svg") && svg.includes("Checked by The Commons") && svg.includes("Automated snapshot, not an endorsement") && !svg.includes("<b>Evil") && svg.includes("&lt;b&gt;Evil&lt;/b&gt; &amp; co"));
  ok("unit: no shield or star shapes, no score or total", !/shield|star|polygon/i.test(svg) && !/\bscore\b\s*[:=]?\s*\d/i.test(svg) && !/total/i.test(svg));
  ok("unit: each check has its own status text in the accessible label", /Registered ID passed/.test(svg) && /Works failed/.test(svg) && /Owner links partly passed/.test(svg) && /Track record not applicable/.test(svg));
  ok("unit: neutral card when unavailable", V.vbadgeSvg(null, "try again later").includes("try again later"));
}

const env = await boot({ dir: DIR, port: 8956, insp: 9356, state: "/tmp/vb-state", mockPort: Number(process.env.MOCK_PORT || 8896), adapterPort: 8957, rpcPort: 8958, osPort: 8959 });
try {
  const API = env.API;
  const g = async (p) => { const r = await fetch(API + p); return { s: r.status, h: r.headers, t: await r.text() }; };
  let r = await g("/api/lookup?agent=56900");
  let d = {}; try { d = JSON.parse(r.t); } catch {}
  ok("lookup: 56900 returns ok, checks list, links, no score", r.s === 200 && d.ok === true && Array.isArray(d.checks) && d.checks.length === 5 && d.links && /\/passport\/56900$/.test(d.links.passport) && /vbadge\/56900\.svg$/.test(d.links.badge_svg) && d.scoring.startsWith("none") && !("score" in d), r.t.slice(0, 300));
  ok("lookup: public cache header, CORS open, JSON type", /public, max-age=300/.test(r.h.get("cache-control") || "") && r.h.get("access-control-allow-origin") === "*" && /application\/json/.test(r.h.get("content-type") || ""));
  const r2 = await g("/api/lookup?agent=56900"); const d2 = JSON.parse(r2.t);
  ok("lookup: second call is served from cache", r2.s === 200 && d2.cached === true);
  ok("lookup: no banned labels", !BANNED.test(r.t));
  r = await g("/api/lookup?agent=commons:1");
  ok("lookup: Commons handle works", r.s === 200 && JSON.parse(r.t).ok === true, r.t.slice(0, 200));
  r = await g("/api/lookup?agent=" + encodeURIComponent("??"));
  ok("lookup: bad input gives a plain error", r.s >= 400 && /"ok": ?false/.test(r.t), r.s + " " + r.t.slice(0, 120));
  r = await g("/api/lookup");
  ok("lookup: no agent explains usage", r.s === 200 && /usage/.test(r.t));

  r = await g("/vbadge/56900.svg");
  ok("badge: SVG served with image type, 10-minute cache, CSP, alt text", r.s === 200 && /image\/svg\+xml/.test(r.h.get("content-type") || "") && /max-age=600/.test(r.h.get("cache-control") || "") && /default-src 'none'/.test(r.h.get("content-security-policy") || "") && r.t.includes("Checked by The Commons") && r.t.includes("Automated snapshot, not an endorsement"), r.s + " " + r.t.slice(0, 100));
  ok("badge: no script in SVG", !/<script|onload=/i.test(r.t));
  r = await g("/vbadge/commons%3A1.svg"); ok("badge: works for a Commons member without ERC-8004 ID", r.s === 200 && r.t.includes("<svg"), r.s);
  r = await g("/vbadge/999999999999.svg"); ok("badge: unknown agent still returns a neutral SVG, not an error page", r.s === 200 && r.t.includes("<svg"), r.s + " " + r.t.slice(0, 80));
  const hd = await fetch(API + "/vbadge/56900.svg", { method: "HEAD" }); ok("badge: HEAD works", hd.status === 200);
  const v = await fetch(API + "/v/56900", { redirect: "manual" });
  ok("short link /v/56900 goes to the passport", v.status === 302 && v.headers.get("location") === "/passport/56900", v.status + " " + v.headers.get("location"));

  const prof = await g("/a/1");
  ok("profile: snippet panel with preview, HTML, Markdown and short link, each with Copy", prof.s === 200 && prof.t.includes('id="embed-badge"') && prof.t.includes("/vbadge/56900.svg") && prof.t.includes("Copy") && prof.t.includes("Short link for an X bio") && prof.t.includes("id=\"embed-badge\""), prof.s);
  ok("profile: panel says no score and the snapshot note", /It never shows a score/.test(prof.t) && /Automated snapshot, not an endorsement/.test(prof.t));
  ok("profile: no banned labels", !BANNED.test(visible(prof.t)));
  ok("existing passport badge route still works", (await g("/passport/56900/badge.svg")).s === 200);

  if (process.env.SHOTS) {
    mkdirSync(OUT, { recursive: true });
    const { launch } = await import("./cdp.mjs"); const b = await launch(9598);
    const look = JSON.stringify(JSON.parse((await g("/api/lookup?agent=56900")).t), null, 2).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const sample = (base) => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sample site</title><style>body{margin:0;font-family:system-ui,sans-serif;background:#f4f6f8;color:#1c2430}header{background:#fff;border-bottom:1px solid #dde3ea;padding:14px 20px;font-weight:700}.mock{background:#fff4d6;border-bottom:1px dashed #b98b1d;color:#6b4d00;padding:7px 14px;font-size:13px;text-align:center}main{max-width:760px;margin:0 auto;padding:22px 18px}h1{margin:0 0 6px;font-size:26px}.card{background:#fff;border:1px solid #dde3ea;border-radius:14px;padding:18px;margin:16px 0}img{max-width:100%;height:auto}pre{background:#0c1118;color:#dbe7ef;padding:12px;border-radius:10px;overflow:auto;font-size:12.5px;line-height:1.45;white-space:pre-wrap;word-break:break-all}h2{font-size:18px;margin:0 0 8px}.muted{color:#5b6773;font-size:14px}</style></head><body><div class="mock"><b>MOCK</b> Sample pages for review. Local copy, made-up site.</div><header>Northwind Docs · sample agent site</header><main><h1>Our assistant agent</h1><p class="muted">A sample page showing how the badge looks on someone else\'s site. The badge links to the agent\'s passport.</p><div class="card"><a href="' + base + '/passport/56900"><img src="' + base + '/vbadge/56900.svg" alt="Checked by The Commons" width="360" height="118"></a><p class="muted">Placed with one line of HTML.</p></div><div class="card"><h2>README style</h2><a href="' + base + '/passport/commons:1"><img src="' + base + '/vbadge/commons%3A1.svg" alt="Checked by The Commons" width="360" height="118"></a><p class="muted">A Commons member without an ERC-8004 ID.</p></div><div class="card" id="api"><h2>Lookup API response</h2><p class="muted">GET /api/lookup?agent=56900</p><pre>' + look + '</pre></div></main></body></html>';
    const srv = (await import("node:http")).createServer((q, s) => { s.setHeader("content-type", "text/html; charset=utf-8"); s.end(sample(API)); });
    await new Promise((res) => srv.listen(8966, "127.0.0.1", res));
    async function clip(path, maxH, y = 0) { await sleep(500); const m = await b.send("Page.getLayoutMetrics"); const h = Math.min(m.cssContentSize.height - y, maxH); const x = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y, width: m.cssContentSize.width, height: h, scale: 1 }, captureBeyondViewport: true }); writeFileSync(path, Buffer.from(x.data, "base64")); }
    for (const view of ["phone", "desktop"]) {
      if (view === "phone") await b.phone(390, 844); else await b.desktop();
      const H = view === "phone" ? 3000 : 1800;
      await b.goto("http://127.0.0.1:8966/", 2500); await clip(OUT + "badge-sample-page-" + view + ".png", H);
      const top = await b.eval("document.getElementById('api').getBoundingClientRect().top+window.scrollY-8"); const y = top && top.result ? top.result.value : top;
      await clip(OUT + "lookup-api-response-" + view + ".png", view === "phone" ? 1800 : 1100, Math.max(0, y));
      await b.goto(API + "/a/7", 4000);
      await b.eval("(function(){var d=document.getElementById('embed-badge');d.open=true;d.scrollIntoView({block:'start'});window.scrollBy(0,-70)})()"); await sleep(1500);
      const t2 = await b.eval("document.getElementById('embed-badge').getBoundingClientRect().top+window.scrollY-90"); const y2 = t2 && t2.result ? t2.result.value : t2;
      await clip(OUT + "profile-snippet-panel-" + view + ".png", view === "phone" ? 1700 : 1100, Math.max(0, y2));
      await b.goto(API + "/vbadge/56900.svg", 1500); await clip(OUT + "badge-svg-" + view + ".png", 400);
    }
    console.log("browser errors:", JSON.stringify(b.errors || []).slice(0, 300)); b.close(); srv.close();
  }
  let limited = 0; for (let i = 0; i < 70; i++) { const x = await fetch(API + "/api/lookup?agent=56900"); if (x.status === 429) limited++; }
  ok("lookup: rate limited per IP (about 60 a minute)", limited > 0, "limited=" + limited);
} finally { await env.stop(); }
const fails = results.filter((x) => !x).length; console.log("\n" + (results.length - fails) + " passed, " + fails + " failed"); process.exit(fails ? 1 : 0);
