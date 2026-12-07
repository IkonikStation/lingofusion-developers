import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECISIONS_ENDPOINT,
  DECISIONS_MODEL,
  DECISIONS_POLICY,
  DECISIONS_UPSTREAM_MODEL,
  prepareDecisionsRequest,
  priceDecisionsUsage,
  simulateDecisionsResponse,
  verifyAndPriceDecisions,
} from '../shared/decisions.mjs';
import { meteredDecisions } from '../cloudflare-worker/decisions.mjs';
import { BillingLedger } from '../cloudflare-worker/billing.mjs';

function makeBillingEnv(email) {
  const storageMap = new Map();
  const giftsMap = new Map([[`user_balance:${email}`, '1']]);
  const state = {
    blockConcurrencyWhile(fn) { return fn(); },
    storage: {
      async get(key) { return storageMap.get(key); },
      async put(key, val) { storageMap.set(key, val); },
      async delete(key) { storageMap.delete(key); },
      async setAlarm() {},
      async list() { return storageMap; },
      async transaction(fn) { return fn(state.storage); },
    },
  };
  const ledger = new BillingLedger(state, {
    GIFTS: {
      async get(key) { return giftsMap.get(key) ?? null; },
      async put(key, val) { giftsMap.set(key, val); },
    },
  });
  return {
    OPENAI_API_KEY: 'sk-test-decisions',
    GIFTS: {
      async get(key) { return giftsMap.get(key) ?? null; },
      async put(key, val) { giftsMap.set(key, val); },
    },
    BILLING: {
      idFromName: () => 'id',
      get: () => ({
        fetch: (url, init) => ledger.fetch(new Request(url, init)),
      }),
    },
  };
}

test('LingoFusion Decisions pricing is $0.25 / 1M input and $0.00 / 1M output with positive margin', () => {
  assert.equal(DECISIONS_POLICY.model, 'LingoFusion Decisions');
  assert.equal(DECISIONS_POLICY.upstream, 'gpt-6-luna');
  assert.equal(DECISIONS_POLICY.inputUsdPerMillion, 0.25);
  assert.equal(DECISIONS_POLICY.outputUsdPerMillion, 0.0);

  const oneMillion = priceDecisionsUsage({ inputTokens: 1_000_000, outputTokens: 0 });
  assert.equal(oneMillion.cost_usd, 0.25);
  assert.equal(oneMillion.provider_cost_upper_bound_usd, 0.1);
  assert.ok(oneMillion.gross_profit_lower_bound_usd >= 0.149999);

  const fourThousand = priceDecisionsUsage({ inputTokens: 4_000, outputTokens: 500 });
  assert.equal(fourThousand.cost_usd, 0.001);
  assert.equal(fourThousand.output_tokens, 500);

  const tiny = priceDecisionsUsage({ inputTokens: 1, outputTokens: 0 });
  assert.equal(tiny.chargeMicros, 1);
  assert.equal(tiny.cost_usd, 0.000001);
});

test('prepareDecisionsRequest supports system prompt, prompt, image, and predicate/choice/score questions', () => {
  const prepared = prepareDecisionsRequest({
    model: DECISIONS_MODEL,
    system_prompt: 'Classify support tickets strictly.',
    prompt: 'The screen arrived cracked.',
    image_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    questions: [
      { type: 'predicate', name: 'is_damaged', instructions: 'Is physical damage reported?' },
      {
        type: 'choice',
        name: 'department',
        instructions: 'Select team',
        choices: { returns: 'Refunds and replacements', technical: 'Troubleshooting' },
      },
      {
        type: 'score',
        name: 'severity',
        instructions: 'Rate severity',
        levels: ['Low', 'Medium', 'High'],
      },
    ],
  });

  assert.equal(prepared.payload.model, DECISIONS_UPSTREAM_MODEL);
  assert.equal(prepared.imageCount, 1);
  assert.equal(prepared.payload.input.length, 2);
  assert.equal(prepared.payload.input[0].role, 'developer');
  assert.equal(prepared.payload.input[0].content, 'Classify support tickets strictly.');
  assert.equal(prepared.payload.input[1].role, 'user');
  assert.deepEqual(prepared.payload.input[1].content.map((b) => b.type), ['input_text', 'input_image']);
  assert.equal(prepared.payload.questions.length, 3);
  assert.deepEqual(prepared.payload.questions[1].choices, [
    { value: 'returns', description: 'Refunds and replacements' },
    { value: 'technical', description: 'Troubleshooting' },
  ]);

  const sim = simulateDecisionsResponse(prepared, 'testop');
  const price = verifyAndPriceDecisions(prepared, sim);
  assert.ok(price.cost_usd > 0);
  assert.equal(sim.answers.length, 3);
  assert.equal(typeof sim.answers[0].probability, 'number');
  assert.equal(typeof sim.answers[1].choice, 'string');
  assert.equal(typeof sim.answers[2].score, 'number');
});

test('prepareDecisionsRequest rejects invalid inputs, images in developer role, and invalid question types', () => {
  assert.throws(
    () => prepareDecisionsRequest({ model: 'Other Model', prompt: 'hi', questions: [{ type: 'predicate', name: 'a', instructions: 'x' }] }),
    /Unsupported decisions model/,
  );
  assert.throws(
    () => prepareDecisionsRequest({ prompt: 'hi', questions: [{ type: 'freeform', name: 'a', instructions: 'x' }] }),
    /Unsupported question type/,
  );
  assert.throws(
    () =>
      prepareDecisionsRequest({
        input: [{ role: 'system', content: [{ type: 'input_image', image_url: 'https://example.com/a.png' }] }],
        questions: [{ type: 'predicate', name: 'a', instructions: 'x' }],
      }),
    /only allow text content/,
  );
  assert.throws(
    () => prepareDecisionsRequest({ questions: [{ type: 'predicate', name: 'a', instructions: 'x' }] }),
    /Provide a prompt, an image, or an input payload/,
  );
});

test('meteredDecisions quotes, dispatches to OpenAI /v1/decisions, settles $0.25/1M input & $0 output, and replays idempotently', async () => {
  const email = 'decisions-user@example.com';
  const env = makeBillingEnv(email);

  const payload = {
    model: DECISIONS_MODEL,
    system_prompt: 'Be accurate.',
    prompt: 'Broken item received.',
    questions: [
      { type: 'predicate', name: 'damaged', instructions: 'Is the item damaged?' },
      { type: 'choice', name: 'route', instructions: 'Route ticket', choices: ['returns', 'support'] },
      { type: 'score', name: 'urgency', instructions: 'Urgency 0-2', levels: ['Low', 'Med', 'High'] },
    ],
  };

  let providerCalls = 0;
  let capturedUrl = '';
  let capturedBody = null;
  const mockFetch = async (url, init) => {
    providerCalls += 1;
    capturedUrl = String(url);
    capturedBody = JSON.parse(init.body);
    return Response.json({
      id: 'dec_provider_123',
      model: 'gpt-6-luna',
      answers: [
        { type: 'predicate', name: 'damaged', probability: 0.97 },
        {
          type: 'choice',
          name: 'route',
          choice: 'returns',
          confidence: 0.94,
          probabilities: [
            { value: 'returns', probability: 0.94 },
            { value: 'support', probability: 0.06 },
          ],
        },
        {
          type: 'score',
          name: 'urgency',
          score: 1.72,
          confidence: 0.81,
          probabilities: [
            { level: 0, probability: 0.05 },
            { level: 1, probability: 0.18 },
            { level: 2, probability: 0.77 },
          ],
        },
      ],
      usage: {
        input_tokens: 400,
        output_tokens: 0,
        total_tokens: 400,
      },
    });
  };

  const respond = (data, status = 200) => Response.json(data, { status });

  // 1. Quote makes zero upstream calls
  const quoteRes = await meteredDecisions(
    new Request('https://api.lingofusion.dev/api/pricing/decisions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    env,
    { email },
    respond,
    true,
    mockFetch,
  );
  assert.equal(quoteRes.status, 200);
  const quoteData = await quoteRes.json();
  assert.equal(providerCalls, 0);
  assert.equal(quoteData.model, DECISIONS_MODEL);
  assert.equal(quoteData.input_rate_per_million, 0.25);
  assert.equal(quoteData.output_rate_per_million, 0);

  // 2. Live request dispatches and settles exact 400 tokens * $0.25/1M = $0.000100
  const req1 = new Request('https://api.lingofusion.dev/v1/decisions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'dec-op-1' },
    body: JSON.stringify(payload),
  });
  const res1 = await meteredDecisions(req1, env, { email }, respond, false, mockFetch);
  assert.equal(res1.status, 200);
  const data1 = await res1.json();
  assert.equal(providerCalls, 1);
  assert.equal(capturedUrl, DECISIONS_ENDPOINT);
  assert.equal(capturedBody.model, 'gpt-6-luna');
  assert.equal(data1.model, DECISIONS_MODEL);
  assert.equal(data1.answers.length, 3);
  assert.equal(data1.answers[0].probability, 0.97);
  assert.equal(data1.answers[1].choice, 'returns');
  assert.equal(data1.answers[2].score, 1.72);
  assert.equal(data1.cost_usd, 0.0001);
  assert.equal(data1.usage.output_tokens, 0);
  assert.equal(data1.balance_usd, 0.9999);

  // 3. Idempotent replay does not call provider again
  const req2 = new Request('https://api.lingofusion.dev/v1/decisions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'dec-op-1' },
    body: JSON.stringify(payload),
  });
  const res2 = await meteredDecisions(req2, env, { email }, respond, false, mockFetch);
  assert.equal(res2.status, 200);
  const data2 = await res2.json();
  assert.equal(providerCalls, 1);
  assert.equal(data2.replay, true);
  assert.equal(data2.balance_usd, 0.9999);
});
