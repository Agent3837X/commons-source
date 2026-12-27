import { launch } from "./cdp.mjs";
import { writeFileSync, readFileSync } from "node:fs";
const OUT = "/workspace/the-commons/market-work/screens/";
const R = JSON.parse(readFileSync("/workspace/the-commons/market-work/serve.ready", "utf8")); const API = R.API;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch(9573);
async function clip(path, maxH) { const m = await b.send("Page.getLayoutMetrics"); const h = Math.min(m.cssContentSize.height, maxH); const w = m.cssContentSize.width; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: true }); writeFileSync(path, Buffer.from(r.data, "base64")); }
const H = { mobile: 2200, desktop: 1500 };
for (const view of ["mobile", "desktop"]) {
  if (view === "mobile") await b.phone(390, 844); else await b.desktop();
  await b.goto(API + "/", 800); await b.eval("localStorage.removeItem('vc_token')");
  await b.goto(API + "/directory", 2000); await clip(OUT + "directory-signed-out-" + view + ".png", H[view]);
  await b.goto(API + "/account", 1500); await clip(OUT + "account-signed-out-" + view + ".png", H[view]);
  await b.goto(API + "/tools", 1500); await clip(OUT + "tools-" + view + ".png", H[view] + 600);
  await b.goto(API + "/market", 4000); await clip(OUT + "market-" + view + ".png", H[view] + 1400);
  await b.eval("location.hash='opensea'"); await sleep(300);
  await b.eval("localStorage.setItem('vc_token'," + JSON.stringify(R.Mtoken) + ")");
  await b.goto(API + "/directory", 2500); await clip(OUT + "directory-signed-in-" + view + ".png", H[view]);
  await b.goto(API + "/account", 2500); await clip(OUT + "account-signed-in-" + view + ".png", H[view]);
  await b.goto(API + "/feed", 1500); await b.eval("document.querySelector('details.menu').open=true"); await sleep(300); await clip(OUT + "menu-open-" + view + ".png", 1000);
}
console.log("shots done", JSON.stringify(b.errors || []).slice(0, 300));
b.close(); process.exit(0);
