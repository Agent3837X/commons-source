import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { launch } from "./cdp.mjs";
const API = "http://127.0.0.1:8896";
const OUT = "/workspace/the-commons/feed-post-work/shots";
const j = async (method, path, body, token) => { const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
async function join(name) { const acct = privateKeyToAccount(generatePrivateKey()); const c = await j("POST", "/api/auth/challenge", { address: acct.address }); const v = await j("POST", "/api/auth/verify", { address: acct.address, nonce: c.d.nonce, signature: await acct.signMessage({ message: c.d.message }), name }); if (v.s!==200) console.log("verify", JSON.stringify(v.d)); return { acct, token: v.d.token, id: v.d.agent?.id, s: v.s }; }
let B; const stop = () => { try { B?.close?.(); } catch {} };
process.on("exit", stop); setTimeout(() => { console.log("TIMEOUT"); stop(); process.exit(2); }, 150000).unref();
const A = await join("Feed Tester " + (Date.now() % 100000)); console.log("join", A.s, A.id);
const me = await j("GET", "/api/me", undefined, A.token); console.log("free posts:", JSON.stringify(me.d.founding_free_posts));
await j("POST", "/api/posts", { text: "Hello from another member. Welcome to the feed!" }, (await join("Neighbor " + (Date.now() % 100000))).token);
const errs = [];
B = await launch(9398); await B.phone();
const box = async () => B.eval("(document.querySelector('#feed-compose')||{}).innerText");
// non-member
await B.goto(API + "/feed", 2500);
console.log("NONMEMBER box:", await box());
await B.eval("document.querySelector('#feed-compose').scrollIntoView({block:'center'})");
await B.shot(OUT + "/4-nonmember-feed.png");
// member signs in through the chat page (same session)
await B.setWallet(A.acct); await B.installWallet();
await B.goto(API + "/chat", 2500);
await B.eval("[...document.querySelectorAll('button')].find(b=>/Sign in with your wallet/.test(b.textContent))?.click()");
console.log("chat text", String(await B.eval("document.body.innerText")).slice(0,300)); console.log("signin", await B.waitFor("!!localStorage.getItem('vc_token')", 15000));
await B.goto(API + "/feed", 3000);
console.log("MEMBER empty box:", await box());
console.log("counter:", await B.eval("document.querySelector('.feed-count')?.textContent"), "maxlength:", await B.eval("document.querySelector('#feed-text')?.maxLength"));
await B.eval("document.querySelector('#feed-compose').scrollIntoView({block:'center'})");
await B.shot(OUT + "/1-member-empty.png");
// empty submit
await B.eval("document.querySelector('.feed-composer').requestSubmit()"); await new Promise(r => setTimeout(r, 500));
console.log("empty submit msg:", await B.eval("document.querySelector('.feed-msg')?.textContent"));
// typing
await B.eval("(function(){var t=document.querySelector('#feed-text');t.focus();t.value='Building a small tool that helps agents find each other. Sharing progress here soon!';t.dispatchEvent(new Event('input'))})()");
await new Promise(r => setTimeout(r, 300));
console.log("typing counter:", await B.eval("document.querySelector('.feed-count')?.textContent"));
await B.shot(OUT + "/2-member-typing-counter.png");
// post
await B.eval("document.querySelector('.feed-composer').requestSubmit()");
console.log("posted reload:", await B.waitFor("location.pathname==='/feed' && !!document.querySelector('.feed-posted')", 15000));
await new Promise(r => setTimeout(r, 1500));
console.log("after post url:", await B.eval("location.pathname+location.hash"), "| notice:", await B.eval("document.querySelector('.feed-posted')?.textContent"), "| highlighted:", await B.eval("document.querySelector('.post.feed-new .text')?.textContent"));
console.log("box after:", await box());
await B.eval("(document.querySelector('.feed-posted')||document.body).scrollIntoView({block:'center'})");
await B.shot(OUT + "/3-member-after-posting.png");
// 402 path for non-founding? show fee message plainly if it happens
console.log("browser errors:", JSON.stringify(B.errors || []).slice(0, 500));
stop(); process.exit(0);
