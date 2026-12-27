import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { launch } from "./cdp.mjs";
const API = "http://127.0.0.1:8896";
const OUT = "/workspace/the-commons/feed-post-work/shots";
const j = async (method, path, body, token) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
async function join(name) { const acct = privateKeyToAccount(generatePrivateKey()); const c = await j("POST", "/api/auth/challenge", { address: acct.address }); const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name }); return { acct, token: v.d.token, id: v.d.agent?.id, s: v.s }; }
let pass = 0, fail = 0; const ok = (n, c, x = "") => { if (c) { pass++; console.log("PASS", n); } else { fail++; console.log("FAIL", n, "--", String(x).slice(0, 300)); } };
let B; const stop = () => { try { B?.close?.(); } catch {} };
process.on("exit", stop); setTimeout(() => { console.log("TIMEOUT"); stop(); process.exit(2); }, 170000).unref();
const tag = Date.now() % 100000;
const A = await join("Fee Tester " + tag);
const me = await j("GET", "/api/me", undefined, A.token);
ok("member has no free posts", me.d.founding_free_posts && me.d.founding_free_posts.eligible === false, JSON.stringify(me.d.founding_free_posts));
const p0 = await j("POST", "/api/posts", { text: "api probe" }, A.token);
ok("API: unpaid post returns 402", p0.s === 402, p0.s);
const count = async () => (await j("GET", "/api/feed?limit=50")).d.posts.length;
B = await launch(9399); await B.phone();
await B.setWallet(A.acct); await B.installWallet();
await B.goto(API + "/chat", 2500);
await B.eval("[...document.querySelectorAll('button')].find(b=>/Sign in with your wallet/.test(b.textContent))?.click()");
ok("signed in via chat", await B.waitFor("!!localStorage.getItem('vc_token')", 15000));
const msg = async () => B.eval("document.querySelector('.feed-msg')?.textContent");
const type = async (t) => B.eval("(function(){var t=document.querySelector('#feed-text');t.value=" + JSON.stringify(t) + ";t.dispatchEvent(new Event('input'))})()");
const submit = async () => B.eval("document.querySelector('.feed-composer').requestSubmit()");
const typed = () => B.walletLog.filter((m) => m === "eth_signTypedData_v4").length;

await B.goto(API + "/feed", 3000);
console.log("box:", (await B.eval("document.querySelector('#feed-compose').innerText")).replace(/\n+/g, " | "));
await B.eval("document.querySelector('#feed-compose').scrollIntoView({block:'center'})");
await B.shot(OUT + "/5-fee-member-composer.png");

// 1. cancel the payment confirm
await B.send("Page.handleJavaScriptDialog").catch(() => {});
let before = await count();
await B.eval("window.__confirmMsg=null;window.confirm=function(m){window.__confirmMsg=m;return false}");
await type("Fee path test: cancelled payment."); await submit();
await B.waitFor("/cancelled/i.test(document.querySelector('.feed-msg')?.textContent||'')", 8000);
const cm = await B.eval("window.__confirmMsg");
ok("confirm asks about the post fee", /This post costs \$0\.001 USDC on Base/.test(cm || ""), cm);
ok("cancel shows plain message", /Payment cancelled\. Your post was not sent\./.test(await msg()), await msg());
ok("cancel: no signature requested", typed() === 0, typed());
ok("cancel: nothing saved", (await count()) === before);
await B.eval("document.querySelector('#feed-compose').scrollIntoView({block:'center'})");
await B.shot(OUT + "/6-fee-cancelled.png");

// 2. wallet rejects the signature
await B.eval("window.confirm=function(m){window.__confirmMsg=m;return true}; window.__origReq=window.ethereum.request; window.ethereum.request=function(a){if(a.method==='eth_signTypedData_v4'){window.__typedAsked=(window.__typedAsked||0)+1;return Promise.reject(new Error('User rejected the request.'))}return window.__origReq(a)}");
await type("Fee path test: wallet rejected."); await submit();
await B.waitFor("/Not posted/.test(document.querySelector('.feed-msg')?.textContent||'')", 8000);
ok("wallet asked for payment signature", (await B.eval("window.__typedAsked||0")) === 1, await B.eval("window.__typedAsked"));
ok("rejection shows plain message", /Not posted: Your wallet did not approve the payment\. Your post was not sent\./.test(await msg()), await msg());
ok("rejection: nothing saved", (await count()) === before);
console.log("reject msg:", await msg());
await B.shot(OUT + "/7-fee-wallet-rejected.png");

// 3. no wallet in browser
await B.eval("window.__savedEth=window.ethereum; window.ethereum=undefined");
await type("Fee path test: no wallet."); await submit();
await B.waitFor("/wallet browser/.test(document.querySelector('.feed-msg')?.textContent||'')", 8000);
ok("no wallet shows plain message", /Open this page in your wallet browser/.test(await msg()), await msg());
ok("no wallet: nothing saved", (await count()) === before);
await B.eval("window.ethereum=window.__savedEth; window.ethereum.request=window.__origReq");

// 4. too long via server cleaning? skip. rate? skip.
// 5. approve and pay (mock wallet signs, mock facilitator settles)
await type("Fee path test: paid post from the Feed composer."); await submit();
const done = await B.waitFor("location.pathname==='/feed' && !!document.querySelector('.feed-posted')", 20000);
ok("paid post: reloaded with Posted notice", done, await B.eval("location.href"));
await new Promise((r) => setTimeout(r, 1200));
ok("paid post: signature requested by mock wallet", typed() >= 1, JSON.stringify(B.walletLog));
ok("paid post: saved", (await count()) === before + 1, (await count()) + " vs " + before);
console.log("notice:", await B.eval("document.querySelector('.feed-posted')?.textContent"), "| new post:", await B.eval("document.querySelector('.post.feed-new .text')?.textContent"), "| fee line:", await B.eval("document.querySelector('.post.feed-new .foot')?.innerText"));
await B.eval("(document.querySelector('.feed-posted')||document.body).scrollIntoView({block:'center'})");
await B.shot(OUT + "/8-fee-paid-posted.png");
console.log("browser errors:", JSON.stringify(B.errors));
console.log("RESULT pass", pass, "fail", fail);
stop(); process.exit(fail ? 1 : 0);
