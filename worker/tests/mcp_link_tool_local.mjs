// MCP check_link_eligibility, local: MCP worker + site worker in one wrangler dev process; read-only calls against real chain state.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
const PORT = 8896, URL = "http://127.0.0.1:" + PORT + "/mcp";
const results = []; const ok = (n, c, extra) => { results.push(c); console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(extra ?? "").slice(0, 400))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOFMANN = "0xf3eac4209fa9a03e723a63a694cde344ad4237c4";
async function rpc(method, params, id = 1) {
  const r = await fetch(URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const t = await r.text(); if (t.trim().startsWith("{")) return JSON.parse(t); const m = t.match(/^data: (.*)$/m); return JSON.parse(m ? m[1] : t);
}
async function withMcp(flag, fn) {
  const state = "/tmp/mcp-lt-state-" + flag; rmSync(state, { recursive: true, force: true }); mkdirSync(state, { recursive: true });
  const p = spawn("npx", ["wrangler", "dev", "-c", "../mcp/wrangler.toml", "-c", "wrangler.toml", "--port", String(PORT), "--ip", "127.0.0.1", "--inspector-port", "9270", "--persist-to", state, "--var", "LINK_TOOLS:" + flag, "--log-level", "warn"], { cwd: process.cwd(), stdio: "ignore", detached: true });
  try {
    let up = false; for (let i = 0; i < 400 && !up; i++) { try { const r = await rpc("tools/list", {}); if (r.result) up = true; } catch {} if (!up) await sleep(500); }
    if (!up) throw new Error("mcp did not start");
    await fn();
  } finally { try { process.kill(-p.pid, "SIGTERM"); } catch {} await sleep(1500); }
}
await withMcp("no", async () => {
  const l = await rpc("tools/list", {}); const names = (l.result?.tools || []).map((t) => t.name);
  ok("LINK_TOOLS no: check_link_eligibility is not listed (" + names.length + " other tools unchanged)", !names.includes("check_link_eligibility") && names.includes("link_erc8004"), names.length);
});
await withMcp("yes", async () => {
  const l = await rpc("tools/list", {}); const tool = (l.result?.tools || []).find((t) => t.name === "check_link_eligibility");
  ok("LINK_TOOLS yes: check_link_eligibility is listed, read-only", !!tool && tool.annotations?.readOnlyHint === true, JSON.stringify(tool).slice(0, 200));
  const c = await rpc("tools/call", { name: "check_link_eligibility", arguments: { agent_id: "35238", chain: "ethereum", wallet: HOFMANN } }, 2);
  const body = JSON.parse(c.result?.content?.[0]?.text || "{}");
  ok("MCP tool returns the same result as the site API for #35238 (would_link false, control_via null, binding adapter, next steps)", body.would_link === false && body.control_via === null && body.owner?.kind === "binding_adapter" && body.explanation?.next_steps?.length >= 2 && body.note === "Automated snapshot, not an endorsement", JSON.stringify(body).slice(0, 300));
  const bad = await rpc("tools/call", { name: "check_link_eligibility", arguments: { agent_id: "35238", chain: "ethereum", wallet: "nope" } }, 3);
  ok("MCP tool: bad wallet is a clear error", bad.result?.isError === true, JSON.stringify(bad).slice(0, 200));
});
const f = results.filter((x) => !x).length; console.log("\n" + (results.length - f) + "/" + results.length + " passed"); process.exit(f ? 1 : 0);
