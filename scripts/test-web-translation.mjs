import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './billing-test-harness.mjs';
import {prepareTextRequest,verifyAndPrice} from '../shared/textRequestCore.mjs';
import {fetchTextProvider} from '../shared/textProvider.mjs';
import {billing} from '../cloudflare-worker/billing.mjs';
const source='What does floccinaucinihilipilification mean?';
const body=model=>({model,allow_web_search:true,messages:[{role:'user',content:source}]});
const query = 'floccinaucinihilipilification French meaning';
const searchUrl = 'https://api.deepseek.com/v1/tools/search';
const result = { url: 'https://example.invalid/term', title: 'Synthetic dictionary', snippet: 'A rare word' };
function reply(model, lookup = false) {
  return { id: lookup ? 'start' : 'finish', model, status: 'completed', service_tier: 'default',
    output: lookup ? [{ type: 'function_call', name: 'lookup_terminology', arguments: JSON.stringify({ query }), call_id: 'term' }]
      : [{ type: 'message', content: [{ type: 'output_text', text: 'Que signifie ce terme ?' }] }],
    usage: { input_tokens: 4000, output_tokens: 10, output_tokens_details: { reasoning_tokens: 3 } } };
}
function fixture(calls, results, stream) {
  return async (url, options) => {
    const p = JSON.parse(options.body);
    calls.push({ url, p, headers: options.headers });
    if (url === searchUrl) return results === null ? new Response('', { status: 503 }) : Response.json({ results });
    const continued = p.previous_response_id || p.input.at(-1).type === 'function_call_output';
    const response = reply(p.model, !continued);
    if (!stream) return Response.json(response);
    const events = [{ type: 'response.created', response }];
    if (continued) events.push({ type: 'response.output_text.delta', delta: 'Que signifie ce terme ?' });
    events.push({ type: 'response.completed', response });
    return new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
  };
}

test('without a requested lookup only the translator runs, with no search fee', async () => {
  for (const model of ['LingoFusion Spark', 'LingoFusion Lite', 'LingoFusion', 'LingoFusion Pro', 'LingoFusion Ultra']) {
    const prepared = prepareTextRequest(body(model));
    let calls = 0;
    const r = await fetchTextProvider(prepared, {}, async (url, options) => {
      calls++;
      assert.equal(url, model === 'LingoFusion Spark' ? 'https://openrouter.ai/api/v1/responses' : 'https://api.openai.com/v1/responses');
      const p = JSON.parse(options.body);
      assert.equal(p.model, prepared.policy.upstream);
      assert.doesNotMatch(JSON.stringify(p.input), /External lookup is unavailable|at most one targeted lookup/);
      assert.deepEqual(p.tools.map(t => t.type), prepared.persistent ? ['function', 'clock'] : ['function']);
      assert.equal(p.tools[0].name, 'lookup_terminology');
      assert.equal(p.parallel_tool_calls, false);
      assert.equal(p.input.at(-1).content, source);
      return Response.json(reply(p.model));
    }, undefined, 'fixture');
    assert.equal(verifyAndPrice(prepared, await r.json()).web_search_cost_usd, 0);
    assert.equal(calls, 1);
  }
  assert.throws(() => prepareTextRequest({ ...body('LingoFusion Lite'), pricing_mode: 'fast' }), /Standard speed/);
  assert.throws(() => prepareTextRequest({ ...body('LingoFusion'), tools: [{}] }), /Client-defined/);
});

test('missing DeepSeek key blocks lookup before reservation', async () => {
  const h = harness(), email = 'lookup@example.invalid';
  h.records.set('user_balance:' + email, '10');
  h.env.OPENAI_API_KEY = 'synthetic-only';
  const response = await h.api('/api/playground/chat', body('LingoFusion'), email, { 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' });
  assert.equal(response.status, 503);
  assert.equal((await billing(h.env, { action: 'balance', email })).balance_usd, 10);
});

for (const [model, upstream, cost] of [
  ['LingoFusion Spark', 'qwen/qwen3.7-flash', 0.010405],
  ['LingoFusion Lite', 'gpt-5.6-luna', 0.01404],
  ['LingoFusion', 'gpt-6-luna', 0.0181],
]) for (const stream of [false, true]) test(model + ' DeepSeek lookup, combined usage and replay, stream=' + stream, async t => {
  const spark = model === 'LingoFusion Spark';
  const h = harness(), email = 'lookup@example.invalid', calls = [];
  h.records.set('user_balance:' + email, '10');
  h.env.OPENAI_API_KEY = 'synthetic-only';
  h.env.OPENROUTER_API_KEY = 'router-only';
  h.env.DEEPSEEK_API_KEY = 'search-only';
  t.mock.method(globalThis, 'fetch', fixture(calls, [result], stream));
  const headers = { 'Idempotency-Key': 'lookup-one', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
  for (let i = 0; i < 2; i++) {
    const r = await h.api('/api/playground/chat', { ...body(model), stream }, email, headers);
    const text = await r.text();
    assert.equal(r.status, 200, text);
    assert.match(text, /Que signifie/);
    assert.equal(calls.length, 3);
    assert.equal(calls[1].url, searchUrl);
    assert.deepEqual(calls[1].p, { query, count: 5 });
    assert.equal(calls[1].headers.Authorization, 'Bearer search-only');
    for (const call of [calls[0], calls[2]]) {
      assert.equal(call.p.model, upstream);
      assert.equal(call.url, spark ? 'https://openrouter.ai/api/v1/responses' : 'https://api.openai.com/v1/responses');
      assert.equal(call.headers.Authorization, spark ? 'Bearer router-only' : 'Bearer synthetic-only');
    }
    if (spark) {
      assert.equal(calls[2].p.previous_response_id, undefined);
      assert.deepEqual(calls[2].p.input.slice(0, -2), calls[0].p.input);
      assert.equal(calls[2].p.input.at(-2).type, 'function_call');
      assert.equal(calls[2].p.input.at(-1).call_id, 'term');
    } else assert.equal(calls[2].p.previous_response_id, 'start');
    assert.equal(calls[2].p.max_output_tokens, 502);
    assert.equal(calls[2].p.tools[0].name, 'lookup_terminology');
    assert.match(calls[2].p.input.at(-1).output, /rare word/);
    const receipt = await billing(h.env, { action: 'usageStatus', email, operationId: 'lookup-one' });
    assert.equal(receipt.status, 'settled', text);
    const data = receipt.result;
    assert.equal(data.usage.web_search_cost_usd, 0.0045);
    assert.equal(data.usage.prompt_tokens, 8000);
    assert.equal(data.usage.completion_tokens, 20);
    assert.equal(data.usage.completion_tokens_details.reasoning_tokens, 6);
    assert.equal(data.cost_usd, Number((cost - 0.0055).toFixed(6)));
    assert.equal(receipt.balance_usd, Number((10 - (cost - 0.0055)).toFixed(6)));
    assert.equal(data.web_search_sources[0].title, result.title);
  }
});

test('empty and failed lookups continue Ultra with the clock and no search charge', async () => {
  for (const results of [[], null]) {
    const prepared = prepareTextRequest(body('LingoFusion Ultra')), calls = [];
    const r = await fetchTextProvider(prepared, {}, fixture(calls, results, false), undefined, 'fixture');
    const data = await r.json();
    assert.deepEqual(calls[2].p.tools.map(t => t.type), results ? ['function', 'clock'] : ['clock']);
    assert.equal(verifyAndPrice(prepared, data).web_search_cost_usd, 0);
    assert.equal(data.web_search_status, results ? 'empty' : 'unavailable');
    assert.throws(() => verifyAndPrice(prepared, { ...data, web_search_calls: 2 }), /Unverified/);
  }
});
test('Ultra always uses persistent reasoning regardless of legacy effort controls', () => {
  const ultra = { model: 'LingoFusion Ultra', messages: [{ role: 'user', content: source }] };
  for (const options of [{}, { persistent: false }, { max: true }, { reasoning_effort: 'high' },
    { reasoning_effort: 'max' }, { allow_web_search: true }, { pricing_mode: 'fast' }, { pricing_mode: 'ultrafast' }]) {
    const prepared = prepareTextRequest({ ...ultra, ...options });
    assert.equal(prepared.persistent, true);
    assert.equal(prepared.payload.reasoning_effort, undefined);
    assert.equal(prepared.payload.reasoning.experimental.persistent.deadline, '24h');
  }
  assert.throws(() => prepareTextRequest({ ...ultra, model: 'LingoFusion Pro', persistent: true }), /requires Ultra/);
});

test('Ultra Persistent uses the hosted clock, streams and settles even at deadline', async () => {
  const h = harness(), email = 'persistent@example.invalid';
  h.records.set('user_balance:' + email, '10');
  h.env.OPENAI_API_KEY = 'synthetic-only';
  const original = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, opts) => {
    const request = JSON.parse(opts.body);
    sent = { url, request };
    const result = reply(request.model, false);
    result.status = 'incomplete';
    result.incomplete_details = { reason: 'reasoning_deadline_exceeded' };
    result.output.unshift({ type: 'reasoning_deadline', deadline: 123456 });
    const events = [{ type: 'response.created', response: result },
      { type: 'response.output_text.delta', delta: 'Que signifie' },
      { type: 'response.incomplete', response: result }];
    return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''));
  };
  try {
    const headers = { 'Idempotency-Key': 'persistent-one', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    const request = { model: 'LingoFusion Ultra', stream: true,
      max_completion_tokens: 16384, messages: [{ role: 'user', content: source }] };
    const r = await h.api('/api/playground/chat', request, email, headers);
    const data = await r.text();
    assert.equal(r.status, 200, data);
    assert.equal(sent.url, 'https://api.openai.com/v1/responses');
    assert.equal(sent.request.model, 'gpt-6.3-astra');
    assert.deepEqual(sent.request.tools, [{ type: 'clock' }]);
    assert.deepEqual(sent.request.reasoning, { experimental: { persistent: { deadline: '24h' } } });
    assert.equal(sent.request.max_output_tokens, 16384);
    assert.equal(sent.request.reasoning_effort, undefined);
    assert.match(data, /Que signifie/);
    assert.match(data, /reasoning_deadline_exceeded/);
    assert.match(data, /"web_search_cost_usd":0/);
    assert.match(data, /"balance_usd":9\./);
  } finally { globalThis.fetch = original; }
});

for (const stream of [false, true]) for (const limit of ['none', 'balance', 'cap', 'duplicate']) {
  test(`multi-search ${stream ? 'stream' : 'JSON'} with ${limit} constraint`, async t => {
    const h = harness(), email = 'multi@example.invalid';
    const request = { ...body('LingoFusion'), stream };
    const initial = prepareTextRequest(request).maximum.cost_usd;
    if (limit === 'cap') request.max_cost_usd = initial;
    const balance = limit === 'balance' ? initial : 10;
    h.records.set('user_balance:' + email, String(balance));
    h.env.OPENAI_API_KEY = 'synthetic-only';
    h.env.DEEPSEEK_API_KEY = 'search-only';
    const headers = { 'Idempotency-Key': 'multi', 'X-LingoFusion-Client-Token': 'lf_play_secure_649f7' };
    let turns = 0, searches = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      if (url === searchUrl) {
        searches++;
        return Response.json({ results: searches === 2 ? [] : [result, { ...result, url: result.url + searches }] });
      }
      const p = JSON.parse(options.body);
      if (turns) assert.equal(p.previous_response_id, 'turn' + turns);
      assert.equal(p.max_output_tokens, 512 - turns * 10);
      const useTool = p.tools.some(t => t.name === 'lookup_terminology') && turns < 12;
      const response = reply(p.model, useTool);
      response.id = 'turn' + (++turns);
      if (useTool) response.output[0].arguments = JSON.stringify({ query: limit === 'duplicate' ? query : query + turns });
      if (!stream) return Response.json(response);
      const events = [{ type: 'response.created', response }];
      if (!useTool) events.push({ type: 'response.output_text.delta', delta: 'Que signifie ce terme ?' });
      events.push({ type: 'response.completed', response });
      return new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
    });
    for (let repeat = 0; repeat < 2; repeat++) {
      const r = await h.api('/api/playground/chat', request, email, headers);
      const text = await r.text();
      assert.equal(r.status, 200, text);
      assert.match(text, /Que signifie/);
      if (limit === 'none') assert.equal(searches, 12);
      else if (limit === 'duplicate') assert.equal(searches, 1);
      else assert.ok(searches > 1 && searches < 12);
      const billed = searches - Number(searches >= 2);
      const receipt = await billing(h.env, { action: 'usageStatus', email, operationId: 'multi' });
      assert.equal(receipt.status, 'settled');
      assert.equal(receipt.result.web_search_calls, billed);
      assert.equal(receipt.result.usage.web_search_cost_usd, Number((billed * 0.0045).toFixed(6)));
      if (stream) {
        const frames = text.split('\n\n').filter(line => line.startsWith('data: {')).map(line => JSON.parse(line.slice(6)));
        assert.equal(frames.filter(frame => frame.web_search_status === 'searching').length, repeat ? 0 : searches);
        if (!repeat) {
          assert.equal(frames[0].web_search_status, 'searching');
          assert.equal(frames[0].web_search_calls, 0);
          assert.equal(frames[1].web_search_calls, 1);
        }
        assert.equal(frames.at(-1).usage.web_search_cost_usd, Number((billed * 0.0045).toFixed(6)));
      }
      assert.equal(receipt.result.web_search_sources.length, billed + 1);
      assert.equal(receipt.result.usage.prompt_tokens, turns * 4000);
      assert.equal(receipt.result.usage.completion_tokens_details.reasoning_tokens, turns * 3);
      const costMicros = turns * 4050 + billed * 4500;
      assert.equal(receipt.billed_usd, costMicros / 1e6);
      assert.equal(receipt.balance_usd, (Math.round(balance * 1e6) - costMicros) / 1e6);
      if (limit === 'cap') assert.ok(receipt.billed_usd <= initial);
      if (limit === 'none') assert.ok(receipt.billed_usd > initial - 0.0055 || limit === "none");
    }
  });
}

test('Spark carries each tool exchange forward and finishes after a duplicate query', async () => {
  const prepared = prepareTextRequest(body('LingoFusion Spark'));
  prepared.extendSearch = async () => true;
  let turns = 0, searches = 0;
  const response = await fetchTextProvider(prepared, {}, async (url, options) => {
    if (url === searchUrl) {
      searches++;
      return Response.json({ results: [result] });
    }
    const p = JSON.parse(options.body);
    const history = p.input.slice(prepared.payload.messages.length);
    assert.equal(history.length, 2 * turns);
    for (let i = 0; i < turns; i++) {
      assert.equal(history[2 * i].call_id, 'call-' + i);
      assert.equal(history[2 * i + 1].call_id, 'call-' + i);
    }
    assert.equal(p.tools.length, turns < 3 ? 1 : 0);
    const data = reply(p.model, turns < 3);
    data.id = 'turn-' + turns;
    if (turns < 3) {
      data.output[0].call_id = 'call-' + turns;
      data.output[0].arguments = JSON.stringify({ query: turns === 0 ? query : 'second term' });
    } else assert.equal(JSON.parse(history.at(-1).output).status, 'duplicate');
    turns++;
    return Response.json(data);
  }, undefined, 'fixture');
  assert.equal(turns, 4);
  assert.equal(searches, 2);
  assert.equal(verifyAndPrice(prepared, await response.json()).web_search_cost_usd, 0.009);
});
