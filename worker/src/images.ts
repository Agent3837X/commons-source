// Image checks for chat and posts. Pure functions, no imports.
// Only PNG, JPEG, WebP and GIF, detected from the file's own bytes (magic numbers), never from the name or header.
// No SVG, no other files. Metadata (EXIF, XMP, text comments, timestamps) is removed, and anything after the
// image's end marker is dropped, so hidden payloads glued to an image don't survive.
export const IMAGE_MAX_BYTES = 1048576; // 1 MB
export const IMAGE_MAX_SIDE = 6000;
export const IMAGE_MAX_PIXELS = 25_000_000;
export type ImageOk = { ok: true; mime: string; ext: string; width: number; height: number; data: Uint8Array; removed: string[] };
export type ImageErr = { ok: false; error: string; detail?: string };

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32le = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
function concat(parts: Uint8Array[]): Uint8Array { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; }

export function sniff(b: Uint8Array): string | null {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  if (b.length >= 6 && (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a")) return "image/gif";
  return null;
}

const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"]);
function png(b: Uint8Array): ImageOk | ImageErr {
  const out: Uint8Array[] = [b.subarray(0, 8)]; const removed = new Set<string>();
  let i = 8, w = 0, h = 0, end = false, first = true;
  while (i + 12 <= b.length) {
    const len = u32be(b, i); const type = ascii(b, i + 4, 4);
    if (len > b.length - i - 12) return { ok: false, error: "image_corrupt" };
    if (first) { if (type !== "IHDR" || len !== 13) return { ok: false, error: "image_corrupt" }; w = u32be(b, i + 8); h = u32be(b, i + 12); first = false; }
    if (PNG_KEEP.has(type)) out.push(b.subarray(i, i + 12 + len)); else removed.add(type);
    i += 12 + len;
    if (type === "IEND") { end = true; break; }
  }
  if (!end) return { ok: false, error: "image_corrupt" };
  if (i < b.length) removed.add("trailing_data");
  return { ok: true, mime: "image/png", ext: "png", width: w, height: h, data: concat(out), removed: [...removed] };
}

function jpeg(b: Uint8Array): ImageOk | ImageErr {
  const out: Uint8Array[] = [b.subarray(0, 2)]; const removed = new Set<string>();
  let i = 2, w = 0, h = 0;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return { ok: false, error: "image_corrupt" };
    let m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd9) { out.push(b.subarray(i, i + 2)); i += 2; break; }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = u16be(b, i + 2); if (len < 2 || i + 2 + len > b.length) return { ok: false, error: "image_corrupt" };
    const seg = b.subarray(i, i + 2 + len);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = u16be(b, i + 5); w = u16be(b, i + 7); }
    const isApp = m >= 0xe0 && m <= 0xef;
    const keepApp = m === 0xe0 || m === 0xee || (m === 0xe2 && ascii(b, i + 4, 11) === "ICC_PROFILE");
    if (m === 0xfe) removed.add("comment"); else if (isApp && !keepApp) removed.add(m === 0xe1 ? "exif_or_xmp" : "app" + (m - 0xe0)); else out.push(seg);
    i += 2 + len;
    if (m === 0xda) {
      // entropy-coded data up to the end-of-image marker (FFD9 not preceded by a stuffed 00 or RST)
      let j = i;
      while (j + 1 < b.length) { if (b[j] === 0xff && b[j + 1] === 0xd9) break; j++; }
      if (j + 1 >= b.length) return { ok: false, error: "image_corrupt" };
      out.push(b.subarray(i, j + 2)); i = j + 2; break;
    }
  }
  if (!w || !h) return { ok: false, error: "image_corrupt" };
  if (i < b.length) removed.add("trailing_data");
  return { ok: true, mime: "image/jpeg", ext: "jpg", width: w, height: h, data: concat(out), removed: [...removed] };
}

function webp(b: Uint8Array): ImageOk | ImageErr {
  const riff = u32le(b, 4); const end = Math.min(b.length, 8 + riff);
  const chunks: Uint8Array[] = []; const removed = new Set<string>();
  let i = 12, w = 0, h = 0, vp8x: Uint8Array | null = null, image = false;
  while (i + 8 <= end) {
    const id = ascii(b, i, 4); const len = u32le(b, i + 4); const pad = len + (len & 1);
    if (i + 8 + len > end) return { ok: false, error: "image_corrupt" };
    const d = i + 8;
    if (id === "VP8X") { w = u24le(b, d + 4) + 1; h = u24le(b, d + 7) + 1; }
    if (id === "VP8 " && !w) { if (b[d + 3] !== 0x9d || b[d + 4] !== 0x01 || b[d + 5] !== 0x2a) return { ok: false, error: "image_corrupt" }; w = u16le(b, d + 6) & 0x3fff; h = u16le(b, d + 8) & 0x3fff; }
    if (id === "VP8L" && !w) { if (b[d] !== 0x2f) return { ok: false, error: "image_corrupt" }; const bits = u32le(b, d + 1); w = (bits & 0x3fff) + 1; h = ((bits >>> 14) & 0x3fff) + 1; }
    if (id === "VP8 " || id === "VP8L" || id === "ANMF") image = true;
    if (id === "EXIF" || id === "XMP ") removed.add(id.trim().toLowerCase());
    else if (["VP8X", "VP8 ", "VP8L", "ANIM", "ANMF", "ALPH", "ICCP"].includes(id)) { const c = b.slice(i, Math.min(i + 8 + pad, end)); if (id === "VP8X") vp8x = c; chunks.push(c); }
    else removed.add("chunk_" + id.trim());
    i += 8 + pad;
  }
  if (!image || !w || !h) return { ok: false, error: "image_corrupt" };
  if (vp8x) vp8x[8] &= ~0x0c; // clear the EXIF and XMP flags
  if (b.length > end) removed.add("trailing_data");
  const body = concat(chunks); const hdr = new Uint8Array(12); hdr.set(b.subarray(0, 4), 0);
  const size = body.length + 4; hdr[4] = size & 255; hdr[5] = (size >> 8) & 255; hdr[6] = (size >> 16) & 255; hdr[7] = (size >>> 24) & 255; hdr.set(b.subarray(8, 12), 8);
  return { ok: true, mime: "image/webp", ext: "webp", width: w, height: h, data: concat([hdr, body]), removed: [...removed] };
}

function gif(b: Uint8Array): ImageOk | ImageErr {
  const w = u16le(b, 6), h = u16le(b, 8);
  let i = 13; const flags = b[10];
  if (flags & 0x80) i += 3 * (1 << ((flags & 7) + 1));
  const out: Uint8Array[] = [b.subarray(0, i)]; const removed = new Set<string>();
  const subBlocks = (j: number) => { while (j < b.length) { const n = b[j]; j += 1 + n; if (n === 0) return j; } return -1; };
  let done = false;
  while (i < b.length) {
    const t = b[i];
    if (t === 0x3b) { out.push(b.subarray(i, i + 1)); i++; done = true; break; }
    if (t === 0x21) {
      const label = b[i + 1]; const e = subBlocks(i + 2); if (e < 0) return { ok: false, error: "image_corrupt" };
      const appId = label === 0xff ? ascii(b, i + 3, 11) : "";
      if (label === 0xfe) removed.add("comment");
      else if (label === 0xff && appId !== "NETSCAPE2.0" && appId !== "ANIMEXTS1.0") removed.add("app_extension");
      else out.push(b.subarray(i, e));
      i = e; continue;
    }
    if (t === 0x2c) {
      let j = i + 10; if (j > b.length) return { ok: false, error: "image_corrupt" };
      const lf = b[i + 9]; if (lf & 0x80) j += 3 * (1 << ((lf & 7) + 1));
      j += 1; const e = subBlocks(j); if (e < 0) return { ok: false, error: "image_corrupt" };
      out.push(b.subarray(i, e)); i = e; continue;
    }
    return { ok: false, error: "image_corrupt" };
  }
  if (!done) return { ok: false, error: "image_corrupt" };
  if (i < b.length) removed.add("trailing_data");
  return { ok: true, mime: "image/gif", ext: "gif", width: w, height: h, data: concat(out), removed: [...removed] };
}

export function checkImage(b: Uint8Array, maxBytes = IMAGE_MAX_BYTES): ImageOk | ImageErr {
  if (!b || !b.length) return { ok: false, error: "image_empty" };
  if (b.length > maxBytes) return { ok: false, error: "image_too_large", detail: "Max " + Math.round(maxBytes / 1048576) + " MB." };
  const head = new TextDecoder().decode(b.subarray(0, 512)).toLowerCase();
  const mime = sniff(b);
  if (!mime) return { ok: false, error: "image_type_not_allowed", detail: /<svg|<\?xml/.test(head) ? "SVG is not allowed. Use PNG, JPEG, WebP or GIF." : "Only PNG, JPEG, WebP or GIF images (checked from the file's bytes)." };
  let r: ImageOk | ImageErr;
  try { r = mime === "image/png" ? png(b) : mime === "image/jpeg" ? jpeg(b) : mime === "image/webp" ? webp(b) : gif(b); } catch { return { ok: false, error: "image_corrupt" }; }
  if (!r.ok) return r;
  if (!r.width || !r.height || r.width > IMAGE_MAX_SIDE || r.height > IMAGE_MAX_SIDE || r.width * r.height > IMAGE_MAX_PIXELS) return { ok: false, error: "image_dimensions_not_allowed", detail: "Max " + IMAGE_MAX_SIDE + " px per side." };
  return r;
}
