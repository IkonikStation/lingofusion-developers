import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = await mkdtemp(join(tmpdir(), 'lf-node-auto-'));
process.env.LINGOFUSION_SKIP_LOCAL_ENV = 'true';
process.env.LINGOFUSION_DATA_DIR = dir;
process.env.LINGOFUSION_REAL_MODELS = 'true';
process.env.OPENAI_API_KEY = 'mock-decisions-and-translation';
process.env.OPENROUTER_API_KEY = 'mock-spark-translation';
const { createApiServer } = await import('../server.mjs');

const sql = new DatabaseSync(join(dir, 'platform.sqlite'));
const server = createApiServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const realFetch = globalThis.fetch;
let routerCalls = 0;
let translationCalls = 0;
let route = 'lingofusion-spark';
let observedInput;
let callsBeforeTranslation;
let balanceBeforeRouting;
const balance = () => sql.prepare('SELECT balance_usd FROM users').get().balance_usd;
const reservations = () => sql.prepare('SELECT status, actual_micros, provider_request_id, maximum_micros FROM text_usage_reservations ORDER BY rowid').all();
const entries = () => sql.prepare('SELECT model_id, cost_usd FROM usage_ledger ORDER BY rowid').all();

globalThis.fetch = async (url, options) => {
  const endpoint = new URL(url);
  if (endpoint.origin === base) return realFetch(url, options);
  if (endpoint.href === 'https://api.openai.com/v1/decisions') {
    assert.equal(options.headers.Authorization, 'Bearer mock-decisions-and-translation');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'gpt-6-luna');
    assert.equal(payload.questions.length, 1);
    assert.deepEqual(payload.questions[0].choices.map(choice => choice.value),
      ['lingofusion-spark', 'lingofusion-lite', 'lingofusion', 'lingofusion-pro', 'lingofusion-ultra']);
    observedInput = JSON.parse(payload.input.find(message => message.role === 'user').content);
    routerCalls++;
    balanceBeforeRouting = balance();
    return Response.json({
      model: 'gpt-6-luna',
      answers: [{ type: 'choice', name: 'translation_model', choice: route }],
      usage: { input_tokens: 200, output_tokens: 0 },
    });
  }
  if (endpoint.pathname === '/api/v1/chat/completions' || endpoint.pathname === '/v1/responses') {
    const spark = endpoint.hostname === 'openrouter.ai';
    const payload = JSON.parse(options.body);
    const model = spark ? 'qwen/qwen3.7-flash' : 'gpt-6.3-astra';
    assert.equal(payload.model, model);
    assert.equal(options.headers.authorization, `Bearer ${spark ? 'mock-spark-translation' : 'mock-decisions-and-translation'}`);
    assert.equal(payload.stream, false);
    const source = JSON.parse((spark ? payload.messages : payload.input).at(-1).content);
    assert.equal(source.source_text, observedInput.source_text);
    if (!spark) assert.match(source.reference_context, /exact dosage/i);
    callsBeforeTranslation = routerCalls;
    translationCalls++;
    if (!spark) {
      assert.equal(payload.reasoning.experimental.persistent.deadline, '24h');
      return Response.json({ id: `mock-translation-${translationCalls}`, model, service_tier: 'default', status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Traduction de test' }] }],
        usage: { input_tokens: 300, output_tokens: 4 } });
    }
    return Response.json({ id: `mock-translation-${translationCalls}`, model, service_tier: 'default',
      choices: [{ message: { content: spark ? 'Bonjour' : 'Traduction de test' } }],
      usage: { prompt_tokens: 300, completion_tokens: 4 } });
  }
  throw new Error(`Unexpected external network request: ${endpoint.origin}`);
};

const post = (path, body, key, operation) => fetch(base + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json',
    ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(operation ? { 'Idempotency-Key': operation } : {}) },
  body: JSON.stringify(body),
});
const request = { model: 'lingofusion-auto', input: 'Hello', from_language: 'English', to_language: 'French', max_completion_tokens: 32 };
try {
  const discovery = await (await fetch(base + '/v1/models')).json();
  assert.ok(discovery.data.some(model => model.id === 'lingofusion-auto' && model.pricing === 'selected_model'));
  const quote = await (await post('/api/pricing/text', request)).json();
  assert.ok(quote.maximum_cost_usd > 0);
  assert.equal(quote.maximum_service_fee_usd, 0);
  assert.equal(routerCalls, 0);
  assert.equal((await post('/v1/translate', request)).status, 401);

  const key = (await (await post('/api/keys', { name: 'isolated test key' })).json()).secret;
  assert.equal((await post('/v1/chat/completions', { ...request, messages: [{ role: 'user', content: 'Hello' }] }, key)).status, 400);
  assert.equal((await post('/v1/translate', request, key, 'unfunded')).status, 402);
  assert.equal(routerCalls, 0);

  sql.prepare('UPDATE users SET balance_usd = 5').run();
  const simple = await post('/v1/translate', request, key, 'simple');
  assert.equal(simple.status, 200, JSON.stringify(await simple.clone().json()));
  const result = await simple.json();
  assert.equal(result.model, 'lingofusion-auto');
  assert.equal(result.selected_model, 'lingofusion-spark');
  assert.equal(result.output_text, 'Bonjour');
  assert.equal(result.billed_usd, 0.000016);
  assert.equal(result.service_fee_usd, 0);
  assert.equal(balance(), 4.999984);
  assert.equal(balanceBeforeRouting, Number((5 - quote.maximum_cost_usd).toFixed(6)));
  assert.equal(callsBeforeTranslation, 1);

  const replay = await (await post('/v1/translate', request, key, 'simple')).json();
  assert.equal(replay.replay, true);
  assert.equal(replay.selected_model, 'lingofusion-spark');
  assert.equal(replay.billed_usd, 0.000016);
  assert.equal((await post('/v1/translate', { ...request, input: 'Salut' }, key, 'simple')).status, 409);
  assert.equal(routerCalls, 1);
  assert.equal(translationCalls, 1);

  route = 'lingofusion-ultra';
  const sensitive = { ...request, input: 'No repeat dose.', glossary: 'dose = dose', accuracy_requirements: 'Preserve exact dosage' };
  const hard = await (await post('/v1/translate', sensitive, key, 'hard')).json();
  assert.equal(observedInput.accuracy_requirements, 'Preserve exact dosage');
  assert.equal(hard.selected_model, 'lingofusion-ultra');
  assert.equal(hard.billed_usd, 0.00648);
  assert.equal(balance(), 4.993504);

  route = 'unlisted-provider-model';
  const failed = await post('/v1/translate', request, key, 'router-failure');
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).error, 'auto_routing_failed');
  assert.equal(balance(), 4.993504);
  const failedReplay = await post('/v1/translate', request, key, 'router-failure');
  assert.equal(failedReplay.status, 502);
  assert.equal((await failedReplay.json()).replay, true);
  assert.equal(routerCalls, 3);
  assert.equal(translationCalls, 2);
  assert.deepEqual(entries().map(({ model_id, cost_usd }) => [model_id, cost_usd]), [
    ['LingoFusion Spark', 0.000016], ['LingoFusion Ultra', 0.00648],
  ]);
  const failedReservation = reservations().at(-1);
  assert.equal(failedReservation.status, 'released');
  assert.equal(failedReservation.actual_micros, 0);
  assert.equal(failedReservation.provider_request_id, null);
  console.log('Node Auto: authenticated HTTP flow, routing, reserve before provider, selected-model price parity, replay, and no debit on failed routing.');
} finally {
  globalThis.fetch = realFetch;
  await new Promise(resolve => server.close(resolve));
  sql.close();
  await rm(dir, { recursive: true, force: true });
}
