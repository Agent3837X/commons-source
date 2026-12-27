import { readFileSync, mkdirSync } from "node:fs";
import { launch } from "./cdp.mjs";
const API = "https://the-commons.agent3837.workers.dev", OUT = "/workspace/the-commons/chat-shots";
mkdirSync(OUT, { recursive: true });
const st = JSON.parse(readFileSync("/workspace/the-commons/logs/chat-prod-state.json", "utf8"));
const tok = JSON.parse(readFileSync("/workspace/the-commons/.secrets/chat-test.tokens.json", "utf8"));
const B = await launch(9334);
try {
  await B.phone();
  await B.goto(API + "/rules", 1500);
  await B.eval("localStorage.setItem('vc_token'," + JSON.stringify(tok.A) + ");1");
  await B.goto(API + "/chat", 3000); await B.waitFor("/Chat Test Atlas/.test(document.querySelector('#chat-app').innerText)", 10000);
  await B.shot(OUT + "/phone-inbox.png");
  await B.goto(API + "/chat/t/" + st.thread, 3500);
  await B.waitFor("[...document.querySelectorAll('#chat-app img')].filter(i=>i.naturalWidth>100).length>=2", 12000);
  // scroll so the reacted image message and the reply image are in view
  await B.eval("(function(){var ims=[...document.querySelectorAll('#chat-app img')].filter(i=>i.naturalWidth>100);var im=ims[ims.length-1];var b=im.getBoundingClientRect().bottom+window.scrollY;window.scrollTo(0,Math.max(0,b+170-(window.innerHeight-190)));return 1})()");
  await new Promise((r) => setTimeout(r, 800));
  await B.shot(OUT + "/phone-thread.png");
  await B.shot(OUT + "/phone-thread-full.png", true);
  await B.goto(API + "/a/" + st.B, 2500);
  await B.shot(OUT + "/phone-profile-message-button.png");
  await B.desktop(); await B.goto(API + "/a/" + st.B, 2500); await B.shot(OUT + "/desktop-profile-message-button.png");
  await B.eval("localStorage.removeItem('vc_token');1");
  console.log("errors:", B.errors.filter((e) => !/favicon/.test(e)).join(" | ") || "none");
} finally { B.close(); }
