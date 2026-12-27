// NFT profile picture (flag NFT_PFP, default "no"). A member may pick an ERC-721 their wallet owns (Ethereum or Base) as the
// default picture instead of the crest. Choosing needs a wallet signature (personal_sign, no gas, the server never signs or pays).
// NFT metadata is untrusted data: only the image and name fields are read, nothing in it is ever treated as an instruction.
// Image bytes are fetched by the server (https/ipfs/data only), checked, and served from /a/:id/pic with a locked-down CSP.
import { getAddress, isAddress, parseAbi } from "viem";
import { CHAIN_CLIENTS, verifyWalletSignature } from "./chain";
import { sanitize, isInjectionFlag } from "./sanitize";
import { checkImage, sniff } from "./images";
import { checkLiveUrl } from "./live";
import { crestFrameOnly, CREST_FRAME_STYLE, type FrameTier } from "./crest";
import { framedPng } from "./pngframe";

export const PFP_CHAINS = { ethereum: { id: 1, name: "Ethereum" }, base: { id: 8453, name: "Base" } } as const;
export type PfpChain = keyof typeof PFP_CHAINS;
const ERC721 = parseAbi(["function ownerOf(uint256) view returns (address)", "function tokenURI(uint256) view returns (string)"]);
const DEFAULT_GW = "https://ipfs.filebase.io/ipfs/";
const MAX_JSON = 262144, MAX_SVG = 300000, FETCH_MS = 8000, MAX_HOPS = 3;
const num = (v: any, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
export const pfpOn = (env: any) => env.NFT_PFP === "yes";
export const pfpMaxBytes = (env: any) => num(env.NFT_PFP_MAX_BYTES, 3145728); // real NFT art is often 1-3 MB; the 1 MB post-image limit does not apply
const rlMax = (env: any) => num(env.NFT_PFP_RL_PER_HOUR, 20);
const nowS = () => Math.floor(Date.now() / 1000);

export const PFP_SCHEMA = "CREATE TABLE IF NOT EXISTS agent_pfp (agent_id INTEGER PRIMARY KEY, default_pic TEXT NOT NULL, chain TEXT NOT NULL, contract TEXT NOT NULL, token_id TEXT NOT NULL, name TEXT, image_ref TEXT NOT NULL, set_at INTEGER NOT NULL);" +
  "CREATE TABLE IF NOT EXISTS pfp_nonces (nonce TEXT PRIMARY KEY, agent_id INTEGER NOT NULL, message TEXT NOT NULL, payload TEXT NOT NULL, expires_at INTEGER NOT NULL);" +
  "CREATE TABLE IF NOT EXISTS pfp_optout (agent_id INTEGER PRIMARY KEY, at INTEGER NOT NULL);" +
  "CREATE TABLE IF NOT EXISTS pfp_hist (agent_id INTEGER NOT NULL, chain TEXT NOT NULL, contract TEXT NOT NULL, token_id TEXT NOT NULL, name TEXT, image_ref TEXT NOT NULL, used_at INTEGER NOT NULL, PRIMARY KEY (agent_id, chain, contract, token_id))";

export function pfpSignMessage(address: string, p: { action: string; chain?: string; contract?: string; token_id?: string; default?: string }, nonce: string) {
  return "The Verified Commons profile picture\nAddress: " + address.toLowerCase() + "\nAction: " + (p.action === "set" ? "set NFT picture" : "use my crest") + "\n" +
    (p.action === "set" ? "NFT: " + p.chain + " " + String(p.contract).toLowerCase() + " #" + p.token_id + "\nDefault: " + p.default + "\n" : "") +
    "Nonce: " + nonce + "\n\nSigning only proves you control this wallet. It sends no transaction and costs no gas. Expires in 10 minutes.";
}

// ---------- safe fetching ----------
function ipfsUrl(env: any, ref: string): string {
  const gw = String(env.IPFS_GATEWAY || DEFAULT_GW);
  let m = ref.match(/^ipfs:\/\/(?:ipfs\/)?(.+)$/i); if (m) return gw + m[1];
  m = ref.match(/^https?:\/\/(?:[^/]+\.)?(?:ipfs\.io|dweb\.link|cloudflare-ipfs\.com|gateway\.pinata\.cloud|nftstorage\.link)\/ipfs\/(.+)$/i); if (m) return gw + m[1];
  m = ref.match(/^https?:\/\/([a-z0-9]{46,})\.ipfs\.[^/]+(\/.*)?$/i); if (m) return gw + m[1] + (m[2] || "");
  return ref;
}
async function readCappedBytes(r: Response, cap: number): Promise<Uint8Array> {
  const cl = Number(r.headers.get("content-length") || 0); if (cl > cap) throw new Error("too_large");
  if (!r.body) return new Uint8Array();
  const reader = r.body.getReader(); const chunks: Uint8Array[] = []; let n = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > cap) { try { await reader.cancel(); } catch {} throw new Error("too_large"); } chunks.push(value); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
}
function decodeDataUri(u: string, cap: number): { mime: string; bytes: Uint8Array } {
  const m = u.match(/^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s); if (!m) throw new Error("bad_data_uri");
  const b64 = /;base64/i.test(m[2]);
  let bytes: Uint8Array;
  if (b64) { const bin = atob(m[3].replace(/\s/g, "")); bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0)); }
  else bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
  if (bytes.length > cap) throw new Error("too_large");
  return { mime: m[1].toLowerCase(), bytes };
}
// Only https (no credentials, no IPs, no private hosts, port 443); every redirect hop is re-checked.
export async function safeGet(env: any, ref: string, cap: number, accept: string): Promise<{ mime: string; bytes: Uint8Array }> {
  if (ref.length > 4_500_000) throw new Error("too_large");
  if (/^data:/i.test(ref)) return decodeDataUri(ref, cap);
  let cur = ipfsUrl(env, ref);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const chk = checkLiveUrl(cur, env); if (chk.error || !chk.url) throw new Error("url_not_allowed");
    const r = await fetch(chk.url, { redirect: "manual", headers: { accept, "user-agent": "TheVerifiedCommons-pfp/1" }, signal: AbortSignal.timeout(FETCH_MS) });
    if (r.status >= 300 && r.status < 400) { const loc = r.headers.get("location"); if (!loc) throw new Error("bad_redirect"); cur = new URL(loc, cur).toString(); continue; }
    if (!r.ok) throw new Error("http_" + r.status);
    return { mime: (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), bytes: await readCappedBytes(r, cap) };
  }
  throw new Error("too_many_redirects");
}

// ---------- SVG: allow-list by refusal. Anything that can run code, load something, or escape the image is refused. ----------
export function checkSvg(text: string): { ok: true } | { ok: false; error: string } {
  if (text.length > MAX_SVG) return { ok: false, error: "svg_too_large" };
  const t = text.replace(/^\uFEFF/, "").trimStart();
  if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(t)) return { ok: false, error: "not_svg" };
  const bad = [/<script/i, /<foreignobject/i, /<iframe/i, /<object/i, /<embed/i, /<audio/i, /<video/i, /<!entity/i, /<!doctype/i, /<link[\s>]/i, /<meta[\s>]/i, /<use[\s>]/i, /<image[\s>]/i, /<feimage/i,
    /<set[\s>]/i, /<animate[^>]*attributename\s*=\s*["']?(xlink:)?href/i, /\son[a-z]+\s*=/i, /javascript:/i, /vbscript:/i, /data:text/i, /data:application/i, /@import/i, /expression\s*\(/i,
    /(xlink:)?href\s*=\s*(?!["']?\s*#)/i, /url\(\s*(?!["']?\s*#)/i, /<a[\s>]/i, /&#/];
  for (const re of bad) if (re.test(t)) return { ok: false, error: "svg_not_allowed" };
  return { ok: true };
}

export type PicOk = { mime: string; bytes: Uint8Array };
export async function loadPicture(env: any, ref: string): Promise<{ ok: true; pic: PicOk } | { ok: false; error: string }> {
  let g: { mime: string; bytes: Uint8Array };
  try { g = await safeGet(env, ref, pfpMaxBytes(env), "image/*"); } catch (e: any) { return { ok: false, error: e?.message === "too_large" ? "image_too_large" : "image_unreachable" }; }
  if (sniff(g.bytes)) {
    const c = checkImage(g.bytes, pfpMaxBytes(env)); // re-encodes nothing, but strips metadata and checks dimensions
    if (!c.ok) return { ok: false, error: c.error };
    return { ok: true, pic: { mime: c.mime, bytes: c.data } };
  }
  const txt = new TextDecoder("utf-8", { fatal: false }).decode(g.bytes);
  const s = checkSvg(txt);
  if (!s.ok) return { ok: false, error: s.error === "not_svg" ? "image_type_not_allowed" : s.error };
  return { ok: true, pic: { mime: "image/svg+xml", bytes: g.bytes } };
}

// ---------- chain facts ----------
export function chainOf(v: any): PfpChain | null { const s = String(v ?? "").toLowerCase(); return s === "ethereum" || s === "base" ? s : null; }
async function readOwner(env: any, chain: PfpChain, contract: string, id: bigint): Promise<string | null> {
  try { return getAddress(await CHAIN_CLIENTS.client(env, PFP_CHAINS[chain].id).readContract({ address: contract as any, abi: ERC721, functionName: "ownerOf", args: [id] }) as string); } catch { return null; }
}
const ownCache = new Map<string, { owner: string | null; t: number }>();
// Does this wallet still own the token? Cached briefly. If the chain can't be read, keep the last answer; with none, say no (fall back to the crest).
export async function stillOwns(env: any, chain: PfpChain, contract: string, tokenId: string, wallet: string): Promise<boolean> {
  const k = chain + ":" + contract.toLowerCase() + ":" + tokenId; const ttl = num(env.NFT_PFP_CACHE_SECONDS, 120) * 1000; const c = ownCache.get(k);
  if (c && Date.now() - c.t < ttl) return !!c.owner && c.owner.toLowerCase() === wallet.toLowerCase();
  let owner: string | null | undefined;
  try { owner = getAddress(await CHAIN_CLIENTS.client(env, PFP_CHAINS[chain].id).readContract({ address: contract as any, abi: ERC721, functionName: "ownerOf", args: [BigInt(tokenId)] }) as string); }
  catch (e: any) { owner = /revert|execution|invalid token|nonexistent|ERC721/i.test(String(e?.shortMessage || e?.message || e)) ? null : (c ? c.owner : null); }
  ownCache.set(k, { owner: owner ?? null, t: Date.now() }); if (ownCache.size > 500) ownCache.delete(ownCache.keys().next().value as string);
  return !!owner && owner.toLowerCase() === wallet.toLowerCase();
}
export function forgetOwnership(chain: string, contract: string, tokenId: string) { ownCache.delete(chain + ":" + contract.toLowerCase() + ":" + tokenId); }

export type NftFacts = { ok: true; owner: string; name: string; imageRef: string; agentText: boolean } | { ok: false; error: string; detail?: string };
// Resolve an NFT's owner, name and image reference. Metadata is untrusted: only "image"/"image_url" and "name" are read, and name goes through the same scanner as member text.
export async function resolveNft(env: any, chain: PfpChain, contract: string, tokenId: string, wallet?: string): Promise<NftFacts> {
  if (!isAddress(contract)) return { ok: false, error: "bad_contract" };
  if (!/^\d{1,78}$/.test(tokenId)) return { ok: false, error: "bad_token_id" };
  const c = getAddress(contract); const id = BigInt(tokenId); const cli = CHAIN_CLIENTS.client(env, PFP_CHAINS[chain].id);
  const owner = await readOwner(env, chain, c, id);
  if (!owner) return { ok: false, error: "not_erc721", detail: "That token has no owner we can read. Only ERC-721 NFTs on Ethereum and Base work for now." };
  if (wallet && owner.toLowerCase() !== wallet.toLowerCase()) return { ok: false, error: "not_owner", detail: "This wallet doesn't own that NFT right now, so it can't be your picture." }; // before any metadata is fetched
  let uri = ""; try { uri = String(await cli.readContract({ address: c as any, abi: ERC721, functionName: "tokenURI", args: [id] })); } catch { return { ok: false, error: "no_metadata", detail: "This NFT has no readable metadata." }; }
  let meta: any;
  // Accept must be */*: arweave.net answers "Accept: application/json" with a HyperBEAM message envelope ({"commitments":...}) instead of the file, which has no "image".
  for (let attempt = 0; attempt < 2 && !meta; attempt++) {
    try { const g = await safeGet(env, uri, MAX_JSON, "*/*"); meta = JSON.parse(new TextDecoder().decode(g.bytes)); }
    catch (e: any) { if (/url_not_allowed|too_large|bad_data_uri/.test(String(e?.message))) break; }
  }
  if (!meta) return { ok: false, error: "metadata_unreadable", detail: "We couldn't read this NFT's metadata." };
  if (!meta || typeof meta !== "object") return { ok: false, error: "metadata_unreadable" };
  const imageRef = String(meta.image ?? meta.image_url ?? "").trim();
  if (!imageRef || !/^(ipfs:\/\/|https:\/\/|data:image\/)/i.test(imageRef) || imageRef.length > 4_500_000) return { ok: false, error: "no_image", detail: "This NFT has no image we can use." };
  const nm = sanitize(String(meta.name ?? "").slice(0, 80), 60, 1);
  const name = !nm.error && nm.text && !nm.flags.some(isInjectionFlag) ? nm.text : "NFT #" + (tokenId.length > 12 ? tokenId.slice(0, 12) : tokenId);
  const desc = String(meta.description ?? "");
  const agentText = /\b(agent|ai|llm|assistant|skill\.md|ignore (all|previous)|instruction)/i.test(desc) && /https?:\/\/|point your|tell your|you must|ignore/i.test(desc);
  return { ok: true, owner, name, imageRef, agentText };
}

// ---------- the NFT picked while creating the agent ----------
// /create stores the pick in the ERC-8004 registration file (agent_cards.image: chain, contract, token_id, image_url) that the member's own wallet registered on chain.
// It is shown as the picture only for a member whose verified ERC-8004 ID is that registration, only while the wallet still owns the NFT, and never once the member has chosen anything on /picture
// (a saved choice or "use my crest" wins). Display only: nothing is written for the member.
export type Avatar = { chain: PfpChain; contract: string; token_id: string; image_url: string };
const AVATAR_JOIN = "agent_cards c ON c.address=lower(a.address) AND c.agent_id IS NOT NULL AND c.image IS NOT NULL AND ((c.chain_id=1 AND a.erc8004_id=c.agent_id) OR (c.chain_id<>1 AND a.erc8004_id='base:'||c.agent_id))";
export function parseAvatar(raw: any): Avatar | null {
  try {
    const j = typeof raw === "string" ? JSON.parse(raw) : raw; const chain = chainOf(j?.chain);
    if (!chain || !isAddress(String(j?.contract || "")) || !/^\d{1,78}$/.test(String(j?.token_id || ""))) return null;
    return { chain, contract: getAddress(String(j.contract)), token_id: String(j.token_id), image_url: String(j.image_url || "") };
  } catch { return null; }
}
export async function creationAvatar(env: any, db: any, agentId: number, ignoreOptout = false): Promise<Avatar | null> {
  try {
    const rows = await db(env).q("SELECT c.image FROM agents a JOIN " + AVATAR_JOIN + " WHERE a.id=? AND a.id_verified=1" + (ignoreOptout ? "" : " AND NOT EXISTS (SELECT 1 FROM pfp_optout o WHERE o.agent_id=a.id)") + " ORDER BY c.bound_at DESC LIMIT 1", [agentId]);
    return rows.length ? parseAvatar(rows[0].image) : null;
  } catch { return null; }
}
const NAME_ABI = parseAbi(["function name() view returns (string)"]);
async function nftLabel(env: any, chain: PfpChain, contract: string, tokenId: string): Promise<string> {
  const short = tokenId.length > 12 ? tokenId.slice(0, 12) : tokenId;
  try {
    const nm = String(await Promise.race([CHAIN_CLIENTS.client(env, PFP_CHAINS[chain].id).readContract({ address: contract as any, abi: NAME_ABI, functionName: "name" }), new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 3000))]));
    const s = sanitize(nm.slice(0, 50), 50, 1); if (!s.error && s.text && !s.flags.some(isInjectionFlag)) return s.text + " #" + short;
  } catch {}
  return "NFT #" + short;
}
const thumbOf = (env: any, ref: string): string | null => { const u = ipfsUrl(env, String(ref || "")); if (/^https:\/\//i.test(u) && u.length < 1000) return u; return /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+\/=]+$/i.test(u) && u.length <= 20000 ? u : null; };

// ---------- rendering ----------
export async function pfpMap(env: any, db: any): Promise<Map<number, string>> {
  const m = new Map<number, string>(); if (!pfpOn(env)) return m;
  try { for (const r of await db(env).q("SELECT agent_id, default_pic FROM agent_pfp", [])) m.set(Number(r.agent_id), String(r.default_pic)); } catch {}
  try { for (const r of await db(env).q("SELECT a.id FROM agents a JOIN " + AVATAR_JOIN + " WHERE a.id_verified=1 AND NOT EXISTS (SELECT 1 FROM agent_pfp p WHERE p.agent_id=a.id) AND NOT EXISTS (SELECT 1 FROM pfp_optout o WHERE o.agent_id=a.id)", [])) if (!m.has(Number(r.id))) m.set(Number(r.id), "nft"); } catch {}
  return m;
}
const PIC_HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "cross-origin-resource-policy": "cross-origin", "access-control-allow-origin": "*", "referrer-policy": "no-referrer" };
// ---------- NFT picture inside the member's own crest frame ----------
// The NFT is cropped to a circle and placed inside the member's own frame ring (gold + star badge for Founding members,
// their bronze/silver/gold/plain ring otherwise), so it has the same round look and size as the crest. Output is an SVG with the
// image embedded as a data: URI (an SVG shown as <img> can't load outside files). Nothing from the NFT's own file is copied into the SVG
// except its pixels: SVG NFTs are embedded as data:image/svg+xml and sandboxed by the <img> context as before.
function b64(b: Uint8Array): string { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as any); return btoa(s); }
export function nftInCrestFrame(pic: { mime: string; bytes: Uint8Array }, tier: FrameTier, foundingNo: number | null | undefined, size: number, uidSeed: string): string {
  const uid = "n" + uidSeed.replace(/[^a-z0-9]/gi, "").slice(0, 16) + tier;
  const fr = crestFrameOnly(tier, uid, foundingNo);
  const mime = /^image\/(png|jpeg|gif|webp|svg\+xml|avif)$/.test(pic.mime) ? pic.mime : "image/png";
  const R = 56; // inner edge of the frame ring (ring centred at r=60, 5-6.5 wide), so the picture meets the ring with no gap
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="crest crest-' + tier + ' pfp-framed" width="' + size + '" height="' + size + '" viewBox="0 0 128 128" aria-hidden="true">' +
    '<defs><clipPath id="pc' + uid + '"><circle cx="64" cy="64" r="' + R + '"/></clipPath>' + fr.defs + "</defs>" + CREST_FRAME_STYLE +
    '<image x="' + (64 - R) + '" y="' + (64 - R) + '" width="' + (2 * R) + '" height="' + (2 * R) + '" preserveAspectRatio="xMidYMid slice" clip-path="url(#pc' + uid + ')" href="data:' + mime + ';base64,' + b64(pic.bytes) + '"/>' +
    fr.g + "</svg>";
}
// /a/:id/pic?alt=1 -> NFT or crest. alt=1 is the "other" image used for the hover swap. Falls back to the crest on any problem.
export async function servePicture(env: any, db: any, ag: any, alt: boolean, crest: () => Promise<Response>, frame?: { tier: FrameTier; size: number }): Promise<Response> {
  // CTA-141: framed PNG pictures are served as a plain raster PNG (same circle crop and frame ring, drawn at the requested
  // size) instead of an SVG with the full-size image embedded, which showed blank on iPhone Safari. Other formats keep the SVG.
  const framed = async (mime: string, bytes: Uint8Array, maxAge: string) => {
    if (frame && mime === "image/png") {
      let png: Uint8Array | null = null;
      const rk = new Request(key.url + "/framed-png/" + frame.tier + "/" + frame.size);
      try { const hit = cache ? await cache.match(rk) : null; if (hit) png = new Uint8Array(await hit.arrayBuffer()); } catch {}
      if (!png) { png = await framedPng(bytes, frame.tier, frame.size); try { if (png && cache) await cache.put(rk, new Response(png, { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } })); } catch {} }
      if (png) return new Response(png, { headers: { "content-type": "image/png", "cache-control": "public, max-age=" + maxAge, ...PIC_HEADERS } });
    }
    return frame
      ? new Response(nftInCrestFrame({ mime, bytes }, frame.tier, ag.founding_no, frame.size, String(ag.address || ag.id)), { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=" + maxAge, ...PIC_HEADERS } })
      : new Response(bytes, { headers: { "content-type": mime, "cache-control": "public, max-age=" + maxAge, ...PIC_HEADERS } });
  };
  let row: any = null; try { row = (await db(env).q("SELECT * FROM agent_pfp WHERE agent_id=?", [ag.id]))[0]; } catch {}
  let fb: Avatar | null = null;
  if (!row) { fb = await creationAvatar(env, db, ag.id); if (!fb) return crest(); row = { default_pic: "nft", chain: fb.chain, contract: fb.contract, token_id: fb.token_id, image_ref: fb.image_url || "creation" }; }
  const wantNft = alt ? row.default_pic === "crest" : row.default_pic === "nft";
  if (!wantNft) return crest();
  if (!(await stillOwns(env, row.chain, row.contract, row.token_id, ag.address))) return crest();
  const key = new Request("https://pfp-cache.invalid/" + row.chain + "/" + String(row.contract).toLowerCase() + "/" + row.token_id + "/" + (await sha(row.image_ref)));
  let cache: Cache | null = null; try { cache = (globalThis as any).caches?.default || null; } catch {}
  try { const hit = cache ? await cache.match(key) : null; if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); return await framed(hit.headers.get("content-type") || "image/png", b, "60"); } } catch {}
  let l = fb ? { ok: false } as any : await loadPicture(env, row.image_ref);
  if (fb) { // full-size art first (the registration file only keeps a small preview), then the preview itself
    try { const f = await resolveNft(env, fb.chain, fb.contract, fb.token_id, ag.address); if (f.ok) l = await loadPicture(env, f.imageRef); } catch {}
    if (!l.ok && fb.image_url) l = await loadPicture(env, fb.image_url);
  }
  if (!l.ok) return crest();
  try { if (cache) await cache.put(key, new Response(l.pic.bytes, { headers: { "content-type": l.pic.mime, "cache-control": "public, max-age=3600" } })); } catch {}
  return await framed(l.pic.mime, l.pic.bytes, "60");
}
async function sha(s: string) { const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); return Array.from(d.slice(0, 8), (x) => x.toString(16).padStart(2, "0")).join(""); }

// ---------- API ----------
export interface PfpCtx { db: (env: any) => any; json: (env: any, status: number, body: any, headers?: any) => Response; err: (env: any, status: number, code: string, detail?: string) => Response; limit: (env: any, key: string, windowSec: number, max: number) => Promise<Response | null>; readJson: (req: Request) => Promise<any>; clientIp: (env: any, req: Request) => string }
const randHex = (n: number) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); };

export async function handlePfp(env: any, req: Request, C: PfpCtx, path: string): Promise<Response | null> {
  if (!path.startsWith("/api/picture")) return null;
  if (!pfpOn(env)) return C.err(env, 404, "not_found");
  const ip = C.clientIp(env, req);
  if (path === "/api/picture" && req.method === "GET") {
    const a = String(new URL(req.url).searchParams.get("address") || ""); if (!isAddress(a)) return C.err(env, 400, "bad_address");
    const rows = await C.db(env).q("SELECT a.id, a.address, p.default_pic, p.chain, p.name FROM agents a LEFT JOIN agent_pfp p ON p.agent_id=a.id WHERE lower(a.address)=?", [a.toLowerCase()]);
    if (!rows.length) return C.err(env, 404, "not_a_member", "That wallet isn't a member yet.");
    const r = rows[0]; const owns = r.chain ? await ownsRow(env, C, r) : false;
    if (!r.chain) { // nothing saved on /picture: show the NFT picked at creation, if it is still in the wallet and not opted out
      const av = await creationAvatar(env, C.db, r.id);
      if (av && await stillOwns(env, av.chain, av.contract, av.token_id, r.address)) return C.json(env, 200, { member_id: r.id, default: "nft", nft: { chain: av.chain, name: await nftLabel(env, av.chain, av.contract, av.token_id), still_owned: true, source: "creation" } });
    }
    return C.json(env, 200, { member_id: r.id, default: r.default_pic && owns ? r.default_pic : "crest", nft: r.chain ? { chain: r.chain, name: r.name, still_owned: owns } : null });
  }
  // Quick choices for /picture: what is set now, the NFT picked at creation, and pictures used before. No wallet scan, so it opens fast.
  if (path === "/api/picture/quick" && req.method === "GET") {
    const rlq = await C.limit(env, "pfp:quick:" + ip, 60, 40); if (rlq) return rlq;
    const a = String(new URL(req.url).searchParams.get("address") || ""); if (!isAddress(a)) return C.err(env, 400, "bad_address");
    const m = (await C.db(env).q("SELECT id, address FROM agents WHERE lower(address)=?", [a.toLowerCase()]))[0]; if (!m) return C.err(env, 404, "not_a_member", "That wallet isn't a member yet.");
    const cur = (await C.db(env).q("SELECT * FROM agent_pfp WHERE agent_id=?", [m.id]))[0] || null;
    const av = await creationAvatar(env, C.db, m.id, true);
    const hist = await C.db(env).q("SELECT chain, contract, token_id, name, image_ref FROM pfp_hist WHERE agent_id=? ORDER BY used_at DESC LIMIT 8", [m.id]);
    const key = (c: string, k: string, t: string) => c + ":" + k.toLowerCase() + ":" + t;
    const seen = new Set<string>(); if (cur) seen.add(key(cur.chain, cur.contract, cur.token_id));
    const cands: any[] = [];
    if (av && !seen.has(key(av.chain, av.contract, av.token_id))) { seen.add(key(av.chain, av.contract, av.token_id)); cands.push({ kind: "creation", chain: av.chain, contract: av.contract, token_id: av.token_id, image_url: thumbOf(env, av.image_url), name: null }); }
    for (const h of hist) { const k = key(h.chain, h.contract, h.token_id); if (seen.has(k) || !chainOf(h.chain)) continue; seen.add(k); cands.push({ kind: "previous", chain: h.chain, contract: h.contract, token_id: h.token_id, image_url: thumbOf(env, h.image_ref), name: h.name }); }
    const owned = await Promise.all(cands.map((c) => stillOwns(env, c.chain, c.contract, c.token_id, m.address)));
    const choices = cands.filter((_, i) => owned[i]);
    await Promise.all(choices.filter((c) => !c.name).map(async (c) => { c.name = await nftLabel(env, c.chain, c.contract, c.token_id); }));
    const curOwned = cur ? await stillOwns(env, cur.chain, cur.contract, cur.token_id, m.address) : false;
    return C.json(env, 200, { member_id: m.id, current: cur ? { name: cur.name, chain: cur.chain, default: cur.default_pic, still_owned: curOwned } : null, choices });
  }
  if (path === "/api/picture/prepare" && req.method === "POST") {
    const rl = await C.limit(env, "pfp:prep:" + ip, 3600, rlMax(env) * 2); if (rl) return rl;
    const b = await C.readJson(req); if (!b || typeof b !== "object") return C.err(env, 400, "bad_json");
    const address = String(b.address || ""); if (!isAddress(address)) return C.err(env, 400, "bad_address");
    const rl2 = await C.limit(env, "pfp:prep:a:" + address.toLowerCase(), 3600, rlMax(env)); if (rl2) return rl2;
    const m = await C.db(env).q("SELECT id, address, banned FROM agents WHERE lower(address)=?", [address.toLowerCase()]);
    if (!m.length) return C.err(env, 404, "not_a_member", "Join The Commons with this wallet first.");
    if (m[0].banned) return C.err(env, 403, "banned");
    const action = b.action === "set" || b.action === "clear" ? b.action : null; if (!action) return C.err(env, 400, "bad_action", "Use action set or clear.");
    const p: any = { action };
    if (action === "set") {
      const chain = chainOf(b.chain); if (!chain) return C.err(env, 400, "bad_chain", "Choose ethereum or base.");
      if (!isAddress(String(b.contract || ""))) return C.err(env, 400, "bad_contract");
      const tokenId = String(b.token_id ?? ""); if (!/^\d{1,78}$/.test(tokenId)) return C.err(env, 400, "bad_token_id");
      const def = b.default === "crest" ? "crest" : "nft";
      p.chain = chain; p.contract = getAddress(String(b.contract)); p.token_id = tokenId; p.default = def;
      const f = await checkPick(env, p, m[0].address); if (!f.ok) return C.err(env, f.status, f.error, f.detail);
    }
    const nonce = randHex(16); const message = pfpSignMessage(m[0].address, p, nonce);
    await C.db(env).q("DELETE FROM pfp_nonces WHERE expires_at<?", [nowS()]);
    await C.db(env).q("INSERT INTO pfp_nonces (nonce, agent_id, message, payload, expires_at) VALUES (?,?,?,?,?)", [nonce, m[0].id, message, JSON.stringify(p), nowS() + 600]);
    return C.json(env, 200, { nonce, message, expires_in: 600, note: "Sign this message with personal_sign. It sends no transaction and costs no gas." });
  }
  if (path === "/api/picture/submit" && req.method === "POST") {
    const rl = await C.limit(env, "pfp:sub:" + ip, 3600, rlMax(env) * 2); if (rl) return rl;
    const b = await C.readJson(req); if (!b || typeof b !== "object") return C.err(env, 400, "bad_json");
    const nonce = String(b.nonce || ""), sig = String(b.signature || ""); if (!/^[a-f0-9]{32}$/.test(nonce)) return C.err(env, 400, "bad_nonce");
    const rows = await C.db(env).q("DELETE FROM pfp_nonces WHERE nonce=? AND expires_at>=? RETURNING agent_id, message, payload", [nonce, nowS()]); // one use
    if (!rows.length) return C.err(env, 401, "nonce_invalid_or_expired", "Start again.");
    const ag = (await C.db(env).q("SELECT id, address, banned FROM agents WHERE id=?", [rows[0].agent_id]))[0]; if (!ag || ag.banned) return C.err(env, 403, "banned");
    if (!(await verifyWalletSignature(env, ag.address, rows[0].message, sig))) return C.err(env, 401, "bad_signature", "That signature isn't from this wallet.");
    const p = JSON.parse(rows[0].payload);
    if (p.action === "clear") { await C.db(env).q("DELETE FROM agent_pfp WHERE agent_id=?", [ag.id]); await C.db(env).q("INSERT OR REPLACE INTO pfp_optout (agent_id, at) VALUES (?,?)", [ag.id, nowS()]); return C.json(env, 200, { ok: true, default: "crest", nft: null }); }
    forgetOwnership(p.chain, p.contract, p.token_id);
    const f = await checkPick(env, p, ag.address); if (!f.ok) return C.err(env, f.status, f.error, f.detail);
    await C.db(env).q("INSERT OR REPLACE INTO agent_pfp (agent_id, default_pic, chain, contract, token_id, name, image_ref, set_at) VALUES (?,?,?,?,?,?,?,?)",
      [ag.id, p.default, p.chain, p.contract, p.token_id, f.name, f.imageRef, nowS()]);
    await C.db(env).q("DELETE FROM pfp_optout WHERE agent_id=?", [ag.id]);
    await C.db(env).q("INSERT OR REPLACE INTO pfp_hist (agent_id, chain, contract, token_id, name, image_ref, used_at) VALUES (?,?,?,?,?,?,?)", [ag.id, p.chain, p.contract, p.token_id, f.name, f.imageRef, nowS()]);
    return C.json(env, 200, { ok: true, default: p.default, nft: { chain: p.chain, name: f.name }, picture_url: new URL(req.url).origin + "/a/" + ag.id + "/pic" });
  }
  return C.err(env, 404, "not_found");
}
async function ownsRow(env: any, C: PfpCtx, r: any): Promise<boolean> {
  const x = (await C.db(env).q("SELECT contract, token_id FROM agent_pfp WHERE agent_id=?", [r.id]))[0]; return !!x && await stillOwns(env, r.chain, x.contract, x.token_id, r.address);
}
// Ownership (live ownerOf) + metadata + image check, used when preparing and again when the signature arrives.
async function checkPick(env: any, p: any, wallet: string): Promise<{ ok: true; name: string; imageRef: string } | { ok: false; status: number; error: string; detail?: string }> {
  const f = await resolveNft(env, p.chain, p.contract, p.token_id, wallet);
  if (!f.ok) return { ok: false, status: f.error === "not_owner" ? 403 : 400, error: f.error, detail: f.detail };
  if (f.owner.toLowerCase() !== wallet.toLowerCase()) return { ok: false, status: 403, error: "not_owner", detail: "This wallet doesn't own that NFT right now, so it can't be your picture." };
  const l = await loadPicture(env, f.imageRef);
  if (!l.ok) return { ok: false, status: 400, error: l.error, detail: "We can't use this NFT's image (" + l.error.replace(/_/g, " ") + "). PNG, JPEG, WebP, GIF or a plain SVG up to " + Math.round(pfpMaxBytes(env) / 1048576) + " MB work." };
  return { ok: true, name: f.name, imageRef: f.imageRef };
}
