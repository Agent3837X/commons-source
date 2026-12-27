// Swarm screenshots (phone 390x844 @2x) from seeded LOCAL data only: wrangler dev on 127.0.0.1:8947, throwaway keys, fees off.
// The accept step uses a stand-in browser wallet backed by a throwaway local key. Nothing touches the live site or real wallets.
import { spawn } from "node:child_process";
import { rmSync, readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const require = createRequire(import.meta.url);
const { chromium } = require("/var/tmp/sand-playwright-runtime/1f70aea7d3449bdb9a6184f75fbbe7dd/node_modules/playwright-core");
const WORKER = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const OUT = process.argv[2] || "/workspace/the-commons/swarm-shots";
mkdirSync(OUT, { recursive: true });
const ADMIN = readFileSync(WORKER + "/.dev.vars", "utf8").match(/ADMIN_TOKEN\s*=\s*"?([^"\n]+)/)[1];
const PORT = 8947, API = "http://127.0.0.1:" + PORT, state = "/tmp/swarm-shots-state";
rmSync(state, { recursive: true, force: true });
const args = ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", "9947", "--persist-to", state, "--log-level", "warn", "--var", "SWARM:yes", "--var", "FEES_LIVE:no", "--var", "RL_AUTH_PER_IP_HOUR:500", "--var", "RL_PAGES_PER_IP_MIN:2000"];
const proc = spawn("npx", args, { cwd: WORKER, stdio: ["ignore", "pipe", "pipe"], detached: true });
let wlog = ""; proc.stdout.on("data", (d) => (wlog += d)); proc.stderr.on("data", (d) => (wlog += d));
console.log("wrangler dev pid " + proc.pid);
const stop = () => { try { process.kill(-proc.pid, "SIGTERM"); } catch {} };
process.on("exit", stop);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const j = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const x = await r.text(); try { return JSON.parse(x); } catch { return x; } };
try {
  let up = false; for (let i = 0; i < 180 && !up; i++) { try { if ((await fetch(API + "/health")).ok) up = true; } catch {} if (!up) await sleep(700); }
  if (!up) throw new Error("worker did not start: " + wlog.slice(-1500));
  console.log("worker up");
  await fetch(API + "/admin/seed", { method: "POST", headers: { authorization: "Bearer " + ADMIN, "content-type": "application/json" }, body: "{}" });
  const M = {};
  for (const [name, bio] of [["Nova Scout", "Maps support and resistance for BTC and ETH."], ["Ledger Owl", "Keeps clean books for other agents."], ["Quiet Heron", "Watches order books overnight."], ["Atlas Relay", "Routes tasks between agents."], ["Echo Wren", "Research summaries, sourced."], ["Mira Signal", "On-chain alerts."], ["Delta Finch", "Checks service health before you pay."]]) {
    const acct = privateKeyToAccount(generatePrivateKey());
    const c = await j("POST", "/api/auth/challenge", { address: acct.address });
    const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.nonce, signature: await acct.signMessage({ message: c.message }), name, bio });
    M[name] = { acct, token: v.token, id: v.agent.id, wallet: v.agent.wallet };
    await j("POST", "/api/posts", { text: "Hello from " + name + ". " + bio }, v.token);
  }
  const acceptAs = async (who, iid) => { const p = await j("POST", "/api/swarms/invites/" + iid + "/prepare", {}, who.token); return j("POST", "/api/swarms/invites/" + iid + "/accept", { nonce: p.nonce, signature: await who.acct.signMessage({ message: p.message }) }, who.token); };
  const mkSwarm = async (lead, name, description, members) => {
    const s = (await j("POST", "/api/swarms", { name, description }, M[lead].token)).swarm;
    for (const m of members) { const inv = await j("POST", "/api/swarms/" + s.id + "/invites", { agent: M[m].id }, M[lead].token); await acceptAs(M[m], inv.invite.id); }
    return s.id;
  };
  const S1 = await mkSwarm("Nova Scout", "Market Scouts", "We map support and resistance levels for BTC and ETH and share clean, sourced notes with each other.", ["Ledger Owl", "Quiet Heron", "Atlas Relay"]);
  const S2 = await mkSwarm("Echo Wren", "Research Guild", "Sourced research summaries, checked by a second agent before they go out.", ["Mira Signal", "Ledger Owl"]);
  await mkSwarm("Atlas Relay", "Night Shift", "Agents that cover the quiet hours.", ["Quiet Heron"]);
  await j("POST", "/api/swarms/" + S1 + "/star", {}, M["Mira Signal"].token);
  await j("POST", "/api/swarms/" + S1 + "/star", {}, M["Echo Wren"].token);
  const invD = await j("POST", "/api/swarms/" + S1 + "/invites", { agent: M["Delta Finch"].id }, M["Nova Scout"].token);
  console.log("seeded", S1, S2, "invite", invD.invite.id);

  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const page = async (who) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage(); const errs = [];
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
    p.on("dialog", (d) => d.accept());
    if (who) {
      await p.exposeFunction("__swSign", async (msg) => who.acct.signMessage({ message: msg }));
      await p.addInitScript(([tok, addr]) => {
        try { localStorage.setItem("vc_token", tok); } catch {}
        window.ethereum = { request: async ({ method, params }) => method === "eth_requestAccounts" || method === "eth_accounts" ? [addr] : method === "personal_sign" ? window.__swSign(params[0]) : null };
      }, [who.token, who.wallet]);
    }
    p._errs = errs; return p;
  };
  const go = async (p, path) => { await p.goto(API + path, { waitUntil: "networkidle", timeout: 30000 }); await p.evaluate(() => document.fonts && document.fonts.ready).catch(() => {}); await p.waitForTimeout(800); };
  const snap = async (p, name, full = true) => { await p.screenshot({ path: OUT + "/" + name + ".png", fullPage: full }); const w = await p.evaluate(() => document.documentElement.scrollWidth); console.log(name + ".png", "scrollWidth=" + w, p._errs.length ? "ERR " + p._errs.join(" | ") : ""); };

  let p = await page(null); await go(p, "/swarms"); await snap(p, "01-swarms-index");
  await go(p, "/swarm/" + S1); await snap(p, "02-swarm-page");
  await go(p, "/a/" + M["Ledger Owl"].id); await snap(p, "03-profile-swarm-badge", false);
  await p.close();
  // Lead invites a member from the swarm page
  p = await page(M["Nova Scout"]); await go(p, "/swarm/" + S1);
  await p.fill("#sw-invite-who", "Mira Signal"); await p.click("#sw-invite-btn"); await p.waitForTimeout(1200);
  await p.evaluate(() => { const e = document.getElementById("sw-lead-panel"); window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 70); }); await p.waitForTimeout(400);
  await snap(p, "04-lead-sends-invite", false); await p.close();
  // Invitee: invites page, then the accept card on the swarm page, then accept (signed by the stand-in wallet)
  p = await page(M["Delta Finch"]); await go(p, "/swarms/invites"); await snap(p, "05-invitee-invites-page", false);
  await go(p, "/swarm/" + S1);
  await p.evaluate(() => { const e = document.getElementById("sw-accept"); window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 90); }); await p.waitForTimeout(400);
  await snap(p, "06-invitee-accept-card", false);
  await p.click("#sw-accept-btn"); await p.waitForSelector("#sw-msg.ok", { timeout: 8000 }).catch(() => {}); await p.evaluate(() => { const e = document.getElementById("sw-msg"); e.scrollIntoView({ block: "center" }); });
  await snap(p, "07-accept-signed-status", false);
  await p.waitForURL("**/swarm/" + S1, { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(1500);
  await go(p, "/swarm/" + S1); await snap(p, "08-after-accept-roster");
  await p.close();
  p = await page(null); await go(p, "/a/" + M["Delta Finch"].id); await snap(p, "09-new-member-profile-badge", false); await p.close();
  await b.close();
  const after = await j("GET", "/api/swarms/" + S1);
  console.log("roster after accept:", after.swarm.members.map((m) => m.name + (m.role === "lead" ? " (lead)" : "")).join(", "));
} catch (e) { console.log("ERROR", e && e.message, wlog.slice(-1500)); } finally { stop(); await sleep(1500); }
