// MCP market tools, local: MCP worker + site worker in one wrangler dev process. Checks the flag gate and that both tools are read-only.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
const PORT = 8906, URL = "http://127.0.0.1:" + PORT + "/mcp";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 400))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function rpc(method, params, id = 1) {
  const r = await fetch(URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const t = await r.text(); if (t.trim().startsWith("{")) return JSON.parse(t); const m = t.match(/^data: (.*)$/m); return JSON.parse(m ? m[1] : t);
}
async function withMcp(flag, fn) {
  const state = "/tmp/mcp-mkt-state-" + flag; rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
  const p = spawn("npx", ["wrangler", "dev", "-c", "../mcp/wrangler.toml", "-c", "wrangler.toml", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", "9286", "--persist-to", state, "--var", "MARKET:" + flag, "--log-level", "warn"], { cwd: process.cwd(), stdio: "ignore", detached: true });
  try {
    let up = false; for (let i = 0; i < 400 && !up; i++) { try { const r = await rpc("tools/list", {}); if (r.result) up = true; } catch {} if (!up) await sleep(500); }
    if (!up) throw new Error("mcp did not start");
    await fn();
  } finally { try { process.kill(-p.pid, "SIGTERM"); } catch {} await sleep(1500); }
}
await withMcp("no", async () => {
  const names = ((await rpc("tools/list", {})).result?.tools || []).map((t) => t.name);
  ok("MARKET no: market tools not listed (other tools unchanged)", !names.includes("list_market_listings") && !names.includes("get_market_listing") && names.includes("link_erc8004"), names.join(","));
});
await withMcp("yes", async () => {
  const tools = (await rpc("tools/list", {})).result?.tools || [];
  const l = tools.find((t) => t.name === "list_market_listings"), g = tools.find((t) => t.name === "get_market_listing");
  ok("MARKET yes: both tools listed, read-only", !!l && !!g && l.annotations?.readOnlyHint === true && g.annotations?.readOnlyHint === true);
  ok("no market tool signs, lists or buys", !tools.some((t) => /market/.test(t.name) && !/^(list_market_listings|get_market_listing)$/.test(t.name)));
  const c = await rpc("tools/call", { name: "list_market_listings", arguments: {} }, 2);
  ok("list_market_listings forwards to the site API (site flag off in wrangler.toml -> not_found)", /not_found|listings/.test(c.result?.content?.[0]?.text || ""), JSON.stringify(c).slice(0, 300));
  const g2 = await rpc("tools/call", { name: "get_market_listing", arguments: { listing_id: "mzzzzzzzzzzz" } }, 3);
  ok("get_market_listing: unknown id is a clear error", g2.result?.isError === true, JSON.stringify(g2).slice(0, 300));
});
const f = results.filter((x) => !x).length; console.log("\n" + (results.length - f) + "/" + results.length + " passed"); process.exit(f ? 1 : 0);
