// Local test entry only (never deployed): the real Worker, with /api/market routed to the marketplace module
// before the shared router has its hook line. Used by tests/market_local.mjs phase A.
import handler, { CommonsDB } from "../src/index";
import { handleMarket } from "../src/market";
export { CommonsDB };
const db = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
const json = (_env: any, status: number, body: any) => new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const err = (env: any, status: number, code: string, detail?: string) => json(env, status, { error: code, ...(detail ? { detail } : {}) });
const limit = async (env: any, key: string, win: number, max: number) => { const r = await db(env).rateHit(key, win, max, Math.floor(Date.now() / 1000)); return r.ok ? null : err(env, 429, "rate_limited"); };
const readJson = async (req: Request) => { const t = await req.text(); if (t.length > 16384) return null; try { return t ? JSON.parse(t) : {}; } catch { return null; } };
const clientIp = (_env: any, req: Request) => req.headers.get("cf-connecting-ip") || "local";
export default {
  scheduled: (handler as any).scheduled,
  async fetch(req: Request, env: any, ctx: any) {
    const url = new URL(req.url); const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path === "/api/market" || path.startsWith("/api/market/")) { const r = await handleMarket(env, req, { db, json, err, limit, readJson, clientIp }, path, url.origin); if (r) return r; }
    return handler.fetch(req, env, ctx);
  },
};
