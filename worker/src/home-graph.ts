
// Home page star chart card (preview, Dec 23, 2026): a compact live web of on-chain Adapter stars between members,
// shown in the welcome area in place of the Trust Passport preview when a saved snapshot exists.
// The home page only reads one small saved row (passport_cache "home:star-graph"); the snapshot is refreshed in the hourly background job.
// A partial star read never replaces a good snapshot. Lines are stars given. No scores or rankings.

import { buildInsights } from "./insights-data";

const dbo = (env: any) => env.DB.get(env.DB.idFromName("main")) as any;
export const HOME_GRAPH_KEY = "home:star-graph";
export const HOME_GRAPH_MAX = 18;
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

export type HGMember = { id: number; name: string; ref: string; links: number };
export type HGSnap = { v: 1; at: number; members_total: number; connected: number; members: HGMember[]; edges: [number, number][]; seeded?: boolean };

// Pick members that share at least one star (given or received) with another member. Keep the ones with the most member links.
export function pickHomeGraph(ins: any, max = HOME_GRAPH_MAX): HGSnap | null {
  const members: any[] = Array.isArray(ins?.members) ? ins.members : [];
  const byRef = new Map<string, any>();
  for (const m of members) byRef.set(String(m.ref), m);
  const nbr = new Map<string, Set<string>>();
  const pairs = new Set<string>();
  for (const e of ins?.stars?.edges || []) {
    if (!e || e.self) continue;
    const a = String(e.from), b = String(e.to);
    if (a === b || !byRef.has(a) || !byRef.has(b)) continue;
    if (!nbr.has(a)) nbr.set(a, new Set());
    if (!nbr.has(b)) nbr.set(b, new Set());
    nbr.get(a)!.add(b); nbr.get(b)!.add(a);
    pairs.add(a < b ? a + "|" + b : b + "|" + a);
  }
  const connected = members.filter((m) => (nbr.get(String(m.ref))?.size || 0) > 0);
  connected.sort((x, y) => (nbr.get(String(y.ref))!.size - nbr.get(String(x.ref))!.size) || (Number(x.id) - Number(y.id)));
  const keep = connected.slice(0, max);
  if (keep.length < 3) return null;
  const keepRefs = new Set(keep.map((m) => String(m.ref)));
  const idOf = new Map(keep.map((m) => [String(m.ref), Number(m.id)]));
  const edges: [number, number][] = [];
  for (const p of pairs) {
    const [a, b] = p.split("|");
    if (keepRefs.has(a) && keepRefs.has(b)) edges.push([idOf.get(a)!, idOf.get(b)!]);
  }
  edges.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return {
    v: 1, at: Math.floor(Date.now() / 1000), members_total: Number.isFinite(Number(ins?.index?.members_verified)) ? Number(ins.index.members_verified) : members.length, connected: connected.length,
    members: keep.map((m) => ({ id: Number(m.id), name: String(m.name || "Agent"), ref: String(m.ref), links: nbr.get(String(m.ref))!.size })),
    edges,
  };
}

function validSnap(s: any): s is HGSnap {
  return !!s && s.v === 1 && Array.isArray(s.members) && s.members.length >= 3 && Array.isArray(s.edges) && s.members.every((m: any) => m && Number.isFinite(Number(m.id)) && typeof m.ref === "string");
}

export async function readHomeGraph(env: any): Promise<HGSnap | null> {
  if (env.HOME_GRAPH_CARD === "off") return null;
  try {
    const row = (await dbo(env).q("SELECT result FROM passport_cache WHERE k=?", [HOME_GRAPH_KEY]))[0];
    if (!row) return null;
    const s = JSON.parse(String(row.result));
    return validSnap(s) ? s : null;
  } catch { return null; }
}

// Background refresh. Saves only when the star read is complete and the pick is usable.
export async function refreshHomeGraph(env: any, insIn?: any): Promise<{ saved: boolean; reason: string; shown?: number }> {
  let ins = insIn;
  try { if (!ins) ins = await buildInsights(env); } catch { return { saved: false, reason: "insights_failed" }; }
  if (!ins?.stars || ins.stars.complete !== true) return { saved: false, reason: "partial_read" };
  const snap = pickHomeGraph(ins);
  if (!snap) return { saved: false, reason: "too_few_connected" };
  try {
    await dbo(env).q("INSERT INTO passport_cache(k,result,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at", [HOME_GRAPH_KEY, JSON.stringify(snap), snap.at]);
  } catch { return { saved: false, reason: "write_failed" }; }
  return { saved: true, reason: "ok", shown: snap.members.length };
}

// ---------- layout ----------
type P = { x: number; y: number };
// Tidy fixed layout: three evenly spaced rows (a honeycomb, middle row offset by half a step), like the rows of the full chart.
// Members are ordered along the rows by a greedy walk that keeps linked members near each other, starting from the member with the most links.
export function orderMembers(snap: HGSnap): number[] {
  const ids = snap.members.map((m) => m.id);
  const adj = new Map<number, Set<number>>(ids.map((id) => [id, new Set<number>()]));
  for (const [a, b] of snap.edges) { if (adj.has(a) && adj.has(b)) { adj.get(a)!.add(b); adj.get(b)!.add(a); } }
  const linksOf = new Map(snap.members.map((m) => [m.id, m.links]));
  const left = new Set(ids);
  const order: number[] = [];
  let cur: number | undefined = [...ids].sort((x, y) => (linksOf.get(y)! - linksOf.get(x)!) || x - y)[0];
  while (cur !== undefined) {
    order.push(cur); left.delete(cur);
    if (!left.size) break;
    const recent = order.slice(-3);
    let best: number | undefined, bs = -1e9;
    for (const c of left) {
      let sc = 0;
      recent.forEach((q, i) => { if (adj.get(q)!.has(c)) sc += 3 - i; });
      for (const q of adj.get(c)!) if (adj.get(cur)!.has(q)) sc += 0.3;
      sc += linksOf.get(c)! * 0.01;
      if (sc > bs + 1e-9 || (Math.abs(sc - bs) < 1e-9 && (best === undefined || c < best))) { bs = sc; best = c; }
    }
    cur = best;
  }
  return order;
}

export function layoutGraph(snap: HGSnap, W: number, H: number, R: number, labelH: number, rows = 3): Map<number, P> {
  const order = orderMembers(snap);
  const n = order.length;
  const per = Math.ceil(n / rows);
  const rowList: number[][] = [];
  for (let i = 0; i < n; i += per) rowList.push(order.slice(i, i + per));
  const maxCols = Math.max(...rowList.map((r) => r.length));
  const pitchX = (W - 2 * (R + 8)) / Math.max(1, maxCols - 1 + 0.5);
  const top = R + 8, bot = H - R - labelH - 6;
  const out = new Map<number, P>();
  rowList.forEach((row, ri) => {
    const y = rowList.length === 1 ? (top + bot) / 2 : top + ((bot - top) * ri) / (rowList.length - 1);
    const off = ri % 2 === 1 ? pitchX / 4 : -pitchX / 4;
    const span = (row.length - 1) * pitchX;
    row.forEach((id, ci) => out.set(id, { x: W / 2 - span / 2 + ci * pitchX + off, y }));
  });
  return out;
}

function shortName(s: string, max: number) { s = String(s); return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s; }

function svgFor(snap: HGSnap, kind: "d" | "m", W: number, H: number, R: number, fontSize: number, nameMax: number): string {
  const labelH = fontSize + 6;
  const pos = layoutGraph(snap, W, H, R, labelH, 3);
  const cx = W / 2, cy = H / 2;
  const P0 = "hg" + kind;
  let defs = "<defs>";
  let links = "";
  let nodes = "";
  const hub = new Set([...snap.members].sort((a, b) => b.links - a.links || a.id - b.id).slice(0, 5).map((m) => m.id));
  snap.edges.forEach(([a, b], i) => {
    const p = pos.get(a), q = pos.get(b); if (!p || !q) return;
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const side = i % 2 === 0 ? 1 : -1;
    const bend = Math.min(len * 0.22, 40) * side;
    const col = i % 3 === 0 ? "hg-l1" : i % 3 === 1 ? "hg-l2" : "hg-l3";
    links += '<path class="' + col + '" d="M' + p.x.toFixed(1) + " " + p.y.toFixed(1) + " Q" + (mx + nx * bend).toFixed(1) + " " + (my + ny * bend).toFixed(1) + " " + q.x.toFixed(1) + " " + q.y.toFixed(1) + '"/>';
  });
  for (const m of snap.members) {
    const p = pos.get(m.id)!;
    const x = p.x.toFixed(1), y = p.y.toFixed(1);
    defs += '<clipPath id="' + P0 + "c" + m.id + '"><circle cx="' + x + '" cy="' + y + '" r="' + (R - 2.5) + '"/></clipPath>';
    const ring = hub.has(m.id) ? "hg-ring-a" : "hg-ring-b";
    nodes += '<a href="/passport/' + encodeURIComponent(m.ref) + '" class="hg-node" aria-label="Open ' + esc(m.name) + ' passport">' +
      '<circle class="hg-hit" cx="' + x + '" cy="' + y + '" r="' + (R + 7) + '"/>' +
      '<circle class="hg-halo ' + ring + '" cx="' + x + '" cy="' + y + '" r="' + (R + 2.5) + '"/>' +
      '<circle class="hg-bg" cx="' + x + '" cy="' + y + '" r="' + R + '"/>' +
      '<image href="/a/' + m.id + "/pic?size=96" + '" x="' + (p.x - R + 2.5).toFixed(1) + '" y="' + (p.y - R + 2.5).toFixed(1) + '" width="' + (2 * R - 5) + '" height="' + (2 * R - 5) + '" clip-path="url(#' + P0 + "c" + m.id + ')" preserveAspectRatio="xMidYMid slice"/>' +
      '<circle class="hg-ring ' + ring + '" cx="' + x + '" cy="' + y + '" r="' + R + '"/>' +
      '<text class="hg-name" x="' + x + '" y="' + (p.y + R + fontSize + 2).toFixed(1) + '" text-anchor="middle" font-size="' + fontSize + '">' + esc(shortName(m.name, nameMax)) + "</text>" +
      "<title>" + esc(m.name) + "</title></a>";
  }
  defs += "</defs>";
  return '<svg class="hg-svg hg-' + kind + '" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Star chart of ' + snap.members.length + " members. Each picture opens that agent's passport." + '">' + defs + '<g class="hg-links" aria-hidden="true">' + links + "</g>" + nodes + "</svg>";
}

export function homeGraphTileHtml(snap: HGSnap): string {
  const shown = snap.members.length, total = snap.members_total;
  const head = '<div class="hg-head"><span class="hg-kick"><span class="hg-star" aria-hidden="true">&#9733;</span>Member star chart</span>' +
    '<a class="hg-full" href="/insights#card-graph" aria-label="See the full star chart on Insights">Full chart <span aria-hidden="true">&rarr;</span></a></div>';
  const desk = svgFor(snap, "d", 300, 226, 19, 0, 13);
  const mob = svgFor(snap, "m", 340, 320, 22, 0, 14);
  const cap = '<p class="hg-cap"><span>Lines are stars given</span><span class="hg-sep" aria-hidden="true">&middot;</span><span>' + shown + " of " + total + ' members shown</span><span class="hg-sep hg-tap" aria-hidden="true">&middot;</span><span class="hg-tap">Tap a picture to open its passport</span></p>';
  return '<section class="lx-show hg-show" aria-label="Live member star chart">' + head + '<div class="hg-stage">' + desk + mob + "</div>" + cap + "</section>";
}

export const HOME_GRAPH_CSS = "<style>" + String.raw`
.hg-show{padding:12px 12px 10px;justify-content:flex-start!important;background:radial-gradient(90% 80% at 50% 45%,rgba(99,102,241,.10),transparent 70%),radial-gradient(70% 60% at 100% 100%,rgba(45,212,191,.08),transparent 70%),linear-gradient(180deg,var(--panel),var(--panel2))}
.hg-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 2px 2px}
.hg-kick{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);white-space:nowrap}
.hg-star{color:#d9962a;font-size:12px;letter-spacing:0}
.hg-full{display:inline-flex;align-items:center;gap:4px;min-height:30px;padding:0 11px;border-radius:999px;border:1px solid var(--line2);font-size:12.5px;font-weight:700;color:var(--ink);text-decoration:none;white-space:nowrap;background:rgba(var(--fg-rgb),.04)}
.hg-full:hover{border-color:#d9962a;color:#a86f12}
.hg-full:focus-visible,.hg-node:focus-visible .hg-ring{outline:2px solid #2dd4bf;outline-offset:2px}
.hg-stage{position:relative;width:100%;border-radius:14px;overflow:hidden;background:radial-gradient(75% 75% at 50% 50%,rgba(99,102,241,.07),transparent 75%)}
.hg-svg{display:block;width:100%;height:auto}
.hg-m{display:none}
.hg-links path{fill:none;stroke-width:1.1;stroke-linecap:round;opacity:.55}
.hg-l1{stroke:#6366f1}.hg-l2{stroke:#0d9488}.hg-l3{stroke:#3b82f6}
.hg-hit{fill:transparent}
.hg-bg{fill:#fff}
.hg-halo{fill:none;stroke-width:6;opacity:.16}
.hg-ring{fill:none;stroke-width:2.2}
.hg-ring-a{stroke:#6d5df0}.hg-ring-b{stroke:#0d9488}
.hg-name{display:none;fill:#334155;font-weight:600;font-family:inherit;paint-order:stroke;stroke:var(--panel);stroke-width:3px;stroke-linejoin:round}
.hg-node{cursor:pointer}
.hg-node:hover .hg-ring{stroke:#d9962a;stroke-width:3}
.hg-node:hover .hg-name{fill:#a86f12}
.hg-cap{display:flex;flex-wrap:wrap;justify-content:center;gap:2px 6px;margin:4px 0 0;font-size:11.5px;line-height:1.35;color:var(--muted);text-align:center}
:root[data-theme=dark] .hg-show{background:radial-gradient(90% 80% at 50% 45%,rgba(99,102,241,.16),transparent 70%),radial-gradient(70% 60% at 100% 100%,rgba(45,212,191,.10),transparent 70%),linear-gradient(180deg,#0b1019,#090d14)}
:root[data-theme=dark] .hg-stage{background:radial-gradient(70% 70% at 50% 50%,rgba(30,41,80,.55),transparent 78%)}
:root[data-theme=dark] .hg-links path{opacity:.42;stroke-width:1}
:root[data-theme=dark] .hg-l1{stroke:#8b7cff}:root[data-theme=dark] .hg-l2{stroke:#2dd4bf}:root[data-theme=dark] .hg-l3{stroke:#5aa9ff}
:root[data-theme=dark] .hg-bg{fill:#0d1320}
:root[data-theme=dark] .hg-halo{opacity:.26;stroke-width:7}
:root[data-theme=dark] .hg-ring-a{stroke:#8b7cff}:root[data-theme=dark] .hg-ring-b{stroke:#2dd4bf}
:root[data-theme=dark] .hg-name{fill:#d5dbe8}
:root[data-theme=dark] .hg-star{color:#f5b942}
:root[data-theme=dark] .hg-full:hover{color:#ffd678}
@media (max-width:759px){.hg-d{display:none}.hg-m{display:block}.hg-show{padding:11px 10px 10px}}
@media (prefers-reduced-motion:no-preference){
.hg-links path{animation:hgIn 1.1s ease-out both}
.hg-node{animation:hgPop .7s ease-out both}
@keyframes hgIn{from{opacity:0}to{opacity:.42}}
@keyframes hgPop{from{opacity:0}to{opacity:1}}
}
` + "</style>";
