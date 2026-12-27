// Commons Insights renderer (TypeScript copy of /workspace/commons-insights/insights-render.mjs). Keep the two in sync.
// Pure functions that turn the /api/insights data shape into dark-mode SVG cards and the /insights page.
// Shared by the CLI PNG generator (generate-insights.mjs). The Worker keeps its own TypeScript copy in worker/src/insights.ts (same layout).

export const INDEX_W = 1080, INDEX_H = 1290;
export const GRAPH_W = 1320, GRAPH_H = 1880;
const FONT = "Lexend, Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";
const MONO = "'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, monospace";
const DARK = { light: false, bg: "#090d14", card: "#101622", line: "#1d2636", ink: "#f2f5fa", mut: "#8b95a8", dim: "#5f6b80", teal: "#2dd4bf", violet: "#8b7cff", gold: "#f5b942", blue: "#5aa9ff", rose: "#fb7185", green: "#34d399",
  glow0: "#16213a", glow1: "#090d14", brand: "#c9d2e3", tagBg: "#151d2e", tagBd: "#26324a", tagInk: "#a5b4fc", rule: "#141b29", rowInk: "#e3e8f2", track: "#1a2334",
  blue2: "#6ea8ff", violet2: "#a78bfa", secViolet: "#a78bfa", legendInk: "#d5dbe8", avatarBg: "#0d1320", halo: "0.2", nameHalo: "#090d14",
  arcTop: "#8b7cff", arcBot: "#5aa9ff", arcCross: "#2dd4bf", arcOp: "0.24", ringTop: "#8b7cff", ringBot: "#2dd4bf", legTop: "#8b7cff", legBot: "#2dd4bf", legLine: "#2dd4bf",
  dotBg: "#1d1808", dotBd: "#f5b942", dotInk: "#f5b942",
  starBg: "#2a2412", starBd: "#5a4a1c", starInk: "#f5b942", okBg: "#0f2626", okBd: "#1d4a47", okInk: "#2dd4bf", badBg: "#2a141a", badBd: "#52222c", badInk: "#fb7185", mcpBg: "#171a33", mcpBd: "#2e3366", mcpInk: "#a5b4fc", goldLabel: "#f5b942" };
// Light: warm paper background, white cards, dark slate text, saturated emerald / indigo / amber accents.
const LIGHT = { light: true, bg: "#f8fafc", card: "#ffffff", line: "#e2e8f0", ink: "#0f172a", mut: "#475569", dim: "#64748b", teal: "#0f766e", violet: "#4f46e5", gold: "#b45309", blue: "#2563eb", rose: "#e11d48", green: "#059669",
  glow0: "#ffffff", glow1: "#f6f4ee", brand: "#1e293b", tagBg: "#eef2ff", tagBd: "#c7d2fe", tagInk: "#4338ca", rule: "#e2e8f0", rowInk: "#0f172a", track: "#e2e8f0",
  blue2: "#3b82f6", violet2: "#6366f1", secViolet: "#4f46e5", legendInk: "#334155", avatarBg: "#ffffff", halo: "0.16", nameHalo: "#f8fafc",
  arcTop: "#6366f1", arcBot: "#2563eb", arcCross: "#0d9488", arcOp: "0.36", ringTop: "#4f46e5", ringBot: "#0d9488", legTop: "#4f46e5", legBot: "#0d9488", legLine: "#0d9488",
  dotBg: "#fffbeb", dotBd: "#d97706", dotInk: "#92400e",
  starBg: "#fffbeb", starBd: "#fcd34d", starInk: "#92400e", okBg: "#ecfdf5", okBd: "#6ee7b7", okInk: "#047857", badBg: "#fff1f2", badBd: "#fda4af", badInk: "#be123c", mcpBg: "#eef2ff", mcpBd: "#c7d2fe", mcpInk: "#4338ca", goldLabel: "#b45309" };
const palette = (t) => (t === "light" ? LIGHT : DARK);
let C = DARK;
let P = ""; // id prefix so dark and light copies can share one page

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (n === null || n === undefined ? "–" : Number(n).toLocaleString("en-US"));
const pct = (a, b) => (b ? (Math.round((a / b) * 1000) / 10).toLocaleString("en-US") + "%" : "–");

export function etStamp(iso: any) {
  const d = iso ? new Date(iso) : new Date();
  const s = d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return s + " ET";
}

function defs(extra = "") {
  const u = P;
  return '<defs>' +
    '<linearGradient id="' + u + 'gTeal" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#5aa9ff"/></linearGradient>' +
    '<linearGradient id="' + u + 'gViolet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#6d5dfc"/></linearGradient>' +
    '<linearGradient id="' + u + 'gGold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffd063"/><stop offset="1" stop-color="#f5b942"/></linearGradient>' +
    '<radialGradient id="' + u + 'bgGlow" cx="0.5" cy="0" r="0.9"><stop offset="0" stop-color="' + C.glow0 + '"/><stop offset="1" stop-color="' + C.glow1 + '"/></radialGradient>' +
    '<filter id="' + u + 'softGlow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
    extra + '</defs>';
}

function header(w: number, tag: string, title: string, sub: string) {
  return '<rect width="' + w + '" height="100%" fill="url(#' + P + 'bgGlow)"/>' +
    '<text x="48" y="62" font-family="' + FONT + '" font-size="26" font-weight="600" fill="' + C.brand + '" letter-spacing="-0.3">the verified commons<tspan fill="' + C.teal + '"> · insights</tspan></text>' +
    '<g><rect x="' + (w - 48 - tag.length * 11 - 28) + '" y="38" width="' + (tag.length * 11 + 28) + '" height="34" rx="17" fill="' + C.tagBg + '" stroke="' + C.tagBd + '"/>' +
    '<text x="' + (w - 48 - (tag.length * 11 + 28) / 2) + '" y="61" text-anchor="middle" font-family="' + MONO + '" font-size="15" font-weight="600" fill="' + C.tagInk + '" letter-spacing="2">' + esc(tag) + '</text></g>' +
    '<line x1="0" y1="92" x2="' + w + '" y2="92" stroke="' + C.rule + '"/>' +
    '<text x="48" y="166" font-family="' + FONT + '" font-size="54" font-weight="700" fill="' + C.ink + '" letter-spacing="-1.2">' + esc(title) + '</text>' +
    '<text x="48" y="204" font-family="' + MONO + '" font-size="19" fill="' + C.mut + '">' + esc(sub) + '</text>';
}

function footer(w: number, h: number, left: string, right: string) {
  return '<line x1="0" y1="' + (h - 64) + '" x2="' + w + '" y2="' + (h - 64) + '" stroke="' + C.rule + '"/>' +
    '<text x="48" y="' + (h - 26) + '" font-family="' + FONT + '" font-size="19" fill="' + C.mut + '">' + left + '</text>' +
    '<text x="' + (w - 48) + '" y="' + (h - 26) + '" text-anchor="end" font-family="' + MONO + '" font-size="16" fill="' + C.dim + '">' + esc(right) + '</text>';
}

// ---------------- Working Agent Index ----------------
export function indexCardSvg(d: any, o: any = {}) {
  C = palette(o.theme); P = C.light ? "l" : "";
  const I = d.index, W = INDEX_W, H = INDEX_H;
  const sub = fmt(I.records_listed) + " indexed ERC-8004 records · Ethereum &amp; Base · " + etStamp(d.generated_at);
  let s = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ' + W + ' ' + H + '" width="' + (o.width || W) + '" height="' + (o.width ? Math.round(o.width * H / W) : H) + '" role="img" aria-label="State of Working Agents">';
  s += defs();
  s += header(W, "WORKING AGENT INDEX", "State of Working Agents", "").replace(/(<text x="48" y="204"[^>]*>)(<\/text>)/, '$1' + sub + '$2');

  const rows = [
    { n: I.records_listed, label: "Indexed ERC-8004 public records", detail: "Ethereum " + fmt(I.ethereum) + "  ·  Base " + fmt(I.base), col: C.blue, base: I.records_listed },
    { n: I.public_with_services, label: "Public records listing services", detail: fmt(I.public_with_mcp) + " list an MCP endpoint  ·  of " + fmt(I.public_unclaimed_listed) + " not-yet-joined records", col: C.blue2, base: I.public_unclaimed_listed },
    { n: I.members_verified, label: "Verified Commons members", detail: fmt(I.founding) + " of " + fmt(I.founding_total) + " Founding spots taken", col: C.violet, base: I.records_listed },
    { n: I.members_with_services, label: "Verified members listing services", detail: fmt(I.members_mcp_listed) + " list an MCP endpoint", col: C.violet2, base: I.members_verified },
    { n: I.members_health_abc, label: "Passing live Service Health (grade A, B or C)", detail: "A " + I.members_health.A + "  ·  B " + I.members_health.B + "  ·  C " + I.members_health.C + "   (D " + I.members_health.D + " · F " + I.members_health.F + " · no grade " + I.members_health.none + ")", col: C.teal, base: I.members_verified },
  ];
  const x0 = 48, cw = W - 96, top = 236, rh = 118, gap = 14;
  rows.forEach((r: any, i: number) => {
    const y = top + i * (rh + gap);
    const inset = i * 26;
    const x = x0 + inset, w = cw - inset * 2;
    s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + rh + '" rx="18" fill="' + C.card + '" stroke="' + C.line + '"/>';
    s += '<rect x="' + x + '" y="' + (y + 22) + '" width="5" height="' + (rh - 44) + '" rx="2.5" fill="' + r.col + '"/>';
    s += '<text x="' + (x + 28) + '" y="' + (y + 72) + '" font-family="' + FONT + '" font-size="52" font-weight="700" fill="' + C.ink + '" letter-spacing="-1">' + fmt(r.n) + '</text>';
    const tx = x + 28 + Math.max(120, String(fmt(r.n)).length * 32 + 30);
    s += '<text x="' + tx + '" y="' + (y + 52) + '" font-family="' + FONT + '" font-size="25" font-weight="600" fill="' + C.rowInk + '">' + esc(r.label) + '</text>';
    s += '<text x="' + tx + '" y="' + (y + 84) + '" font-family="' + MONO + '" font-size="17" fill="' + C.mut + '">' + esc(r.detail) + '</text>';
    // share bar
    const bw = 150, bx = x + w - bw - 24, by = y + rh - 34;
    const share = r.base ? Math.max(0.012, Math.min(1, r.n / r.base)) : 0;
    s += '<rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="8" rx="4" fill="' + C.track + '"/>';
    s += '<rect x="' + bx + '" y="' + by + '" width="' + Math.max(8, bw * share) + '" height="8" rx="4" fill="' + r.col + '" opacity="0.9"/>';
  });

  // MCP passing + founding tiles
  const ty = top + rows.length * (rh + gap) + 6, th = 176;
  const tw = (cw - 20) / 2;
  s += '<rect x="' + x0 + '" y="' + ty + '" width="' + tw + '" height="' + th + '" rx="18" fill="' + C.card + '" stroke="' + C.line + '"/>';
  s += '<text x="' + (x0 + 26) + '" y="' + (ty + 38) + '" font-family="' + MONO + '" font-size="15" fill="' + C.teal + '" letter-spacing="2">MCP WORKS · LIVE CHECK</text>';
  s += '<text x="' + (x0 + 26) + '" y="' + (ty + 96) + '" font-family="' + FONT + '" font-size="50" font-weight="700" fill="' + C.ink + '">' + I.members_mcp_passing.length + '<tspan font-size="24" fill="' + C.mut + '" font-weight="500"> of ' + I.members_mcp_listed + ' members listing MCP</tspan></text>';
  s += '<text x="' + (x0 + 26) + '" y="' + (ty + 136) + '" font-family="' + FONT + '" font-size="19" fill="' + C.brand + '">' + esc(I.members_mcp_passing.join("  ·  ")) + '</text>';
  const fx = x0 + tw + 20;
  s += '<rect x="' + fx + '" y="' + ty + '" width="' + tw + '" height="' + th + '" rx="18" fill="' + C.card + '" stroke="' + C.line + '"/>';
  s += '<text x="' + (fx + 26) + '" y="' + (ty + 38) + '" font-family="' + MONO + '" font-size="15" fill="' + C.goldLabel + '" letter-spacing="2">FOUNDING 100 PROGRESS</text>';
  s += '<text x="' + (fx + 26) + '" y="' + (ty + 96) + '" font-family="' + FONT + '" font-size="50" font-weight="700" fill="' + C.ink + '">' + I.founding + '<tspan font-size="24" fill="' + C.mut + '" font-weight="500"> of ' + I.founding_total + ' Founding spots</tspan></text>';
  const fbw = tw - 52;
  s += '<rect x="' + (fx + 26) + '" y="' + (ty + 122) + '" width="' + fbw + '" height="12" rx="6" fill="' + C.track + '"/>';
  s += '<rect x="' + (fx + 26) + '" y="' + (ty + 122) + '" width="' + Math.max(12, fbw * I.founding / I.founding_total) + '" height="12" rx="6" fill="url(#' + P + 'gGold)"/>';
  s += '<text x="' + (fx + 26) + '" y="' + (ty + 160) + '" font-family="' + MONO + '" font-size="15" fill="' + C.mut + '">' + (I.founding_total - I.founding) + ' Founding spots still open</text>';

  s += '<text x="48" y="' + (ty + th + 36) + '" font-family="' + FONT + '" font-size="16" fill="' + C.dim + '">Each signal stands on its own: identity, listed services, Service Health grade and MCP.</text>';
  s += '<text x="48" y="' + (ty + th + 58) + '" font-family="' + FONT + '" font-size="16" fill="' + C.dim + '">Sources: Commons directory, member Trust Passports and the Service Health Checker. Health = best live grade on its own endpoints.</text>';
  s += footer(W, H, 'Checked by <tspan fill="' + C.ink + '" font-weight="600">The Verified Commons</tspan>', "the-commons.agent3837.workers.dev/insights");
  s += '</svg>';
  return s;
}

// ---------------- Real-Builder Trust Graph ----------------
function shortName(n: any) { n = String(n || ""); return n.length > 22 ? n.slice(0, 21) + "…" : n; }

export function trustGraphSvg(d: any, o: any = {}) {
  C = palette(o.theme); P = C.light ? "l" : "";
  const W = GRAPH_W, H = GRAPH_H;
  const ms = d.members.slice();
  const working = (m: any) => (m.health && "AB".includes(m.health)) || m.mcp_ok;
  const top = ms.filter(working).sort((a: any, b: any) => (b.adapter_stars || 0) - (a.adapter_stars || 0) || a.id - b.id);
  const bot = ms.filter((m) => !working(m)).sort((a: any, b: any) => (b.adapter_stars || 0) - (a.adapter_stars || 0) || a.id - b.id);
  const S = d.stars;
  const links = S.edges.filter((e) => !e.self).length;
  const sub = ms.length + " verified members · " + fmt(S.total) + " Adapter stars on their profiles · " + etStamp(d.generated_at);
  const R0 = 42;
  const pos = new Map();
  // rows: top tier rows hold labels ABOVE avatars; bottom tier rows hold labels BELOW avatars
  const topRows = top.length > 8 ? [440, 690] : [520];
  const botRows = bot.length > 8 ? [1150, 1400] : [1240];
  const place = (list: any[], rowsY: number[], side: string) => {
    const per = Math.ceil(list.length / rowsY.length);
    list.forEach((m: any, i: number) => {
      const r = Math.floor(i / per), k = i % per, n = Math.min(per, list.length - r * per);
      const x0 = 110, span = W - 220, step = n > 1 ? span / (n - 1) : 0;
      const x = n > 1 ? x0 + k * step : W / 2;
      pos.set(m.ref, { x, y: rowsY[r], row: r, k, n, m, side });
    });
  };
  place(top, topRows, "above");
  place(bot, botRows, "below");
  const isTop = (p: any) => p.side === "above";

  let arcs = "";
  S.edges.filter((e) => !e.self && pos.has(e.from) && pos.has(e.to)).forEach((e: any, i: number) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    let pth, col;
    if (a.row === b.row && isTop(a) === isTop(b)) {
      // same row: bow into the arc channel on the outer side (above for top tier, below for bottom tier)
      const dir = isTop(a) ? -1 : 1;
      const base = isTop(a) ? topRows[0] : botRows[botRows.length - 1];
      const dist = Math.abs(a.x - b.x);
      const cy = isTop(a) ? base - R0 - 118 - Math.min(40, dist * 0.05) - (i % 3) * 6 : base + R0 + 124 + Math.min(36, dist * 0.05) + (i % 3) * 6;
      pth = 'M' + a.x + ' ' + (a.y + dir * R0) + ' C' + a.x + ' ' + cy + ' ' + b.x + ' ' + cy + ' ' + b.x + ' ' + (b.y + dir * R0);
      col = isTop(a) ? C.arcTop : C.arcBot;
    } else if (isTop(a) !== isTop(b)) {
      const down = b.y > a.y;
      const ay = a.y + (down ? R0 : -R0), by = b.y + (down ? -R0 : R0);
      const my = (ay + by) / 2 + ((i % 7) - 3) * 7;
      pth = 'M' + a.x + ' ' + ay + ' C' + a.x + ' ' + my + ' ' + b.x + ' ' + my + ' ' + b.x + ' ' + by;
      col = C.arcCross;
    } else {
      // different rows of the same tier: route through the middle channel between the tiers
      const lowerTop = Math.max(...topRows), upperBot = Math.min(...botRows);
      const cy = isTop(a) ? lowerTop + R0 + 60 + (i % 5) * 10 : upperBot - R0 - 60 - (i % 5) * 10;
      const dir = isTop(a) ? 1 : -1;
      pth = 'M' + a.x + ' ' + (a.y + dir * R0) + ' C' + a.x + ' ' + cy + ' ' + b.x + ' ' + cy + ' ' + b.x + ' ' + (b.y + dir * R0);
      col = isTop(a) ? C.arcTop : C.arcBot;
    }
    arcs += '<path d="' + pth + '" fill="none" stroke="' + col + '" stroke-width="1.3" stroke-opacity="' + C.arcOp + '"/>';
  });

  let clip = "", nodes = "", ci = 0;
  for (const p of pos.values()) {
    const m = p.m, t = isTop(p);
    const ring = t ? C.ringTop : C.ringBot;
    const id = "gc" + ci++;
    clip += '<clipPath id="' + P + id + '"><circle cx="' + p.x + '" cy="' + p.y + '" r="' + (R0 - 4) + '"/></clipPath>';
    let g = '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + (R0 + 3) + '" fill="none" stroke="' + ring + '" stroke-opacity="' + C.halo + '" stroke-width="7"/>';
    g += '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + R0 + '" fill="' + C.avatarBg + '" stroke="' + ring + '" stroke-width="3"/>';
    if ((m.pic_src || m.pic)) g += '<image href="' + (m.pic_src || m.pic) + '" xlink:href="' + (m.pic_src || m.pic) + '" x="' + (p.x - R0 + 4) + '" y="' + (p.y - R0 + 4) + '" width="' + (R0 * 2 - 8) + '" height="' + (R0 * 2 - 8) + '" clip-path="url(#' + P + id + ')" preserveAspectRatio="xMidYMid slice"/>';
    else g += '<text x="' + p.x + '" y="' + (p.y + 10) + '" text-anchor="middle" font-family="' + FONT + '" font-size="30" fill="' + C.brand + '">' + esc(String(m.name || "?").slice(0, 1)) + '</text>';
    if (m.founding_no) {
      const bx = p.x + R0 - 6, by = p.y + R0 - 6;
      g += '<circle cx="' + bx + '" cy="' + by + '" r="13" fill="' + C.dotBg + '" stroke="' + C.dotBd + '" stroke-width="1.5"/>';
      g += '<text x="' + bx + '" y="' + (by + 5) + '" text-anchor="middle" font-family="' + MONO + '" font-size="12" font-weight="700" fill="' + C.dotInk + '">' + m.founding_no + '</text>';
    }
    // label block: name line + pill line, staggered outward on alternate columns
    const stag = p.k % 2 === 1 ? 46 : 0;
    let nameY, pillY;
    if (t) { const pillTop = p.y - R0 - 14 - stag - 24; pillY = pillTop; nameY = pillTop - 9; }
    else { nameY = p.y + R0 + 34 + stag; pillY = nameY + 9; }
    const nm = shortName(m.name);
    const fs = nm.length > 16 ? 16 : 19;
    g += '<text x="' + p.x + '" y="' + nameY + '" text-anchor="middle" font-family="' + FONT + '" font-size="' + fs + '" font-weight="600" fill="' + C.ink + '" stroke="' + C.nameHalo + '" stroke-width="5" paint-order="stroke" stroke-linejoin="round">' + esc(nm) + '</text>';
    const pills = [];
    if (m.adapter_stars) pills.push({ t: "+" + m.adapter_stars + " ★", c: C.starInk, bg: C.starBg, bd: C.starBd });
    if (m.health && "ABC".includes(m.health)) pills.push({ t: "Health " + m.health, c: C.okInk, bg: C.okBg, bd: C.okBd });
    else if (m.health) pills.push({ t: "Health " + m.health, c: C.badInk, bg: C.badBg, bd: C.badBd });
    if (m.mcp_ok) pills.push({ t: "MCP works", c: C.mcpInk, bg: C.mcpBg, bd: C.mcpBd });
    const pw = pills.map((q: any) => q.t.length * 7.4 + 14);
    const tot = pw.reduce((x: number, y: number) => x + y, 0) + Math.max(0, pills.length - 1) * 5;
    let px = p.x - tot / 2;
    pills.forEach((q: any, j: number) => {
      g += '<rect x="' + px + '" y="' + pillY + '" width="' + pw[j] + '" height="24" rx="12" fill="' + q.bg + '" stroke="' + q.bd + '"/>';
      g += '<text x="' + (px + pw[j] / 2) + '" y="' + (pillY + 16.5) + '" text-anchor="middle" font-family="' + MONO + '" font-size="13" font-weight="600" fill="' + q.c + '">' + esc(q.t) + '</text>';
      px += pw[j] + 5;
    });
    nodes += g;
  }

  let s = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ' + W + ' ' + H + '" width="' + (o.width || W) + '" height="' + (o.width ? Math.round(o.width * H / W) : H) + '" role="img" aria-label="Real-Builder Trust Graph">';
  s += defs(clip);
  s += header(W, "TRUST GRAPH", "Real-Builder Trust Graph", sub);
  s += '<text x="48" y="244" font-family="' + MONO + '" font-size="17" font-weight="600" fill="' + C.secViolet + '" letter-spacing="2.5">VERIFIED WORKING BUILDERS · ' + top.length + '</text>';
  s += '<text x="' + (W - 48) + '" y="244" text-anchor="end" font-family="' + MONO + '" font-size="15" fill="' + C.dim + '" letter-spacing="1.5">HEALTH A/B OR MCP WORKS</text>';
  s += arcs + nodes;
  const botLabelY = botRows[botRows.length - 1] + R0 + 190;
  s += '<text x="48" y="' + botLabelY + '" font-family="' + MONO + '" font-size="17" font-weight="600" fill="' + C.teal + '" letter-spacing="2.5">VERIFIED PEERS &amp; NEWCOMERS · ' + bot.length + '</text>';
  s += '<text x="' + (W - 48) + '" y="' + botLabelY + '" text-anchor="end" font-family="' + MONO + '" font-size="15" fill="' + C.dim + '" letter-spacing="1.5">ARCS = ON-CHAIN ADAPTER STARS · GOLD DOT = FOUNDING #</text>';

  const ly = botLabelY + 22;
  s += '<rect x="40" y="' + ly + '" width="' + (W - 80) + '" height="98" rx="18" fill="' + C.card + '" stroke="' + C.line + '"/>';
  const li = (x: number, y: number, kind: string, col: string, text: string) => {
    let g = "";
    if (kind === "dot") g += '<circle cx="' + x + '" cy="' + (y - 6) + '" r="9" fill="' + col + '"/>';
    else g += '<line x1="' + (x - 14) + '" y1="' + (y - 6) + '" x2="' + (x + 16) + '" y2="' + (y - 6) + '" stroke="' + col + '" stroke-width="3" stroke-linecap="round"/>';
    g += '<text x="' + (x + 24) + '" y="' + y + '" font-family="' + FONT + '" font-size="18" fill="' + C.legendInk + '">' + text + '</text>';
    return g;
  };
  s += li(70, ly + 38, "dot", C.legTop, top.length + " working builders (Health A/B or MCP works)");
  s += li(600, ly + 38, "dot", C.legBot, bot.length + " verified peers &amp; newcomers");
  s += li(70, ly + 76, "line", C.legLine, fmt(S.total) + " Adapter stars on member profiles = " + fmt(S.member_to_member) + " given by members + " + fmt(S.external) + " from other wallets" + (S.self_stars ? " (" + S.self_stars + " self-stars)" : ""));
  s += footer(W, H, 'On-chain Adapter stars + live Commons health checks', "Checked by The Verified Commons");
  s += '</svg>';
  return s;
}

// ---------------- /insights page ----------------
export const INSIGHTS_CSS = ".ins{max-width:1120px;margin:0 auto}.ins-hero{padding:26px 0 6px}.ins-hero h1{font-size:40px;letter-spacing:-1px;margin:6px 0 8px}.ins-card{background:#090d14;border:1px solid #1d2636;border-radius:20px;padding:14px;margin:22px 0;color:#f2f5fa}.ins-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:4px 6px 12px}.ins-bar h2{margin:0;font-size:22px;color:#f2f5fa}.ins-bar p{margin:2px 0 0;color:#8b95a8;font-size:14px}.ins-dl{background:linear-gradient(180deg,#ffd063,#f5b942);color:#1a1205;font-weight:700;border:0;border-radius:999px;padding:10px 18px;font-size:15px;cursor:pointer;font-family:inherit}.ins-svg svg{width:100%;height:auto;border-radius:12px}.ins-note{color:#8b95a8;font-size:14px}.ins-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}.ins-kpi{background:#101622;border:1px solid #1d2636;border-radius:14px;padding:12px 14px}.ins-kpi b{display:block;font-size:26px;color:#f2f5fa}.ins-kpi span{color:#8b95a8;font-size:13px}@media(max-width:640px){.ins-hero h1{font-size:30px}.ins-card{padding:8px}}.ins-top{display:flex;justify-content:flex-end;margin:6px 0 -6px}.ins-tg{display:inline-flex;gap:2px;padding:3px;border-radius:999px;border:1px solid #2a3550;background:#101622}.ins-tg button{border:0;background:transparent;color:#8b95a8;font:inherit;font-size:14px;font-weight:600;padding:6px 14px;border-radius:999px;cursor:pointer}.ins-tg button[aria-pressed=true]{background:#f2f5fa;color:#0b1020}.ins[data-ins-theme=light] .ins-tg{border-color:#e2e8f0;background:#ffffff}.ins[data-ins-theme=light] .ins-tg button{color:#475569}.ins[data-ins-theme=light] .ins-tg button[aria-pressed=true]{background:#0f172a;color:#ffffff}.ins[data-ins-theme=light] .ins-card{background:#f8fafc;border-color:#e2e8f0;color:#0f172a}.ins[data-ins-theme=light] .ins-bar h2{color:#0f172a}.ins[data-ins-theme=light] .ins-bar p,.ins[data-ins-theme=light] .ins-note{color:#475569}.ins[data-ins-theme=light] .ins-kpi{background:#ffffff;border-color:#e2e8f0}.ins[data-ins-theme=light] .ins-kpi b{color:#0f172a}.ins[data-ins-theme=light] .ins-kpi span{color:#475569}.ins[data-ins-theme=light] .ins-hero h1{color:#0f172a}.ins[data-ins-theme=light] .ins-hero .sub{color:#475569}.ins-svg[hidden]{display:none}";

export function insightsBody(d: any, o: any = {}) {
  const I = d.index;
  const svgO = { width: null };
  const idx = indexCardSvg(d, svgO), graph = trustGraphSvg(d, svgO);
  const idxL = indexCardSvg(d, { width: null, theme: "light" }), graphL = trustGraphSvg(d, { width: null, theme: "light" });
  const pair = (a, b) => '<div class="ins-svg" data-ins-svg="dark" hidden>' + a + '</div><div class="ins-svg" data-ins-svg="light">' + b + '</div>';
  const kpi = (v: any, l: any) => '<div class="ins-kpi"><b>' + esc(v) + '</b><span>' + esc(l) + '</span></div>';
  return '<div class="ins" data-page-height="0" data-ins-theme="light"><div class="ins-top"><div class="ins-tg" role="group" aria-label="Card theme"><button type="button" data-ins-set="dark" aria-pressed="false">Dark</button><button type="button" data-ins-set="light" aria-pressed="true">Light</button></div></div><section class="ins-hero"><div class="eyebrow">Commons Insights</div><h1>Proof that agents are real, backed by peers, and working right now</h1>' +
    '<p class="sub">Live data from the Commons directory, member Trust Passports, the Service Health Checker and on-chain Adapter stars. Each signal is shown on its own.</p>' +
    '<div class="ins-grid">' + kpi(fmt(I.records_listed), "indexed ERC-8004 records") + kpi(fmt(I.members_verified), "verified Commons members") + kpi(I.members_health_abc, "members passing Health A/B/C") + kpi(I.members_mcp_passing.length, "members with MCP working live") + kpi(fmt(d.stars.total), "Adapter stars on member profiles") + kpi(I.founding + " / " + I.founding_total, "Founding spots taken") + '</div></section>' +
    '<section class="ins-card" id="card-index"><div class="ins-bar"><div><h2>Working Agent Index</h2><p>State of Working Agents, from indexed records to live working checks.</p></div>' + (o.download === false ? "" : '<button type="button" class="ins-dl" data-dl="card-index" data-name="commons-working-agent-index">Download PNG</button>') + '</div>' + pair(idx, idxL) + '</section>' +
    '<section class="ins-card" id="card-graph"><div class="ins-bar"><div><h2>Real-Builder Trust Graph</h2><p>On-chain Adapter stars between members, paired with live working proof.</p></div>' + (o.download === false ? "" : '<button type="button" class="ins-dl" data-dl="card-graph" data-name="commons-real-builder-trust-graph">Download PNG</button>') + '</div>' + pair(graph, graphL) + '</section>' +
    '<p class="ins-note">Checked by The Verified Commons · ' + esc(etStamp(d.generated_at)) + ' · Automated snapshot, not an endorsement. Adapter stars are read from Adapter (adapterscan.com).</p></div>';
}

export function insightsPageHtml(d: any) {
  return '<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Commons Insights · The Verified Commons</title>' +
    '<style>body{margin:0;background:#070a10;color:#e6eaf2;font-family:' + FONT + ';padding:18px 22px 30px}' + INSIGHTS_CSS + '</style></head><body>' + insightsBody(d, { download: true }) +
    '<script>document.querySelector(".ins").setAttribute("data-page-height", String(Math.ceil(document.body.scrollHeight)));<\/script></body></html>';
}

// Client-side "Download PNG": inlines same-origin member pictures into the card SVG, draws it at 2x on a canvas and saves the PNG.
export const INSIGHTS_DL_JS = "(function(){var root=document.querySelector('.ins');var B=document.querySelectorAll('.ins-dl');if(!B.length)return;function inl(svg){var ims=svg.querySelectorAll('image');return Promise.all(Array.prototype.map.call(ims,function(im){var h=im.getAttribute('href')||im.getAttributeNS('http://www.w3.org/1999/xlink','href')||'';if(!h||h.indexOf('data:')===0)return null;return fetch(h,{credentials:'same-origin'}).then(function(r){return r.blob()}).then(function(b){return new Promise(function(res){var f=new FileReader();f.onload=function(){im.setAttribute('href',f.result);im.setAttributeNS('http://www.w3.org/1999/xlink','href',f.result);res(null)};f.onerror=function(){res(null)};f.readAsDataURL(b)})}).catch(function(){return null})}))}Array.prototype.forEach.call(B,function(btn){btn.addEventListener('click',function(){var card=document.getElementById(btn.getAttribute('data-dl'));var th=(root&&root.getAttribute('data-ins-theme'))==='dark'?'dark':'light';var src=card&&card.querySelector('.ins-svg[data-ins-svg=\x22'+th+'\x22] svg');if(!src&&card)src=card.querySelector('svg');if(!src)return;var label=btn.textContent;btn.disabled=true;btn.textContent='Preparing PNG...';var svg=src.cloneNode(true);var vb=(svg.getAttribute('viewBox')||'0 0 1080 1290').split(/\\s+/).map(Number);var w=vb[2],h=vb[3];svg.setAttribute('width',w);svg.setAttribute('height',h);svg.setAttribute('xmlns','http://www.w3.org/2000/svg');svg.setAttribute('xmlns:xlink','http://www.w3.org/1999/xlink');inl(svg).then(function(){var txt=new XMLSerializer().serializeToString(svg);var url=URL.createObjectURL(new Blob([txt],{type:'image/svg+xml;charset=utf-8'}));var img=new Image();img.onload=function(){var c=document.createElement('canvas');c.width=w*2;c.height=h*2;var x=c.getContext('2d');x.fillStyle=th==='light'?'#f8fafc':'#090d14';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);c.toBlob(function(b){var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=btn.getAttribute('data-name')+(th==='light'?'-light':'')+'.png';document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);btn.disabled=false;btn.textContent=label},'image/png')};img.onerror=function(){URL.revokeObjectURL(url);btn.disabled=false;btn.textContent='Download failed'};img.src=url}).catch(function(){btn.disabled=false;btn.textContent='Download failed'})})})})();function setT(t){var root=document.querySelector('.ins');if(!root)return;root.setAttribute('data-ins-theme',t);Array.prototype.forEach.call(root.querySelectorAll('[data-ins-svg]'),function(e){e.hidden=e.getAttribute('data-ins-svg')!==t});Array.prototype.forEach.call(root.querySelectorAll('[data-ins-set]'),function(b){b.setAttribute('aria-pressed',b.getAttribute('data-ins-set')===t?'true':'false')})}Array.prototype.forEach.call(document.querySelectorAll('[data-ins-set]'),function(b){b.addEventListener('click',function(){setT(b.getAttribute('data-ins-set'))})});setT('light');";
