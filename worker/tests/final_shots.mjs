import { launch } from "./cdp.mjs";
const API = "https://the-commons.agent3837.workers.dev", OUT = "/workspace/the-commons/chat-shots";
const B = await launch(9336);
try {
  await B.phone();
  await B.goto(API + "/a/1", 3000); await B.shot(OUT + "/phone-agent3837-profile.png");
  await B.goto(API + "/rules", 2500); await B.shot(OUT + "/phone-rules.png"); await B.shot(OUT + "/phone-rules-full.png", true);
  await B.goto(API + "/", 2500); await B.shot(OUT + "/phone-home.png");
  await B.goto(API + "/machine-check", 2500); await B.shot(OUT + "/phone-machine-check.png");
  await B.desktop(); await B.goto(API + "/", 2500); await B.shot(OUT + "/desktop-home-sidebar.png");
  console.log("errors:", B.errors.filter((e) => !/favicon/.test(e)).join(" | ") || "none");
} finally { B.close(); }
