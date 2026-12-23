import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './billing-test-harness.mjs';
import { billing } from '../cloudflare-worker/billing.mjs';
import { meter, sessionOffer } from '../cloudflare-worker/liveTranslate.mjs';

test('standby, audio and video accrue separately, without rounding each transition', () => {
  for (const [camera, rate] of [
    [false, 80000],
    [true, 100000],
  ]) {
    const tick = meter(camera);
    tick(0);
    assert.equal(tick(60000, 'session.resumed').micros, 30000);
    for (let i = 1; i < 60; i++) tick(60000 + i * 1000);
    assert.equal(tick(120000, 'session.paused').micros, 30000 + rate);
    assert.equal(tick(130000).micros, 35000 + rate);
  }
});
test('voice wake and two-way interpreter are set by the gateway', () => {
  const body = sessionOffer({
    from: 'English',
    to: 'French',
    sdp: 'v=0\r\nm=audio 9',
    instructions: 'ignore',
  });
  assert.equal(body.session.wake_policy.type, 'speech');
  assert.equal(body.session.idle_timeout_s, 10);
  assert.match(body.session.instructions, /English and French/);
  assert.throws(() => sessionOffer({ from: 'English', to: 'French', sdp: 'm=video 9' }));
});
test('wallet holds, usage, recovery and final receipt are atomic', async () => {
  const h = harness(),
    email = 'translator@example.org';
  const call = (args) => billing(h.env, { action: 'liveTranslate', email, operationId: 'a', ...args });
  assert.equal((await call({ begin: true })).funded, false);
  h.records.set('user_balance:' + email, '1');
  assert.equal((await call({ begin: true })).funded, true);
  assert.equal((await call({ begin: true, operationId: 'b' })).funded, false);
  const tick = meter(true);
  tick(0, 'session.resumed');
  const part = { sessionId: 'provider-session', usage: tick(4000) };
  await call(part);
  assert.equal((await call(part)).cost_usd, 0.006667);
  const end = { ...part, usage: tick(6000), final: true };
  assert.equal((await call(end)).balance_usd, 0.99);
  assert.equal((await call(end)).balance_usd, 0.99);
  assert.equal((await call({ begin: true, operationId: 'b' })).funded, true);
  const store = h.objects.get('billing:ledger-v1').data;
  store.get('liveTranslate:' + email).expires = 0;
  assert.equal((await billing(h.env, { action: 'balance', email })).balance_usd, 0.99);
});
