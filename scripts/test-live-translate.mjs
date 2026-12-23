import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { harness } from './billing-test-harness.mjs';
import { billing } from '../cloudflare-worker/billing.mjs';
import { liveTranslate, meter, sessionOffer } from '../cloudflare-worker/liveTranslate.mjs';

test('standby, audio and video accrue separately, without rounding each transition', () => {
  for (const [camera, rate] of [
    [false, 80000],
    [true, 100000],
  ]) {
    const tick = meter(camera);
    assert.equal(tick(0).mode, camera ? 'video' : 'audio');
    for (let i = 1; i < 60; i++) tick(i * 1000);
    assert.equal(tick(60000, 'session.paused').micros, rate);
    assert.equal(tick(120000, 'session.resumed').micros, rate + 30000);
    assert.equal(tick(130000, 'session.paused').micros, Math.round(rate + 30000 + rate / 6));
    assert.equal(tick(140000, 'session.input_transcript.delta').mode, camera ? 'video' : 'audio');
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
  assert.equal(body.session.speech_eagerness, 'high');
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

test('unlimited owner accounts still report calculated Live Translate cost without deducting balance', async () => {
  const h = harness(),
    owner = 'owner@example.org';
  h.env.UNLIMITED_OWNER_EMAIL_SHA256 = createHash('sha256').update(owner).digest('hex');
  h.records.set('user_balance:' + owner, '0');
  const call = (args) => billing(h.env, { action: 'liveTranslate', email: owner, operationId: 'owner-lt', ...args });
  assert.equal((await call({ begin: true, video: false })).funded, true);
  const tick = meter(false);
  tick(0, 'session.resumed');
  const mid = await call({ sessionId: 'sess-owner', usage: tick(15000) });
  assert.equal(mid.funded, true);
  assert.equal(mid.cost_usd, 0.02);
  assert.equal(mid.billed_usd, 0);
  assert.equal(mid.balance_usd, 0);
  const end = await call({ sessionId: 'sess-owner', usage: tick(60000), final: true });
  assert.equal(end.cost_usd, 0.08);
  assert.equal(end.billed_usd, 0);
  assert.equal(end.balance_usd, 0);
});

test('attach WebSocket handshake cancels its timeout after connecting so sessions do not cut off', async () => {
  const h = harness();
  h.env.SESSION_SECRET = 'test-secret';
  h.env.OPENAI_API_KEY = 'sk-test';
  h.records.set('user_balance:user@example.org', '1');
  class FakeSocket extends EventTarget {
    readyState = 1;
    sent = [];
    accept() {}
    send(data) { this.sent.push(data); }
    close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
  }
  const origPair = globalThis.WebSocketPair;
  const origResponse = globalThis.Response;
  let clientSock, serverSock, attachSignal;
  globalThis.WebSocketPair = function () {
    clientSock = new FakeSocket();
    serverSock = new FakeSocket();
    return { 0: clientSock, 1: serverSock };
  };
  globalThis.Response = class extends origResponse {
    constructor(body, init) {
      if (init?.status === 101) {
        return { status: 101, webSocket: init.webSocket };
      }
      super(body, init);
    }
  };
  const sideSock = new FakeSocket();
  const providerFetch = async (url, opts) => {
    if (url.endsWith('/v1/live/sessions')) {
      return origResponse.json({ session: { id: 'sess-1' }, transport: { sdp: 'v=0\r\nm=audio 9' } });
    }
    if (url.endsWith('/attach')) {
      attachSignal = opts.signal;
      return { webSocket: sideSock };
    }
    return new origResponse(null, { status: 200 });
  };
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  try {
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    let attachTimerId = null;
    let attachTimerCleared = false;
    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(fn, ms, ...args);
      if (ms === 8000) attachTimerId = id;
      return id;
    };
    globalThis.clearTimeout = (id) => {
      if (id === attachTimerId) attachTimerCleared = true;
      return origClearTimeout(id);
    };
    try {
      const req = new Request('https://example.org/api/playground/live-translate', {
        headers: { Upgrade: 'websocket' },
      });
      const res = liveTranslate(req, h.env, ctx, async () => ({ email: 'user@example.org' }), providerFetch);
      assert.equal(res.status, 101);
      serverSock.dispatchEvent(Object.assign(new Event('message'), {
        data: JSON.stringify({ token: 'tok', from: 'English', to: 'French', sdp: 'v=0\r\nm=audio 9' }),
      }));
      await Promise.all(pending);
      assert.ok(attachSignal, 'attach fetch should receive an AbortSignal');
      assert.equal(attachSignal.aborted, false);
      assert.equal(attachTimerCleared, true, 'attach handshake timeout must be cleared once connected');
      assert.ok(serverSock.sent.some((m) => JSON.parse(m).type === 'answer'));
      serverSock.dispatchEvent(Object.assign(new Event('message'), { data: 'stop' }));
      await Promise.all(pending);
    } finally {
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  } finally {
    globalThis.WebSocketPair = origPair;
    globalThis.Response = origResponse;
  }
});
