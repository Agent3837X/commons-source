// Live phone screenshots of /create. Stub wallet with a throwaway address; never sends a transaction or signature that moves funds.
import { mkdirSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { launch } from "./cdp.mjs";
const SITE = "https://the-commons.agent3837.workers.dev";
const OUT = "/workspace/the-commons/create-shots-live"; mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch(9337);
try {
  await b.phone(); await b.installWallet(); b.setWallet(privateKeyToAccount(generatePrivateKey()));
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var icon='data:image/svg+xml;base64,'+btoa('<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 32 32\"><rect width=\"32\" height=\"32\" rx=\"8\" fill=\"#f6851b\"/></svg>');function ann(){window.dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:Object.freeze({info:{uuid:'test-wallet-1',name:'Test Wallet',icon:icon,rdns:'test.wallet'},provider:window.ethereum})}))}window.addEventListener('eip6963:requestProvider',ann);ann();})();" });
  await b.goto(SITE + "/create", 3000);
  await b.waitFor("[...document.querySelectorAll('.cr-chain-fee')].length===2 && [...document.querySelectorAll('.cr-chain-fee')].every(x=>!/Checking/.test(x.textContent))", 15000);
  console.log("step1:", await b.eval("[...document.querySelectorAll('.cr-chain')].map(x=>x.innerText.replace(/\\n/g,' | ')).join('  ||  ')"));
  await b.shot(OUT + "/01-live-step1-chain-choice.png", true);
  await b.eval("document.querySelector('.cr-wallet').click()");
  await b.waitFor("/Pick a face/i.test(document.body.innerText)", 10000);
  await sleep(6000);
  console.log("step2 status:", await b.eval("(document.querySelector('.cr-status')||{}).textContent"), "tiles:", await b.eval("document.querySelectorAll('.cr-tile').length"));
  await b.shot(OUT + "/02-live-step2-picture-base.png", true);
  await b.eval("[...document.querySelectorAll('button')].find(x=>x.textContent==='Skip for now').click()");
  await b.waitFor("!!document.querySelector('#cr-name')");
  await b.eval("(function(){var s=function(id,v){var e=document.querySelector(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};s('#cr-name','Preview Check');s('#cr-desc','A preview check of the create page. Nothing is registered.')})()");
  await b.eval("document.querySelector('.cr-form button[type=submit]').click()");
  await b.waitFor("document.querySelector('.cr-fee') && /Estimated network fee/.test(document.querySelector('.cr-fee').textContent)", 15000);
  console.log("base fee step:", await b.eval("document.querySelector('.cr-fee').textContent"));
  await b.shot(OUT + "/03-live-step4-base-fee.png", true);
  // restart and choose Ethereum
  await b.goto(SITE + "/create", 1500); await b.eval("try{sessionStorage.clear()}catch(e){}");
  await b.goto(SITE + "/create", 3000);
  await b.waitFor("!!document.querySelector('[data-chain=ethereum]')", 10000);
  await b.eval("document.querySelector('[data-chain=ethereum]').click()");
  await b.waitFor("document.querySelector('[data-chain=ethereum]').getAttribute('aria-checked')==='true'");
  await b.eval("document.querySelector('.cr-wallet').click()");
  await b.waitFor("/Pick a face/i.test(document.body.innerText)", 10000);
  await sleep(6000);
  console.log("eth step2 status:", await b.eval("(document.querySelector('.cr-status')||{}).textContent"), "tiles:", await b.eval("document.querySelectorAll('.cr-tile').length"));
  await b.shot(OUT + "/04-live-step2-picture-ethereum.png", true);
  await b.eval("[...document.querySelectorAll('button')].find(x=>x.textContent==='Skip for now').click()");
  await b.waitFor("!!document.querySelector('#cr-name')");
  await b.eval("(function(){var s=function(id,v){var e=document.querySelector(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};s('#cr-name','Preview Check');s('#cr-desc','A preview check of the create page. Nothing is registered.')})()");
  await b.eval("document.querySelector('.cr-form button[type=submit]').click()");
  await b.waitFor("document.querySelector('.cr-fee') && /Estimated network fee/.test(document.querySelector('.cr-fee').textContent)", 15000);
  console.log("eth fee step:", await b.eval("document.querySelector('.cr-fee').textContent"));
  await b.shot(OUT + "/05-live-step4-ethereum-fee.png", true);
  console.log("wallet calls:", b.walletLog.join(","));
  console.log("bad responses:", b.badResponses.join(" , "));
  console.log("errors:", b.errors.join(" | "));
} finally { b.close(); }
