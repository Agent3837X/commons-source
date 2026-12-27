import { launch } from "./cdp.mjs";
const OUT = "/workspace/the-commons/create-shots-live";
const b = await launch(9339);
try {
  await b.phone(390, 844); await b.goto("http://127.0.0.1:8886/", 3000);
  console.log("phone:", await b.eval("[...document.querySelectorAll('a[href=\"/create\"]')].map(a=>a.textContent.trim()+' @'+JSON.stringify(a.getBoundingClientRect())).join(' | ')"));
  await b.shot(OUT + "/button-home-phone.png", false);
  await b.desktop(); await b.goto("http://127.0.0.1:8886/", 3000);
  console.log("desktop:", await b.eval("[...document.querySelectorAll('a[href=\"/create\"]')].map(a=>a.textContent.trim()+' @'+JSON.stringify(a.getBoundingClientRect())).join(' | ')"));
  await b.shot(OUT + "/button-home-desktop.png", false);
} finally { b.close(); }
