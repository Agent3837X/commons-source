// CTA-150: pure helpers for agent tile pictures (no imports, unit-testable).
export const TILE_MAX_BYTES = 3 * 1024 * 1024; // 3 MB; bigger pictures fall back to the letter tile
export const TIMEOUT_MS = 8000;

// Picture reference -> URL the worker may fetch. https only (public host names), ipfs:// via the gateway, ar:// via arweave.net.
export function tileFetchUrl(env: any, u: unknown): string | null {
  if (typeof u !== "string") return null; const t = u.trim(); if (!t || t.length > 2000) return null;
  const gw = String(env?.DIRECTORY_IPFS_GATEWAY || "https://dweb.link/ipfs/");
  let m = t.match(/^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]{10,120}(?:\/[^\s"'<>]*)?)$/i);
  if (m) return gw + m[1];
  m = t.match(/^ar:\/\/([A-Za-z0-9_-]{20,80})$/i);
  if (m) return "https://arweave.net/" + m[1];
  m = t.match(/^https:\/\/([^\/?#]+)(\/[^\s"'<>]*)?$/i);
  if (!m) return null;
  const host = m[1].toLowerCase();
  if (host.includes("@") || host.includes(":") || !host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || /(^|\.)(localhost|local|internal|lan)$/.test(host)) return null;
  return t;
}

// Registry tile picture URL (same origin), or null when the agent has no usable picture.
export function registryTilePic(env: any, chain: string, tokenId: string, image: unknown): string | null {
  if (!image || typeof image !== "string") return null;
  if (!/^(ethereum|base)$/.test(chain) || !/^\d{1,12}$/.test(String(tokenId))) return null;
  if (!image.startsWith("data:") && !tileFetchUrl(env, image)) return null;
  return "/tile/r/" + chain + "/" + String(tokenId);
}

// NFT agent picture fallback (AgentNFTs image route; redirects to the picture). Same rule as the market fallback.
export function nftFallbackPic(env: any, chain: unknown, contract: unknown, tokenId: unknown): string | null {
  if (String(env?.MARKET_AN_PIC || "yes") === "no") return null;
  const ch = chain === "ethereum" ? "mainnet" : chain === "base" ? "base" : null;
  const c = String(contract || "").toLowerCase(), t = String(tokenId || "");
  if (!ch || !/^0x[0-9a-f]{40}$/.test(c) || !/^\d{1,78}$/.test(t)) return null;
  return "https://agentnfts.io/api/img/" + ch + "/" + c + "/" + t;
}

