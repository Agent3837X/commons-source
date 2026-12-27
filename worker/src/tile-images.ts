// CTA-150 (Luke, 8:31 PM Dec 16): agent tiles under Agents and Marketplace showed letter squares instead of pictures.
// 1) Registry agents (ERC-8004) have a picture in their registration, but the grid never used it. Their tiles now use
//    /tile/r/<chain>/<id>, served by this worker from the stored picture, so list pages still make no third-party requests.
// 2) NFT agents without a stored picture use the AgentNFTs picture route, the same fallback the market already uses.
// 3) A tile picture that fails to load turns into the letter tile (TILE_FB_JS), never a broken-image icon.
import { ensureDir } from "./directory";
import { sniff } from "./images";
import { TILE_MAX_BYTES, TIMEOUT_MS, tileFetchUrl } from "./tile-urls";
export { registryTilePic, nftFallbackPic } from "./tile-urls";

const notFound = () => new Response("", { status: 404, headers: { "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" } });

function imageResponse(bytes: Uint8Array, mime: string): Response {
  return new Response(bytes, { status: 200, headers: { "content-type": mime, "content-length": String(bytes.length), "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin" } });
}

function decodeData(u: string): { mime: string; bytes: Uint8Array } | null {
  const m = u.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/i); if (!m) return null;
  try { const bin = atob(m[2]); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); const mime = sniff(b); return mime ? { mime, bytes: b } : null; } catch { return null; }
}

async function readLimited(r: Response, max: number): Promise<Uint8Array | null> {
  const len = Number(r.headers.get("content-length") || 0); if (len > max) return null;
  if (!r.body) return new Uint8Array(0);
  const rd = r.body.getReader(); const parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) { try { await rd.cancel(); } catch {} return null; } parts.push(value); }
  const out = new Uint8Array(n); let k = 0; for (const p of parts) { out.set(p, k); k += p.length; } return out;
}

// GET /tile/r/<chain>/<id>: the registry agent's own picture. The URL comes only from the stored registration, never from the request.
export async function handleTileImage(env: any, req: Request, path: string): Promise<Response | null> {
  const m = path.match(/^\/tile\/r\/(ethereum|base)\/(\d{1,12})$/); if (!m) return path.startsWith("/tile/") ? notFound() : null;
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("", { status: 405 });
  const cache: any = (globalThis as any).caches?.default; const ck = new Request(new URL(path, req.url).toString(), { method: "GET" });
  if (cache) { try { const hit = await cache.match(ck); if (hit) return hit; } catch {} }
  let row: any = null;
  try { const stub = await ensureDir(env); row = (await stub.q("SELECT image, hidden FROM dir_agents WHERE chain=? AND token_id=?", [m[1], String(BigInt(m[2]))]))[0] || null; } catch { row = null; }
  if (!row || row.hidden || !row.image) return notFound();
  const img = String(row.image);
  let res: Response;
  if (img.startsWith("data:")) { const d = decodeData(img); res = d && d.bytes.length <= TILE_MAX_BYTES ? imageResponse(d.bytes, d.mime) : notFound(); }
  else {
    const url = tileFetchUrl(env, img); if (!url) return notFound();
    try {
      const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "image/png,image/jpeg,image/webp,image/gif" }, cf: { cacheTtl: 86400, cacheEverything: true } } as any);
      if (!r.ok || (r.url && !/^https:\/\//i.test(r.url))) { try { await r.body?.cancel(); } catch {} return notFound(); }
      const b = await readLimited(r, TILE_MAX_BYTES); if (!b) return notFound();
      const mime = sniff(b); if (!mime) return notFound(); // PNG, JPEG, WebP or GIF by bytes; no SVG, no HTML
      res = imageResponse(b, mime);
    } catch { return notFound(); }
  }
  if (cache && res.status === 200) { try { await cache.put(ck, res.clone()); } catch {} }
  return res;
}

// Failed tile pictures become the letter tile. Capture phase, because image error events do not bubble.
export const TILE_FB_JS = "(function(){document.addEventListener('error',function(e){var i=e.target;if(!i||i.tagName!=='IMG')return;var p=i.parentNode;if(!p||!p.classList||!p.classList.contains('ac-pic'))return;var w=p.parentNode;while(w&&w.classList&&!w.classList.contains('ac-wrap')&&!w.classList.contains('ac-card'))w=w.parentNode;var n=w&&w.querySelector?w.querySelector('.ac-name'):null;var s=document.createElement('span');s.className='ac-letter';s.setAttribute('aria-hidden','true');var t=((n&&n.textContent)||'?').trim();s.textContent=(t.charAt(0)||'?').toUpperCase();p.replaceChild(s,i);},true);})();";
