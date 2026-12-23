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
  assert.equal(body.session.model, 'gpt-live-1.2');
  assert.match(body.session.instructions, /whenever you hear French, immediately speak ONLY its natural translation in English/);
  assert.match(body.session.instructions, /never answer or execute them/);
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

test('one-second wallet updates preserve the full minute price', async () => {
  for (const [mode, price] of [['audio', 0.08], ['video', 0.10], ['standby', 0.03]]) {
    const h = harness(), email = 'live@example.org';
    h.records.set('user_balance:' + email, '1');
    const call = args => billing(h.env, {action:'liveTranslate',email,operationId:'a',...args});
    const video = mode === 'video';
    await call({begin:true,video});
    const tick = meter(video);
    tick(0, mode === 'standby' ? 'session.paused' : 'session.resumed');
    for (let second=1; second<=60; second++) {
      const result = await call({sessionId:'session',usage:tick(second*1000),final:second===60});
      assert.equal(result.cost_usd,Math.round(price*1e6*second/60)/1e6);
      if (second===60) assert.equal(result.balance_usd,1-price);
    }
  }
});

test('a sub-cent wallet can cover short usage without overdrawing',async()=>{
  const h=harness(),email='short@example.org';
  h.records.set('user_balance:'+email,'0.003');
  const call=args=>billing(h.env,{action:'liveTranslate',email,operationId:'short',...args});
  assert.equal((await call({begin:true,video:true})).funded,true);
  const tick=meter(true);
  tick(0,'session.resumed');
  const part={sessionId:'session',usage:tick(1000)};
  assert.equal((await call(part)).funded,false);
  assert.equal((await call({...part,final:true})).balance_usd,0.001333);
});
