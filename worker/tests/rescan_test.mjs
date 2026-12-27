// "Rescan now" test: local wrangler dev + mock registry RPC. Throwaway local keys only.
import { boot, RPCX } from "./profile_env.mjs";
import { encodeFunctionResult, encodeAbiParameters } from "viem";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, writeFileSync } from "node:fs";
const DIR = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const STATE = "/tmp/rescan-state";
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : "  -> " + String(x).slice(0, 300))); };
const REG = "0x8004a169fb4a3325136eb29fA0ceB6D2e539a432".toLowerCase();
const owners = {}; let toolsN = 2;
let commonsOnly = false;
const card = () => commonsOnly ? "data:application/json," + encodeURIComponent(JSON.stringify({ name: "Mock Agent", services: [{ name: "web", endpoint: "https://the-commons.agent3837.workers.dev/c/fec0efb7c334ea947776" }] })) : "data:application/json," + encodeURIComponent(JSON.stringify({ name: "Mock Agent", tools: Array.from({ length: toolsN }, (_, i) => ({ name: "tool" + i })) }));
RPCX.handler = (q) => {
  if (q.method !== "eth_call") return undefined;
  const to = String(q.params[0].to || "").toLowerCase(); if (to !== REG) return undefined;
  const d = String(q.params[0].data || ""); const sel = d.slice(0, 10); const id = String(BigInt("0x" + d.slice(10, 74)));
  if (sel === "0xc87b56dd") return { jsonrpc: "2.0", id: q.id, result: encodeFunctionResult({ abi: [{ type: "function", name: "tokenURI", inputs: [{ type: "uint256" }], outputs: [{ type: "string" }], stateMutability: "view" }], functionName: "tokenURI", result: card() }) };
  if (sel === "0x6352211e") return { jsonrpc: "2.0", id: q.id, result: encodeAbiParameters([{ type: "address" }], [owners[id] || "0x000000000000000000000000000000000000dEaD"]) };
  if (sel === "0x00339509") return { jsonrpc: "2.0", id: q.id, result: encodeAbiParameters([{ type: "address" }], ["0x0000000000000000000000000000000000000000"]) };
  return undefined;
};
const env = await boot({ dir: DIR, port: 8986, insp: 9386, state: STATE, mockPort: 8899, adapterPort: 8988, rpcPort: 8987, osPort: 8989 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function dbFile() { let files = []; const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + f.name; if (f.isDirectory()) walk(p); else if (f.name.endsWith(".sqlite")) files.push(p); } }; walk(STATE);
  return files.find((f) => { try { return !!new DatabaseSync(f, { readOnly: true }).prepare("SELECT name FROM sqlite_master WHERE name='agents'").get(); } catch { return false; } }); }
const J = async (m, p, body, tok) => { const r = await fetch(env.API + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let d = null; try { d = await r.json(); } catch {} return { s: r.status, d }; };
const H = async (p) => { const r = await fetch(env.API + p); return { s: r.status, t: await r.text(), csp: r.headers.get("content-security-policy") || "" }; };
let b = null;
try {
  const A = env.A, B = env.B;
  const db = new DatabaseSync(dbFile());
  db.prepare("UPDATE agents SET erc8004_id='18', id_verified=1 WHERE id=?").run(A.agent.id);
  owners["18"] = String(A.agent.address || db.prepare("SELECT address FROM agents WHERE id=?").get(A.agent.id).address);
  owners["25"] = String(db.prepare("SELECT address FROM agents WHERE id=?").get(B.agent.id).address);
  const now = Math.floor(Date.now() / 1000);
  db.exec("CREATE TABLE IF NOT EXISTS agent_scan (ref TEXT PRIMARY KEY, chain INTEGER NOT NULL, agent_id TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)");
  const ins = db.prepare("INSERT OR REPLACE INTO agent_scan(ref,chain,agent_id,data,at) VALUES(?,?,?,?,?)");
  try { await H("/directory"); db.prepare("INSERT OR REPLACE INTO dir_agents(ref,chain,token_id,state,name,description,first_seen,checked_at) VALUES('25','ethereum','25','indexed','Mock Registry Agent 25','Mock registration for the rescan test.',?,?)").run(now, now); } catch (e) { console.log("dir seed", e.message); }
  for (const ref of ["18", "25"]) ins.run(ref, 1, ref, JSON.stringify({ ref, file_read: true, file_url: null, services: [], tools: 1, tools_source: "file", tool_names: [], mcp_url: null, mcp_ok: false, health: null, health_url: null, x: null, wallet: null, at: now - 7200 }), now - 7200);

  // pages carry the hidden box and the script
  const pa = await H("/a/" + A.agent.id);
  ok("/a/<id> has Agent scan with hidden Rescan now box", pa.s === 200 && pa.t.includes('id="agent-scan"') && /class="sp-rescan"[^>]*hidden/.test(pa.t) && pa.t.includes("Rescan now"), pa.s);
  ok("/a/<id> keeps 'Automated snapshot, not an endorsement'", pa.t.includes("Automated snapshot, not an endorsement"));
  ok("/a/<id> loads the rescan script", pa.t.includes("/api/scan/rescan"));
  const pr = await H("/agent/ethereum/25");
  ok("registry agent page has hidden box + script", pr.s === 200 && /class="sp-rescan"[^>]*hidden/.test(pr.t) && pr.t.includes("/api/scan/rescan"), pr.s);
  ok("box hidden in markup for everyone (revealed only after owner check)", !/class="sp-rescan"(?![^>]*hidden)/.test(pa.t));

  // API auth
  let r = await J("POST", "/api/scan/rescan", { ref: "18" });
  ok("POST without sign-in: 401", r.s === 401, r.s);
  r = await J("GET", "/api/scan/rescan?ref=18");
  ok("GET without sign-in: 401", r.s === 401, r.s);
  r = await J("GET", "/api/scan/rescan?ref=18", undefined, B.token);
  ok("GET as non-owner: owner false", r.s === 200 && r.d.owner === false, JSON.stringify(r));
  r = await J("POST", "/api/scan/rescan", { ref: "18" }, B.token);
  ok("POST as non-owner: 403", r.s === 403, JSON.stringify(r));
  r = await J("POST", "/api/scan/rescan", { ref: "abc" }, A.token);
  ok("bad ref: 400", r.s === 400, r.s);
  r = await J("GET", "/api/scan/rescan?ref=18", undefined, A.token);
  ok("GET as owner (verified ERC-8004 id): owner true, allowed", r.s === 200 && r.d.owner === true && r.d.allowed === true, JSON.stringify(r));
  r = await J("GET", "/api/scan/rescan?ref=25", undefined, B.token);
  ok("GET as on-chain owner (ownerOf = member wallet): owner true", r.s === 200 && r.d.owner === true, JSON.stringify(r));

  // rescan
  toolsN = 3;
  r = await J("POST", "/api/scan/rescan", { ref: "18" }, A.token);
  ok("POST as owner: 200 with new html", r.s === 200 && r.d.ok && typeof r.d.html === "string" && r.d.html.includes('id="agent-scan"'), JSON.stringify(r).slice(0, 200));
  ok("new html shows fresh scan (Tools · 3)", r.d && /Tools · 3|Tools &middot; 3/.test(r.d.html || ""), r.d && r.d.html);
  ok("new html has Scanned time", /Scanned \d{4}-\d\d-\d\d \d\d:\d\d UTC/.test((r.d && r.d.html) || ""));
  const row = db.prepare("SELECT at, data FROM agent_scan WHERE ref='18'").get();
  ok("stored scan row replaced", row && row.at > now - 60 && JSON.parse(row.data).tools === 3, row && row.at);
  const pg = await H("/a/" + A.agent.id);
  ok("page shows new pills after rescan", /Tools · 3/.test(pg.t));

  // cooldown
  r = await J("POST", "/api/scan/rescan", { ref: "18" }, A.token);
  ok("second rescan within an hour: 429", r.s === 429 && r.d.wait_min >= 1 && r.d.wait_min <= 60, JSON.stringify(r));
  ok("cooldown message 'You can rescan again in N min'", /^You can rescan again in \d+ min$/.test((r.d && r.d.message) || ""), r.d && r.d.message);
  r = await J("GET", "/api/scan/rescan?ref=18", undefined, A.token);
  ok("GET status shows cooldown", r.d && r.d.allowed === false && r.d.wait_min > 0, JSON.stringify(r));
  db.prepare("UPDATE agent_rescan SET at=? WHERE ref='18'").run(now - 3601);
  r = await J("GET", "/api/scan/rescan?ref=18", undefined, A.token);
  ok("after an hour, allowed again", r.d && r.d.allowed === true, JSON.stringify(r));
  db.prepare("UPDATE agent_rescan SET at=? WHERE ref='18'").run(Math.floor(Date.now() / 1000) - 600);

  // F fix stays: a rescan of an agent whose file lists only its Commons page must not add a Commons-page grade or tool count
  commonsOnly = true;
  r = await J("POST", "/api/scan/rescan", { ref: "25" }, B.token);
  { const d25 = JSON.parse(db.prepare("SELECT data FROM agent_scan WHERE ref='25'").get().data); ok("rescan of Commons-page-only agent: 200, no Health grade, Commons page not counted as a tool", r.s === 200 && !d25.health && !(d25.tools > 0) && !/Health [A-F]/.test(r.d.html || ""), JSON.stringify({ s: r.s, health: d25.health, tools: d25.tools })); }
  commonsOnly = false;
  // no admin shortcut: admin token is not a member session
  r = await J("POST", "/api/scan/rescan", { ref: "25" }, "admin");
  ok("no admin shortcut (non-session token rejected)", r.s === 401, r.s);

  if (process.env.SHOTS === "1") {
    const { launch } = await import("./cdp.mjs");
    const OUT = "/workspace/the-commons/rescan-work/screens/";
    b = await launch(9486); await b.send("Network.enable"); await b.send("Network.setCacheDisabled", { cacheDisabled: true }); await b.phone(390, 844);
    const scroll = "(function(){var s=document.getElementById('agent-scan');if(s){s.scrollIntoView({block:'start'});window.scrollBy(0,-70);}return !!s})()";
    const shot = async (n) => { const s = await b.send("Page.captureScreenshot", { format: "png" }); writeFileSync(OUT + n, Buffer.from(s.data, "base64")); console.log("shot", n); };
    const signIn = async (tok) => { await b.goto(env.API + "/", 1500); await b.eval("localStorage.setItem('vc_token'," + JSON.stringify(tok) + ")"); };
    await signIn(A.token);
    db.prepare("DELETE FROM agent_rescan WHERE ref='18'").run();
    toolsN = 1; db.prepare("UPDATE agent_scan SET data=json_set(data,'$.tools',1) WHERE ref='18'").run();
    await b.goto(env.API + "/a/" + A.agent.id, 3500); await b.eval(scroll); await sleep(800);
    const vis = await b.eval("(function(){var x=document.querySelector('.sp-rescan');return x? (!x.hidden && x.offsetHeight>0) : 'none'})()");
    ok("owner view: button visible", vis === true, vis);
    await shot("1-owner-rescan-button-phone.png");
    toolsN = 3;
    await b.eval("document.querySelector('.sp-rescan-btn').click()"); await sleep(4000); await b.eval(scroll); await sleep(600);
    const after = await b.eval("(function(){var s=document.getElementById('agent-scan');var m=document.querySelector('.sp-rescan-msg');return (s?s.textContent:'')+' || '+(m?m.textContent:'')})()");
    ok("after tap: page shows new pills and rescan note", /Tools · 3/.test(after) && /Rescanned just now/.test(after), after);
    await shot("2-after-rescan-new-pills-time-phone.png");
    await b.eval("(function(){var d=document.querySelector('#agent-scan details.sp-more');if(d)d.open=true;})()"); await sleep(500); await shot("2b-after-rescan-details-open-scanned-time-phone.png");
    await b.goto(env.API + "/a/" + A.agent.id, 3500); await b.eval(scroll); await sleep(800);
    const cool = await b.eval("(function(){var m=document.querySelector('.sp-rescan-msg');var x=document.querySelector('.sp-rescan');return (x&&!x.hidden?'shown ':'hidden ')+(m?m.textContent:'')})()");
    ok("reload within the hour: cool-down message", /^shown You can rescan again in \d+ min$/.test(cool), cool);
    await shot("3-cooldown-message-phone.png");
    await signIn(B.token);
    await b.goto(env.API + "/a/" + A.agent.id, 3500); await b.eval(scroll); await sleep(800);
    const nv = await b.eval("(function(){var x=document.querySelector('.sp-rescan');return x? (!x.hidden && x.offsetHeight>0) : 'none'})()");
    ok("non-owner view: button not shown", nv === false, nv);
    await shot("4-non-owner-no-button-phone.png");
    await b.eval("localStorage.removeItem('vc_token')");
    await b.goto(env.API + "/agent/ethereum/25", 3500); await b.eval(scroll); await sleep(800);
    const sv = await b.eval("(function(){var x=document.querySelector('.sp-rescan');return x? (!x.hidden && x.offsetHeight>0) : 'none'})()");
    ok("signed-out view on registry page: button not shown", sv === false, sv);
    await shot("5-signed-out-registry-no-button-phone.png");
  }
} catch (e) { fail++; console.log("ERROR", e && e.stack || e); }
finally { try { b && b.close(); } catch {} await env.stop(); }
console.log("rescan_test: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
