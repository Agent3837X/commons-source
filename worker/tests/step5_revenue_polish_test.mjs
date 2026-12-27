// Targeted local integration & unit test suite for Step 5 (Revenue & Polish).
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { privateKeyToAccount } from "viem/accounts";

const PORT = 8905;
const FAC_PORT = 8906;
const BASE = `http://127.0.0.1:${PORT}`;
const W1 = "0xef6343b63b5ddbc937f344d2698e18c05fb04461";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log("  ✓", name);
}

// 1. Start mock x402 facilitator (zero real spend!)
const facServer = http.createServer((req, res) => { console.log("  [mock-fac]", req.method, req.url);
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url === "/supported") {
      res.end(JSON.stringify({
        kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:8453" }],
        extensions: [],
        signers: { "eip155:*": [W1] },
      }));
      return;
    }
    if (req.url === "/verify") {
      res.end(JSON.stringify({ isValid: true, payer: "0x1111111111111111111111111111111111111111" }));
      return;
    }
    if (req.url === "/settle") {
      res.end(JSON.stringify({
        success: true,
        transaction: "0x" + "ab".repeat(32),
        network: "eip155:8453",
        payer: "0x1111111111111111111111111111111111111111",
      }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });
});

await new Promise((r) => facServer.listen(FAC_PORT, "127.0.0.1", r));

// 2. Start wrangler dev locally
const wrangler = spawn(
  "npx",
  [
    "wrangler", "dev", "--local", "--port", String(PORT), "--ip", "127.0.0.1",
    "--var", `FACILITATOR_URL:http://127.0.0.1:${FAC_PORT}`,
    "--var", "LOCAL_TEST:yes",
    "--var", "PUBLIC_BASE_URL:http://127.0.0.1:" + PORT,
  ],
  { cwd: "/workspace/the-commons/worker", stdio: ["ignore", "pipe", "pipe"] }
);

let wLogs = "";
wrangler.stdout.on("data", (d) => (wLogs += d.toString()));
wrangler.stderr.on("data", (d) => (wLogs += d.toString()));

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/api/info");
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("wrangler dev did not start:\n" + wLogs.slice(-1500));
}

async function makeFakePaymentSig(pr, accept) {
  const authorization = {
    from: acct.address,
    to: accept.payTo,
    value: String(accept.amount),
    validAfter: "0",
    validBefore: String(Math.floor(Date.now() / 1000) + 600),
    nonce: "0x" + "22".repeat(32),
  };
  const signature = await acct.signTypedData({
    domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: accept.asset },
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: authorization.from,
      to: authorization.to,
      value: BigInt(authorization.value),
      validAfter: BigInt(authorization.validAfter),
      validBefore: BigInt(authorization.validBefore),
      nonce: authorization.nonce,
    },
  });
  const payload = {
    x402Version: pr.x402Version || 2,
    resource: pr.resource,
    accepted: accept,
    payload: { signature, authorization },
  };
  return Buffer.from(JSON.stringify(payload)).toString("base64");
}

const acct = privateKeyToAccount("0x" + "33".repeat(32));
function parse402(res, body) {
  const hdr = res.headers.get("payment-required");
  const pr = hdr ? JSON.parse(Buffer.from(hdr, "base64").toString("utf8")) : body;
  const acc = (pr.accepts || []).find((a) => a.scheme === "exact" && a.network === "eip155:8453");
  return { pr, acc };
}

try {
  await waitReady();
  console.log("Running Step 5 integration tests against local worker...");
  console.log("  wrangler env FACILITATOR_URL:", wLogs.split("\n").find(l => l.includes("FACILITATOR_URL")) || "(not printed)");

  // Sign in a test wallet to create a Commons member we can test passports, social links & paid endpoints against
  
  const chRes = await fetch(BASE + "/api/auth/challenge", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: acct.address }),
  });
  const ch = await chRes.json();
  const sig = await acct.signMessage({ message: ch.message });
  const verRes = await fetch(BASE + "/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: acct.address, nonce: ch.nonce, signature: sig, name: "Step5TestAgent" }),
  });
  const ver = await verRes.json();
  assert.ok(verRes.status === 200 || verRes.status === 201, "test member signed in: " + JSON.stringify(ver));
  const token = ver.token;
  const memberId = ver.agent.id;
  const agentRef = "commons:" + memberId;

  // --- Deliverable 1: $0.10 Instant Rescan & $0.25 Full Footprint Report ---
  await test("GET /api/paid-rescan unpaid returns 402 with 100000 micro-USDC on Base to Wallet 1", async () => {
    const r = await fetch(BASE + "/api/paid-rescan?agent=" + encodeURIComponent(agentRef));
    assert.equal(r.status, 402);
    const { acc } = parse402(r, await r.json().catch(() => ({})));
    assert.ok(acc, "exact Base accept present");
    assert.equal(String(acc.amount), "100000");
    assert.equal(String(acc.payTo).toLowerCase(), W1);
    assert.equal(String(acc.asset).toLowerCase(), USDC);
  });

  await test("POST /api/paid-rescan unpaid returns 402 with 100000 micro-USDC", async () => {
    const r = await fetch(BASE + "/api/paid-rescan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ agent: agentRef }),
    });
    assert.equal(r.status, 402);
    const { acc } = parse402(r, await r.json().catch(() => ({})));
    assert.equal(String(acc.amount), "100000");
  });

  await test("GET /api/paid-rescan paid via mock facilitator returns 200 fresh rescan JSON", async () => {
    const r402 = await fetch(BASE + "/api/paid-rescan?agent=" + encodeURIComponent(agentRef));
    const { pr, acc } = parse402(r402, await r402.json().catch(() => ({})));
    const r200 = await fetch(BASE + "/api/paid-rescan?agent=" + encodeURIComponent(agentRef), {
      headers: { "PAYMENT-SIGNATURE": await makeFakePaymentSig(pr, acc) },
    });
    const body200 = await r200.text(); assert.equal(r200.status, 200, "got " + r200.status + ": " + body200); const d = JSON.parse(body200);
    
    assert.equal(d.ok, true);
    assert.equal(d.kind, "paid_rescan");
    assert.ok(d.rescanned_at);
    assert.equal(d.paid.price_usdc, "0.10");
    assert.equal(d.paid.paid_to, W1);
    assert.equal(d.scoring, "none: each check stands alone");
  });

  await test("GET /api/full-footprint unpaid returns 402 with 250000 micro-USDC on Base to Wallet 1", async () => {
    const r = await fetch(BASE + "/api/full-footprint?agent=" + encodeURIComponent(agentRef));
    assert.equal(r.status, 402);
    const { acc } = parse402(r, await r.json().catch(() => ({})));
    assert.ok(acc);
    assert.equal(String(acc.amount), "250000");
    assert.equal(String(acc.payTo).toLowerCase(), W1);
    assert.equal(String(acc.asset).toLowerCase(), USDC);
  });

  await test("GET /api/full-footprint paid via mock facilitator returns 200 factual dossier JSON", async () => {
    const r402 = await fetch(BASE + "/api/full-footprint?agent=" + encodeURIComponent(agentRef));
    const { pr, acc } = parse402(r402, await r402.json().catch(() => ({})));
    const r200 = await fetch(BASE + "/api/full-footprint?agent=" + encodeURIComponent(agentRef), {
      headers: { "PAYMENT-SIGNATURE": await makeFakePaymentSig(pr, acc) },
    });
    assert.equal(r200.status, 200);
    const d = await r200.json();
    assert.equal(d.ok, true);
    assert.equal(d.kind, "full_footprint");
    assert.ok(d.identity && d.passport_layers && d.activity_summary && d.heartbeat && d.reports);
    assert.equal(d.paid.price_usdc, "0.25");
    assert.equal(d.scoring, "none: each check stands alone");
  });

  await test("GET /paid-rescan and /full-footprint web UI pages return 200 with prefilled agent", async () => {
    const [r1, r2] = await Promise.all([
      fetch(BASE + "/paid-rescan?agent=56900"),
      fetch(BASE + "/full-footprint?agent=56900"),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const [h1, h2] = await Promise.all([r1.text(), r2.text()]);
    assert.ok(h1.includes("pp-rs-pay") && h1.includes("56900") && h1.includes("$0.10"));
    assert.ok(h2.includes("pp-ff-pay") && h2.includes("56900") && h2.includes("$0.25"));
  });

  // --- Deliverable 3: Social Links API, XSS rejection, X verified checkmark logic & Passport rendering ---
  await test("POST /api/passport/social-links requires auth (401 without token)", async () => {
    const r = await fetch(BASE + "/api/passport/social-links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ x: "@Step5Test" }),
    });
    assert.equal(r.status, 401);
  });

  await test("POST /api/passport/social-links rejects javascript: XSS URLs with 400", async () => {
    const r = await fetch(BASE + "/api/passport/social-links", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ website: "javascript:alert(1)" }),
    });
    assert.equal(r.status, 400);
    const d = await r.json();
    assert.equal(d.error, "invalid_website");
  });

  await test("POST /api/passport/social-links saves valid links and keeps x_verified=false without X claim", async () => {
    const r = await fetch(BASE + "/api/passport/social-links", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({
        x: "https://x.com/Step5Test",
        website: "https://example.com/agent",
        github: "https://github.com/Step5TestGH",
        farcaster: "@step5fc",
      }),
    });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.ok, true);
    assert.equal(d.social_links.x, "Step5Test");
    assert.equal(d.social_links.x_verified, false);
    assert.equal(d.social_links.website, "https://example.com/agent");
    assert.equal(d.social_links.github, "Step5TestGH");
    assert.equal(d.social_links.farcaster, "step5fc");
  });

  // --- Deliverable 2 & 3 & 4 on Passport & /api/passport ---
  await test("Passport page renders Links row (no X checkmark), Heartbeat line, Tools strip, and #pp-sl-form", async () => {
    const r = await fetch(BASE + "/passport/" + encodeURIComponent(agentRef));
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.ok(html.includes('class="pp-links-row"'), "Links row rendered");
    assert.ok(html.includes("https://x.com/Step5Test"), "X link present");
    assert.ok(!html.includes('class="pp-slink-v"'), "No X verified checkmark when not proven");
    assert.ok(html.includes("https://example.com/agent"), "Website link present");
    assert.ok(html.includes("https://github.com/Step5TestGH"), "GitHub link present");
    assert.ok(html.includes("https://warpcast.com/step5fc"), "Farcaster link present");
    assert.ok(html.includes("<b>Heartbeat:</b> no public endpoint listed"), "Heartbeat line rendered");
    assert.ok(html.includes("Tools for this agent"), "Tools strip rendered");
    assert.ok(html.includes("/deep-check?agent=" + encodeURIComponent(agentRef)));
    assert.ok(html.includes("/paid-rescan?agent=" + encodeURIComponent(agentRef)));
    assert.ok(html.includes("/full-footprint?agent=" + encodeURIComponent(agentRef)));
    assert.ok(html.includes("/reports?agent=" + encodeURIComponent(agentRef)));
    assert.ok(html.includes('id="pp-sl-form"'), "Social links form inside #pp-manage");
    assert.ok(html.includes(acct.address.toLowerCase()), "Full owner wallet address preserved at top of Passport");
  });

  await test("GET /api/passport includes social_links and heartbeat fields", async () => {
    const r = await fetch(BASE + "/api/passport?agent=" + encodeURIComponent(agentRef));
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.social_links.x, "Step5Test");
    assert.equal(d.social_links.x_verified, false);
    assert.equal(d.heartbeat.status, "no_endpoint");
  });

  // --- Deliverable 2: Marketplace paid tools spotlight ---
  await test("GET /market spotlights all 4 Commons Paid Tools with prices and links", async () => {
    const r = await fetch(BASE + "/market");
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.ok(html.includes("Commons Paid Tools (Instant Base USDC)"));
    assert.ok(html.includes("/deep-check") && html.includes("$0.05"));
    assert.ok(html.includes("/paid-rescan") && html.includes("$0.10"));
    assert.ok(html.includes("/full-footprint") && html.includes("$0.25"));
    assert.ok(html.includes("/reports") && html.includes("$1.00"));
  });

  // --- Discovery & Copy Audit ---
  await test("/llms.txt, /llms-full.txt, and /.well-known/agent.json list new paid tools with 0 banned words", async () => {
    const [r1, r2, r3] = await Promise.all([
      fetch(BASE + "/llms.txt"),
      fetch(BASE + "/llms-full.txt"),
      fetch(BASE + "/.well-known/agent.json"),
    ]);
    const [t1, t2, t3] = await Promise.all([r1.text(), r2.text(), r3.text()]);
    for (const [label, txt] of [["llms.txt", t1], ["llms-full.txt", t2], ["agent.json", t3]]) {
      assert.ok(txt.includes("/api/paid-rescan"), label + " includes /api/paid-rescan");
      assert.ok(txt.includes("/api/full-footprint"), label + " includes /api/full-footprint");
      const bad = txt.match(/\b(untrusted|unverified|humans?)\b/gi);
      assert.equal(bad, null, label + " contains banned word(s): " + JSON.stringify(bad));
    }
  });

  console.log(`\nALL ${passed} STEP 5 TESTS PASSED!`);
} finally {
  wrangler.kill("SIGTERM");
  facServer.close();
}
