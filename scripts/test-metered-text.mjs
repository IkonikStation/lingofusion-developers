import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { harness } from './billing-test-harness.mjs';
import { prepareTextRequest, meteredText } from '../cloudflare-worker/meteredText.mjs';
import { billing } from '../cloudflare-worker/billing.mjs';
import { TEXT_PRICE_POLICY, priceTextUsage } from '../shared/textPricing.mjs';
import { buildPromptMessages } from '../shared/promptMessages.mjs';
import { verifyAndPrice } from '../shared/textRequest.mjs';
import { fetchTextProvider } from '../shared/textProvider.mjs';

test('speed tiers use explicit provider settings, verified actual tier and the Responses Ultrafast contract', async () => {
  const body = { model: 'LingoFusion Pro', messages: [{ role: 'user', content: 'Hello' }] };
  const standard = prepareTextRequest(body);
  assert.equal(standard.payload.service_tier, 'default');
  const fast = prepareTextRequest({ ...body, pricing_mode: 'fast' });
  const evidence = { id: 'tier-test', model: fast.policy.upstream, service_tier: 'default',
    usage: { prompt_tokens: 3200, completion_tokens: 2 } };
  assert.ok(verifyAndPrice(fast, evidence).cost_usd < verifyAndPrice(fast, { ...evidence, service_tier: 'priority' }).cost_usd);
  assert.throws(() => verifyAndPrice(standard, { ...evidence, service_tier: 'ultrafast' }));
  assert.throws(() => verifyAndPrice(fast, { ...evidence, service_tier: undefined }));
  const pro = prepareTextRequest({ ...body, reasoning_enabled: true, pricing_mode: 'ultrafast' });
  assert.equal(pro.payload.model, 'gpt-6.1-sol');
  assert.equal(pro.cacheWritesEnabled, false);
  assert.equal(pro.maximum.cache_write_tokens, 0);
  assert.ok(pro.maximum.gross_profit_lower_bound_usd >= 0);
  const ultra = prepareTextRequest({ ...body, model: 'LingoFusion Ultra', pricing_mode: 'ultrafast' });
  assert.equal(ultra.payload.model, 'gpt-6.3-astra');
  const ultraDefault = prepareTextRequest({ ...body, model: 'LingoFusion Ultra' });
  assert.equal(ultraDefault.payload.model, 'gpt-6.3-astra');
  assert.equal(ultraDefault.payload.reasoning.experimental.persistent.deadline, '24h');
  const ultraFastMax = prepareTextRequest({ ...body, model: 'gpt-6-astra', pricing_mode: 'fast', max: true });
  assert.equal(ultraFastMax.payload.model, 'gpt-6.3-astra');
  assert.equal(ultraFastMax.payload.reasoning.experimental.persistent.deadline, '24h');
  let calls = 0;
  const response = await fetchTextProvider(ultra, { method: 'POST' }, async (url, options) => {
    calls++; assert.equal(url, 'https://api.openai.com/v1/responses');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'gpt-6.3-astra');
    assert.equal(payload.service_tier, 'ultrafast'); assert.equal(payload.input[0].content[0].type, 'input_text');
    assert.equal(payload.prompt_cache_options.ttl, '30m'); assert.equal(payload.max_output_tokens, 512);
    return Response.json({ id: 'real-ultra-id', model: 'gpt-6.3-astra', status: 'completed', service_tier: 'ultrafast',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'Bonjour' }] }],
      usage: { input_tokens: 3600, output_tokens: 2, total_tokens: 3602, input_tokens_details: { cached_tokens: 3000 } } });
  });
  const data = await response.json(); assert.equal(calls, 1); assert.equal(data.id, 'real-ultra-id');
  assert.equal(data.choices[0].message.content, 'Bonjour');
  assert.ok(verifyAndPrice(ultra, data).cost_usd <= ultra.maximum.cost_usd);
});

test('Pro Ultrafast preserves 6x retail and disables cache writes in the actual Responses payload', async () => {
  const pro = prepareTextRequest({ model: 'LingoFusion Pro', reasoning_enabled: true, pricing_mode: 'ultrafast', messages: [{ role: 'user', content: 'Hello' }] });
  const evidence = { id: 'resp-pro-ultrafast', model: 'gpt-6.1-sol', service_tier: 'ultrafast',
    usage: { prompt_tokens: 3600, completion_tokens: 2 } };
  const response = await fetchTextProvider(pro, {}, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'gpt-6.1-sol');
    assert.equal(payload.service_tier, 'ultrafast');
    assert.equal(payload.prompt_cache_options.mode, 'explicit');
    assert.ok(!JSON.stringify(payload.input).includes('prompt_cache_breakpoint'));
    return Response.json({ id: evidence.id, model: evidence.model, service_tier: evidence.service_tier,
      status: 'completed', output: [], usage: { input_tokens: 3600, output_tokens: 2 } });
  });
  const price = verifyAndPrice(pro, await response.json());
  assert.equal(price.cost_usd, 0.07584); // 3600 @ $21/M + 2 @ $120/M
  assert.equal(price.provider_cost_upper_bound_usd, 0.04332);
  assert.ok(price.cost_usd <= pro.maximum.cost_usd);
  assert.equal(verifyAndPrice(pro, { ...evidence, service_tier: 'default' }).cost_usd, 0.01264);
  for (const details of [{ cached_tokens: 1 }, { cache_write_tokens: 1 }, { cache_write_tokens_12h: 1 }]) {
    assert.throws(() => verifyAndPrice(pro, { ...evidence, usage: { ...evidence.usage, prompt_tokens_details: details } }), /Unexpected/);
  }
  for (const model of ['LingoFusion Nano', 'LingoFusion Lite', 'LingoFusion', 'ExplainFusion']) {
    assert.throws(() => prepareTextRequest({ model, reasoning_enabled: true, pricing_mode: 'ultrafast', messages: [{ role: 'user', content: 'Hello' }] }), /only available for Pro and Ultra/);
  }
});

test('Ultrafast streaming keeps actual provider identity and final usage; truncated streams fail', async () => {
  const prepared = prepareTextRequest({ model: 'LingoFusion Ultra', stream: true, pricing_mode: 'ultrafast', messages: [{ role: 'user', content: 'Hello' }] });
  const final = { id: 'resp-stream-real', model: 'gpt-6.3-astra', status: 'completed', service_tier: 'ultrafast',
    output: [], usage: { input_tokens: 3600, output_tokens: 2 } };
  const events = [{ type: 'response.created', response: final }, { type: 'response.output_text.delta', delta: 'Bonjour' },
    { type: 'response.completed', response: final }];
  const mock = frames => async () => new Response(frames.map(event => `event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join(''));
  const response = await fetchTextProvider(prepared, {}, mock(events));
  const stream = await response.text();
  assert.match(stream, /resp-stream-real/); assert.match(stream, /Bonjour/); assert.match(stream, /prompt_tokens/);
  const truncated = await fetchTextProvider(prepared, {}, mock(events.slice(0, 2)));
  await assert.rejects(() => truncated.text(), /without final usage/);
});

test('reusable instruction prefix is identical across languages and tone, without caching source text', () => {
  for (const modelName of ['LingoFusion', 'LingoFusion Lite', 'LingoFusion Pro', 'LingoFusion Ultra', 'ExplainFusion']) {
    const a = buildPromptMessages({ modelName, fromLanguage: 'English', toLanguage: 'French', tone: 'Formal' });
    const b = buildPromptMessages({ modelName, fromLanguage: 'German', toLanguage: 'Italian', tone: 'Casual' });
    assert.deepEqual(a.messages[0], b.messages[0]);
    assert.notDeepEqual(a.messages[1], b.messages[1]);
    assert.equal(a.cacheOptions.mode, 'explicit');
    assert.equal(a.cacheOptions.ttl, '30m');
  }
});

test('published input policies apply across modes and cache states without a service fee', () => {
  for (const policy of Object.values(TEXT_PRICE_POLICY)) {
    for (const mode of ['default', 'fast', 'ultrafast']) {
      const multiplier = mode === 'fast' ? 1.5 : mode === 'ultrafast' ? 6 : 1;
      for (const input of [0, 1, 250, 300000]) for (const output of [0, 1, 8192]) {
        const cold = priceTextUsage({ policy, userTokens: input, outputTokens: output,
          rawInputTokens: input + 4000, cachedTokens: 0, mode });
        const warm = priceTextUsage({ policy, userTokens: input, outputTokens: output,
          rawInputTokens: input + 4000, cachedTokens: 3000, mode });
        assert.equal(cold.prompt_tokens, input + 4000);
        assert.equal(cold.customer_input_tokens, input);
        assert.equal(cold.service_fee_usd, 0);
        assert.equal(warm.cost_usd, cold.cost_usd, 'cached tokens use the published input rate');
        const nanos = BigInt(policy.conversationInputOnly ? input : input + 4000) * BigInt(Math.ceil(policy.ri * multiplier)) + BigInt(output) * BigInt(Math.ceil(policy.ro * multiplier));
        assert.equal(cold.chargeMicros, Number((nanos + 999n) / 1000n));
      }
    }
  }
});

test('Standard rates cover cold prompt writes for models that bill the full prompt', () => {
  for (const model of Object.keys(TEXT_PRICE_POLICY)) {
    const prepared = prepareTextRequest({ model, messages: [{ role: 'user', content: 'Hello' }] });
    if (model !== 'Ask LingoFusion') assert.ok(prepared.maximum.gross_profit_lower_bound_usd >= 0, model);
  }
  assert.throws(() => prepareTextRequest({ model: 'LingoFusion Pro', pricing_mode: 'batch', messages: [{ role: 'user', content: 'Hello' }] }), /asynchronous Batch/);
  assert.throws(() => prepareTextRequest({ model: 'LingoFusion Pro', reasoning_enabled: true, messages: [{ role: 'user', content: 'a '.repeat(280000) }] }), /unavailable at the published token rates/);
});

test('gateway quote makes no paid request; settlement/replay bills full input and does not add fees', async () => {
  const h = harness(), email = 'text@example.com';
  h.records.set(`user_balance:${email}`, '1'); h.env.OPENROUTER_API_KEY = h.env.OPENAI_API_KEY = 'synthetic-only';
  const body = { model: 'LingoFusion Nano', messages: [{ role: 'user', content: 'Hello' }], max_completion_tokens: 100 };
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), 'https://openrouter.ai/api/v1/chat/completions'); calls++;
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'qwen/qwen3.7-flash');
    return Response.json({ id: 'provider-test', model: 'qwen/qwen3.7-flash', choices: [{ message: { content: 'Bonjour' } }],
      usage: { prompt_tokens: 3200, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 3000 } } });
  };
  try {
    const quote = await h.api('/api/pricing/text', body, email);
    assert.equal(quote.status, 200); assert.equal(calls, 0);
    const headers = { 'Idempotency-Key': 'same-request', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    const first = await h.api('/api/playground/chat', body, email, headers);
    assert.equal(first.status, 200, await first.clone().text());
    const data = await first.json();
    assert.equal(data.usage.prompt_tokens, 3200);
    assert.equal(data.cost_usd, 0.000161);
    assert.equal(data.instruction_and_overhead_tokens, null, "edge reports no fabricated exact input split");
    assert.equal(data.service_fee_usd, 0);
    assert.equal(data.balance_usd, 1 - data.cost_usd);
    const replay = await h.api('/api/playground/chat', body, email, headers);
    assert.equal(replay.status, 200); assert.equal(calls, 1);
    assert.equal((await replay.json()).cost_usd, data.cost_usd);
  } finally { globalThis.fetch = original; }
});

test('Ask uses Luna and bills system input at $2 input / $5 output per million', async () => {
  const h = harness(), email = 'ask@example.com';
  h.records.set(`user_balance:${email}`, '1');
  h.env.OPENAI_API_KEY = 'synthetic-only';
  const body = { model: 'Ask LingoFusion', messages: [{ role: 'user', content: 'Hello' }], max_completion_tokens: 10 };
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    const payload = JSON.parse(options.body);
    assert.equal(payload.messages[0].role, 'system');
    assert.equal(payload.model, 'gpt-6-luna');
    assert.equal(payload.reasoning_effort, 'none');
    return Response.json({ id: 'ask-provider-test', model: 'gpt-6-luna', choices: [{ message: { content: 'Hello!' } }],
      usage: { prompt_tokens: 900, completion_tokens: 2 } });
  };
  try {
    const quote = await (await h.api('/api/pricing/text', body, email)).json();
    assert.ok(quote.input_tokens > 900);
    assert.ok(quote.estimated_input_tokens > 1);
    assert.equal(quote.maximum_cost_usd, Math.ceil((quote.input_tokens * 2 + 10 * 5)) / 1e6);
    const headers = { 'Idempotency-Key': 'ask-one', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    const response = await h.api('/api/playground/chat', { ...body, max_cost_usd: quote.maximum_cost_usd }, email, headers);
    assert.equal(response.status, 200, await response.clone().text());
    const receipt = await response.json();
    assert.equal(receipt.usage.prompt_tokens, 900);
    assert.equal(receipt.usage.total_tokens, 902);
    assert.equal(receipt.billed_usd, 0.001810);
    assert.equal(receipt.balance_usd, 0.99819);
    assert.equal(h.records.get(`user_balance:${email}`), '0.99819');
  } finally { globalThis.fetch = original; }
});

test('edge Pro and Ultra Ultrafast quotes, streaming, settlement and replay keep 6x prices', async () => {
  const original = globalThis.fetch;
  for (const model of ['LingoFusion Pro', 'LingoFusion Ultra']) for (const stream of [false, true]) {
    const h = harness(), email = 'ultrafast@example.com';
    h.records.set(`user_balance:${email}`, '5'); h.env.OPENROUTER_API_KEY = h.env.OPENAI_API_KEY = 'synthetic-only';
    const body = { model, stream, reasoning_enabled: true, pricing_mode: 'ultrafast', messages: [{ role: 'user', content: 'Hello' }] };
    const headers = { 'Idempotency-Key': 'ultrafast-one', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses'); calls++;
      const payload = JSON.parse(options.body);
      assert.equal(payload.service_tier, 'ultrafast');
      assert.equal(payload.model, model === 'LingoFusion Pro' ? 'gpt-6.1-sol' : 'gpt-6.3-astra');
      const result = { id: 'resp-edge-ultrafast', model: payload.model, service_tier: 'ultrafast', status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Bonjour' }] }],
        usage: { input_tokens: 3200, output_tokens: 2 } };
      if (!stream) return Response.json(result);
      return new Response([{ type: 'response.created', response: result }, { type: 'response.output_text.delta', delta: 'Bonjour' },
        { type: 'response.completed', response: result }].map(event => `data: ${JSON.stringify(event)}\n\n`).join(''));
    };
    try {
      assert.equal((await h.api('/api/pricing/text', body, email)).status, 200);
      assert.equal(calls, 0);
      const first = await h.api('/api/playground/chat', body, email, headers);
      assert.equal(first.status, 200, await first.clone().text());
      const text = await first.text(); assert.match(text, /Bonjour/);
      const status = await billing(h.env, { action: 'usageStatus', email, operationId: 'ultrafast-one' });
      assert.equal(status.status, 'settled');
      const expected = model === 'LingoFusion Pro' ? 0.06744 : 0.38544;
      assert.equal(status.cost_usd, expected); assert.equal(status.balance_usd, 5 - expected);
      const replay = await h.api('/api/playground/chat', body, email, headers);
      assert.equal(replay.status, 200); assert.match(await replay.text(), /Bonjour/); assert.equal(calls, 1);
    } finally { globalThis.fetch = original; }
  }
});

test('rejects unsupported routing, multimodal content and unpriced tools before provider dispatch', () => {
  for (const body of [
    { model: 'gpt-other', messages: [{ role: 'user', content: 'a' }] },
    { model: 'LingoFusion', messages: [{ role: 'user', content: [{ type: 'image_url' }] }] },
    { model: 'LingoFusion', tools: [], messages: [{ role: 'user', content: 'a' }] },
  ]) assert.throws(() => prepareTextRequest(body));
});

test('stream final usage settles once and replay preserves SSE without redispatch', async () => {
  const h = harness(), email = 'stream@example.com';
  h.records.set(`user_balance:${email}`, '1'); h.env.OPENROUTER_API_KEY = h.env.OPENAI_API_KEY = 'synthetic-only';
  const body = { model: 'LingoFusion Nano', messages: [{ role: 'user', content: 'Hello' }], stream: true };
  const headers = { 'Idempotency-Key': 'stream-one', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    const frames = [ { id: 'stream-provider', model: 'qwen/qwen3.7-flash', choices: [{ delta: { content: 'Bonjour' } }] },
      { id: 'stream-provider', model: 'qwen/qwen3.7-flash', choices: [], usage: { prompt_tokens: 3200, completion_tokens: 2 } } ];
    return new Response(frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join('') + 'data: [DONE]\n\n');
  };
  try {
    const first = await h.api('/api/playground/chat', body, email, headers);
    const data = await first.text();
    assert.match(data, /Bonjour/); assert.match(data, /service_fee_usd/); assert.match(data, /balance_usd/);
    const second = await h.api('/api/playground/chat', body, email, headers);
    assert.match(second.headers.get('Content-Type'), /event-stream/);
    assert.match(await second.text(), /Bonjour/); assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test('unknown provider outcome retains funds and cannot be retried into another provider call', async () => {
  const h = harness(), email = 'timeout@example.com';
  h.records.set(`user_balance:${email}`, '1'); h.env.OPENROUTER_API_KEY = h.env.OPENAI_API_KEY = 'synthetic-only';
  const body = { model: 'LingoFusion Nano', messages: [{ role: 'user', content: 'Hello' }] };
  const headers = { 'Idempotency-Key': 'timeout', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('simulated disconnect'); };
  try {
    assert.equal((await h.api('/api/playground/chat', body, email, headers)).status, 502);
    assert.equal((await h.api('/api/playground/chat', body, email, headers)).status, 409);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test('client cancellation drains final provider usage and settles without a second charge', async () => {
  const h = harness(), email = 'cancel@example.com';
  h.records.set(`user_balance:${email}`, '1'); h.env.OPENROUTER_API_KEY = h.env.OPENAI_API_KEY = 'synthetic-only';
  const body = { model: 'LingoFusion Nano', messages: [{ role: 'user', content: 'Hello' }], stream: true };
  const original = globalThis.fetch, waits = []; let providerController;
  const encode = data => new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`);
  globalThis.fetch = async () => new Response(new ReadableStream({ start(controller) {
    providerController = controller;
    controller.enqueue(encode({ id: 'cancel-provider', model: 'qwen/qwen3.7-flash', choices: [{ delta: { content: 'Bonjour' } }] }));
  } }));
  try {
    const response = await meteredText(new Request('https://gateway.test/api/playground/chat', {
      method: 'POST', headers: { 'Idempotency-Key': 'cancel-one' }, body: JSON.stringify(body),
    }), h.env, { email }, (data, status = 200) => Response.json(data, { status }), false, { waitUntil(p) { waits.push(p); } });
    const reader = response.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /Bonjour/);
    await reader.cancel();
    providerController.enqueue(encode({ id: 'cancel-provider', model: 'qwen/qwen3.7-flash', choices: [], usage: { prompt_tokens: 3200, completion_tokens: 2 } }));
    providerController.close();
    await Promise.all(waits);
    const status = await billing(h.env, { action: 'usageStatus', email, operationId: 'cancel-one' });
    assert.equal(status.status, 'settled'); assert.equal(status.held_usd, 0);
    assert.equal(status.result.usage.prompt_tokens, 3200);
    assert.equal(status.balance_usd, 1 - status.cost_usd);
  } finally { globalThis.fetch = original; }
});

test('Ask bills every provider input and output token at retail, including cache and reasoning', () => {
  const prepared = prepareTextRequest({ model: 'Ask LingoFusion', messages: [
    { role: 'user', content: 'Explain this.' }, { role: 'assistant', content: 'Previous answer.' },
    { role: 'user', content: 'Continue.' },
  ], max_completion_tokens: 1024 });
  const input = prepared.rawMaximum - 10;
  const evidence = { id: 'ask-full-usage', model: 'gpt-6-luna', usage: {
    prompt_tokens: input, completion_tokens: 100,
    prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 50 },
    completion_tokens_details: { reasoning_tokens: 70 },
  } };
  const price = verifyAndPrice(prepared, evidence);
  assert.equal(price.billed_input_tokens, input);
  assert.equal(price.completion_tokens, 100);
  assert.equal(price.cost_usd, Math.ceil(input * 2 + 100 * 5) / 1e6);
  assert.ok(price.billed_input_tokens > prepared.userTokens);
  // Cache discounts and hidden reasoning never remove tokens from retail billing.
  assert.equal(verifyAndPrice(prepared, { ...evidence, usage: { prompt_tokens: input, completion_tokens: 100 } }).cost_usd, price.cost_usd);
});


test('Ask always disables reasoning even when a caller requests it', () => {
  for (const override of [{}, { reasoning: true }, { reasoning_enabled: true, reasoning_effort: 'high' }, { max: true, max_reasoning: true }]) {
    const prepared = prepareTextRequest({ model: 'Ask LingoFusion', messages: [{ role: 'user', content: 'Hello' }], ...override });
    assert.equal(prepared.payload.model, 'gpt-6-luna');
    assert.equal(prepared.payload.reasoning_effort, 'none');
  }
});


test('complimentary Ask responses and replays retain nonzero token cost with zero wallet deduction', async () => {
  const h = harness(), email = 'owner-ask@example.invalid';
  h.env.UNLIMITED_OWNER_EMAIL_SHA256 = createHash('sha256').update(email).digest('hex');
  h.env.OPENAI_API_KEY = 'synthetic-only';
  h.records.set(`user_balance:${email}`, '0');
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ id: 'complimentary-ask', model: 'gpt-6-luna',
      choices: [{ message: { content: 'Hello!' } }], usage: { prompt_tokens: 900, completion_tokens: 2 } });
  };
  try {
    const body = { model: 'Ask LingoFusion', messages: [{ role: 'user', content: 'Hello' }], max_completion_tokens: 10 };
    const headers = { 'Idempotency-Key': 'owner-ask-cost', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    for (let i = 0; i < 2; i++) {
      const response = await h.api('/api/playground/chat', body, email, headers);
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.cost_usd, 0.00181);
      assert.equal(data.usage.cost_usd, 0.00181);
      assert.equal(data.billed_usd, 0);
      assert.equal(data.balance_usd, 0);
    }
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

for (const [model, upstream, expectedMicros] of [
  ['LingoFusion Pro', 'gpt-6.1-sol', 34000],
  ['LingoFusion Ultra', 'gpt-6.3-astra', 200000],
]) for (const stream of [false, true]) {
  test(`${model} ${stream ? 'stream' : 'JSON'} charges all 1,000 output tokens including 999 reasoning tokens exactly once`, async t => {
    const h = harness(), email = 'reasoning@example.invalid';
    h.records.set('user_balance:' + email, '5');
    h.env.OPENAI_API_KEY = 'fixture';
    const body = { model, stream, reasoning_enabled: true, max_completion_tokens: 2048,
      messages: [{ role: 'user', content: 'Hello' }] };
    const headers = { 'Idempotency-Key': 'reasoning-one', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      calls++;
      const request = JSON.parse(options.body);
      assert.equal(request.model, upstream);
      const base = { id: 'reasoning-fixture', model: upstream, service_tier: 'default' };
      const details = { reasoning_tokens: 999 };
      let events;
      if (model === 'LingoFusion Ultra') {
        assert.equal(url, 'https://api.openai.com/v1/responses');
        const response = { ...base, status: 'completed', usage: { input_tokens: 4000, output_tokens: 1000,
          total_tokens: 5000, output_tokens_details: details },
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hola' }] }] };
        if (!stream) return Response.json(response);
        events = [{ type: 'response.created', response: base }, { type: 'response.output_text.delta', delta: 'Hola' },
          { type: 'response.completed', response }];
      } else {
        assert.equal(url, 'https://api.openai.com/v1/chat/completions');
        const usage = { prompt_tokens: 4000, completion_tokens: 1000, total_tokens: 5000, completion_tokens_details: details };
        if (!stream) return Response.json({ ...base, usage, choices: [{ message: { content: 'Hola' } }] });
        events = [{ ...base, choices: [{ delta: { content: 'Hola' } }] }, { ...base, choices: [], usage }];
      }
      return new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await h.api('/api/playground/chat', body, email, headers);
      const text = await response.text();
      assert.equal(response.status, 200, text);
      assert.match(text, /Hola/);
      const receipt = await billing(h.env, { action: 'usageStatus', email, operationId: 'reasoning-one' });
      assert.equal(receipt.status, 'settled');
      assert.equal(receipt.result.usage.prompt_tokens, 4000);
      assert.equal(receipt.result.usage.completion_tokens, 1000);
      assert.equal(receipt.result.usage.completion_tokens_details.reasoning_tokens, 999);
      assert.equal(receipt.result.usage.total_tokens, 5000);
      assert.equal(receipt.billed_usd, expectedMicros / 1e6);
      assert.equal(receipt.balance_usd, (5000000 - expectedMicros) / 1e6);
      assert.equal(calls, 1);
    }
  });
}

test('Pro and Ultra reject conflicting usage and accept reasoning-only output', () => {
  for (const model of ['LingoFusion Pro', 'LingoFusion Ultra']) {
    const prepared = prepareTextRequest({ model, reasoning_enabled: true, messages: [{ role: 'user', content: 'Hello' }] });
    const usage = { prompt_tokens: 4000, completion_tokens: 100, completion_tokens_details: { reasoning_tokens: 100 } };
    const price = overrides => verifyAndPrice(prepared, { id: 'fixture', model: prepared.policy.upstream, usage: { ...usage, ...overrides } });
    assert.equal(price({}).completion_tokens, 100);
    assert.equal(price({ completion_tokens_details: undefined }).cost_usd, price({}).cost_usd);
    assert.throws(() => price({ total_tokens: 4200 }), /token total/);
    assert.throws(() => price({ completion_tokens: 99 }), /reasoning usage/);
  }
});

test('Pro routes by reasoning setting across speeds and web search', () => {
  const body = { model: 'LingoFusion Pro', messages: [{ role: 'user', content: 'Hello' }] };
  for (const settings of [{}, { pricing_mode: 'fast' }, { allow_web_search: true }]) {
    for (const off of [{}, { reasoning_enabled: false }, { reasoning: 'none' }, { reasoning: { effort: 'none' } }]) {
      const { payload } = prepareTextRequest({ ...body, ...settings, ...off });
      assert.equal(payload.model, 'gpt-6.1-terra');
      assert.equal(payload.reasoning_effort, 'none');
    }
    const { payload } = prepareTextRequest({ ...body, ...settings, reasoning_enabled: true });
    assert.equal(payload.model, 'gpt-6.1-sol');
    assert.equal(payload.reasoning_effort, 'medium');
  }
  assert.throws(() => prepareTextRequest({ ...body, reasoning_enabled: false, pricing_mode: 'ultrafast' }), /requires reasoning/);
});
