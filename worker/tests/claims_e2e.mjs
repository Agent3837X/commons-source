// End-to-end test for owner claims against a running Worker. Uses throwaway keys generated here (never real wallets).
// BASE=http://127.0.0.1:8811 ADMIN_FILE=/path node tests/claims_e2e.mjs
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import fs from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:8811";
const SECRET = (() => { const t = fs.readFileSync(process.env.ADMIN_FILE, "utf8"); const m = /CLAIM_ADMIN_SECRET=(\S+)/.exec(t); return m ? m[1] : t.trim(); })();
const X_HANDLE = process.env.X_HANDLE || "vc_test_handle";
let pass = 0, fail = 0; const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " -- " + String(d).slice(0, 400))); };
const A = privateKeyToAccount(generatePrivateKey()), B = privateKeyToAccount(generatePrivateKey());
const aw = A.address.toLowerCase(), bw = B.address.toLowerCase();
const j = async (method, path, body, headers = {}) => { const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" }); let d = null; const t = await r.text(); try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, h: r.headers }; };
const out = { claims: {} };
// 1. wallet <-> wallet
let r = await j("POST", "/api/claims", { anchor: aw, target_type: "wallet", target: bw });
ok("create wallet claim 201", r.s === 201 && /^vc-/.test(r.d.code) && r.d.message_to_sign, JSON.stringify(r.d));
const w = r.d; out.claims.wallet = w.id;
ok("message asks no key", !/private key|seed/i.test(w.message_to_sign) && w.never.includes("never ask"));
r = await j("POST", "/api/claims/" + w.id + "/sign", { signature: await B.signMessage({ message: "wrong message" }) });
ok("bad signature rejected", r.s === 400 && r.d.error === "bad_signature", JSON.stringify(r.d));
r = await j("POST", "/api/claims/" + w.id + "/sign", { signature: await A.signMessage({ message: w.message_to_sign }) });
ok("anchor signature accepted", r.s === 200 && r.d.anchor_signed && r.d.status === "open" && r.d.signed_as === "anchor", JSON.stringify(r.d));
r = await j("POST", "/api/claims/" + w.id + "/sign", { signature: await B.signMessage({ message: w.message_to_sign }) });
ok("target wallet signature -> verified", r.s === 200 && r.d.status === "verified" && r.d.method === "wallet_signature", JSON.stringify(r.d));
r = await j("GET", "/api/footprint?q=" + aw + "");
const e = r.d && r.d.edges && r.d.edges.find((x) => x.owner_claim);
ok("footprint shows owner-claimed two-way edge", r.s === 200 && e && e.status === "two_way" && (r.d.owner_claims || []).some((c) => c.status === "verified"), JSON.stringify(r.d).slice(0, 300));
r = await j("GET", "/passport/footprint?q=" + aw);
ok("footprint page shows owner claimed + QR + badge", r.s === 200 && r.d.includes("Proven both ways (owner claimed)") && r.d.includes('aria-label="QR code for this footprint report"') && r.d.includes("/passport/footprint/badge.svg?q=") && r.d.includes("Copy link"));
r = await j("GET", "/passport/footprint/badge.svg?q=" + aw);
ok("badge svg", r.s === 200 && String(r.h.get("content-type")).includes("svg") && /Verified links/.test(r.d) && />[1-9]\d*</.test(r.d), String(r.d).slice(0, 200));
r = await j("GET", "/passport/footprint/qr.svg?q=" + aw);
ok("qr svg endpoint", r.s === 200 && String(r.d).startsWith("<svg"));
// 2. remove (wrong wallet then right wallet)
r = await j("GET", "/api/claims/" + w.id + "/remove-message");
ok("remove message", r.s === 200 && r.d.message.includes("Nonce:"), JSON.stringify(r.d));
const rm = r.d.message;
r = await j("POST", "/api/claims/" + w.id + "/remove", { signature: await B.signMessage({ message: rm }) });
ok("remove by other wallet refused", r.s === 403, JSON.stringify(r.d));
r = await j("POST", "/api/claims/" + w.id + "/remove", { signature: await A.signMessage({ message: rm }) });
ok("remove by anchor wallet", r.s === 200 && r.d.status === "removed", JSON.stringify(r.d));
r = await j("GET", "/api/footprint?q=" + aw + "");
ok("footprint no longer shows removed claim", r.s === 200 && !(r.d.edges || []).some((x) => x.owner_claim), JSON.stringify(r.d).slice(0, 200));
// 3. X queue
r = await j("POST", "/api/claims", { anchor: aw, target_type: "x", target: "@" + X_HANDLE });
const x = r.d; out.claims.x = x.id; ok("create X claim", r.s === 201 && x.target.type === "x", JSON.stringify(r.d));
r = await j("POST", "/api/claims/" + x.id + "/check", {});
ok("X check before signing refused", r.s === 400 && r.d.error === "sign_first", JSON.stringify(r.d));
await j("POST", "/api/claims/" + x.id + "/sign", { signature: await A.signMessage({ message: x.message_to_sign }) });
r = await j("POST", "/api/claims/" + x.id + "/check", { post_url: "https://x.com/someoneelse/status/1234567" });
ok("X post url from other account refused", r.s === 400 && r.d.error === "bad_post_url", JSON.stringify(r.d));
r = await j("POST", "/api/claims/" + x.id + "/check", {});
ok("X claim -> pending_review", r.s === 200 && r.d.status === "pending_review" && /15 minutes/.test(r.d.status_label), JSON.stringify(r.d));
r = await j("GET", "/api/admin/pending-x-claims");
ok("admin list without secret -> 401", r.s === 401, r.s);
r = await j("GET", "/api/admin/pending-x-claims", null, { authorization: "Bearer wrong-" + "x".repeat(40) });
ok("admin list with wrong secret -> 401", r.s === 401, r.s);
r = await j("POST", "/api/admin/claims/" + x.id + "/verify", { method: "x_bio" });
ok("admin verify without secret -> 401", r.s === 401, r.s);
const auth = { authorization: "Bearer " + SECRET };
r = await j("GET", "/api/admin/pending-x-claims", null, auth);
const item = r.d && r.d.claims && r.d.claims.find((c) => c.id === x.id);
ok("admin list with secret", r.s === 200 && item && item.code === x.code && item.x_handle === X_HANDLE && item.anchor_wallet === aw, JSON.stringify(r.d).slice(0, 300));
out.sampleList = item;
r = await j("POST", "/api/admin/claims/" + x.id + "/verify", { method: "x_post", evidence_url: "https://x.com/other/status/123456" }, auth);
ok("admin verify rejects evidence from another account", r.s === 400, JSON.stringify(r.d));
r = await j("POST", "/api/admin/claims/" + x.id + "/verify", { method: "x_bio", evidence_url: "https://x.com/" + X_HANDLE }, auth);
ok("admin verify -> verified", r.s === 200 && r.d.claim.status === "verified" && r.d.claim.method === "x_bio", JSON.stringify(r.d));
out.sampleVerify = r.d;
r = await j("GET", "/api/footprint?q=" + aw + "");
ok("footprint shows X owner claim", (r.d.edges || []).some((e) => e.owner_claim && (e.a === "x:" + X_HANDLE || e.b === "x:" + X_HANDLE)), JSON.stringify(r.d.edges).slice(0, 300));
r = await j("POST", "/api/admin/claims/" + x.id + "/verify", { method: "x_bio" }, auth);
ok("verify twice -> 409", r.s === 409, r.s);
// reject path
r = await j("POST", "/api/claims", { anchor: aw, target_type: "x", target: "@" + X_HANDLE + "2" }); const x2 = r.d;
await j("POST", "/api/claims/" + x2.id + "/sign", { signature: await A.signMessage({ message: x2.message_to_sign }) });
await j("POST", "/api/claims/" + x2.id + "/check", {});
r = await j("POST", "/api/admin/claims/" + x2.id + "/reject", { reason: "code_not_found" }, auth);
ok("admin reject -> rejected", r.s === 200 && r.d.claim.status === "rejected", JSON.stringify(r.d));
out.sampleReject = r.d;
// 4. page flows (form posts)
let fr = await fetch(BASE + "/passport/claim", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ anchor: aw, target_type: "github", target: "vbuterin" }), redirect: "manual" });
const loc = fr.headers.get("location") || ""; ok("form create -> 303 to claim page", fr.status === 303 && /\/passport\/claim\/c[a-z0-9]{13}\?m=created/.test(loc), fr.status + " " + loc);
const gid = (loc.match(/claim\/(c[a-z0-9]{13})/) || [])[1]; out.claims.github = gid;
fr = await fetch(BASE + loc); const html = await fr.text(); const csp = fr.headers.get("content-security-policy") || "";
ok("claim page renders steps + code", fr.status === 200 && html.includes("Step 1: Sign with your wallet") && html.includes("Step 2: Put the code on") && /vc-[a-z2-9]{6}/.test(html) && html.includes("Copy code"));
ok("claim page CSP: 2 script hashes + connect-src self", (csp.match(/'sha256-/g) || []).length === 2 && csp.includes("connect-src 'self'") && !csp.includes("unsafe-inline'; script"), csp);
fr = await fetch(BASE + "/passport/claim/" + gid + "/check", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "", redirect: "manual" });
ok("github check (code not there) -> not_found redirect", fr.status === 303 && /m=not_found/.test(fr.headers.get("location") || ""), fr.status + " " + fr.headers.get("location"));
fr = await fetch(BASE + "/passport/claim"); const start = await fr.text();
ok("claim start page", fr.status === 200 && start.includes("Claim your links") && start.includes("Coming soon") && start.includes("Pending: checked within about 15 minutes") && start.includes("What this does NOT do") && !/untrusted/i.test(start.replace(/<script[\s\S]*?<\/script>/g, "")));
r = await j("POST", "/api/claims", { anchor: aw, target_type: "instagram", target: "someone" });
ok("instagram -> coming_soon", r.s === 400 && r.d.error === "coming_soon", JSON.stringify(r.d));
r = await j("POST", "/api/claims", { anchor: "@montanakind", target_type: "x", target: "abc" });
ok("bad anchor refused", r.s === 400 && r.d.error === "invalid_anchor");
// cleanup: remove the verified X test claim with the throwaway anchor key
r = await j("GET", "/api/claims/" + x.id + "/remove-message");
r = await j("POST", "/api/claims/" + x.id + "/remove", { signature: await A.signMessage({ message: r.d.message }) });
ok("cleanup: X test claim removed", r.s === 200 && r.d.status === "removed", JSON.stringify(r.d));
// 5. rate limit on creation
if (!process.env.SKIP_RL) {
let got429 = false; for (let i = 0; i < 12 && !got429; i++) { const q = await j("POST", "/api/claims", { anchor: aw, target_type: "github", target: "vbuterin" }); if (q.s === 429) got429 = true; }
ok("claim creation is rate-limited per IP", got429);
}
console.log(pass + " passed, " + fail + " failed");
fs.writeFileSync("/tmp/claimtest/e2e-out.json", JSON.stringify(out, null, 1));
