// PFP cache (Dec 19, 2026): finished member pictures (/a/:id/pic and /a/:id/avatar) are stored in the Commons database
// (Durable Object SQLite, table pic_cache) and served straight from that saved copy, in every Cloudflare location.
// A saved copy older than PIC_FRESH_SECONDS is still served at once and refreshed in the background (waitUntil).
// A first-time picture gets PIC_BUILD_BUDGET_MS; past that the crest is shown and the picture keeps building in the background.
import { servePicture, creationAvatar } from "./nftpfp";

export const PIC_FRESH_SECONDS = 6 * 3600;
export const PIC_BUILD_BUDGET_MS = 2500;
const PIC_MAX_STORE = 3_500_000;
const nowS = () => Math.floor(Date.now() / 1000);
let tableReady = false;
async function ensureTable(env: any, db: any) {
  if (tableReady) return;
  await db(env).q("CREATE TABLE IF NOT EXISTS pic_cache (k TEXT PRIMARY KEY, mime TEXT NOT NULL, body TEXT NOT NULL, fallback INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)", []);
  tableReady = true;
}
function b64(b: Uint8Array): string { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as any); return btoa(s); }
function unb64(s: string): Uint8Array { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; }

const KEEP = ["content-type", "content-security-policy", "x-content-type-options", "cross-origin-resource-policy", "access-control-allow-origin", "referrer-policy"];
function respond(mime: string, bytes: Uint8Array, extra: Record<string, string>, state: string, head: boolean) {
  return new Response(head ? null : bytes, { headers: { ...extra, "content-type": mime, "cache-control": "public, max-age=300", "x-pic-cache": state } });
}

// Does this member show an NFT picture for this request? Used so a temporary crest fallback never replaces a saved NFT picture.
async function wantsNft(env: any, db: any, ag: any, alt: boolean): Promise<boolean> {
  let row: any = null; try { row = (await db(env).q("SELECT default_pic FROM agent_pfp WHERE agent_id=?", [ag.id]))[0]; } catch {}
  let def: string | null = row ? String(row.default_pic) : null;
  if (def === null) { try { def = (await creationAvatar(env, db, ag.id)) ? "nft" : null; } catch {} }
  if (def === null) return false;
  return alt ? def === "crest" : def === "nft";
}

export type Bg = (p: Promise<any>) => void;

export async function serveCachedPicture(env: any, db: any, ag: any, alt: boolean, crest: () => Promise<Response>, frame: { tier: string; size: number } | undefined, raw: boolean, bg: Bg | undefined, head: boolean, force = false): Promise<Response> {
  const key = [ag.id, alt ? 1 : 0, raw ? "raw" : frame ? frame.tier + "-" + frame.size : "plain"].join(":");
  let saved: any = null;
  try { await ensureTable(env, db); saved = (await db(env).q("SELECT mime, body, fallback, at FROM pic_cache WHERE k=?", [key]))[0] || null; } catch { saved = null; }

  const build = async (): Promise<{ mime: string; bytes: Uint8Array; headers: Record<string, string>; fallback: boolean } | null> => {
    let fellBack = false;
    const crestMarked = async () => { fellBack = true; return crest(); };
    const pr = await servePicture(env, db, ag, alt, crestMarked, frame);
    if (pr.status !== 200) return null;
    const bytes = new Uint8Array(await pr.arrayBuffer());
    const mime = pr.headers.get("content-type") || "image/png";
    const headers: Record<string, string> = {}; for (const h of KEEP) { const v = pr.headers.get(h); if (v) headers[h] = v; }
    let fallback = false;
    if (fellBack) fallback = await wantsNft(env, db, ag, alt);
    if (bytes.length <= PIC_MAX_STORE) {
      try {
        // A crest shown because the NFT could not be loaded does not replace a saved real picture.
        if (!(fallback && saved && !saved.fallback)) {
          await db(env).q("INSERT INTO pic_cache(k,mime,body,fallback,at) VALUES(?,?,?,?,?) ON CONFLICT(k) DO UPDATE SET mime=excluded.mime, body=excluded.body, fallback=excluded.fallback, at=excluded.at", [key, mime + "\n" + JSON.stringify(headers), b64(bytes), fallback ? 1 : 0, nowS()]);
        } else {
          await db(env).q("UPDATE pic_cache SET at=? WHERE k=?", [nowS() - PIC_FRESH_SECONDS + 900, key]); // retry the NFT in about 15 minutes
        }
      } catch {}
    }
    return { mime, bytes, headers, fallback };
  };

  if (saved && !force) {
    const [mime, hj] = String(saved.mime).split("\n"); let headers: Record<string, string> = {}; try { headers = JSON.parse(hj || "{}"); } catch {}
    const age = nowS() - Number(saved.at);
    if ((age >= PIC_FRESH_SECONDS || (saved.fallback && age >= 900)) && bg) bg(build().catch(() => null));
    try { return respond(mime, unb64(String(saved.body)), headers, age < PIC_FRESH_SECONDS ? "hit" : "stale", head); } catch {}
  }

  const job = build().catch(() => null);
  let tm: any;
  const got = await Promise.race([job, new Promise<null>((res) => { tm = setTimeout(() => res(null), force ? 20000 : PIC_BUILD_BUDGET_MS); })]);
  clearTimeout(tm);
  if (got) return respond(got.mime, got.bytes, got.headers, force ? "warm" : "miss", head);
  if (bg && !force) bg(job);
  if (saved) { try { const [mime, hj] = String(saved.mime).split("\n"); return respond(mime, unb64(String(saved.body)), JSON.parse(hj || "{}"), "stale", head); } catch {} }
  const c = await crest();
  const h = new Headers(c.headers); h.set("x-pic-cache", "crest-fallback"); h.set("cache-control", "public, max-age=30");
  return new Response(head ? null : c.body, { status: c.status, headers: h });
}

// Hourly warm-up: rebuild saved pictures older than PIC_FRESH_SECONDS (or missing), a few members per run.
export async function warmPictures(env: any, db: any, members: any[], crestFor: (ag: any, size: number) => () => Promise<Response>, tierOf: (ag: any) => string, limit: number): Promise<{ done: number; refreshed: number }> {
  await ensureTable(env, db);
  const rows = await db(env).q("SELECT k, at FROM pic_cache", []);
  const at = new Map<string, number>(); for (const r of rows) at.set(String(r.k), Number(r.at));
  let done = 0, refreshed = 0;
  // oldest first
  const order = members.map((ag) => { const ks = [160, 320].map((s) => ag.id + ":0:" + tierOf(ag) + "-" + s); const t = Math.min(...ks.map((k) => at.has(k) ? (at.get(k) as number) : 0)); return { ag, t }; }).sort((a, b) => a.t - b.t);
  for (const { ag, t } of order) {
    if (done >= limit) break;
    if (t && nowS() - t < PIC_FRESH_SECONDS) continue;
    done++;
    for (const s of [160, 320]) {
      try { const r = await serveCachedPicture(env, db, ag, false, crestFor(ag, s), { tier: tierOf(ag), size: s }, false, undefined, true, true); if (r.headers.get("x-pic-cache") === "warm") refreshed++; } catch {}
    }
  }
  return { done, refreshed };
}
