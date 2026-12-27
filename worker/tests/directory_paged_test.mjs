// Paged /directory (copy build): API paging, cursor, limit cap, filters, search, sort, and the page. Local only.
// Ports: worker 8905, inspector 9305, mocks 8906-8909. Seeds mock rows straight into the local Durable Object SQLite (MOCK names).
import { boot } from "./profile_env.mjs";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const DIR = new URL("..", import.meta.url).pathname;
const STATE = "/tmp/dir2-paged";
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : "  " + extra)); };
function findDb(root) { const out = []; const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith(".sqlite") && !f.startsWith("metadata")) out.push(p); } }; walk(root); return out; }

let env = await boot({ dir: DIR.replace(/\/$/, ""), port: 8905, insp: 9305, state: STATE, mockPort: 8906, adapterPort: 8907, rpcPort: 8908, osPort: 8909 });
const stopAll = async () => { await env.stop(); };
try {
  await env.stop(); // stop the worker, seed, restart on the same state
  const files = findDb(STATE);
  let dbFile = null;
  for (const f of files) { try { const d = new DatabaseSync(f); if (d.prepare("SELECT name FROM sqlite_master WHERE name='agents'").get()) dbFile = f; d.close(); } catch {} }
  if (!dbFile) throw new Error("no agents db in " + files.join(","));
  const db = new DatabaseSync(dbFile);
  const now = Math.floor(Date.now() / 1000);
  const ins = db.prepare("INSERT INTO agents(address,name,name_key,bio,erc8004_id,id_verified,founding_no,is_test,is_house,banned,created_at,last_seen) VALUES(?,?,?,?,?,?,?,0,0,0,?,?)");
  const addr = (n) => "0x" + n.toString(16).padStart(8, "0") + (n * 2654435761 % 4294967296).toString(16).padStart(8, "0") + "abcdef0123456789abcde".slice(0, 21) + n.toString(16).padStart(2, "0");
  const ids = [];
  for (let i = 1; i <= 320; i++) {
    const name = i === 7 ? "mockname.eth" : "Mock agent " + String(i).padStart(3, "0");
    const verified = i % 3 !== 0 ? 1 : 0; const founding = i <= 12 ? 100 + i : null;
    ins.run(addr(i + 1000), name, name.toLowerCase() + "#" + i, "", verified ? String(50000 + i) : null, verified, founding, now - 100000 + i * 10, now);
  }
  const mockIds = db.prepare("SELECT id, name FROM agents WHERE name LIKE 'Mock agent %' OR name='mockname.eth'").all();
  // listings: some mock members have an active listing
  db.exec("CREATE TABLE IF NOT EXISTS market_listings (id TEXT PRIMARY KEY, chain TEXT NOT NULL, chain_id INTEGER NOT NULL, agent_id TEXT NOT NULL, item TEXT NOT NULL, token TEXT NOT NULL, token_id TEXT NOT NULL, seller TEXT NOT NULL, member_id INTEGER NOT NULL, price_wei TEXT NOT NULL, fee_wei TEXT NOT NULL, order_hash TEXT NOT NULL UNIQUE, order_json TEXT NOT NULL, signature TEXT NOT NULL, start_time INTEGER NOT NULL, end_time INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', status_reason TEXT, created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL, closed_at INTEGER)");
  const li = db.prepare("INSERT INTO market_listings(id,chain,chain_id,agent_id,item,token,token_id,seller,member_id,price_wei,fee_wei,order_hash,order_json,signature,start_time,end_time,status,created_at,checked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  const listedMock = mockIds.filter((_, k) => k % 10 === 0).slice(0, 30);
  listedMock.forEach((m, k) => li.run("L" + k, "base", 8453, "1", "agent", "0x" + "1".repeat(40), String(k), addr(k + 1000), m.id, "1", "0", "0xh" + k, "{}", "0x", now, now + 99999, k % 5 === 4 ? "cancelled" : "active", now, now));
  const activeListed = listedMock.filter((_, k) => k % 5 !== 4).length;
  // profile pictures: some mock members use a Dark Agents NFT
  const pf = db.prepare("INSERT OR REPLACE INTO agent_pfp(agent_id,default_pic,chain,contract,token_id,name,image_ref,set_at) VALUES(?,?,?,?,?,?,?,?)");
  const darkMock = mockIds.filter((_, k) => k % 16 === 1).slice(0, 20);
  darkMock.forEach((m, k) => pf.run(m.id, "nft", "ethereum", "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b", String(k), "Dark Agent", "ipfs://x", now));
  // registry agents
  db.exec("CREATE TABLE IF NOT EXISTS dir_agents (rid INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, chain TEXT NOT NULL, token_id TEXT NOT NULL, owner_short TEXT NOT NULL DEFAULT '', state TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', prio INTEGER NOT NULL DEFAULT 2, hidden INTEGER NOT NULL DEFAULT 0, health_grade TEXT, health_at INTEGER, first_seen INTEGER NOT NULL, checked_at INTEGER NOT NULL, next_fetch INTEGER NOT NULL DEFAULT 0)");
  const da = db.prepare("INSERT INTO dir_agents(ref,chain,token_id,owner_short,state,name,description,tags,hidden,first_seen,checked_at) VALUES(?,?,?,?,?,?,?,?,0,?,?)");
  for (let i = 1; i <= 70; i++) da.run(String(900000 + i), i % 2 ? "ethereum" : "base", String(900000 + i), "0x" + (i % 9) + "abc…00" + (i % 7) + "d", "ok", i === 3 ? "Registry mockname" : "Mock registry " + i, "", "[]", now, now);
  const totalMembers = db.prepare("SELECT COUNT(*) n FROM agents WHERE banned=0 AND is_test=0").get().n;
  db.close();

  // restart
  const { spawn } = await import("node:child_process");
  const args = ["wrangler", "dev", "--port", "8905", "--ip", "127.0.0.1", "--inspector-port", "9305", "--persist-to", STATE, "--log-level", "warn", "--var", "DIRECTORY:yes", "--var", "PUBLIC_LAUNCH:yes", "--var", "LOCAL_TEST:yes", "--var", "NFT_PFP:yes", "--var", "MARKET:yes"];
  let log = ""; const proc = spawn("npx", args, { cwd: DIR.replace(/\/$/, ""), stdio: ["ignore", "pipe", "pipe"], detached: true });
  proc.stdout.on("data", (d) => (log += d)); proc.stderr.on("data", (d) => (log += d));
  const API = "http://127.0.0.1:8905";
  let up = false; for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(API + "/health")).ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 700)); }
  if (!up) throw new Error("restart failed " + log.slice(-800));
  const origStop = env.stop; env = { ...env, API, async stop() { try { process.kill(-proc.pid, "SIGTERM"); } catch {} await new Promise((r) => setTimeout(r, 2000)); await origStop(); } };
  const get = async (p) => { const r = await fetch(API + p); const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch {} return { s: r.status, t, d }; };
  const api = (qs) => get("/api/directory?" + qs);
  const all = async (qs) => { const items = []; let cur = null, pages = 0, last; do { last = await api(qs + (cur ? "&cursor=" + encodeURIComponent(cur) : "")); items.push(...last.d.items); cur = last.d.next_cursor; pages++; } while (cur && pages < 100); return { items, pages, last }; };

  let r = await api("list=members");
  ok("api: default page 24 items, total, next_cursor", r.s === 200 && r.d.items.length === 24 && r.d.total === totalMembers && !!r.d.next_cursor && r.d.limit === 24, JSON.stringify(r.d).slice(0, 300));
  ok("api: default members sort is Founding # (founding members first)", r.d.sort === "founding" && r.d.items[0].founding_no != null);
  ok("api: small items (no bio, no full wallet)", r.d.items.every((x) => !("bio" in x) && !/^0x[0-9a-f]{40}$/i.test(x.wallet_short || "")));
  r = await api("list=members&limit=1000"); ok("api: limit capped at 60", r.d.items.length === 60 && r.d.limit === 60, r.d.items.length);
  r = await api("list=members&limit=5"); ok("api: limit=5", r.d.items.length === 5);
  r = await api("list=members&cursor=garbage!!"); ok("api: bad cursor -> 400", r.s === 400);
  let a = await all("list=members&limit=50");
  ok("api: paging members covers every member exactly once", a.items.length === totalMembers && new Set(a.items.map((x) => x.id)).size === totalMembers, a.items.length + " vs " + totalMembers);
  const fn = a.items.map((x) => x.founding_no); const firstNull = fn.findIndex((x) => x == null);
  ok("api: sort=founding: Founding # ascending, then members without one", fn.slice(0, firstNull).every((x, i, arr) => i === 0 || arr[i - 1] <= x) && fn.slice(firstNull).every((x) => x == null));
  a = await all("list=members&limit=40&sort=newest");
  ok("api: sort=newest across pages", a.items.length === totalMembers && new Set(a.items.map((x) => x.id)).size === totalMembers && a.items.every((x, i, arr) => i === 0 || arr[i - 1].id !== x.id));
  { const d2 = new DatabaseSync(dbFile); const ca = new Map(d2.prepare("SELECT id, created_at FROM agents").all().map((x) => [x.id, x.created_at])); d2.close();
    ok("api: sort=newest is created_at descending", a.items.every((x, i, arr) => i === 0 || ca.get(arr[i - 1].id) > ca.get(x.id) || (ca.get(arr[i - 1].id) === ca.get(x.id) && arr[i - 1].id > x.id))); }
  a = await all("list=members&limit=45&sort=name");
  const names = a.items.map((x) => x.name.toLowerCase());
  ok("api: sort=name A to Z across pages", a.items.length === totalMembers && names.every((x, i) => i === 0 || names[i - 1] <= x), names.slice(0, 5).join("|"));

  r = await api("list=members&filter=founding&limit=60"); ok("api: filter=founding", r.d.items.length > 0 && r.d.items.every((x) => x.founding_no != null) && r.d.total === r.d.items.length, r.d.total);
  a = await all("list=members&filter=verified&limit=60"); ok("api: filter=verified (Verified ID only)", a.items.length > 0 && a.items.every((x) => x.verified_id));
  a = await all("list=members&filter=listing&limit=60"); ok("api: filter=listing = active market_listings only", a.items.length === activeListed && a.items.every((x) => x.has_listing), a.items.length + " vs " + activeListed);
  a = await all("list=members&filter=collection:darkagents&limit=60"); ok("api: collection chip (Dark Agents profile pictures)", a.items.length === darkMock.length && a.items.every((x) => x.pic.includes("/pic")), a.items.length + " vs " + darkMock.length);
  r = await api("list=members&filter=collection:unknown"); ok("api: unknown collection falls back to all", r.d.filter === "all");

  r = await api("list=members&q=mockname.eth"); ok("search: ENS name", r.d.items.length === 1 && r.d.items[0].name === "mockname.eth");
  r = await api("list=members&q=" + encodeURIComponent("Mock agent 12")); ok("search: name part", r.d.items.length >= 1 && r.d.items.every((x) => /mock agent 12/i.test(x.name)));
  const one = mockIds[20];
  r = await api("list=members&q=" + one.id); ok("search: member id (number)", r.d.items.some((x) => x.id === one.id));
  r = await api("list=members&q=%23" + one.id); ok("search: #member id", r.d.items.some((x) => x.id === one.id));
  r = await api("list=members&q=50022"); ok("search: ERC-8004 agent ID", r.d.items.some((x) => x.agent_id === "50022"), JSON.stringify(r.d.items.map((x) => x.name)));
  { const d2 = new DatabaseSync(dbFile); const ad = d2.prepare("SELECT address FROM agents WHERE id=?").get(one.id).address; d2.close();
    r = await api("list=members&q=" + ad); ok("search: full wallet", r.d.items.length === 1 && r.d.items[0].id === one.id);
    r = await api("list=members&q=" + ad.slice(0, 8)); ok("search: wallet prefix", r.d.items.some((x) => x.id === one.id));
    r = await api("list=members&q=" + encodeURIComponent(ad.slice(0, 6) + "…" + ad.slice(-4))); ok("search: short wallet 0x12…abcd", r.d.items.some((x) => x.id === one.id), JSON.stringify([ad, r.s, r.d]).slice(0,400));
    r = await api("list=members&q=" + encodeURIComponent(ad.slice(0, 6) + "..." + ad.slice(-4))); ok("search: short wallet 0x12...abcd", r.d.items.some((x) => x.id === one.id)); }
  r = await api("list=members&q=" + encodeURIComponent("%")); ok("search: LIKE wildcards are literal", r.d.total === 0);
  r = await api("list=members&q=" + encodeURIComponent("' OR 1=1 --")); ok("search: SQL injection text is harmless", r.s === 200 && r.d.total === 0);

  let rr = await api("list=registry&limit=30"); if (rr.s !== 200) console.log("registry err", rr.s, rr.t.slice(0, 300));
  a = await all("list=registry&limit=30"); ok("api: registry paging covers all unclaimed registry agents once", a.items.length === 70 && new Set(a.items.map((x) => x.href)).size === 70, a.items.length);
  r = await api("list=registry&limit=5"); ok("api: registry default newest, limit", r.d.items.length === 5 && r.d.sort === "newest" && r.d.items[0].name === "Mock registry 70");
  r = await api("list=registry&q=mockname"); ok("api: registry search by name", r.d.items.length === 1 && r.d.items[0].name === "Registry mockname");
  r = await api("list=registry&q=900005"); ok("api: registry search by agent ID", r.d.items.some((x) => x.agent_id === "900005"));
  r = await api("list=registry&chain=base&limit=60"); ok("api: registry chain filter", r.d.items.length > 0 && r.d.items.every((x) => x.chain === "base"));
  a = await all("list=registry&sort=name&limit=30"); const rn = a.items.map((x) => x.name.toLowerCase()); ok("api: registry sort=name", rn.every((x, i) => i === 0 || rn[i - 1] <= x));
  r = await get("/api/directory"); ok("api: old /api/directory (no list) unchanged shape", r.s === 200 && Array.isArray(r.d.agents) && !!r.d.stats);

  // pages
  let p = await get("/directory");
  const cards = (t, list) => { const m = t.match(new RegExp('data-dg-grid="' + list + '"[^>]*>([\\s\\S]*?)</div>\\s*(?:<div class="dg-morewrap"|<div class="dg-empty"|<section|<p class="dir-note")')); return m ? (m[1].match(/class="ac-card"/g) || []).length : -1; };
  ok("page: 200, first page only (24 member cards)", p.s === 200 && cards(p.t, "members") === 24, String(cards(p.t, "members")));
  ok("page: registry first page only (24 cards)", cards(p.t, "registry") === 24, String(cards(p.t, "registry")));
  ok("page: headings, pin slot, search, chips, sort, Load more", p.t.includes(">Commons members<") && p.t.includes(">Other agents on the registry<") && p.t.includes('id="dir-you"') && p.t.includes('id="dgq"') && p.t.includes(">All members<") && p.t.includes(">Founding<") && p.t.includes(">Verified ID<") && p.t.includes(">For sale<") && p.t.includes(">NFT agents<") && p.t.includes(">Dark Agents<") && p.t.includes(">Registry list<") && p.t.includes('id="dg-sort"') && p.t.includes(">Load more<"));
  ok("page: lazy images, 2-per-row grid CSS", p.t.includes('loading="lazy"') && p.t.includes("grid-template-columns:repeat(2,minmax(0,1fr))"));
  ok("page: cards link to profiles", /class="ac-card" href="\/a\/\d+"/.test(p.t) && /class="ac-card" href="\/agent\/(ethereum|base)\/\d+"/.test(p.t));
  ok("page: montanakind.eth shows", p.t.includes("montanakind.eth"));
  ok("page: copy rules + snapshot wording", !/\b(untrusted|unverified|human)\b/i.test(p.t.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<script[\s\S]*?<\/script>/g, "")) && p.t.includes("Automated snapshot, not an endorsement"));
  ok("page: scripts allowed by CSP hash", (p.t.match(/<script>/g) || []).length >= 1);
  const csp = (await fetch(API + "/directory")).headers.get("content-security-policy") || ""; ok("page: CSP script-src sha256", /script-src 'sha256-/.test(csp));
  const href = (p.t.match(/class="dg-more"[^>]*href="([^"]+)"/) || [])[1];
  const nm = await get(href.replace(/&amp;/g, "&")); ok("page: no-JS Load more link shows the next page", nm.s === 200 && cards(nm.t, "members") === 24 && nm.t.includes("continued"), String(cards(nm.t, "members")));
  p = await get("/directory?list=members&filter=founding"); ok("page: Founding chip", p.s === 200 && p.t.includes(">Founding<") && !p.t.includes(">Other agents on the registry</h2><span"));
  p = await get("/directory?list=registry"); ok("page: list=registry shows registry only", p.t.includes(">Other agents on the registry<") && !p.t.includes("<h2>Commons members</h2>") && cards(p.t, "registry") === 24);
  p = await get("/directory?q=mockname"); ok("page: search q on /directory", p.t.includes("mockname.eth") && p.t.includes("Registry mockname"));
  p = await get("/directory?claimed=1"); ok("page: old claimed=1 -> members only", p.t.includes(">Commons members<") && !p.t.includes('data-dg-grid="registry"'));
  p = await get("/directory?q=" + encodeURIComponent("<script>x<\/script>")); ok("page: query escaped", !p.t.includes("<script>x<\/script>"));
  p = await get("/search?q=mock&list=members"); ok("page: /search still works", p.s === 200);
} catch (e) { ok("test run", false, String(e && e.stack || e)); }
finally { await env.stop(); }
const fails = results.filter((x) => !x).length;
console.log("\n" + (results.length - fails) + " passed, " + fails + " failed");
process.exit(fails ? 1 : 0);
