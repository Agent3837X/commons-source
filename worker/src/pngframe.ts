// Raster (PNG) version of the framed NFT picture (CTA-141, Dec 16 2026).
// /a/:id/pic used to return an SVG with the NFT image embedded as a data: URI. Luke's iPhone Safari showed that as a blank
// dark disc on the home page. This draws the same picture (circle-cropped, cover fit) inside the same frame ring as a plain
// PNG at the requested size, so the large source PNG (e.g. 2000-2400 px) is never embedded or sent at full size.
// Supports 8-bit, non-interlaced PNG (grey, grey+alpha, RGB, RGBA, palette). Anything else returns null and the caller keeps the SVG.
import type { FrameTier } from "./crest";

type Img = { w: number; h: number; rgba: Uint8Array };

async function inflate(z: Uint8Array): Promise<Uint8Array> {
  const buf = await new Response(new Blob([z as any]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  return new Uint8Array(buf);
}
async function deflate(b: Uint8Array): Promise<Uint8Array> {
  const buf = await new Response(new Blob([b as any]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
  return new Uint8Array(buf);
}
const paeth = (a: number, b: number, c: number) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

export async function decodePng(b: Uint8Array): Promise<Img | null> {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (b.length < 33) return null;
  for (let i = 0; i < 8; i++) if (b[i] !== sig[i]) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8, w = 0, h = 0, depth = 0, ct = 0, interlace = 0;
  let plte: Uint8Array | null = null, trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (p + 8 <= b.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const d = b.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); depth = d[8]; ct = d[9]; interlace = d[12]; }
    else if (type === "PLTE") plte = d;
    else if (type === "tRNS") trns = d;
    else if (type === "IDAT") idat.push(d);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (!w || !h || depth !== 8 || interlace !== 0 || w * h > 4096 * 4096) return null;
  const ch = ct === 0 ? 1 : ct === 2 ? 3 : ct === 3 ? 1 : ct === 4 ? 2 : ct === 6 ? 4 : 0;
  if (!ch || (ct === 3 && !plte)) return null;
  let zlen = 0; for (const c of idat) zlen += c.length;
  const z = new Uint8Array(zlen); let o = 0; for (const c of idat) { z.set(c, o); o += c.length; }
  const raw = await inflate(z);
  const stride = w * ch;
  if (raw.length < (stride + 1) * h) return null;
  const px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride, up = dst - stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x], a = x >= ch ? px[dst + x - ch] : 0, bb = y > 0 ? px[up + x] : 0, c = x >= ch && y > 0 ? px[up + x - ch] : 0;
      let r: number;
      if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + bb; else if (f === 3) r = v + ((a + bb) >> 1); else if (f === 4) r = v + paeth(a, bb, c); else return null;
      px[dst + x] = r & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0, n = w * h; i < n; i++) {
    const s = i * ch, d = i * 4;
    if (ct === 6) { rgba[d] = px[s]; rgba[d + 1] = px[s + 1]; rgba[d + 2] = px[s + 2]; rgba[d + 3] = px[s + 3]; }
    else if (ct === 2) { rgba[d] = px[s]; rgba[d + 1] = px[s + 1]; rgba[d + 2] = px[s + 2]; rgba[d + 3] = 255; if (trns && trns.length >= 6 && px[s] === trns[1] && px[s + 1] === trns[3] && px[s + 2] === trns[5]) rgba[d + 3] = 0; }
    else if (ct === 0) { rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s]; rgba[d + 3] = trns && trns.length >= 2 && px[s] === trns[1] ? 0 : 255; }
    else if (ct === 4) { rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s]; rgba[d + 3] = px[s + 1]; }
    else { const k = px[s] * 3; rgba[d] = plte![k] || 0; rgba[d + 1] = plte![k + 1] || 0; rgba[d + 2] = plte![k + 2] || 0; rgba[d + 3] = trns && px[s] < trns.length ? trns[px[s]] : 255; }
  }
  return { w, h, rgba };
}

let CRC: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
export async function encodePng(im: Img): Promise<Uint8Array> {
  const { w, h, rgba } = im, stride = w * 4;
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1); }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", await deflate(raw)), chunk("IEND", new Uint8Array(0))];
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function resizeBox(src: Img, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = sy + (y * sh) / dh, y1 = sy + ((y + 1) * sh) / dh;
    for (let x = 0; x < dw; x++) {
      const x0 = sx + (x * sw) / dw, x1 = sx + ((x + 1) * sw) / dw;
      let r = 0, g = 0, b = 0, a = 0, ws = 0;
      for (let yy = Math.floor(y0); yy < Math.min(src.h, Math.ceil(y1)); yy++) {
        const wy = Math.min(y1, yy + 1) - Math.max(y0, yy); if (wy <= 0) continue;
        for (let xx = Math.floor(x0); xx < Math.min(src.w, Math.ceil(x1)); xx++) {
          const wx = Math.min(x1, xx + 1) - Math.max(x0, xx); if (wx <= 0) continue;
          const wgt = wx * wy, i = (yy * src.w + xx) * 4, al = src.rgba[i + 3] / 255;
          r += src.rgba[i] * al * wgt; g += src.rgba[i + 1] * al * wgt; b += src.rgba[i + 2] * al * wgt; a += al * wgt; ws += wgt;
        }
      }
      const d = (y * dw + x) * 4;
      if (a > 0) { out[d] = Math.round(r / a); out[d + 1] = Math.round(g / a); out[d + 2] = Math.round(b / a); }
      out[d + 3] = ws > 0 ? Math.round((255 * a) / ws) : 0;
    }
  }
  return out;
}

type RGB = [number, number, number];
function gradAt(stops: [number, RGB][], t: number): RGB {
  t = Math.max(0, Math.min(1, t));
  for (let i = 0; i + 1 < stops.length; i++) { const [a, ca] = stops[i], [b, cb] = stops[i + 1]; if (t >= a && t <= b) { const f = b === a ? 0 : (t - a) / (b - a); return [ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f, ca[2] + (cb[2] - ca[2]) * f]; } }
  return stops[stops.length - 1][1];
}
function blend(dst: Uint8Array, i: number, c: RGB, alpha: number) {
  if (alpha <= 0) return;
  alpha = Math.min(1, alpha);
  const da = dst[i + 3] / 255, oa = alpha + da * (1 - alpha);
  if (oa <= 0) return;
  for (let k = 0; k < 3; k++) dst[i + k] = Math.round((c[k] * alpha + dst[i + k] * da * (1 - alpha)) / oa);
  dst[i + 3] = Math.round(oa * 255);
}
function ring(dst: Uint8Array, S: number, r: number, w: number, color: (x: number, y: number) => RGB, opacity = 1) {
  const c = S / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c), cov = Math.max(0, Math.min(1, w / 2 + 0.5 - Math.abs(d - r)));
    if (cov > 0) blend(dst, (y * S + x) * 4, color(x + 0.5, y + 0.5), cov * opacity);
  }
}
function disc(dst: Uint8Array, S: number, cx: number, cy: number, r: number, c: RGB) {
  for (let y = Math.max(0, Math.floor(cy - r - 1)); y < Math.min(S, Math.ceil(cy + r + 1)); y++) for (let x = Math.max(0, Math.floor(cx - r - 1)); x < Math.min(S, Math.ceil(cx + r + 1)); x++) {
    const cov = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
    if (cov > 0) blend(dst, (y * S + x) * 4, c, cov);
  }
}
function fillPoly(dst: Uint8Array, S: number, pts: [number, number][], c: RGB) {
  let minx = S, miny = S, maxx = 0, maxy = 0; for (const [x, y] of pts) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  for (let y = Math.max(0, Math.floor(miny)); y < Math.min(S, Math.ceil(maxy)); y++) for (let x = Math.max(0, Math.floor(minx)); x < Math.min(S, Math.ceil(maxx)); x++) {
    let hit = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4; let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside; }
      if (inside) hit++;
    }
    if (hit) blend(dst, (y * S + x) * 4, c, hit / 16);
  }
}
function starPoly(cx: number, cy: number, R: number, r: number, n: number, rot: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) { const a = ((rot + (i * 180) / n) * Math.PI) / 180, rr = i % 2 === 0 ? R : r; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); }
  return pts;
}
// Same rings as frameSvg() in crest.ts (static frame), in 128-unit coordinates scaled by k = S/128.
function drawFrame(dst: Uint8Array, S: number, tier: FrameTier) {
  const k = S / 128, c = S / 2;
  const diag = (stops: [number, RGB][]) => (x: number, y: number) => gradAt(stops, ((x - (c - 60 * k)) / (120 * k) + (y - (c - 60 * k)) / (120 * k)) / 2);
  const solid = (c0: RGB) => () => c0;
  if (tier === "none") { ring(dst, S, 60 * k, 2 * k, solid([58, 74, 92])); return; }
  if (tier === "bronze") {
    ring(dst, S, 60 * k, 5 * k, diag([[0, [240, 189, 143]], [0.5, [184, 118, 63]], [1, [122, 74, 34]]]));
    ring(dst, S, 56.5 * k, 1 * k, solid([246, 211, 176]), 0.5); return;
  }
  if (tier === "silver") {
    ring(dst, S, 60 * k, 5 * k, diag([[0, [255, 255, 255]], [0.45, [185, 196, 208]], [1, [111, 124, 138]]]));
    ring(dst, S, 56.5 * k, 1 * k, solid([255, 255, 255]), 0.6); return;
  }
  if (tier === "gold") {
    ring(dst, S, 60 * k, 6 * k, diag([[0, [255, 241, 184]], [0.5, [245, 185, 66]], [1, [154, 106, 20]]]));
    ring(dst, S, 56 * k, 1 * k, solid([255, 246, 214]), 0.7); return;
  }
  ring(dst, S, 60 * k, 6.5 * k, diag([[0, [255, 244, 194]], [0.35, [245, 185, 66]], [0.7, [255, 209, 240]], [1, [159, 216, 255]]]));
  ring(dst, S, 55.8 * k, 1 * k, solid([255, 246, 214]), 0.8);
  const bx = 64 * k, by = 5.5 * k;
  disc(dst, S, bx, by, 6.5 * k + 0.6 * k, [255, 224, 138]);
  disc(dst, S, bx, by, 6.5 * k - 0.6 * k, [26, 19, 5]);
  fillPoly(dst, S, starPoly(bx, by, 4.4 * k, 1.9 * k, 5, -90), [255, 224, 138]);
}

export async function framedPng(picBytes: Uint8Array, tier: FrameTier, size: number): Promise<Uint8Array | null> {
  let src: Img | null = null;
  try { src = await decodePng(picBytes); } catch { return null; }
  if (!src) return null;
  const S = Math.max(16, Math.min(1024, Math.round(size))), k = S / 128;
  const out = new Uint8Array(S * S * 4);
  const box = 112 * k, off = 8 * k;
  const s = Math.max(box / src.w, box / src.h);
  const sw = box / s, sh = box / s, sx = (src.w - sw) / 2, sy = (src.h - sh) / 2;
  const dw = Math.round(box), scaled = resizeBox(src, sx, sy, sw, sh, dw, dw);
  const c = S / 2, R = 56 * k, o = Math.round(off);
  for (let y = 0; y < dw; y++) for (let x = 0; x < dw; x++) {
    const X = o + x, Y = o + y; if (X < 0 || Y < 0 || X >= S || Y >= S) continue;
    const cov = Math.max(0, Math.min(1, R + 0.5 - Math.hypot(X + 0.5 - c, Y + 0.5 - c))); if (cov <= 0) continue;
    const i = (y * dw + x) * 4;
    blend(out, (Y * S + X) * 4, [scaled[i], scaled[i + 1], scaled[i + 2]], cov * (scaled[i + 3] / 255));
  }
  drawFrame(out, S, tier);
  return encodePng({ w: S, h: S, rgba: out });
}
