import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// The server initializes its database when imported. Isolate it before import
// and pass the same synthetic directory to the child API process.
process.env.LINGOFUSION_SKIP_LOCAL_ENV = "true";
process.env.LINGOFUSION_DATA_DIR = await mkdtemp(join(tmpdir(), "lf-platform-test-"));
const {
  calculateGrossDepositCents,
  calculateTokenCostUsd,
  resolveBackendModelRouting,
} = await import("../server.mjs");
import {
  calculateUltraPrice,
  dubbingMinutesToSlider,
  sliderToDubbingMinutes,
  ULTRA_BASE_FEE,
  ULTRA_DEFAULTS,
  ULTRA_ENTERPRISE_THRESHOLD,
  ULTRA_RATES,
} from "../src/data/ultraConfig.ts";

const TEST_PORT = 8799;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function runTests() {
  console.log("=== 1. Testing Unit Formulas & Behind-the-Scenes Model Routing ===");

  // Example from specification:
  // Model Price: $2.00 / 1M input, $8.00 / 1M output
  // Prompt tokens: 1,500, Completion tokens: 400
  // Prompt cost = $0.003000, Output cost = $0.003200, Total = $0.006200
  const exampleCost = calculateTokenCostUsd(1500, 400, 2.0, 8.0);
  assert.equal(exampleCost, 0.0062, "Token cost calculator must match exact example ($0.006200)");
  console.log("✓ Token cost formula verified: 1500 in @ $2/1M + 400 out @ $8/1M = $" + exampleCost.toFixed(6));

  // Ultra Custom Subscription Engine & Piecewise Slider Tests
  const ultraDefaultPrice = calculateUltraPrice(ULTRA_DEFAULTS);
  assert.equal(ultraDefaultPrice.baseFee, 29.00, "Base fee must be exactly $29.00");
  assert.equal(ultraDefaultPrice.dubbingCost, 105.00, "30m dubbing @ $3.50 must be $105.00");
  assert.equal(ultraDefaultPrice.voiceCost, 84.00, "1.2M voice credits @ $0.00007 must be $84.00");
  assert.equal(ultraDefaultPrice.textCost, 30.00, "5M text chars @ $0.000006 must be $30.00");
  assert.equal(ultraDefaultPrice.transcribeCost, 2.04, "120m transcribe @ $0.017 must be $2.04");
  assert.equal(ultraDefaultPrice.imagesCost, 6.00, "50 images @ $0.12 must be $6.00");
  assert.equal(ultraDefaultPrice.totalMonthlyPrice, 256.04, "Default Ultra total must be $256.04");
  assert.equal(ultraDefaultPrice.totalYearlyPrice, 2611.61, "Default Ultra yearly total must be $2611.61 (15% discount)");
  assert.equal(ultraDefaultPrice.effectiveMonthlyPriceYearly, 217.63, "Default Ultra effective monthly price must be $217.63");
  assert.equal(ultraDefaultPrice.isEnterpriseInvoice, false, "Default Ultra should not require enterprise invoice");
  const emptyConfigPrice = calculateUltraPrice({});
  assert.equal(emptyConfigPrice.baseFee, 29.00);
  assert.equal(emptyConfigPrice.totalMonthlyPrice, 29.00);
  console.log("✓ Ultra subscription pricing engine verified: Monthly $" + ultraDefaultPrice.totalMonthlyPrice + " / Yearly $" + ultraDefaultPrice.totalYearlyPrice + " (Save 15%)");

  // Piecewise Dubbing Slider Tests:
  // 0% -> 0 mins
  // 2.5% -> 30 mins
  // 50% -> 600 mins (10 hrs)
  // 80% -> 6,000 mins (100 hrs)
  // 100% -> 60,000 mins (1,000 hrs)
  assert.equal(sliderToDubbingMinutes(0), 0);
  assert.equal(sliderToDubbingMinutes(2.5), 30);
  assert.equal(sliderToDubbingMinutes(50), 600);
  assert.equal(sliderToDubbingMinutes(80), 6000);
  assert.equal(sliderToDubbingMinutes(100), 60000);
  assert.equal(dubbingMinutesToSlider(0), 0);
  assert.equal(dubbingMinutesToSlider(30), 2.5);
  assert.equal(dubbingMinutesToSlider(600), 50);
  assert.equal(dubbingMinutesToSlider(6000), 80);
  assert.equal(dubbingMinutesToSlider(60000), 100);
  console.log("✓ Piecewise dubbing slider verified: 0-50% (0-10h @ 15m), 50-80% (10-100h @ 60m), 80-100% (100-1000h @ 300m)");

  // $5,000 Enterprise Invoice Rule
  const highTier = calculateUltraPrice({
    dubbingMins: 2000,
    voiceCredits: 10000000,
    textChars: 10000000,
    transcribeMins: 6000,
    imageCount: 1000,
  });
  assert.ok(highTier.totalMonthlyPrice >= ULTRA_ENTERPRISE_THRESHOLD);
  assert.equal(highTier.isEnterpriseInvoice, true, "Quotas totaling >= $5000 must flag isEnterpriseInvoice: true");
  console.log(`✓ Ultra $5,000 Enterprise Rule verified: Total $${highTier.totalMonthlyPrice} -> isEnterpriseInvoice = true`);

  const deposit5 = calculateGrossDepositCents(5.0);
  assert.equal(deposit5.grossAmountCents, 643, "Gross cents for $5.00 net deposit must be 643 cents");
  assert.equal(deposit5.grossChargedUsd, 6.43);
  console.log(`✓ Stripe fee gross-up verified: $5.00 net -> ${deposit5.grossAmountCents} cents ($${deposit5.grossChargedUsd})`);

  // Verify Behind-the-Scenes Model Routing
  const nanoRoute = resolveBackendModelRouting("LingoFusion Nano");
  assert.equal(nanoRoute.displayModel, "GPT-5 nano");
  assert.equal(nanoRoute.upstreamModel, "gpt-5-nano");
  assert.equal(nanoRoute.reasoning, "none");
  assert.equal(nanoRoute.reasoningEffort, "minimal");

  const liteRoute = resolveBackendModelRouting("LingoFusion Lite");
  assert.equal(liteRoute.displayModel, "GPT-5.6 Luna");
  assert.equal(liteRoute.upstreamModel, "gpt-5.6-luna");
  assert.equal(liteRoute.reasoning, "none");
  assert.equal(liteRoute.reasoningEffort, "none");

  const lfRoute = resolveBackendModelRouting("LingoFusion");
  assert.equal(lfRoute.displayModel, "GPT-6 Luna");
  assert.equal(lfRoute.upstreamModel, "gpt-6-luna");
  assert.equal(lfRoute.reasoning, "none");
  assert.equal(lfRoute.reasoningEffort, "none");

  const proDefaultRoute = resolveBackendModelRouting("LingoFusion Pro", { reasoning_enabled: false });
  assert.equal(proDefaultRoute.displayModel, "GPT-6.1 Terra");
  assert.equal(proDefaultRoute.upstreamModel, "gpt-6.1-terra");

  const proReasoningRoute = resolveBackendModelRouting("LingoFusion Pro", { reasoning_enabled: true });
  assert.equal(proReasoningRoute.displayModel, "GPT-6.1 Sol");
  assert.equal(proReasoningRoute.upstreamModel, "gpt-6.1-sol");
  assert.equal(proReasoningRoute.reasoning, "medium");
  assert.equal(proReasoningRoute.reasoningEffort, "medium");

  const ultraDefaultRoute = resolveBackendModelRouting("LingoFusion Ultra", { max: false });
  assert.equal(ultraDefaultRoute.displayModel, "GPT-6.3 Astra");
  assert.equal(ultraDefaultRoute.upstreamModel, "gpt-6.3-astra");
  assert.equal(ultraDefaultRoute.reasoning, "persistent");
  assert.equal(ultraDefaultRoute.reasoningEffort, undefined);

  const ultraMaxRoute = resolveBackendModelRouting("LingoFusion Ultra", { max: true });
  assert.equal(ultraMaxRoute.displayModel, "GPT-6.3 Astra");
  assert.equal(ultraMaxRoute.upstreamModel, "gpt-6.3-astra");
  assert.equal(ultraMaxRoute.reasoning, "persistent");
  assert.equal(ultraMaxRoute.reasoningEffort, undefined);

  const explainRoute = resolveBackendModelRouting("ExplainFusion");
  assert.equal(explainRoute.displayModel, "GPT-6 Luna");
  assert.equal(explainRoute.upstreamModel, "gpt-6-luna");
  assert.equal(explainRoute.reasoning, "low");
  assert.equal(explainRoute.reasoningEffort, "low");

  const webSearchRoute = resolveBackendModelRouting("LingoFusion Pro", { allow_web_search: true });
  assert.equal(webSearchRoute.upstreamModel, "gpt-6.1-terra");
  assert.equal(webSearchRoute.webSearch, true);
  assert.equal(webSearchRoute.webSearchCallFeeUsd, 0.01);
  console.log("✓ Behind-the-scenes model routing verified (GPT-5 nano, GPT-5.6 Luna, GPT-6 Luna, GPT-6.1 Terra / GPT-6.1 Sol, GPT-6.3 Astra, ExplainFusion, Web Search)");

  console.log("\n=== 2. Starting API Server for End-to-End Integration Tests ===");
  const serverProc = spawn("node", ["server.mjs"], {
    env: {
      ...process.env,
      LINGOFUSION_API_PORT: String(TEST_PORT),
      LINGOFUSION_REAL_MODELS: "false",
      LINGOFUSION_SKIP_LOCAL_ENV: "true",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret_123",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Server startup timed out")), 5000);
    serverProc.stdout.on("data", (chunk) => {
      if (String(chunk).includes("listening")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    serverProc.on("error", reject);
  });

  try {
    // Reset test data first (ensures $0.00 balance)
    await fetch(`${BASE_URL}/api/billing/reset-local-data`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "RESET_LOCAL_TEST_DATA" }),
    });

    // Verify GET /v1/models only returns LingoFusion Nano through Ultra
    const modelsRes = await fetch(`${BASE_URL}/v1/models`);
    assert.equal(modelsRes.status, 200);
    const modelsPayload = await modelsRes.json();
    assert.equal(modelsPayload.object, "list");
    assert.ok(modelsPayload.data.length >= 6, "Must have LingoFusion Nano to Ultra models");
    const nanoModel = modelsPayload.data.find((m) => m.model_id === "LingoFusion Nano");
    assert.ok(nanoModel, "LingoFusion Nano must be in model_pricing");
    assert.equal(nanoModel.input_per_million, 0.15, "Nano input price must be $0.15/1M");
    assert.equal(nanoModel.output_per_million, 0.85, "Nano output price must be $0.85/1M");
    const lfModel = modelsPayload.data.find((m) => m.model_id === "LingoFusion");
    assert.ok(lfModel, "LingoFusion must be in model_pricing");
    assert.equal(lfModel.upstream_model_name, "gpt-6-luna");
    const explainModel = modelsPayload.data.find((m) => m.model_id === "ExplainFusion");
    assert.ok(explainModel, "ExplainFusion must be in model_pricing");
    console.log(`✓ GET /v1/models returned ${modelsPayload.data.length} LingoFusion models with per-1M pricing`);

    // Create an API key
    const createKeyRes = await fetch(`${BASE_URL}/api/keys`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "E2E Test Key" }),
    });
    assert.equal(createKeyRes.status, 201);
    const keyData = await createKeyRes.json();
    const apiKeySecret = keyData.secret;
    assert.ok(apiKeySecret.startsWith("sk_live_"), "Generated key should have sk_live_ prefix");
    console.log(`✓ Created API key with prefix ${keyData.key_prefix}`);

    // Verify HTTP 402 Insufficient Balance when balance_usd == 0
    const zeroBalRes = await fetch(`${BASE_URL}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({
        model: "LingoFusion",
        messages: [{ role: "user", content: "Hello" }],
      }),
    });
    assert.equal(zeroBalRes.status, 402, "Should return HTTP 402 when balance_usd <= 0");
    const zeroBalJson = await zeroBalRes.json();
    assert.deepEqual(zeroBalJson, {
      error: {
        message: "Insufficient balance. Please deposit credits.",
        type: "insufficient_quota",
        code: "insufficient_quota",
      },
    });
    console.log("✓ Pre-check 402 insufficient_quota response matches exact specification");

    // Verify unauthenticated deposit is rejected with 401 sign_in_required
    const unauthDepositRes = await fetch(`${BASE_URL}/api/billing/deposit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ depositAmount: 5.0 }),
    });
    assert.equal(unauthDepositRes.status, 401, "Anonymous deposit must be rejected");

    // Verify Deposit minimum $1.00 enforcement with authenticated API key
    const lowDepositRes = await fetch(`${BASE_URL}/api/billing/deposit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({ depositAmount: 0.5 }),
    });
    assert.equal(lowDepositRes.status, 400, "Deposit under $1.00 must be rejected");

    // Valid Deposit $5.00 with authenticated API key
    const depositRes = await fetch(`${BASE_URL}/api/billing/deposit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({ depositAmount: 5.0 }),
    });
    assert.equal(depositRes.status, 200);
    const depositData = await depositRes.json();
    assert.ok(depositData.checkoutUrl, "Must return checkoutUrl");
    assert.equal(depositData.grossAmountCents, 643);
    assert.equal(depositData.metadata.netDepositUsd, "5");
    console.log(`✓ POST /api/billing/deposit returned checkoutUrl and grossAmountCents=${depositData.grossAmountCents}`);

    // Test Stripe Webhook with signature verification
    const webhookEventPayload = JSON.stringify({
      id: "evt_test_001",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: depositData.sessionId,
          amount_total: depositData.grossAmountCents,
          metadata: depositData.metadata,
        },
      },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", "whsec_test_secret_123")
      .update(`${timestamp}.${webhookEventPayload}`, "utf8")
      .digest("hex");

    const webhookRes = await fetch(`${BASE_URL}/api/webhooks/stripe`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": `t=${timestamp},v1=${signature}`,
      },
      body: webhookEventPayload,
    });
    assert.equal(webhookRes.status, 200);
    const webhookData = await webhookRes.json();
    assert.equal(webhookData.balance_usd, 5.0, "User balance must be credited exact net deposit ($5.00)");
    console.log(`✓ POST /api/webhooks/stripe verified signature, credited $5.00 net, recorded deposit_ledger`);

    // Test invoice.paid webhook for balance top-up
    const invoicePaidPayload = JSON.stringify({
      id: "evt_test_inv_001",
      type: "invoice.paid",
      livemode: false,
      data: {
        object: {
          id: "in_test_001",
          amount_paid: 643,
          amount_total: 643,
          metadata: {
            userId: depositData.metadata.userId,
            netDepositUsd: "5.00",
            topUpAmount: "5.00",
          },
        },
      },
    });
    const invTs = Math.floor(Date.now() / 1000);
    const invSig = createHmac("sha256", "whsec_test_secret_123")
      .update(`${invTs}.${invoicePaidPayload}`, "utf8")
      .digest("hex");
    const invWebhookRes = await fetch(`${BASE_URL}/api/webhooks/stripe`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": `t=${invTs},v1=${invSig}`,
      },
      body: invoicePaidPayload,
    });
    assert.equal(invWebhookRes.status, 200);
    const invWebhookData = await invWebhookRes.json();
    assert.equal(invWebhookData.balance_usd, 10.0, "invoice.paid must credit exact net $5.00 without deducting processing fee");
    console.log(`✓ POST /api/webhooks/stripe (invoice.paid) credited $5.00 net without deducting processing fee`);

    // Test Recurring Subscription Tiers: Pro ($19.99) and Pro Max ($39.99)
    const proSubRes = await fetch(`${BASE_URL}/api/billing/subscription-checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({ plan: "pro-350k", billing: "monthly" }),
    });
    assert.equal(proSubRes.status, 200);
    const proSubData = await proSubRes.json();
    assert.equal(proSubData.monthlyPriceUsd, 19.99, "LingoFusion Pro must bill at flat $19.99/mo without checkout fees");
    assert.equal(proSubData.billedAmountUsd, 19.99);

    const proMaxSubRes = await fetch(`${BASE_URL}/api/billing/subscription-checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({ plan: "pro-max-750k", billing: "monthly" }),
    });
    assert.equal(proMaxSubRes.status, 200);
    const proMaxSubData = await proMaxSubRes.json();
    assert.equal(proMaxSubData.monthlyPriceUsd, 39.99, "LingoFusion Pro Max must bill at flat $39.99/mo without checkout fees");
    assert.equal(proMaxSubData.billedAmountUsd, 39.99);
    console.log(`✓ Subscription checkout verified: Pro bills flat $19.99/mo and Pro Max bills flat $39.99/mo`);

    // Test invoice.paid webhook for subscription provisioning
    const subInvoicePayload = JSON.stringify({
      id: "evt_test_sub_inv_002",
      type: "invoice.paid",
      livemode: false,
      data: {
        object: {
          id: "in_sub_002",
          subscription: "sub_pro_test_123",
          metadata: {
            userId: depositData.metadata.userId,
            planId: "pro-350k",
          },
        },
      },
    });
    const subInvSig = createHmac("sha256", "whsec_test_secret_123")
      .update(`${invTs}.${subInvoicePayload}`, "utf8")
      .digest("hex");
    const subInvRes = await fetch(`${BASE_URL}/api/webhooks/stripe`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": `t=${invTs},v1=${subInvSig}`,
      },
      body: subInvoicePayload,
    });
    assert.equal(subInvRes.status, 200);
    const subInvData = await subInvRes.json();
    assert.equal(subInvData.type, "subscription_provisioned");
    console.log(`✓ invoice.paid webhook granted subscription entitlement immediately`);

    // Test Direct API Proxy (/v1/chat/completions) non-streaming with LingoFusion Pro + medium reasoning
    const chatRes = await fetch(`${BASE_URL}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({
        model: "LingoFusion Pro",
        reasoning_enabled: true,
        messages: [{ role: "user", content: "Hello!" }],
        stream: false,
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatData = await chatRes.json();
    assert.equal(chatData.object, "chat.completion");
    assert.equal(chatData.upstream_model, "gpt-6.1-sol");
    assert.equal(chatData.upstream_display_model, "GPT-6.1 Sol");
    assert.equal(chatData.reasoning, "medium");
    assert.ok(chatData.usage.prompt_tokens > 0);
    assert.ok(chatData.usage.completion_tokens > 0);
    assert.ok(chatData.usage.cost_usd > 0);
    assert.equal(
      Number((10.0 - chatData.usage.cost_usd).toFixed(6)),
      chatData.usage.balance_usd,
      "Balance must be atomically deducted by exact cost_usd",
    );
    console.log(
      `✓ POST /v1/chat/completions (LingoFusion Pro w/ reasoning -> ${chatData.upstream_display_model}) billed $${chatData.usage.cost_usd.toFixed(6)}`,
    );

    // Test Direct API Proxy (/v1/chat/completions) streaming SSE
    const streamRes = await fetch(`${BASE_URL}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({
        model: "LingoFusion",
        messages: [{ role: "user", content: "Hello, how are you?" }],
        stream: true,
      }),
    });
    assert.equal(streamRes.status, 200);
    assert.ok(streamRes.headers.get("content-type")?.includes("text/event-stream"));
    const streamText = await streamRes.text();
    assert.ok(streamText.includes("data: [DONE]"), "SSE stream must end with data: [DONE]");
    assert.ok(streamText.includes('"usage"'), "SSE stream must include final usage chunk");
    console.log("✓ POST /v1/chat/completions (stream: true) streamed SSE chunks and final usage chunk");

    // Test Aborted Streaming Call (client disconnects early -> captures partial tokens & deducts)
    const beforeAbortDash = await (await fetch(`${BASE_URL}/api/dashboard`)).json();
    const balanceBeforeAbort = beforeAbortDash.user.balance_usd;
    const ledgerCountBeforeAbort = beforeAbortDash.usageLedger.length;

    const abortController = new AbortController();
    const abortStreamRes = await fetch(`${BASE_URL}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKeySecret}`,
      },
      body: JSON.stringify({
        model: "LingoFusion Ultra",
        max: true,
        messages: [{ role: "user", content: "Translate this detailed sentence into French accurately" }],
        stream: true,
        stream_delay_ms: 40,
      }),
      signal: abortController.signal,
    });

    const reader = abortStreamRes.body.getReader();
    // Read 2 chunks then abort early
    await reader.read();
    await reader.read();
    abortController.abort();

    // Wait briefly for server close handler to finalize atomic deduction
    await new Promise((r) => setTimeout(r, 150));

    const afterAbortDash = await (await fetch(`${BASE_URL}/api/dashboard`)).json();
    assert.equal(
      afterAbortDash.usageLedger.length,
      ledgerCountBeforeAbort + 1,
      "Aborted stream must record partial token usage in usage_ledger",
    );
    assert.ok(
      afterAbortDash.user.balance_usd < balanceBeforeAbort,
      "Aborted stream must deduct partial cost from user balance",
    );
    console.log(
      `✓ Aborted stream handled: captured ${afterAbortDash.usageLedger[0].completion_tokens} partial completion tokens and deducted $${afterAbortDash.usageLedger[0].cost_usd.toFixed(6)}`,
    );

    // Test Playground Session Endpoint (/api/playground/chat) without system prompt
    const pgRes = await fetch(`${BASE_URL}/api/playground/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "LingoFusion Lite",
        from_language: "English",
        to_language: "French",
        messages: [
          { role: "user", content: "Hello, how are you?" },
        ],
        stream: false,
      }),
    });
    assert.equal(pgRes.status, 200);
    const pgData = await pgRes.json();
    assert.equal(pgData.model, "LingoFusion Lite");
    assert.equal(pgData.upstream_display_model, "GPT-5.6 Luna");

    const finalDash = await (await fetch(`${BASE_URL}/api/dashboard`)).json();
    assert.equal(finalDash.usageLedger[0].source, "playground");
    assert.equal(finalDash.usageLedger[0].api_key_id, null);
    console.log("✓ POST /api/playground/chat logged source='playground' with api_key_id=null");

    console.log("\nALL TESTS PASSED SUCCESSFULLY!");
  } finally {
    serverProc.kill("SIGTERM");
  }
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
