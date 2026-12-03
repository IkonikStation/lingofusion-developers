import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './billing-test-harness.mjs';
import { CREDIT_OFFER_KEY, parseCreditOffer, creditOfferActive } from '../shared/creditOffer.mjs';
const campaign = now => ({ id: 'five-minute-test', amountCents: 100, startsAt: now - 1000, endsAt: now + 299000 });
test('only a fixed $1, five-minute campaign is accepted', () => {
  const offer = campaign(Date.now());
  assert.ok(parseCreditOffer(JSON.stringify(offer)));
  assert.equal(parseCreditOffer({ ...offer, amountCents: 10000 }), null);
  assert.equal(parseCreditOffer({ ...offer, endsAt: offer.endsAt + 1 }), null);
  assert.equal(parseCreditOffer('invalid'), null);
  assert.equal(creditOfferActive(offer, offer.startsAt - 1), false);
  assert.equal(creditOfferActive(offer, offer.startsAt), true);
  assert.equal(creditOfferActive(offer, offer.endsAt), false);
});
test('authenticated claims credit once atomically; payload cannot choose owner or amount', async () => {
  const h = harness(), now = Date.now();
  h.records.set(CREDIT_OFFER_KEY, JSON.stringify(campaign(now)));
  h.records.set('user_balance:alice@example.com', '2.345678');
  const responses = await Promise.all(Array.from({ length: 30 }, () => h.api('/api/credit-offer', { email: 'victim@example.com', amountCents: 999999 }, 'alice@example.com')));
  for (const r of responses) { assert.equal(r.status, 200); assert.equal((await r.json()).credited_usd, 1); }
  assert.equal(h.records.get('user_balance:alice@example.com'), '3.345678');
  assert.equal(h.records.get('user_balance:victim@example.com'), undefined);
  assert.equal((await (await h.api('/api/credit-offer', undefined, 'alice@example.com')).json()).claimed, true);
  assert.equal((await h.api('/api/credit-offer', {}, 'bob@example.com')).status, 200);
  assert.equal(h.records.get('user_balance:bob@example.com'), '1');
  assert.equal((await h.api('/api/credit-offer', {})).status, 401);
  const publicStatus = await h.api('/api/credit-offer');
  assert.equal(publicStatus.headers.get('Cache-Control'), 'no-store');
});
test('claim deadline is enforced independently of UI; claimed balance remains after expiry and config removal', async () => {
  const h = harness();
  const now = Date.now();
  const offer = campaign(now);
  h.records.set(CREDIT_OFFER_KEY, JSON.stringify(offer));
  assert.equal((await h.api('/api/credit-offer', {}, 'alice@example.com')).status, 200);
  h.records.set(CREDIT_OFFER_KEY, JSON.stringify({ ...offer, startsAt: now - 300001, endsAt: now - 1 }));
  assert.equal((await h.api('/api/credit-offer', {}, 'bob@example.com')).status, 410);
  assert.equal((await h.api('/api/credit-offer', {}, 'alice@example.com')).status, 410);
  assert.equal((await (await h.api('/api/credit-offer')).json()).active, false);
  assert.equal(h.records.get('user_balance:alice@example.com'), '1');
  h.records.delete(CREDIT_OFFER_KEY);
  assert.equal((await h.api('/api/credit-offer', {}, 'carol@example.com')).status, 410);
  assert.equal(h.records.get('user_balance:alice@example.com'), '1');
});
test('future campaigns and missing configuration cannot grant credits', async () => {
  const h = harness(), start = Date.now() + 60000;
  assert.equal((await h.api('/api/credit-offer', {}, 'alice@example.com')).status, 410);
  h.records.set(CREDIT_OFFER_KEY, JSON.stringify({ id: 'future', amountCents: 100, startsAt: start, endsAt: start + 300000 }));
  assert.equal((await h.api('/api/credit-offer', {}, 'alice@example.com')).status, 410);
  assert.equal(h.records.get('user_balance:alice@example.com'), undefined);
});
