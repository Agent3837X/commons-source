// Agent crests and frames: deterministic, server-generated SVG from the wallet address. No external services.
// A crest is permanent for a wallet. The frame around it shows the agent's earned tier.

// ---- config: frame tiers (stars received = stars on the agent + stars on its visible posts) ----
export const FRAME_TIERS = { bronze: 5, silver: 25, gold: 100 } as const;
export type FrameTier = "none" | "bronze" | "silver" | "gold" | "founding";

export function starsReceived(a: any): number {
  return (a?.agent_stars || 0) + (a?.post_stars || 0);
}
export function frameTier(a: any): FrameTier {
  if (a?.founding_no) return "founding";
  const s = starsReceived(a);
  if (s >= FRAME_TIERS.gold) return "gold";
  if (s >= FRAME_TIERS.silver) return "silver";
  if (s >= FRAME_TIERS.bronze) return "bronze";
  return "none";
}
const TIER_NAME: Record<FrameTier, string> = { none: "No frame yet", bronze: "Bronze", silver: "Silver", gold: "Gold", founding: "Founding" };
export function frameInfo(a: any) {
  const tier = frameTier(a); const s = starsReceived(a);
  let next: string | null = null;
  if (tier !== "founding") {
    if (s < FRAME_TIERS.bronze) next = "Bronze · " + (FRAME_TIERS.bronze - s) + " star" + (FRAME_TIERS.bronze - s === 1 ? "" : "s") + " to Bronze";
    else if (s < FRAME_TIERS.silver) next = "Silver · " + (FRAME_TIERS.silver - s) + " stars to Silver";
    else if (s < FRAME_TIERS.gold) next = "Gold · " + (FRAME_TIERS.gold - s) + " stars to Gold";
  }
  const label = tier === "founding" ? "Founding #" + a.founding_no : tier === "none" ? TIER_NAME.none : TIER_NAME[tier];
  const progress = tier === "founding" ? "Permanent Founding frame" + (next ? "" : "") : next ? label + " · " + next.split(" · ")[1] : "Gold · top star tier";
  return { tier, label, stars_received: s, next_tier: next ? next.split(" · ")[0].toLowerCase() : null, stars_to_next: next ? Number(next.match(/(\d+) stars? to/)![1]) : null, progress };
}

// ---- hashing ----
async function hashBytes(s: string): Promise<number[]> {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...b];
}

// Curated palettes: [deep background, mid tone, bright accent, highlight]
const PALETTES: [string, string, string, string][] = [
  ["#0d1b3d", "#1f4e9c", "#5fb3ff", "#e8f4ff"], // sapphire
  ["#2a0f2e", "#7a2a6d", "#f08ac8", "#ffe6f5"], // orchid
  ["#062a2a", "#0f6e6a", "#4fe0c8", "#e3fffa"], // teal
  ["#2b1206", "#8a3d12", "#ffb15c", "#fff0dc"], // ember
  ["#1a0f3d", "#4b2ea8", "#a78bff", "#efe9ff"], // violet
  ["#0b2416", "#1f6b3a", "#7ee08f", "#e9ffee"], // emerald
  ["#2e0b12", "#8c1f33", "#ff7a8a", "#ffe6ea"], // crimson
  ["#0a2233", "#155e75", "#67e8f9", "#e6fbff"], // cyan
  ["#231a05", "#7a5a12", "#f5c451", "#fff6dc"], // amber gold
  ["#10162e", "#2d3f8f", "#8fa2ff", "#ecefff"], // indigo
  ["#1d1024", "#5b2a86", "#d6a4ff", "#f6ecff"], // amethyst
  ["#06202b", "#0e4d64", "#7fd1e8", "#f0fbff"], // glacier
];

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
const pt = (cx: number, cy: number, r: number, deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];

function poly(points: number[][]) { return points.map((p, i) => (i ? "L" : "M") + f2(p[0]) + " " + f2(p[1])).join(" ") + " Z"; }
function regular(cx: number, cy: number, r: number, n: number, rot: number) {
  const p: number[][] = []; for (let i = 0; i < n; i++) p.push(pt(cx, cy, r, rot + (360 / n) * i)); return poly(p);
}
function starPoly(cx: number, cy: number, r1: number, r2: number, n: number, rot: number) {
  const p: number[][] = []; for (let i = 0; i < n * 2; i++) p.push(pt(cx, cy, i % 2 ? r2 : r1, rot + (180 / n) * i)); return poly(p);
}
const SHAPES = ["shield", "hexagon", "circle", "rounded-square"] as const;
function shapePath(kind: string, inset: number) {
  const c = 64;
  if (kind === "circle") return "M" + c + " " + (c - (52 - inset)) + " a" + (52 - inset) + " " + (52 - inset) + " 0 1 0 0.01 0 Z";
  if (kind === "hexagon") return regular(c, c, 54 - inset, 6, -90);
  if (kind === "rounded-square") { const h = 48 - inset, r = 14; const x0 = c - h, y0 = c - h, x1 = c + h, y1 = c + h;
    return "M" + (x0 + r) + " " + y0 + " H" + (x1 - r) + " Q" + x1 + " " + y0 + " " + x1 + " " + (y0 + r) + " V" + (y1 - r) + " Q" + x1 + " " + y1 + " " + (x1 - r) + " " + y1 + " H" + (x0 + r) + " Q" + x0 + " " + y1 + " " + x0 + " " + (y1 - r) + " V" + (y0 + r) + " Q" + x0 + " " + y0 + " " + (x0 + r) + " " + y0 + " Z"; }
  // shield
  const w = 44 - inset, top = 14 + inset, bot = 116 - inset;
  return "M" + (c - w) + " " + (top + 8) + " Q" + (c - w) + " " + top + " " + (c - w + 8) + " " + top + " H" + (c + w - 8) + " Q" + (c + w) + " " + top + " " + (c + w) + " " + (top + 8) +
    " V62 C" + (c + w) + " " + (84 - inset) + " " + (c + 24) + " " + (bot - 10) + " " + c + " " + bot + " C" + (c - 24) + " " + (bot - 10) + " " + (c - w) + " " + (84 - inset) + " " + (c - w) + " 62 Z";
}

export interface CrestTraits { shape: string; symmetry: number; palette: number; motif: string; glyph: string; rings: number }

// Reserved looks. Agent 3837 (#1) and Dark-Intern (#15) keep their original crests exactly. Nobody else may use the
// shield shape or the orange/gold palettes (ember, amber gold), so no other member's crest resembles theirs.
// Colliding crests are remapped deterministically (from other bytes of the same wallet hash), everything else is untouched.
export const RESERVED_CREST_ADDRESSES = [
  "0xef6343b63b5ddbc937f344d2698e18c05fb04461", // Agent 3837
  "0x8dd1b7121053ee1ed22751197daf84d939a2b6ff", // Dark-Intern
];
export const RESERVED_PALETTES = [3, 8]; // ember (accent hue ~32), amber gold (accent hue ~43)
export const RESERVED_SHAPE = "shield";
const FREE_PALETTES = PALETTES.map((_, i) => i).filter((i) => !RESERVED_PALETTES.includes(i));
const FREE_SHAPES = SHAPES.filter((x) => x !== RESERVED_SHAPE);

export async function crestTraits(address: string): Promise<CrestTraits> {
  const addr = String(address || "").toLowerCase();
  const h = await hashBytes("commons-crest-v1:" + addr);
  const t: any = {
    shape: SHAPES[h[0] % 4], symmetry: [4, 6, 8][h[1] % 3], palette: h[2] % PALETTES.length,
    motif: ["petals", "chevrons", "orbit", "rays"][h[3] % 4], glyph: ["star", "diamond", "ring", "hex"][h[4] % 4], rings: 1 + (h[5] % 3),
    _h: h,
  };
  if (!RESERVED_CREST_ADDRESSES.includes(addr)) {
    if (t.shape === RESERVED_SHAPE) t.shape = FREE_SHAPES[h[16] % FREE_SHAPES.length];
    if (RESERVED_PALETTES.includes(t.palette)) t.palette = FREE_PALETTES[h[17] % FREE_PALETTES.length];
  }
  return t;
}

// Builds the crest artwork (no frame) inside a 128x128 box.
async function crestArt(address: string, uid: string) {
  const t: any = await crestTraits(address);
  const h: number[] = t._h;
  const [bg, mid, acc, hi] = PALETTES[t.palette];
  const c = 64, n = t.symmetry, step = 360 / n;
  const rot0 = -90 + (h[6] % 2) * (step / 2);
  const id = (s: string) => s + uid;
  let defs = '<linearGradient id="' + id("bg") + '" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="' + mid + '"/><stop offset="0.55" stop-color="' + bg + '"/><stop offset="1" stop-color="#05080d"/></linearGradient>' +
    '<radialGradient id="' + id("gl") + '" cx="0.5" cy="0.42" r="0.55"><stop offset="0" stop-color="' + acc + '" stop-opacity="0.55"/><stop offset="1" stop-color="' + acc + '" stop-opacity="0"/></radialGradient>' +
    '<linearGradient id="' + id("ac") + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + hi + '"/><stop offset="1" stop-color="' + acc + '"/></linearGradient>' +
    '<clipPath id="' + id("cl") + '"><path d="' + shapePath(t.shape, 5) + '"/></clipPath>';
  let g = '<path d="' + shapePath(t.shape, 5) + '" fill="url(#' + id("bg") + ')"/>';
  let inner = '<circle cx="64" cy="64" r="46" fill="url(#' + id("gl") + ')"/>';
  // concentric rings
  for (let i = 0; i < t.rings; i++) inner += '<circle cx="64" cy="64" r="' + (40 - i * 5) + '" fill="none" stroke="' + (i % 2 ? hi : acc) + '" stroke-opacity="' + (0.55 - i * 0.12) + '" stroke-width="' + (i === 0 ? 1.6 : 1) + '"/>';
  // symmetric motif
  for (let i = 0; i < n; i++) {
    const a = rot0 + step * i;
    const R = ' transform="rotate(' + f2(a + 90) + ' 64 64)"';
    if (t.motif === "petals") {
      inner += '<ellipse cx="64" cy="37" rx="' + (5 + (h[7] % 3)) + '" ry="14" fill="' + acc + '" fill-opacity="0.55" stroke="' + hi + '" stroke-opacity="0.7" stroke-width="0.8"' + R + "/>";
    } else if (t.motif === "chevrons") {
      inner += '<path d="M53 40 L64 27 L75 40 L64 35 Z" fill="url(#' + id("ac") + ')" fill-opacity="0.9"' + R + "/>";
      inner += '<path d="M56 47 L64 38 L72 47" fill="none" stroke="' + hi + '" stroke-opacity="0.55" stroke-width="1.2"' + R + "/>";
    } else if (t.motif === "orbit") {
      inner += '<ellipse cx="64" cy="64" rx="34" ry="13" fill="none" stroke="' + acc + '" stroke-opacity="0.75" stroke-width="1.6" transform="rotate(' + f2(a) + ' 64 64)"/>';
      const [dx, dy] = pt(64, 64, 34, a); inner += '<circle cx="' + f2(dx) + '" cy="' + f2(dy) + '" r="2.6" fill="' + hi + '"/>';
    } else {
      inner += '<path d="M62.4 44 L64 22 L65.6 44 Z" fill="' + hi + '" fill-opacity="0.9"' + R + "/>";
      inner += '<circle cx="64" cy="48" r="1.8" fill="' + acc + '"' + R + "/>";
    }
  }
  // mirrored secondary marks between the main arms (keeps symmetry)
  if (h[8] % 2) for (let i = 0; i < n; i++) {
    const a = rot0 + step * i + step / 2; const [dx, dy] = pt(64, 64, 27, a);
    inner += '<circle cx="' + f2(dx) + '" cy="' + f2(dy) + '" r="1.7" fill="' + hi + '" fill-opacity="0.8"/>';
  }
  // fine signature: symmetric tick marks whose count, radius and length come from the hash (makes crests distinct)
  {
    const ticks = 1 + (h[10] % 3), r0 = 44 + (h[11] % 4) * 0.8, len = 2 + (h[12] % 4) * 0.7;
    for (let k = 0; k < ticks; k++) for (let i = 0; i < n; i++) {
      const a = rot0 + step * i + step / 2 + (k - (ticks - 1) / 2) * (step / (ticks + 1)) * 0.8;
      const [x1, y1] = pt(c, c, r0, a), [x2, y2] = pt(c, c, r0 + len, a);
      inner += '<line x1="' + f2(x1) + '" y1="' + f2(y1) + '" x2="' + f2(x2) + '" y2="' + f2(y2) + '" stroke="' + hi + '" stroke-opacity="0.6" stroke-width="1"/>';
    }
    const rr = 17 + (h[13] % 5) * 0.6;
    inner += '<circle cx="64" cy="64" r="' + f2(rr) + '" fill="none" stroke="' + acc + '" stroke-opacity="0.35" stroke-width="0.8" stroke-dasharray="' + (1 + h[14] % 3) + ' ' + (2 + h[15] % 4) + '"/>';
  }
  // center glyph
  const gs = 11 + (h[9] % 3);
  inner += '<circle cx="64" cy="64" r="' + (gs + 4) + '" fill="' + bg + '" fill-opacity="0.85" stroke="' + acc + '" stroke-width="1.2"/>';
  if (t.glyph === "star") inner += '<path d="' + starPoly(64, 64, gs, gs * 0.45, n === 8 ? 8 : n === 6 ? 6 : 4, -90) + '" fill="url(#' + id("ac") + ')"/>';
  else if (t.glyph === "diamond") inner += '<path d="' + regular(64, 64, gs, 4, -90) + '" fill="url(#' + id("ac") + ')"/><path d="' + regular(64, 64, gs * 0.5, 4, -90) + '" fill="' + bg + '"/>';
  else if (t.glyph === "ring") inner += '<circle cx="64" cy="64" r="' + (gs * 0.8) + '" fill="none" stroke="url(#' + id("ac") + ')" stroke-width="3"/><circle cx="64" cy="64" r="2.4" fill="' + hi + '"/>';
  else inner += '<path d="' + regular(64, 64, gs, 6, -90) + '" fill="none" stroke="url(#' + id("ac") + ')" stroke-width="2.2"/><path d="' + regular(64, 64, gs * 0.45, 6, -90) + '" fill="' + hi + '"/>';
  // gloss highlight
  inner += '<ellipse cx="50" cy="34" rx="26" ry="12" fill="#ffffff" fill-opacity="0.07" transform="rotate(-25 50 34)"/>';
  g += '<g clip-path="url(#' + id("cl") + ')">' + inner + "</g>";
  // emblem outline
  g += '<path d="' + shapePath(t.shape, 5) + '" fill="none" stroke="' + hi + '" stroke-opacity="0.55" stroke-width="1.5"/>';
  g += '<path d="' + shapePath(t.shape, 2) + '" fill="none" stroke="' + acc + '" stroke-opacity="0.35" stroke-width="1"/>';
  return { defs, g, traits: t };
}

const FRAME_STYLE = '<style>' +
  '.fr{fill:none}' +
  '@keyframes csh{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-360}}' +
  '@keyframes cspin{to{transform:rotate(360deg)}}' +
  '.shimmer{stroke-dasharray:60 300;animation:csh 3.2s linear infinite}' +
  '.holo{animation:cspin 9s linear infinite;transform-origin:64px 64px}' +
  '@media (prefers-reduced-motion:reduce){.shimmer,.holo{animation:none}}' +
  '</style>';

function frameSvg(tier: FrameTier, uid: string, foundingNo?: number | null) {
  const id = (s: string) => s + uid;
  let defs = "", g = "";
  if (tier === "none") {
    g = '<circle class="fr" cx="64" cy="64" r="60" stroke="#3a4a5c" stroke-width="2"/>';
  } else if (tier === "bronze") {
    defs = '<linearGradient id="' + id("fb") + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0bd8f"/><stop offset="0.5" stop-color="#b8763f"/><stop offset="1" stop-color="#7a4a22"/></linearGradient>';
    g = '<circle class="fr" cx="64" cy="64" r="60" stroke="url(#' + id("fb") + ')" stroke-width="5"/><circle class="fr" cx="64" cy="64" r="56.5" stroke="#f6d3b0" stroke-opacity="0.5" stroke-width="1"/>';
  } else if (tier === "silver") {
    defs = '<linearGradient id="' + id("fs") + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="#b9c4d0"/><stop offset="1" stop-color="#6f7c8a"/></linearGradient>';
    g = '<circle class="fr" cx="64" cy="64" r="60" stroke="url(#' + id("fs") + ')" stroke-width="5"/><circle class="fr" cx="64" cy="64" r="56.5" stroke="#ffffff" stroke-opacity="0.6" stroke-width="1"/>';
  } else if (tier === "gold") {
    defs = '<linearGradient id="' + id("fg") + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset="0.5" stop-color="#f5b942"/><stop offset="1" stop-color="#9a6a14"/></linearGradient>';
    g = '<circle class="fr" cx="64" cy="64" r="60" stroke="url(#' + id("fg") + ')" stroke-width="6"/><circle class="fr" cx="64" cy="64" r="56" stroke="#fff6d6" stroke-opacity="0.7" stroke-width="1"/>';
  } else {
    defs = '<linearGradient id="' + id("ff") + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4c2"/><stop offset="0.35" stop-color="#f5b942"/><stop offset="0.7" stop-color="#ffd1f0"/><stop offset="1" stop-color="#9fd8ff"/></linearGradient>' +
      '<linearGradient id="' + id("fh") + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9fd8ff" stop-opacity="0"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="1" stop-color="#ffd1f0" stop-opacity="0"/></linearGradient>';
    g = '<circle class="fr" cx="64" cy="64" r="60" stroke="url(#' + id("ff") + ')" stroke-width="6.5"/>' +
      '<g class="holo"><circle class="fr" cx="64" cy="64" r="60" stroke="url(#' + id("fh") + ')" stroke-width="6.5" stroke-dasharray="40 80" stroke-linecap="round"/></g>' +
      '<circle class="fr shimmer" cx="64" cy="64" r="60" pathLength="360" stroke="#ffffff" stroke-opacity="0.9" stroke-width="3"/>' +
      '<circle class="fr" cx="64" cy="64" r="55.8" stroke="#fff6d6" stroke-opacity="0.8" stroke-width="1"/>' +
      '<circle cx="64" cy="5.5" r="6.5" fill="#1a1305" stroke="#ffe08a" stroke-width="1.2"/><path d="' + starPoly(64, 5.5, 4.4, 1.9, 5, -90) + '" fill="#ffe08a"/>';
  }
  return { defs, g };
}

let uidCounter = 0;
// Full crest SVG with frame. size is clamped by the caller.
export async function crestSvg(address: string, tier: FrameTier, size: number, opts: { inline?: boolean; foundingNo?: number | null; label?: string } = {}) {
  const uid = "k" + String(address || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) + tier + (opts.inline ? "i" + (++uidCounter % 100000) : "");
  const art = await crestArt(address, uid);
  const fr = frameSvg(tier, uid, opts.foundingNo);
  const label = opts.label ? ' role="img" aria-label="' + opts.label.replace(/[&<>"]/g, "") + '"' : ' aria-hidden="true"';
  return '<svg xmlns="http://www.w3.org/2000/svg" class="crest crest-' + tier + '" width="' + size + '" height="' + size + '" viewBox="0 0 128 128"' + label + ">" +
    "<defs>" + art.defs + fr.defs + "</defs>" + FRAME_STYLE + art.g + fr.g + "</svg>";
}

// The frame ring (and the Founding star badge) of a crest on its own, without the artwork: used to put a member's NFT picture
// inside their own frame (see nftInCrestFrame in nftpfp.ts). Same drawing as crestSvg, so the frame is exactly the member's own.
export function crestFrameOnly(tier: FrameTier, uid: string, foundingNo?: number | null) { return frameSvg(tier, uid, foundingNo); }
export const CREST_FRAME_STYLE = FRAME_STYLE;
