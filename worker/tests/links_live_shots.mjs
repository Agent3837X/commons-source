import { launch } from "./cdp.mjs";
const OUT = "/workspace/the-commons/links-live-shots";
import { mkdirSync } from "node:fs"; mkdirSync(OUT, { recursive: true });
const B = "https://the-commons.agent3837.workers.dev";
const b = await launch(9345);
try {
  await b.phone(390, 844); await b.goto(B + "/", 4000);
  console.log("home create:", await b.eval("[...document.querySelectorAll('a[href=\"/create\"]')].map(a=>a.textContent.trim()+' '+JSON.stringify(a.getBoundingClientRect())).join(' | ')"));
  console.log("home link-check nav:", await b.eval("[...document.querySelectorAll('a[href=\"/link-check\"]')].map(a=>a.textContent.trim()).join(' | ')"));
  await b.shot(OUT + "/home-create-button-phone.png", false);
  await b.desktop(); await b.goto(B + "/", 4000); await b.shot(OUT + "/home-create-button-desktop.png", false);
  await b.phone(390, 844);
  await b.goto(B + "/link-check?agent_id=35238&chain=ethereum&wallet=0xf3eac4209fa9a03e723a63a694cde344ad4237c4", 7000);
  console.log("checker:", await b.waitFor("!!document.querySelector('.lc-result')", 25000), await b.eval("document.querySelector('.lc-result h2')?.textContent"));
  console.log("page mentions controller addr:", await b.eval("/866F|2fdf/i.test(document.body.innerText)"));
  await b.shot(OUT + "/hofmann-35238-checker-phone.png", true);
  console.log("errors:", JSON.stringify(b.errors), JSON.stringify(b.badResponses));
} finally { b.close(); }
