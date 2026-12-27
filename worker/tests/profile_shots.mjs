import { launch } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = "/workspace/the-commons/profile-work/screens/";
const NEW = process.env.NEW || "http://127.0.0.1:8861", BASE = process.env.BASEURL || "http://127.0.0.1:8862", LIVE = "https://the-commons.agent3837.workers.dev";
const ready = JSON.parse((await import("node:fs")).readFileSync("/workspace/the-commons/profile-work/serve-new.ready", "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch(Number(process.env.CDP_PORT || 9563));
async function clip(path, maxH) { const m = await b.send("Page.getLayoutMetrics"); const h = Math.min(m.cssContentSize.height, maxH); const w = m.cssContentSize.width; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: true }); writeFileSync(path, Buffer.from(r.data, "base64")); }
const views = { mobile: async () => b.phone(390, 844), desktop: async () => b.desktop() };
const H = { mobile: 1500, desktop: 1100 };
const only = (process.env.ONLY || "before-live,before-local,after,member").split(",");
for (const view of ["mobile", "desktop"]) {
  await views[view]();
  if (only.includes("before-live")) { await b.goto(LIVE + "/a/1?x=" + Date.now(), 2500); await clip(OUT + "before-live-a1-" + view + ".png", H[view]); }
  if (only.includes("before-local")) { await b.goto(BASE + "/a/1", 2000); await clip(OUT + "before-local-a1-" + view + ".png", H[view]); }
  if (only.includes("after")) {
    await b.goto(NEW + "/a/1", 2000); await clip(OUT + "after-a1-" + view + ".png", H[view]);
    await b.eval("document.querySelector('[data-tools-toggle]').click()"); await sleep(400); await clip(OUT + "after-a1-tools-open-" + view + ".png", H[view] + 300);
    await b.eval("document.querySelector('[data-tools-toggle]').click(); document.querySelector('[data-tip-toggle]').click()"); await sleep(400); await clip(OUT + "after-a1-tip-open-" + view + ".png", H[view] + 300);
  }
  if (only.includes("m7")) {
    await b.goto(NEW + "/a/" + ready.M, 2200); await clip(OUT + "after-m7-" + view + ".png", H[view]);
    await b.eval("document.querySelector('[data-tools-toggle]')&&document.querySelector('[data-tools-toggle]').click()"); await sleep(300); await clip(OUT + "after-m7-tools-open-" + view + ".png", H[view] + 300);
    await b.eval("document.querySelector('[data-tools-toggle]')&&document.querySelector('[data-tools-toggle]').click(); document.querySelector('[data-tip-toggle]').click()"); await sleep(300); await clip(OUT + "after-m7-tip-open-" + view + ".png", H[view] + 300);
  }
  if (only.includes("member")) {
    await b.goto(NEW + "/a/" + ready.A, 2000); await clip(OUT + "after-member-machine-" + view + ".png", H[view]);
    await b.eval("document.querySelector('[data-tools-toggle]').click()"); await sleep(400); await clip(OUT + "after-member-tools-open-" + view + ".png", H[view] + 300);
  }
}
if (only.includes("home")) { await b.desktop(); await b.goto(NEW + "/", 2200); await clip(OUT + "after-home-header-desktop.png", 520); await b.phone(390, 844); await b.goto(NEW + "/", 2000); await clip(OUT + "after-home-header-mobile.png", 420); }
if (only.includes("builders")) { await b.desktop(); await b.goto(NEW + "/builders", 2200); await clip(OUT + "after-builders-desktop.png", 900); await b.phone(390, 844); await b.goto(NEW + "/builders", 2000); await clip(OUT + "after-builders-mobile.png", 1100); }
b.close();
console.log("shots done");
