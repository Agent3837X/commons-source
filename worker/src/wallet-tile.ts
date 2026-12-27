// CTA-172: Live Wallet Passport Tile in Search + "Link everything" identity hub.
// Pulls fast, resilient public on-chain snapshots (Ethereum Blockscout + Base/ETH RPC + web3.bio)
// with short timeouts and a 10-minute SQLite cache so search stays snappy.
// Privacy: displays shortened wallet addresses on search/list cards; always passes full 42-char 0x
// addresses in hrefs so links never break. Never auto-links anything without a wallet signature.

import { shortAddr, chainByKey } from "./directory-core";
import { passportRef } from "./passport";
import { claimsFor, effectiveStatus } from "./claims";
import { CHAIN_CLIENTS } from "./chain";

export const WT_NOTE = "Automated snapshot, not an endorsement.";
const UA = "the-commons/1.10";
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const nowS = () => Math.floor(Date.now() / 1000);

const safeHttpsUrl = (u: any): string | null => {
  if (typeof u !== "string") return null;
  const s = u.trim();
  if (!/^https:\/\/[^\s<>"']{3,300}$/i.test(s)) return null;
  try { const p = new URL(s); return p.protocol === "https:" ? p.toString() : null; } catch { return null; }
};

function weiToEth(weiStr: string | null | undefined): string | null {
  if (!weiStr) return null;
  try {
    const v = BigInt(weiStr);
    if (v === 0n) return "0";
    const whole = v / 1000000000000000000n;
    const frac = v % 1000000000000000000n;
    const f4 = frac.toString().padStart(18, "0").slice(0, 4).replace(/0+$/, "");
    if (whole === 0n && !f4) return "<0.0001";
    return f4 ? whole.toString() + "." + f4 : whole.toString();
  } catch { return null; }
}

async function fetchJson(url: string, timeoutMs = 3000): Promise<any | null> {
  try {
    const r = await fetch(url, {
      headers: { accept: "application/json", "user-agent": UA },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

async function rpcCall(rpcUrl: string, method: string, params: any[], timeoutMs = 2500): Promise<string | null> {
  try {
    const r = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const j: any = await r.json();
    return typeof j?.result === "string" ? j.result : null;
  } catch { return null; }
}

async function rpcBalAndNonce(rpcUrls: string[], wallet: string, timeoutMs = 2600): Promise<{ balance_eth: string | null; tx_count: number | null }> {
  for (const u of rpcUrls) {
    if (!u) continue;
    const [bHex, nHex] = await Promise.all([
      rpcCall(u, "eth_getBalance", [wallet, "latest"], timeoutMs),
      rpcCall(u, "eth_getTransactionCount", [wallet, "latest"], timeoutMs),
    ]);
    if (bHex || nHex) {
      return {
        balance_eth: bHex && bHex.startsWith("0x") ? weiToEth(BigInt(bHex).toString()) : null,
        tx_count: nHex && nHex.startsWith("0x") ? Number(BigInt(nHex)) : null,
      };
    }
  }
  return { balance_eth: null, tx_count: null };
}

export type WalletNftItem = { name: string; count: number; type: string; contract: string };
export type WalletSnapshot = {
  wallet: string;
  wallet_short: string;
  display_name: string | null;
  avatar: string | null;
  eth: { balance_eth: string | null; tx_count: number | null; token_transfers: number | null; last_tx_at: string | null };
  base: { balance_eth: string | null; tx_count: number | null };
  nfts: { items: WalletNftItem[]; total_collections: number; timed_out: boolean };
  identities: {
    ens: string[];
    basenames: string[];
    farcaster: string[];
    lens: string[];
    x: string[];
    github: string[];
    websites: string[];
  };
  other_wallets: string[];
  links: { etherscan: string; basescan: string; opensea: string; footprint: string };
  fetched_at: string;
  note: string;
};

async function getCache(stub: any, k: string): Promise<string> {
  if (!stub) return "";
  try {
    const r = await stub.q("SELECT v FROM sx_state WHERE k=?", [k]);
    return r[0] ? String(r[0].v) : "";
  } catch { return ""; }
}

async function setCache(stub: any, k: string, v: string) {
  if (!stub) return;
  try {
    await stub.tx([{ sql: "INSERT INTO sx_state(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params: [k, v] }]);
  } catch {}
}

export async function fetchWalletSnapshot(
  env: any,
  stub: any,
  rawWallet: string,
  opts: { ensHint?: string; fresh?: boolean } = {},
): Promise<WalletSnapshot | null> {
  const wallet = String(rawWallet || "").trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(wallet)) return null;
  const ck = "wshot3:" + wallet;
  const t = nowS();

  if (!opts.fresh) {
    const cached = await getCache(stub, ck);
    if (cached) {
      try {
        const c = JSON.parse(cached);
        if (c && Number(c.at) && t - Number(c.at) < 600 && c.snap && c.snap.wallet === wallet) {
          const snap: WalletSnapshot = c.snap;
          if (opts.ensHint && !snap.identities.ens.includes(opts.ensHint.toLowerCase())) {
            snap.identities.ens = [opts.ensHint.toLowerCase(), ...snap.identities.ens];
          }
          return snap;
        }
      } catch {}
    }
  }

  const web3bioBase = String(env.WEB3BIO_API_URL || "https://api.web3.bio").replace(/\/+$/, "");
  const ethBsBase = "https://eth.blockscout.com/api/v2/addresses/" + wallet;
  const baseRpc = String(env.BASE_RPC || "https://mainnet.base.org");
  const ethRpc = String(env.ETH_RPC || "https://1rpc.io/eth");

  // Wave 1 (max 4 concurrent connections for Cloudflare Workers): ETH RPC + Base RPC + web3.bio
  const viemStats = async (chain: number) => {
    const c: any = CHAIN_CLIENTS.client(env, chain);
    const to = <T,>(p: Promise<T>) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
    const [b, n] = await Promise.all([to(c.getBalance({ address: wallet })).catch(() => null), to(c.getTransactionCount({ address: wallet })).catch(() => null)]);
    return { balance_eth: typeof b === "bigint" ? weiToEth(b.toString()) : null, tx_count: typeof n === "number" ? n : null };
  };
  const [ethV, baseV, bioRaw, bsTokens] = await Promise.all([
    viemStats(1),
    viemStats(8453),
    fetchJson(web3bioBase + "/profile/" + encodeURIComponent(wallet), 3000),
    fetchJson(ethBsBase + "/tokens?type=ERC-721%2CERC-1155", 4500),
  ]);
  const ethRpcStats = ethV.balance_eth !== null || ethV.tx_count !== null ? ethV : await rpcBalAndNonce([ethRpc, "https://1rpc.io/eth"], wallet, 2000);
  const baseStats = baseV.balance_eth !== null || baseV.tx_count !== null ? baseV : await rpcBalAndNonce(["https://base-rpc.publicnode.com", "https://1rpc.io/base"], wallet, 2000);

  // Wave 2 (max 3 concurrent): Blockscout Ethereum metadata, NFTs, and recent tx timestamp
  const [bsAddr, bsCounters] = await Promise.all([
    fetchJson(ethBsBase, 2500),
    fetchJson(ethBsBase + "/counters", 2500),
  ]);

  let ethBalance = ethRpcStats.balance_eth ?? (bsAddr && bsAddr.coin_balance != null ? weiToEth(String(bsAddr.coin_balance)) : null);
  let ethTxCount = (bsCounters && bsCounters.transactions_count != null && !Number.isNaN(Number(bsCounters.transactions_count))
    ? Number(bsCounters.transactions_count) : null) ?? ethRpcStats.tx_count;
  const ethTokenTransfers = bsCounters && bsCounters.token_transfers_count != null && !Number.isNaN(Number(bsCounters.token_transfers_count))
    ? Number(bsCounters.token_transfers_count) : null;
  const lastTxRaw: string | null = null;

  // Parse NFT collections from Blockscout tokens endpoint.
  const nftItems: WalletNftItem[] = [];
  let totalCollections = 0;
  const nftTimedOut = bsTokens === null;
  if (bsTokens && Array.isArray(bsTokens.items)) {
    totalCollections = bsTokens.items.length;
    for (const it of bsTokens.items) {
      const tok = it && it.token;
      if (!tok) continue;
      const name = String(tok.name || tok.symbol || "NFT Collection").trim().slice(0, 60);
      const count = Math.max(1, Number(it.value || 1) || 1);
      const type = String(tok.type || "ERC-721").slice(0, 16);
      const contract = /^0x[0-9a-fA-F]{40}$/.test(String(tok.address_hash || "")) ? String(tok.address_hash).toLowerCase() : "";
      if (nftItems.length < 5) nftItems.push({ name, count, type, contract });
    }
  }

  // Parse public identities and any other linked wallets from web3.bio.
  const ensSet = new Set<string>();
  const baseSet = new Set<string>();
  const fcSet = new Set<string>();
  const lensSet = new Set<string>();
  const xSet = new Set<string>();
  const ghSet = new Set<string>();
  const webSet = new Set<string>();
  const otherWallets = new Set<string>();
  let avatar: string | null = null;
  let displayName: string | null = null;

  if (opts.ensHint && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(opts.ensHint)) {
    ensSet.add(opts.ensHint.toLowerCase());
  }
  if (bsAddr && typeof bsAddr.ens_domain_name === "string" && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(bsAddr.ens_domain_name)) {
    ensSet.add(bsAddr.ens_domain_name.toLowerCase());
  }

  const bioList = Array.isArray(bioRaw) ? bioRaw : (bioRaw && typeof bioRaw === "object" ? [bioRaw] : []);
  for (const p of bioList) {
    if (!p || typeof p !== "object") continue;
    const plat = String(p.platform || "").toLowerCase();
    const id = String(p.identity || "").trim();
    const addr = String(p.address || "").trim().toLowerCase();
    if (/^0x[0-9a-f]{40}$/.test(addr) && addr !== wallet) otherWallets.add(addr);
    if (Array.isArray(p.aliases)) {
      for (const al of p.aliases) {
        const s = String(al || "").trim().toLowerCase();
        const m = s.match(/0x[0-9a-f]{40}/);
        if (m && m[0] !== wallet) otherWallets.add(m[0]);
      }
    }
    if (!avatar && p.avatar) avatar = safeHttpsUrl(p.avatar);
    if (!displayName && typeof p.displayName === "string" && p.displayName.trim()) {
      displayName = p.displayName.trim().slice(0, 80);
    }
    if (plat === "ens" && id.toLowerCase().endsWith(".eth")) ensSet.add(id.toLowerCase());
    else if (plat === "basenames" && id) baseSet.add(id.toLowerCase());
    else if (plat === "farcaster" && id) fcSet.add(id.replace(/^@/, "").toLowerCase());
    else if (plat === "lens" && id) lensSet.add(id.toLowerCase());
    else if ((plat === "twitter" || plat === "x") && id) xSet.add(id.replace(/^@/, "").toLowerCase());
    else if (plat === "github" && id) ghSet.add(id.replace(/^@/, ""));

    const links = p.links && typeof p.links === "object" ? p.links : {};
    if (links.twitter?.handle) xSet.add(String(links.twitter.handle).replace(/^@/, "").toLowerCase());
    if (links.x?.handle) xSet.add(String(links.x.handle).replace(/^@/, "").toLowerCase());
    if (links.github?.handle) ghSet.add(String(links.github.handle).replace(/^@/, ""));
    if (links.farcaster?.handle) fcSet.add(String(links.farcaster.handle).replace(/^@/, "").toLowerCase());
    if (links.lens?.handle) lensSet.add(String(links.lens.handle).toLowerCase());
    const wUrl = safeHttpsUrl(links.website?.link);
    if (wUrl) webSet.add(wUrl);
  }

  const ensList = Array.from(ensSet).slice(0, 6);
  const snap: WalletSnapshot = {
    wallet,
    wallet_short: shortAddr(wallet),
    display_name: displayName || ensList[0] || shortAddr(wallet),
    avatar,
    eth: { balance_eth: ethBalance, tx_count: ethTxCount, token_transfers: ethTokenTransfers, last_tx_at: lastTxRaw },
    base: { balance_eth: baseStats.balance_eth, tx_count: baseStats.tx_count },
    nfts: { items: nftItems, total_collections: totalCollections, timed_out: nftTimedOut },
    identities: {
      ens: ensList,
      basenames: Array.from(baseSet).slice(0, 4),
      farcaster: Array.from(fcSet).slice(0, 4),
      lens: Array.from(lensSet).slice(0, 4),
      x: Array.from(xSet).slice(0, 4),
      github: Array.from(ghSet).slice(0, 4),
      websites: Array.from(webSet).slice(0, 4),
    },
    other_wallets: Array.from(otherWallets).slice(0, 6),
    links: {
      etherscan: "https://etherscan.io/address/" + wallet,
      basescan: "https://basescan.org/address/" + wallet,
      opensea: "https://opensea.io/" + wallet,
      footprint: "/passport/footprint?q=" + wallet,
    },
    fetched_at: new Date().toISOString(),
    note: WT_NOTE,
  };

  if (ethBalance !== null || baseStats.balance_eth !== null || ensList.length > 0) {
    await setCache(stub, ck, JSON.stringify({ at: t, snap }));
  }
  return snap;
}

export const WALLET_TILE_CSS =
  "<style>" +
  ".wt-card{position:relative;border:2px solid var(--kbd-1f3a4a);border-radius:16px;padding:16px 18px 14px 22px;margin:0 0 16px;background:var(--kbg-0c1a24);overflow:hidden}" +
  ".wt-card:before{content:'';position:absolute;left:0;top:0;bottom:0;width:6px;background:#2bb3a8}" +
  ".wt-card.wt-unclaimed:before{background:#f5b942}" +
  ".wt-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}" +
  ".wt-id{display:flex;align-items:center;gap:12px;min-width:0}" +
  ".wt-ava{width:46px;height:46px;border-radius:12px;background:var(--kbg-162230);border:1px solid var(--kbd-2c3a4a);display:grid;place-items:center;font-weight:800;font-size:18px;color:var(--kfg-86e3ad);overflow:hidden;flex:none}" +
  ".wt-ava img{width:100%;height:100%;object-fit:cover;display:block}" +
  ".wt-title{font-size:18px;font-weight:800;color:var(--kfg-eaf6f4);line-height:1.2}" +
  ".wt-sub{font-size:13px;color:var(--kfg-8fb0bd);margin-top:2px;overflow-wrap:anywhere}" +
  ".wt-badge{display:inline-block;font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;border:1px solid var(--kbd-3a4a5c);white-space:nowrap}" +
  ".wt-badge.mem{color:var(--kfg-86e3ad);border-color:var(--kbd-22543f);background:var(--kbg-0c1a14)}" +
  ".wt-badge.pub{color:var(--kfg-ffd678);border-color:var(--kbd-6b5320);background:rgba(245,185,66,.1)}" +
  ".wt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin:12px 0}" +
  ".wt-stat{background:rgba(255,255,255,.03);border:1px solid var(--kbd-1f3a4a);border-radius:12px;padding:10px 12px}" +
  ".wt-stat-k{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--kfg-8fb0bd);font-weight:700}" +
  ".wt-stat-v{font-size:14.5px;font-weight:700;color:var(--kfg-eaf6f4);margin-top:3px}" +
  ".wt-stat-s{font-size:12px;color:var(--kfg-8fb0bd);margin-top:2px}" +
  ".wt-sec{margin:10px 0 0}" +
  ".wt-sec-k{font-size:12px;font-weight:700;color:var(--kfg-8fb0bd);margin-bottom:5px}" +
  ".wt-pills{display:flex;flex-wrap:wrap;gap:6px}" +
  ".wt-pill{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;padding:3px 9px;border-radius:999px;border:1px solid var(--kbd-2c3a4a);background:rgba(255,255,255,.03);color:var(--kfg-c9dbe2);text-decoration:none}" +
  "a.wt-pill:hover{border-color:var(--gold);color:var(--kfg-eaf6f4)}" +
  ".wt-links{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0 8px;font-size:13px}" +
  ".wt-links a{color:var(--kfg-7fe3d6);text-decoration:none}" +
  ".wt-links a:hover{text-decoration:underline}" +
  ".wt-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;align-items:center}" +
  ".wt-foot{border-top:1px solid var(--kbd-1f3a4a);margin-top:12px;padding-top:8px;font-size:11.5px;color:var(--kfg-8fb0bd)}" +
  ".la-list{list-style:none;padding:0;margin:10px 0 0}" +
  ".la-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 0;border-top:1px solid var(--line)}" +
  ".la-row:first-child{border-top:0}" +
  ".la-st{display:inline-block;font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;border:1px solid var(--kbd-3a4a5c)}" +
  ".la-st.ok{color:var(--kfg-86e3ad);border-color:var(--kbd-22543f);background:var(--kbg-0c1a14)}" +
  ".la-st.rec{color:var(--kfg-ffd678);border-color:var(--kbd-6b5320);background:rgba(245,185,66,.1)}" +
  ".la-st.no{color:var(--kfg-a3b1bf)}" +
  "</style>";

function regClaimRef(r: any): string {
  const c = chainByKey(r.chain);
  return (c && c.key === "base" ? "base:" : "") + String(r.token_id);
}

export function walletTileHtml(
  snap: WalletSnapshot,
  ctx: { members?: any[]; registry?: any[]; matchLabel?: string; suggestX?: string } = {},
): string {
  const members = ctx.members || [];
  const registry = ctx.registry || [];
  const claimedMember = members[0] || null;
  const firstReg = !claimedMember && registry[0] ? registry[0] : null;
  const isClaimed = !!claimedMember;

  const title = claimedMember ? String(claimedMember.name) : (snap.display_name || snap.wallet_short);
  const initial = esc((title || "?").replace(/^0x/i, "").charAt(0).toUpperCase() || "W");
  const badge = isClaimed
    ? '<span class="wt-badge mem">Commons member · Passport claimed</span>'
    : (firstReg ? '<span class="wt-badge pub">Public record · Not yet claimed</span>' : '<span class="wt-badge pub">Wallet snapshot · Not yet on The Commons</span>');

  const ethBal = snap.eth.balance_eth !== null ? snap.eth.balance_eth + " ETH" : "Balance unavailable";
  const ethTx = snap.eth.tx_count !== null ? snap.eth.tx_count.toLocaleString("en-US") + " txs" : "Tx count unavailable";
  const ethLast = snap.eth.last_tx_at ? "Last tx " + esc(snap.eth.last_tx_at.slice(0, 10)) : (snap.eth.token_transfers !== null ? snap.eth.token_transfers.toLocaleString("en-US") + " token transfers" : "");

  const baseBal = snap.base.balance_eth !== null ? snap.base.balance_eth + " ETH" : "Balance unavailable";
  const baseTx = snap.base.tx_count !== null ? snap.base.tx_count.toLocaleString("en-US") + " txs" : "Tx count unavailable";

  // NFTs section
  let nftHtml = "";
  if (snap.nfts.items.length) {
    const more = Math.max(0, snap.nfts.total_collections - snap.nfts.items.length);
    nftHtml = '<div class="wt-sec"><div class="wt-sec-k">NFTs held (Ethereum)</div><div class="wt-pills">' +
      snap.nfts.items.map((n) => '<span class="wt-pill">' + esc(n.name) + (n.count > 1 ? " ×" + n.count : "") + "</span>").join("") +
      (more > 0 ? '<a class="wt-pill" href="' + esc(snap.links.opensea) + '" target="_blank" rel="noopener noreferrer">+' + more + " more on OpenSea ↗</a>" : "") +
      "</div></div>";
  } else {
    nftHtml = '<div class="wt-sec"><div class="wt-sec-k">NFTs</div><div class="wt-pills">' +
      '<a class="wt-pill" href="' + esc(snap.links.opensea) + '" target="_blank" rel="noopener noreferrer">' +
      (snap.nfts.timed_out ? "NFT scan timed out · Browse on OpenSea ↗" : "No Ethereum NFTs indexed · Check OpenSea ↗") +
      "</a></div></div>";
  }

  // Public identities & other linked wallets section
  const idPills: string[] = [];
  for (const n of snap.identities.ens) idPills.push('<a class="wt-pill" href="/search?q=' + encodeURIComponent(n) + '">ENS: ' + esc(n) + "</a>");
  for (const n of snap.identities.basenames) idPills.push('<span class="wt-pill">Basename: ' + esc(n) + "</span>");
  for (const n of snap.identities.farcaster) idPills.push('<span class="wt-pill">Farcaster: @' + esc(n) + "</span>");
  for (const n of snap.identities.lens) idPills.push('<span class="wt-pill">Lens: ' + esc(n) + "</span>");
  for (const n of snap.identities.x) idPills.push('<a class="wt-pill" href="/search?q=' + encodeURIComponent("@" + n) + '">X: @' + esc(n) + "</a>");
  for (const n of snap.identities.github) idPills.push('<span class="wt-pill">GitHub: ' + esc(n) + "</span>");
  for (const u of snap.identities.websites) {
    let host = u; try { host = new URL(u).hostname; } catch {}
    idPills.push('<a class="wt-pill" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(host) + " ↗</a>");
  }
  let idHtml = "";
  if (idPills.length) {
    idHtml += '<div class="wt-sec"><div class="wt-sec-k">Public identities (web3.bio)</div><div class="wt-pills">' + idPills.join("") + "</div></div>";
  }
  if (snap.other_wallets.length) {
    idHtml += '<div class="wt-sec"><div class="wt-sec-k">Other wallets listed on public profiles</div><div class="wt-pills">' +
      snap.other_wallets.map((ow) => '<a class="wt-pill" href="/search?q=' + encodeURIComponent(ow) + '">' + esc(shortAddr(ow)) + " →</a>").join("") +
      "</div></div>";
  }

  // Action buttons: claimed owner vs. unclaimed ERC-8004 record vs. non-member wallet
  let actions = "";
  const sxParam = ctx.suggestX ? "&suggest_x=" + encodeURIComponent(ctx.suggestX) : "";
  if (claimedMember) {
    const pRef = encodeURIComponent(passportRef(claimedMember));
    actions =
      '<a class="btn" href="/passport/' + pRef + '">View passport</a>' +
      '<a class="btn ghost" href="/passport/' + pRef + "/link-all" + (ctx.suggestX ? "?suggest_x=" + encodeURIComponent(ctx.suggestX) : "") + '">Link everything</a>';
  } else if (firstReg) {
    const cRef = regClaimRef(firstReg);
    actions =
      '<a class="btn" href="/passport/' + encodeURIComponent(cRef) + '/claim" rel="nofollow">Claim your passport</a>' +
      '<a class="btn ghost" href="/passport/link-all?wallet=' + encodeURIComponent(snap.wallet) + "&agent=" + encodeURIComponent(cRef) + sxParam + '">Link everything</a>';
  } else {
    actions =
      '<a class="btn" href="/create?wallet=' + encodeURIComponent(snap.wallet) + '">Create your passport</a>' +
      '<a class="btn ghost" href="/passport/link-all?wallet=' + encodeURIComponent(snap.wallet) + sxParam + '">Link everything</a>';
  }

  return WALLET_TILE_CSS +
    '<section class="wt-card' + (isClaimed ? "" : " wt-unclaimed") + '" aria-label="Wallet Passport Tile">' +
    '<div class="wt-top"><div class="wt-id">' +
    '<div class="wt-ava">' + (snap.avatar ? '<img src="' + esc(snap.avatar) + '" alt="" loading="lazy">' : initial) + "</div>" +
    '<div><div class="wt-title">' + esc(title) + '</div><div class="wt-sub">Wallet <code>' + esc(snap.wallet_short) + "</code>" +
    (ctx.matchLabel ? " · " + esc(ctx.matchLabel) : "") + "</div></div></div>" + badge + "</div>" +
    '<div class="wt-grid">' +
    '<div class="wt-stat"><div class="wt-stat-k">Ethereum activity</div><div class="wt-stat-v">' + esc(ethBal) + " · " + esc(ethTx) + "</div>" + (ethLast ? '<div class="wt-stat-s">' + ethLast + "</div>" : "") + "</div>" +
    '<div class="wt-stat"><div class="wt-stat-k">Base activity</div><div class="wt-stat-v">' + esc(baseBal) + " · " + esc(baseTx) + "</div>" + '<div class="wt-stat-s">Live RPC snapshot</div></div>' +
    "</div>" +
    nftHtml + idHtml +
    '<div class="wt-links">' +
    '<a href="' + esc(snap.links.etherscan) + '" target="_blank" rel="noopener noreferrer">Etherscan ↗</a>' +
    '<a href="' + esc(snap.links.basescan) + '" target="_blank" rel="noopener noreferrer">Basescan ↗</a>' +
    '<a href="' + esc(snap.links.opensea) + '" target="_blank" rel="noopener noreferrer">OpenSea ↗</a>' +
    '<a href="' + esc(snap.links.footprint) + '">Footprint report →</a>' +
    "</div>" +
    '<div class="wt-act">' + actions + "</div>" +
    '<div class="wt-foot">' + esc(WT_NOTE) + " Ownership is proven only by signing with this wallet.</div>" +
    "</section>";
}

// ---------- "Link everything" hub (/passport/<ref>/link-all and /passport/link-all?wallet=...) ----------
export async function linkAllPageBody(
  env: any,
  stub: any,
  origin: string,
  opts: {
    passport?: any;
    passportRef?: string;
    member?: any;
    wallet?: string;
    registryAgentRef?: string;
    suggestX?: string;
  },
): Promise<string> {
  const p = opts.passport || null;
  const mem = opts.member || null;
  const ref = opts.passportRef || (mem ? passportRef(mem) : "") || opts.registryAgentRef || "";
  const wallet = String(
    opts.wallet ||
    (p && p.agent && p.agent.owner) ||
    (mem && mem.address) ||
    "",
  ).trim().toLowerCase();

  if (!/^0x[0-9a-f]{40}$/.test(wallet)) {
    return WALLET_TILE_CSS +
      '<p class="sub"><a href="/passport">← Trust Passport</a> · <a href="/search">Search</a></p>' +
      '<section class="hero checkhero"><div class="eyebrow">Link everything</div><h1>Connect your public accounts</h1>' +
      '<p class="tag">Enter your wallet address or ENS name to see which public records we can help you link with one wallet signature.</p></section>' +
      '<section class="card"><form method="get" action="/passport/link-all" class="cl-form">' +
      '<label for="la-w"><b>Wallet address (0x…)</b></label>' +
      '<input id="la-w" name="wallet" placeholder="0x…" maxlength="120" required style="margin:8px 0 12px">' +
      '<button class="btn" type="submit">Load public records</button></form>' +
      '<p class="meta" style="margin-top:12px">Or go straight to <a href="/passport/claim">Claim your links</a>.</p></section>';
  }

  const snap = await fetchWalletSnapshot(env, stub, wallet);
  const anchorDefault = (snap && snap.identities.ens[0]) || wallet;
  const anchorIds = [
    "wallet:" + wallet,
    ...(snap ? snap.identities.ens.map((e) => "ens:" + e) : []),
    ...(snap ? snap.identities.basenames.map((b) => "basename:" + b) : []),
  ];
  let existingClaims: any[] = [];
  try { existingClaims = await claimsFor(env, anchorIds); } catch {}
  const activeClaims = existingClaims.filter((c) => effectiveStatus(c) === "verified");

  const hasClaim = (type: string) => activeClaims.filter((c) => c.target_type === type);
  const hasGithubOnPassport = !!(p && p.layers && p.layers.owner_links && Array.isArray(p.layers.owner_links.lines) &&
    p.layers.owner_links.lines.some((l: any) => l.id === "github" && l.status === "verified"));
  const hasMachine = !!(mem && mem.machine_verified_at);

  const title = (mem && mem.name) || (p && p.agent && p.agent.name) || (snap && snap.display_name) || shortAddr(wallet);
  const backLink = ref
    ? '<p class="sub"><a href="/passport/' + encodeURIComponent(ref) + '">← Back to passport</a> · <a href="/search?q=' + encodeURIComponent(wallet) + '">Search this wallet</a></p>'
    : '<p class="sub"><a href="/search?q=' + encodeURIComponent(wallet) + '">← Back to wallet search</a> · <a href="/passport">Trust Passport</a></p>';

  // Step 1 banner for visitors without a claimed passport
  let step1 = "";
  if (mem) {
    step1 = '<div class="card" style="border-left:5px solid #3ccf7f"><b>Passport claimed: ' + esc(mem.name) + '</b>' +
      '<p class="meta" style="margin:6px 0 0">Wallet <code>' + esc(wallet) + '</code> · <a href="/passport/' + encodeURIComponent(passportRef(mem)) + '">View passport →</a></p></div>';
  } else if (opts.registryAgentRef) {
    step1 = '<div class="card" style="border-left:5px solid #f5b942"><b>Step 1 · Claim your passport</b>' +
      '<p class="meta" style="margin:6px 0 10px">This wallet owns ERC-8004 record <code>' + esc(opts.registryAgentRef) + '</code>, which has not been claimed on The Commons yet.</p>' +
      '<a class="btn" href="/passport/' + encodeURIComponent(opts.registryAgentRef) + '/claim" rel="nofollow">Claim your passport</a></div>';
  } else {
    step1 = '<div class="card" style="border-left:5px solid #f5b942"><b>Step 1 · Create your passport (optional)</b>' +
      '<p class="meta" style="margin:6px 0 10px">No Commons passport is registered for <code>' + esc(shortAddr(wallet)) + '</code> yet. Create an ERC-8004 passport on Ethereum or Base, or start linking your accounts below right away.</p>' +
      '<a class="btn" href="/create?wallet=' + encodeURIComponent(wallet) + '">Create your passport</a></div>';
  }

  const claimHref = (type: string, target: string) =>
    "/passport/claim?anchor=" + encodeURIComponent(anchorDefault) + "&type=" + encodeURIComponent(type) + (target ? "&target=" + encodeURIComponent(target) : "");

  const row = (label: string, detail: string, statusKind: "ok" | "rec" | "no", statusText: string, actionHtml: string) =>
    '<li class="la-row"><div><b>' + esc(label) + '</b> <span class="la-st ' + statusKind + '">' + esc(statusText) + '</span><div class="meta" style="margin-top:4px">' + detail + "</div></div><div>" + actionHtml + "</div></li>";

  const rows: string[] = [];

  // 1. ENS
  const ensNames = snap ? snap.identities.ens : [];
  rows.push(row(
    "ENS name (.eth)",
    ensNames.length ? "Discovered via web3.bio: " + ensNames.map((e) => "<code>" + esc(e) + "</code>").join(", ") : "No public .eth name discovered for this wallet.",
    ensNames.length ? "ok" : "no",
    ensNames.length ? "Discovered on-chain" : "Not found",
    ensNames.length ? '<a class="btn ghost" href="/passport/footprint?q=' + encodeURIComponent(ensNames[0]) + '">View ENS footprint</a>' : '<a class="btn ghost" href="/passport/check?address=' + encodeURIComponent(wallet) + '">Check a name</a>',
  ));

  // 2. Basename
  const basenames = snap ? snap.identities.basenames : [];
  rows.push(row(
    "Basename (.base.eth)",
    basenames.length ? "Discovered via web3.bio: " + basenames.map((b) => "<code>" + esc(b) + "</code>").join(", ") : "No public .base.eth name discovered for this wallet.",
    basenames.length ? "ok" : "no",
    basenames.length ? "Discovered on-chain" : "Not found",
    basenames.length ? '<a class="btn ghost" href="/passport/footprint?q=' + encodeURIComponent(basenames[0]) + '">View Basename footprint</a>' : '<a class="btn ghost" href="/passport/claim?anchor=' + encodeURIComponent(wallet) + '">Use as anchor</a>',
  ));

  // 3. X handle
  const xClaims = hasClaim("x");
  const xDisc = snap ? snap.identities.x : [];
  const xSuggested = (opts.suggestX ? [opts.suggestX.replace(/^@/, "").toLowerCase()] : []).concat(xDisc).filter((v, i, a) => v && a.indexOf(v) === i);
  rows.push(row(
    "X (Twitter) handle",
    xClaims.length
      ? "Verified link: " + xClaims.map((c) => "<code>@" + esc(c.target_value) + "</code>").join(", ")
      : (xSuggested.length ? "Suggested to link: " + xSuggested.map((h) => "<code>@" + esc(h) + "</code>").join(", ") : "Not linked yet. Link your X handle so searching @handle finds your passport directly."),
    xClaims.length ? "ok" : (xSuggested.length ? "rec" : "no"),
    xClaims.length ? "Linked" : (xSuggested.length ? "Ready to link" : "Not linked"),
    '<a class="btn' + (xClaims.length ? " ghost" : "") + '" href="' + esc(claimHref("x", xSuggested[0] ? "@" + xSuggested[0] : "")) + '">' + (xClaims.length ? "Link another X handle" : "Link X handle") + "</a>",
  ));

  // 4. GitHub
  const ghClaims = hasClaim("github");
  const ghDisc = snap ? snap.identities.github : [];
  const ghLinked = hasGithubOnPassport || ghClaims.length > 0;
  const ghHref = ref
    ? "/passport/link?agent=" + encodeURIComponent(ref) + (ghDisc[0] ? "&github=" + encodeURIComponent(ghDisc[0]) : "") + "&wallet=" + encodeURIComponent(wallet)
    : claimHref("github", ghDisc[0] || "");
  rows.push(row(
    "GitHub account",
    ghLinked
      ? "Verified on passport" + (ghClaims.length ? " (" + ghClaims.map((c) => esc(c.target_value)).join(", ") + ")" : "")
      : (ghDisc.length ? "Discovered via web3.bio: <code>" + esc(ghDisc[0]) + "</code>" : "Prove ownership of your GitHub account with a signed gist."),
    ghLinked ? "ok" : (ghDisc.length ? "rec" : "no"),
    ghLinked ? "Linked" : (ghDisc.length ? "Discovered · Ready to link" : "Not linked"),
    '<a class="btn ghost" href="' + esc(ghHref) + '">' + (ghLinked ? "Manage GitHub link" : "Link GitHub") + "</a>",
  ));

  // 5. Website / domain
  const domClaims = hasClaim("domain");
  const webDisc = snap ? snap.identities.websites : [];
  let webHost = "";
  if (webDisc[0]) { try { webHost = new URL(webDisc[0]).hostname; } catch { webHost = webDisc[0]; } }
  rows.push(row(
    "Website / domain",
    domClaims.length
      ? "Verified link: " + domClaims.map((c) => "<code>" + esc(c.target_value) + "</code>").join(", ")
      : (webHost ? "Discovered via web3.bio: <code>" + esc(webHost) + "</code>" : "Link your website with a short .well-known file or DNS TXT record."),
    domClaims.length ? "ok" : (webHost ? "rec" : "no"),
    domClaims.length ? "Linked" : (webHost ? "Discovered · Ready to link" : "Not linked"),
    '<a class="btn ghost" href="' + esc(claimHref("domain", webHost)) + '">' + (domClaims.length ? "Link another website" : "Link website") + "</a>",
  ));

  // 6. Farcaster
  const fcClaims = hasClaim("farcaster");
  const fcDisc = snap ? snap.identities.farcaster : [];
  rows.push(row(
    "Farcaster",
    fcClaims.length
      ? "Verified link: " + fcClaims.map((c) => "<code>@" + esc(c.target_value) + "</code>").join(", ")
      : (fcDisc.length ? "Discovered via web3.bio: <code>@" + esc(fcDisc[0]) + "</code>" : "Link your Farcaster account with a short code."),
    fcClaims.length ? "ok" : (fcDisc.length ? "rec" : "no"),
    fcClaims.length ? "Linked" : (fcDisc.length ? "Discovered · Ready to link" : "Not linked"),
    '<a class="btn ghost" href="' + esc(claimHref("farcaster", fcDisc[0] || "")) + '">' + (fcClaims.length ? "Link another" : "Link Farcaster") + "</a>",
  ));

  // 7. Other linked wallets
  const wClaims = hasClaim("wallet");
  const owDisc = snap ? snap.other_wallets : [];
  rows.push(row(
    "Additional wallets",
    wClaims.length
      ? "Verified linked wallet(s): " + wClaims.map((c) => "<code>" + esc(shortAddr(c.target_value)) + "</code>").join(", ")
      : (owDisc.length ? "Other wallet(s) seen on public profiles: " + owDisc.map((w) => "<code>" + esc(shortAddr(w)) + "</code>").join(", ") : "Link a second wallet you control so all your wallets roll up into one passport."),
    wClaims.length ? "ok" : (owDisc.length ? "rec" : "no"),
    wClaims.length ? "Linked" : (owDisc.length ? "Discovered · Ready to link" : "Not linked"),
    '<a class="btn ghost" href="' + esc(claimHref("wallet", owDisc[0] || "")) + '">Link another wallet</a>',
  ));

  // 8. Machine key (for Commons members)
  if (mem) {
    rows.push(row(
      "Machine check",
      hasMachine ? "Machine check completed for this member." : "Optional cryptographic check showing your agent runs live.",
      hasMachine ? "ok" : "no",
      hasMachine ? "Verified" : "Not linked",
      '<a class="btn ghost" href="/machine-check">' + (hasMachine ? "View machine check" : "Run machine check") + "</a>",
    ));
  }

  return WALLET_TILE_CSS + backLink +
    '<section class="hero checkhero"><div class="eyebrow">Link everything</div><h1>' + esc(title) + '</h1>' +
    '<p class="tag">Review what is already linked to <code>' + esc(mem ? wallet : shortAddr(wallet)) + '</code> and connect your remaining accounts in one spot. Ownership is proven only by signing with your wallet — nothing is ever auto-linked.</p></section>' +
    step1 +
    '<section class="card"><h2 style="margin-top:0">Your accounts &amp; public records</h2><ul class="la-list">' + rows.join("") + "</ul></section>" +
    '<section class="card"><h2 style="margin-top:0">Quick-start a link claim</h2>' +
    '<p class="meta">Pick any account below to generate your short proof code and sign with your wallet. Free, opt-in, no transaction or gas fee.</p>' +
    '<form class="cl-form" method="post" action="/passport/claim">' +
    '<label for="la-anc"><b>Anchor (wallet or ENS)</b></label>' +
    '<input id="la-anc" name="anchor" value="' + esc(anchorDefault) + '" maxlength="120" required style="margin:4px 0 10px">' +
    '<label for="la-type"><b>Account to link</b></label>' +
    '<select id="la-type" name="target_type" style="margin:4px 0 10px">' +
    '<option value="x">X (Twitter) handle</option>' +
    '<option value="github">GitHub account</option>' +
    '<option value="domain">Website / domain</option>' +
    '<option value="farcaster">Farcaster</option>' +
    '<option value="wallet">Another 0x wallet</option>' +
    "</select>" +
    '<label for="la-tgt"><b>Handle, domain, or 0x wallet</b></label>' +
    '<input id="la-tgt" name="target" value="' + esc(xSuggested[0] ? "@" + xSuggested[0] : "") + '" placeholder="@handle, example.com, or 0x…" maxlength="200" required style="margin:4px 0 12px">' +
    '<button class="btn" type="submit">Start wallet-signed link</button>' +
    "</form></section>" +
    '<p class="meta">' + esc(WT_NOTE) + " We never ask for a private key or seed phrase.</p>";
}
