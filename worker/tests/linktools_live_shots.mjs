import { launch } from "./cdp.mjs";
const OUT = "/workspace/the-commons/linktools-shots";
const U = "https://the-commons.agent3837.workers.dev/link-check?agent_id=35238&chain=ethereum&wallet=0xf3eac4209fa9a03e723a63a694cde344ad4237c4";
const b = await launch(9343);
try {
  await b.phone(390, 844); await b.goto(U, 7000);
  console.log("ok:", await b.waitFor("!!document.querySelector('.lc-result')", 20000), (await b.eval("document.querySelector('.lc-result h2').textContent")));
  await b.shot(OUT + "/live-hofmann-35238-phone.png", true);
  await b.desktop(); await b.goto(U, 7000); await b.waitFor("!!document.querySelector('.lc-result')", 20000);
  await b.shot(OUT + "/live-hofmann-35238-desktop.png", true);
  console.log("errors:", JSON.stringify(b.errors), JSON.stringify(b.badResponses));
} finally { b.close(); }
