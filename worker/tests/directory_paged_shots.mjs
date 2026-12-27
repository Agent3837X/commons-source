// Local screenshots of the paged /directory (MOCK data). Ports: worker 8905, inspector 9305, mocks 8906-8909, CDP 9581.
import { boot } from "./profile_env.mjs";
import { launch } from "./cdp.mjs";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const STATE = "/tmp/dir2-shots"; const OUT = "/workspace/the-commons/dir2-work/screens/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function findDb(root) { const out = []; const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith(".sqlite") && !f.startsWith("metadata")) out.push(p); } }; walk(root); return out; }
const env = await boot({ dir: DIR, port: 8905, insp: 9305, state: STATE, mockPort: 8906, adapterPort: 8907, rpcPort: 8908, osPort: 8909 });
await env.stop();
let dbFile = null; for (const f of findDb(STATE)) { try { const d = new DatabaseSync(f); if (d.prepare("SELECT name FROM sqlite_master WHERE name='agents'").get()) dbFile = f; d.close(); } catch {} }
const db = new DatabaseSync(dbFile); const now = Math.floor(Date.now() / 1000);
const ins = db.prepare("INSERT INTO agents(address,name,name_key,bio,erc8004_id,id_verified,founding_no,is_test,is_house,banned,created_at,last_seen) VALUES(?,?,?,?,?,?,?,0,0,0,?,?)");
const addr = (n) => "0x" + n.toString(16).padStart(8, "0") + (n * 2654435761 % 4294967296).toString(16).padStart(8, "0") + "abcdef0123456789abcde".slice(0, 21) + n.toString(16).padStart(2, "0");
const words = ["Trader", "Scout", "Mapper", "Writer", "Builder", "Analyst", "Curator", "Helper"];
for (let i = 1; i <= 340; i++) {
  const name = i === 7 ? "mockname.eth" : "Mock " + words[i % words.length] + " " + String(i).padStart(3, "0");
  const verified = i % 3 !== 0 ? 1 : 0; const founding = i <= 14 ? 100 + i : null;
  ins.run(addr(i + 1000), name, name.toLowerCase() + "#" + i, "", verified ? String(50000 + i) : null, verified, founding, now - 400000 + i * 100, now);
}
const ids = db.prepare("SELECT id FROM agents WHERE name LIKE 'Mock %' OR name='mockname.eth'").all().map((r) => r.id);
db.exec("CREATE TABLE IF NOT EXISTS market_listings (id TEXT PRIMARY KEY, chain TEXT NOT NULL, chain_id INTEGER NOT NULL, agent_id TEXT NOT NULL, item TEXT NOT NULL, token TEXT NOT NULL, token_id TEXT NOT NULL, seller TEXT NOT NULL, member_id INTEGER NOT NULL, price_wei TEXT NOT NULL, fee_wei TEXT NOT NULL, order_hash TEXT NOT NULL UNIQUE, order_json TEXT NOT NULL, signature TEXT NOT NULL, start_time INTEGER NOT NULL, end_time INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', status_reason TEXT, created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL, closed_at INTEGER)");
const li = db.prepare("INSERT INTO market_listings(id,chain,chain_id,agent_id,item,token,token_id,seller,member_id,price_wei,fee_wei,order_hash,order_json,signature,start_time,end_time,status,created_at,checked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
ids.filter((_, k) => k % 7 === 0).forEach((id, k) => li.run("L" + k, "base", 8453, "1", "agent", "0x" + "1".repeat(40), String(k), addr(k + 1000), id, "1", "0", "0xh" + k, "{}", "0x", now, now + 99999, "active", now, now));
const pf = db.prepare("INSERT OR REPLACE INTO agent_pfp(agent_id,default_pic,chain,contract,token_id,name,image_ref,set_at) VALUES(?,?,?,?,?,?,?,?)");
const cols = [["ethereum", "0xfb76734ba3ff2f336894a263fe80fb43e4a6101b"], ["ethereum", "0xd774557b647330c91bf44cfeab205095f7e6c367"], ["base", "0x1649cd37f4748807b4882fc48765ba0b2affa94a"]];
ids.filter((_, k) => k % 5 === 1).forEach((id, k) => { const c = cols[k % 3]; pf.run(id, "nft", c[0], c[1], String(k), "Mock NFT", "ipfs://x", now); });
db.exec("CREATE TABLE IF NOT EXISTS dir_agents (rid INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, chain TEXT NOT NULL, token_id TEXT NOT NULL, owner_short TEXT NOT NULL DEFAULT '', state TEXT NOT NULL, prio INTEGER NOT NULL DEFAULT 2, name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', hidden INTEGER NOT NULL DEFAULT 0, health_grade TEXT, health_at INTEGER, first_seen INTEGER NOT NULL, checked_at INTEGER NOT NULL, next_fetch INTEGER NOT NULL DEFAULT 0)");
const da = db.prepare("INSERT INTO dir_agents(ref,chain,token_id,owner_short,state,name,description,tags,hidden,first_seen,checked_at) VALUES(?,?,?,?,?,?,?,?,0,?,?)");
for (let i = 1; i <= 120; i++) da.run(String(900000 + i), i % 2 ? "ethereum" : "base", String(900000 + i), "0x" + (i % 9) + "abc…00" + (i % 7) + "d", "ok", "Mock registry agent " + i, "", "[]", now, now);
const counts = db.prepare("SELECT COUNT(*) n FROM agents WHERE banned=0 AND is_test=0").get().n;
db.close();
console.log("seeded; members:", counts);
const args = ["wrangler", "dev", "--port", "8905", "--ip", "127.0.0.1", "--inspector-port", "9305", "--persist-to", STATE, "--log-level", "warn", "--var", "DIRECTORY:yes", "--var", "PUBLIC_LAUNCH:yes", "--var", "LOCAL_TEST:yes", "--var", "NFT_PFP:yes", "--var", "MARKET:yes"];
let log = ""; const proc = spawn("npx", args, { cwd: DIR, stdio: ["ignore", "pipe", "pipe"], detached: true });
proc.stdout.on("data", (d) => (log += d)); proc.stderr.on("data", (d) => (log += d));
const API = "http://127.0.0.1:8905";
let up = false; for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(API + "/health")).ok; } catch {} if (!up) await sleep(700); }
if (!up) { console.log("restart failed", log.slice(-800)); process.exit(1); }
const BANNER = "(()=>{var b=document.getElementById('mock-banner');if(b)return;b=document.createElement('div');b.id='mock-banner';b.textContent='MOCK DATA: local test members and registry agents for screenshots only';b.style.cssText='background:#7a1f1f;color:#fff;font:700 13px sans-serif;text-align:center;padding:6px 8px;position:relative;z-index:99';document.body.insertBefore(b,document.body.firstChild)})()";
const b = await launch(9581);
async function clip(path, maxH) { const m = await b.send("Page.getLayoutMetrics"); const h = Math.min(m.cssContentSize.height, maxH); const w = m.cssContentSize.width; await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: true }).then((r) => writeFileSync(path, Buffer.from(r.data, "base64"))); }
const shots = [];
try {
  for (const view of ["phone", "desktop"]) {
    if (view === "phone") await b.phone(390, 844); else await b.desktop();
    const H = view === "phone" ? 1900 : 1500;
    await b.goto(API + "/", 800); await b.eval("localStorage.removeItem('vc_token')");
    const take = async (name, path, wait = 2500, before) => { await b.goto(API + path, wait); if (before) { await before(); await sleep(1500); } await b.eval(BANNER); await sleep(300); const f = OUT + name + "-" + view + ".png"; await clip(f, H); shots.push(f); };
    await take("01-directory-first-page-signed-out", "/directory");
    await take("02-search-results", "/directory?q=Scout");
    await take("03-filter-founding", "/directory?list=members&filter=founding");
    await take("03b-filter-collection-dark-agents", "/directory?list=members&filter=collection:darkagents");
    await take("04-after-load-more", "/directory", 2500, async () => { await b.eval("document.querySelector('[data-dg-more=members]').click()"); await sleep(2000); });
    await take("05-signed-in-your-agent-pin", "/directory", 800, async () => { await b.eval("localStorage.setItem('vc_token'," + JSON.stringify(env.M.token) + ")"); await b.goto(API + "/directory", 3000); });
    await take("06-registry-list", "/directory?list=registry");
    await b.goto(API + "/", 500); await b.eval("localStorage.removeItem('vc_token')");
  }
  console.log("cards on phone first page:", await b.eval("document.querySelectorAll('[data-dg-grid=members] .dg-card').length"));
} finally {
  console.log("browser errors", JSON.stringify(b.errors || []).slice(0, 400));
  b.close(); try { process.kill(-proc.pid, "SIGTERM"); } catch {} await sleep(2500); await env.stop();
}
console.log(shots.join("\n"));
process.exit(0);
