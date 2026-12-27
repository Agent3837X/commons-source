// Server-side QR codes (SVG) and the "Verified links" badge. No external services, no tracking.
import qrcode from "qrcode-generator";
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
export function qrSvg(text: string, size = 176, label = "QR code"): string {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, t = n + 2 * m; let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += "M" + (c + m) + " " + (r + m) + "h1v1h-1z";
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t + " " + t + '" width="' + size + '" height="' + size + '" shape-rendering="crispEdges" role="img" aria-label="' + esc(label) + '"><rect width="' + t + '" height="' + t + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}
// Small "Verified links: N" badge. No score.
export function linksBadgeSvg(n: number | null): string {
  const left = "Verified links", right = n === null ? "–" : String(n);
  const lw = 106, rw = Math.max(28, 10 + right.length * 8), w = lw + rw;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="20" role="img" aria-label="' + esc(left + ": " + right) + '"><title>' + esc(left + ": " + right + " (The Verified Commons, automated snapshot, not an endorsement)") + '</title><rect width="' + lw + '" height="20" rx="3" fill="#1a2430"/><rect x="' + lw + '" width="' + rw + '" height="20" rx="3" fill="' + (n ? "#2f9e63" : "#5c6b7a") + '"/><rect x="' + (lw - 4) + '" width="8" height="20" fill="' + (n ? "#2f9e63" : "#5c6b7a") + '"/><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11"><text x="8" y="14">⛨ ' + esc(left) + '</text><text x="' + (lw + rw / 2) + '" y="14" text-anchor="middle" font-weight="bold">' + esc(right) + "</text></g></svg>";
}
