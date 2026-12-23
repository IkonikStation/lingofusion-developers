import { AUTO_FINGERPRINT_PREFIX } from '../shared/autoModel.mjs';
import { readCreditOffer, creditOfferActive } from '../shared/creditOffer.mjs';
import { challengeLedger, reviewChallenge } from './challenge.mjs';
import { AUDIO_RATE, audioCharge } from '../shared/transcription.mjs';
import { assertSession, assertCharge, depositQuote, BILLING_POLICY, netCreditCents } from '../shared/billing.mjs';
import {
  FLASH_LITE_AUDIO_LIMITS, FLASH_LITE_CLOUD_BYTES_PER_MONTH, FLASH_LITE_CLOUD_CALLS_PER_MONTH,
  FLASH_LITE_RATE_LIMIT, FLASH_LITE_WINDOW_MS, VOICE_FLASH_LITE_MAX_CHARS, VOICE_FLASH_LITE_MODEL, flashLiteCostMicros,
} from '../shared/voiceFlashLite.mjs';

export async function billing(env, body) {
  if (!env.BILLING || !env.GIFTS) throw new Error('Secure billing storage is not configured.');
  const response = await env.BILLING.get(env.BILLING.idFromName('ledger-v1')).fetch('https://billing/internal', { method: 'POST', body: JSON.stringify(body) });
  const value = await response.json();
  if (!response.ok) {
    const error = new Error(value.message || 'Billing operation failed.');
    error.status = response.status;
    error.code = value.error;
    throw error;
  }
  return value;
}

// All credit writers (deposits, gifts and refunds) share a strongly consistent ledger.
// KV is a compatibility projection, never the source of truth after first adoption.
export class BillingLedger {
  constructor(state, env) { this.state = state; this.env = env; }
  async unlimited(email) {
    const ownerHash = this.env.UNLIMITED_OWNER_EMAIL_SHA256;
    if (!/^[a-f0-9]{64}$/.test(ownerHash || '') || typeof email !== 'string') return false;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('') === ownerHash;
  }
  async initial(email) {
    const saved = await this.state.storage.get(`balance:${email}`);
    if (saved !== undefined) return saved;
    const value = Number(await this.env.GIFTS.get(`user_balance:${email}`) || 0);
    if (!Number.isFinite(value)) throw new Error('Existing balance needs review.');
    return value;
  }
  async project() {
    const pending = await this.state.storage.get('projection');
    if (!pending) return;
    for (const [email, balance] of Object.entries(pending)) await this.env.GIFTS.put(`user_balance:${email}`, String(balance));
    await this.state.storage.delete('projection');
    await this.state.storage.deleteAlarm();
  }
  async write(entries, balances = {}) {
    await this.state.storage.transaction(async storage => {
      for (const [key, value] of Object.entries(entries)) await storage.put(key, value);
      for (const [email, value] of Object.entries(balances)) await storage.put(`balance:${email}`, value);
      await storage.put('projection', balances);
      await storage.setAlarm(Date.now() + 10000);
    });
    // A projection failure must not roll back a committed credit or retry it.
    await this.project().catch(() => {});
  }
  async alarm() { await this.state.blockConcurrencyWhile(() => this.project()); }
  async usageResult(key, record) {
    if (!record.resultChunks) return record.result;
    let raw = '';
    for (let i = 0; i < record.resultChunks; i++) {
      const part = await this.state.storage.get(`${key}:result:${i}`);
      if (typeof part !== 'string') throw new Error('Stored response requires reconciliation.');
      raw += part;
    }
    return JSON.parse(raw);
  }
  // Keep at most one cent prepaid ahead of live media. On a dropped Worker,
  // release only unused credit on the next wallet read or session start.
  async translateUsage({email,operationId,begin,video,usage,sessionId,final}) {
    const key = 'liveTranslate:'+email;
    const previous = await this.state.storage.get(key);
    const available = Math.round(await this.initial(email)*1e6);
    if (begin) {
      if (previous && !previous.final && previous.expires > Date.now())
        return Response.json({funded:false,message:'End your other Live Translate session first.'});
      const unlimited = await this.unlimited(email);
      const credit = available + (previous?.hold || 0);
      const second = Math.ceil((video ? 100000 : 80000) / 60);
      if (!unlimited && credit < second) return Response.json({funded:false,message:'Add funds to start Live Translate.'});
      const hold = unlimited ? 0 : Math.min(credit,10000);
      const record = {operationId,unlimited,second,hold,paid:0,micros:0,expires:Date.now()+45000};
      await this.write({[key]:record},unlimited?{}:{[email]:(credit-hold)/1e6});
      return Response.json({funded:true});
    }
    if (!previous || previous.operationId!==operationId) throw Error('Unknown Live Translate session.');
    if (previous.final) return Response.json(previous.receipt);
    if (!Number.isSafeInteger(usage.micros) || usage.micros<previous.micros ||
        usage.micros<0 || (usage.micros && !sessionId) ||
        (previous.sessionId && previous.sessionId!==sessionId)) throw Error('Invalid Live Translate usage.');
    const credit = available + previous.hold;
    const debit = previous.unlimited ? 0 : Math.min(credit,usage.micros-previous.paid);
    const paid = previous.paid+debit;
    // Consume the existing hold before replenishing it. Avoid a KV write every second.
    const second = previous.second || 1667;
    const remaining = previous.hold - debit;
    const hold = final || previous.unlimited ? 0 :
      remaining >= second ? remaining : Math.min(10000,credit-debit);
    const balance = (credit-debit-hold)/1e6;
    const receipt = {funded:previous.unlimited || hold>=second,
      cost_usd:(previous.unlimited ? usage.micros : paid)/1e6,billed_usd:paid/1e6,balance_usd:balance,
      duration_seconds:usage.duration_seconds,milliseconds:usage.milliseconds};
    const record = {operationId,sessionId,second,unlimited:previous.unlimited,paid,hold,micros:usage.micros,
      expires:Date.now()+45000,final,receipt};
    const entries = {[key]:record};
    if (final) entries['liveReceipt:'+email+':'+operationId]=record;
    if (!final && credit-debit-hold === available) await this.state.storage.put(key,record);
    else await this.write(entries,previous.unlimited?{}:{[email]:balance});
    return Response.json(receipt);
  }
  async fetch(request) {
    return this.state.blockConcurrencyWhile(async () => {
      try {
        await this.project();
        const payload = await request.json();
        const { action, email, order, session, delta, operationId, gifts, hold, gift, fingerprint, maximumMicros, actualMicros, result, evidence, liveCheckpoint } = payload;
        const storage = this.state.storage;
        if (action === 'liveTranslate') return await this.translateUsage(payload);
        if (action === 'challengeReview') return await reviewChallenge(this, payload);
        if (action === 'challengeReviewList') {
          const pending = (await storage.get('challengePending')) || [];
          const claims = [];
          for (const id of pending) {
            const claim = await storage.get(`challengeClaim:${id}`);
            if (claim?.status === 'pending_recording_review') claims.push(claim);
          }
          return Response.json({ claims });
        }
        if (['challengeStatus', 'challengeStart', 'challengeMove', 'challengeClaim'].includes(action)) return await challengeLedger(this, payload);
        if (action === 'creditOfferStatus' || action === 'creditOfferClaim') {
          if (typeof email !== 'string' || !email.includes('@')) throw new Error('Sign in to claim.');
          const owner = email.trim().toLowerCase();
          const offer = await readCreditOffer(this.env);
          const now = Date.now();
          const active = creditOfferActive(offer, now);
          const claimKey = offer ? `creditOfferClaim:${offer.id}:${owner}` : null;
          const prior = claimKey ? await storage.get(claimKey) : null;
          if (action === 'creditOfferStatus') return Response.json({ offer, active, claimed: !!prior, serverTime: now });
          if (!active) return Response.json({ message: 'This offer has ended.', error: 'offer_ended' }, { status: 410 });
          if (prior) return Response.json({ ...prior, replay: true, balance_usd: await this.initial(owner) });
          const balance = (Math.round((await this.initial(owner)) * 1e6) + 1000000) / 1e6;
          const receipt = { offer_id: offer.id, credited_usd: 1, claimed_at: now, balance_usd: balance };
          // Serialize the claim marker and balance credit in the same transaction.
          await this.write({ [claimKey]: receipt }, { [owner]: balance });
          return Response.json(receipt);
        }
        if (action === "flashLiteAdmit" || action === "flashLiteCharge") {
          const { chars, apiKeyId, source, voice, format, admissionMonth, audioBytes } = payload;
          const reservedBytes = Object.hasOwn(FLASH_LITE_AUDIO_LIMITS, format) ? FLASH_LITE_AUDIO_LIMITS[format] : null;
          if (!email || !reservedBytes || !Number.isInteger(chars) || chars < 1 || chars > VOICE_FLASH_LITE_MAX_CHARS) throw new Error("Invalid Flash Lite usage.");
          const cost = flashLiteCostMicros(chars);
          const available = Math.round(await this.initial(email) * 1e6);
          if (action === "flashLiteCharge" && !/^speech_[a-f0-9-]{36}$/.test(operationId ?? "")) throw new Error("Invalid Flash Lite usage ID.");
          const usageKey = `meteredUsage:${email}:${operationId}`;
          if (action === "flashLiteCharge") {
            const saved = await storage.get(usageKey);
            if (saved) return Response.json({ result: saved.result, balance_usd: available / 1e6 });
          }
          const unlimited = await this.unlimited(email);
          if (!unlimited && available < cost) return Response.json({ message: "Insufficient available funds." }, { status: 402 });
          if (action === "flashLiteAdmit") {
            const rateKey = `flashLiteRate:${email}`;
            const window = Math.floor(Date.now() / FLASH_LITE_WINDOW_MS);
            const saved = await storage.get(rateKey);
            const count = saved?.window === window ? saved.count : 0;
            if (count >= FLASH_LITE_RATE_LIMIT) return Response.json({ error: "rate_limit_exceeded" }, { status: 429 });
            const month = new Date().toISOString().slice(0, 7);
            const savedBudget = await storage.get("flashLiteCloudBudget");
            const budget = savedBudget?.month === month ? savedBudget : { month, calls: 0, bytes: 0 };
            if (budget.calls >= FLASH_LITE_CLOUD_CALLS_PER_MONTH ||
                budget.bytes + reservedBytes > FLASH_LITE_CLOUD_BYTES_PER_MONTH) {
              return Response.json({ error: "flash_lite_monthly_limit" }, { status: 503 });
            }
            await storage.transaction(async txn => {
              await txn.put(rateKey, { window, count: count + 1 });
              await txn.put("flashLiteCloudBudget", { month, calls: budget.calls + 1, bytes: budget.bytes + reservedBytes });
            });
            return Response.json({ admissionMonth: month });
          }
          if (!Number.isSafeInteger(audioBytes) || audioBytes < 1 || audioBytes > reservedBytes) throw new Error("Invalid Flash Lite audio size.");
          const billedMicros = unlimited ? 0 : cost;
          const balance = (available - billedMicros) / 1e6;
          const receipt = {
            id: operationId, model: VOICE_FLASH_LITE_MODEL, status: "completed", chars, voice, format,
            cost_usd: cost / 1e6, billed_usd: billedMicros / 1e6,
          };
          const entries = { [usageKey]: {
            fingerprint: VOICE_FLASH_LITE_MODEL, status: "settled", createdAt: Date.now(), apiKeyId, source,
            maximumMicros: cost, actualMicros: cost, billedMicros, unlimited, result: receipt,
          } };
          const budget = await storage.get("flashLiteCloudBudget");
          // Failed or interrupted requests retain the full allowance. A settled request
          // returns only bandwidth that the gateway verified it did not receive.
          if (budget && budget.month === admissionMonth) {
            entries.flashLiteCloudBudget = { ...budget, bytes: budget.bytes - reservedBytes + audioBytes };
          }
          await this.write(entries, unlimited ? {} : { [email]: balance });
          return Response.json({ result: receipt, balance_usd: balance });
        }
        if (action === 'usageStatus') {
          if (!email || !/^[A-Za-z0-9_-]{1,100}$/.test(operationId || '')) throw new Error('Invalid usage identity.');
          const record = await storage.get(`meteredUsage:${email}:${operationId}`);
          if (!record) return Response.json({ error: 'usage_not_found' }, { status: 404 });
          return Response.json({ operation_id: operationId, status: record.status,
            held_usd: ['settled','released'].includes(record.status) || record.unlimited ? 0 : record.maximumMicros / 1e6,
            cost_usd: record.actualMicros === undefined ? null : record.actualMicros / 1e6,
            billed_usd: record.actualMicros === undefined ? null : (record.unlimited ? 0 : record.actualMicros / 1e6),
            complimentary: record.unlimited === true,
            result: record.status === 'settled' ? await this.usageResult(`meteredUsage:${email}:${operationId}`, record) : null,
            balance_usd: await this.initial(email) });
        }
        if (['usageCancelUnclaimedLive', 'usageRecoverLive', 'usageReleaseUnsentLive'].includes(action)) {
          if (!email || !/^[A-Za-z0-9_-]{1,100}$/.test(operationId || '')) throw new Error('Invalid usage identity.');
          const key = `meteredUsage:${email}:${operationId}`;
          const prior = await storage.get(key);
          if (!prior || !prior.fingerprint?.startsWith('live-transcribe-v1:')) throw new Error('Unknown live session.');
          if (prior.status === 'settled') return Response.json({ result: await this.usageResult(key, prior), balance_usd: await this.initial(email) });
          const maxSeconds = Number(prior.fingerprint.slice('live-transcribe-v1:'.length));
          if (!Number.isInteger(maxSeconds) || maxSeconds < 1 || maxSeconds > 180 || !Number.isFinite(prior.createdAt)) throw new Error('Invalid live session record.');
          // Leave enough time for connection setup, the bounded session and final events.
          const claimStart = prior.liveClaimedAt ?? prior.createdAt + 120000;
          const recoverAt = claimStart + (maxSeconds + 120) * 1000;
          if (prior.liveClaimed && action === 'usageCancelUnclaimedLive') throw new Error('Provider session was claimed; reconciliation required.');
          if (prior.liveClaimed && action === 'usageRecoverLive' && Date.now() < recoverAt) {
            return Response.json({ pending: true, operation_id: operationId,
              retry_after_seconds: Math.max(1, Math.ceil((recoverAt - Date.now()) / 1000)),
              held_usd: prior.unlimited ? 0 : prior.maximumMicros / 1e6,
              message: 'This live session is still finishing. Check again shortly; its reserved credit will be returned if no final result arrives.' });
          }
          // Expired, unresolved live sessions receive a customer-favorable release.
          // This is not evidence of zero provider cost: the merchant absorbs unknown usage.
          // usageReleaseUnsentLive is internal-only and called before audio can be sent.
          const expiredClaim = prior.liveClaimed && action === 'usageRecoverLive';
          const checkpoint = prior.liveCheckpoint;
          if (action === 'usageReleaseUnsentLive' && checkpoint?.samples > 0) throw new Error('Audio was already sent.');
          const recoveredMicros = checkpoint ? audioCharge(checkpoint.samples, 30000) : 0;
          const receiptEntries = {};
          if (checkpoint) {
            const receiptKey = `meteredProvider:${checkpoint.providerRequestId}`;
            const receiptOwner = await storage.get(receiptKey);
            if (receiptOwner && receiptOwner !== key) throw new Error('Provider receipt reused.');
            receiptEntries[receiptKey] = key;
          }
          const result = { model: 'LingoFusion Live Transcribe', text: checkpoint?.text || '', duration_seconds: checkpoint ? checkpoint.samples / AUDIO_RATE : 0, cost_usd: recoveredMicros / 1e6, operation_id: operationId,
            recovery_status: checkpoint ? 'partial' : 'released',
            notice: checkpoint ? 'Recovered the available transcript. Billed only for recorded audio usage; unused reserved credit returned.' : expiredClaim ? 'The live session ended without a final result. Reserved credit returned. You can start a new transcription.' : 'No audio was transcribed. Reserved credit returned. You can start a new transcription.' };
          const recoveryEvidence = expiredClaim
            ? { expiredLiveRecovery: true, providerCostUnknown: true, merchantAbsorbsUnverifiedUsage: true, ...(checkpoint || {}), recoveredAt: Date.now() }
            : action === 'usageReleaseUnsentLive' ? { confirmedNoAudio: true } : { confirmedNoDispatch: true };
          const balance = (Math.round((await this.initial(email)) * 1e6) + (prior.unlimited ? 0 : prior.maximumMicros - recoveredMicros)) / 1e6;
          await this.write({ ...receiptEntries, [key]: { ...prior, status: 'settled', actualMicros: recoveredMicros, billedMicros: prior.unlimited ? 0 : recoveredMicros, result, evidence: recoveryEvidence } }, { [email]: balance });
          return Response.json({ result, balance_usd: balance });
        }
        if (['usageReserve', 'usageExtendSearch', 'usageFinish', 'usageUncertain', 'usageReleaseUnsentAuto', 'usageClaimLive', 'usageLiveCheckpoint'].includes(action)) {
          if (!email || !operationId || operationId.length > 100 || !fingerprint) throw new Error('Invalid usage identity.');
          const key = `meteredUsage:${email}:${operationId}`;
          const prior = await storage.get(key);
          if (prior && prior.fingerprint !== fingerprint) throw new Error('Idempotency conflict.');
          if (action === 'usageReserve') {
            if (prior) return Response.json({ ...prior, result: await this.usageResult(key, prior), replay: true, balance_usd: await this.initial(email) });
            if (!Number.isSafeInteger(maximumMicros) || maximumMicros <= 0) throw new Error('Invalid reservation.');
            const available = Math.round((await this.initial(email)) * 1e6);
            const unlimited = await this.unlimited(email);
            if (!unlimited && available < maximumMicros) return Response.json({ message: 'Insufficient available funds.' }, { status: 402 });
            // The durable record is written before dispatch. Replays never redispatch.
            const record = { fingerprint, maximumMicros, ...(unlimited ? { unlimited: true } : {}), status: 'dispatched', createdAt: Date.now() };
            await this.write({ [key]: record }, unlimited ? {} : { [email]: (available - maximumMicros) / 1e6 });
            return Response.json({ ...record, replay: false });
          }
          if (!prior) throw new Error('Unknown reservation.');
          if (action === 'usageExtendSearch') {
            if (prior.status !== 'dispatched' || !Number.isSafeInteger(maximumMicros) || maximumMicros <= 0) {
              throw new Error('Invalid search reservation');
            }
            const extra = maximumMicros - prior.maximumMicros;
            if (extra <= 0) return Response.json({ funded: true });
            const available = Math.round((await this.initial(email)) * 1e6);
            if (!prior.unlimited && available < extra) return Response.json({ funded: false });
            await this.write({ [key]: { ...prior, maximumMicros } },
              prior.unlimited ? {} : { [email]: (available - extra) / 1e6 });
            return Response.json({ funded: true });
          }
          if (action === 'usageReleaseUnsentAuto') {
            if (!fingerprint.startsWith(AUTO_FINGERPRINT_PREFIX) || !['dispatched', 'released'].includes(prior.status)) {
              throw new Error('Reservation cannot be released as unsent Auto.');
            }
            if (prior.status === 'released') return Response.json({ released: true });
            const balance = Math.round((await this.initial(email)) * 1e6) + prior.maximumMicros;
            await this.write({ [key]: { ...prior, status: 'released', actualMicros: 0, billedMicros: 0 } },
              prior.unlimited ? {} : { [email]: balance / 1e6 });
            return Response.json({ released: true });
          }
          if (action === 'usageLiveCheckpoint') {
            const maxSeconds = Number(prior.fingerprint.slice('live-transcribe-v1:'.length));
            if (!prior.fingerprint.startsWith('live-transcribe-v1:') || !prior.liveClaimed || prior.status !== 'dispatched' ||
                !Number.isSafeInteger(liveCheckpoint?.samples) || liveCheckpoint.samples < (prior.liveCheckpoint?.samples || 0) ||
                liveCheckpoint.samples > maxSeconds * AUDIO_RATE || typeof liveCheckpoint.text !== 'string' ||
                new TextEncoder().encode(liveCheckpoint.text).length > 60000 ||
                typeof liveCheckpoint.providerRequestId !== 'string' || !liveCheckpoint.providerRequestId ||
                (prior.liveCheckpoint && prior.liveCheckpoint.providerRequestId !== liveCheckpoint.providerRequestId)) throw new Error('Invalid live checkpoint.');
            await storage.put(key, { ...prior, liveCheckpoint });
            return Response.json({ saved: true });
          }
          if (action === 'usageClaimLive') {
            if (prior.status !== 'dispatched' || prior.liveClaimed) throw new Error('Live session already claimed.');
            await storage.put(key, { ...prior, liveClaimed: true, liveClaimedAt: Date.now() });
            return Response.json({ claimed: true });
          }
          if (action === 'usageUncertain') {
            if (!['settled','released'].includes(prior.status)) await storage.put(key, { ...prior, status: 'uncertain' });
            return Response.json({ held: !['settled','released'].includes(prior.status) });
          }
          if (prior.status === 'settled') {
            if (prior.actualMicros !== actualMicros) throw new Error('Conflicting settlement.');
            return Response.json({ ...prior, replay: true, balance_usd: await this.initial(email) });
          }
          if (prior.status === 'released') throw new Error('Cannot settle a released reservation.');
          if (!Number.isSafeInteger(actualMicros) || actualMicros < 0 || actualMicros > prior.maximumMicros || !evidence?.providerRequestId) {
            throw new Error('Verified bounded provider usage required.');
          }
          const receiptKey = `meteredProvider:${evidence.providerRequestId}`;
          const receiptOwner = await storage.get(receiptKey);
          if (receiptOwner && receiptOwner !== key) throw new Error('Provider receipt reused.');
          const serialized = JSON.stringify(result);
          if (typeof serialized !== 'string' || new TextEncoder().encode(serialized).length > 2000000) throw new Error('Response exceeds durable replay limit.');
          const resultEntries = {};
          const resultChunks = serialized.length > 16000 ? Math.ceil(serialized.length / 16000) : 0;
          for (let i = 0; i < resultChunks; i++) resultEntries[`${key}:result:${i}`] = serialized.slice(i * 16000, (i + 1) * 16000);
          const next = { ...prior, status: 'settled', actualMicros, billedMicros: prior.unlimited ? 0 : actualMicros, result: resultChunks ? undefined : result, resultChunks, evidence };
          const balance = Math.round((await this.initial(email)) * 1e6) + (prior.unlimited ? 0 : prior.maximumMicros - actualMicros);
          await this.write({ ...resultEntries, [key]: next, [receiptKey]: key }, { [email]: balance / 1e6 });
          return Response.json({ ...next, balance_usd: balance / 1e6 });
        }
        if (action === 'order') {
          const existing = await storage.get(`order:${order.id}`);
          if (existing && JSON.stringify(existing) !== JSON.stringify(order)) throw new Error('Conflicting order.');
          await storage.put(`order:${order.id}`, order);
          return Response.json({ recorded: true });
        }
        if (action === 'subscriptionStatus') {
          await storage.put(`stripeSubscriptionStatus:${session.id}`, session.status);
          const owner = await storage.get(`subscriptionOwner:${session.id}`);
          if (!owner) return Response.json({ received: true });
          const previous = await storage.get(`subscription:${owner}`);
          if (previous?.id === session.id) await storage.put(`subscription:${owner}`, { ...previous, status: session.status });
          return Response.json({ received: true });
        }
        if (action === 'balance') {
          const live = await storage.get('liveTranslate:'+email);
          if (live && !live.final && live.expires <= Date.now()) {
            await this.translateUsage({email,operationId:live.operationId,sessionId:live.sessionId,final:true,
              usage:{micros:live.micros || 0,duration_seconds:live.receipt?.duration_seconds || 0,milliseconds:live.receipt?.milliseconds}});
          }
          const subscription = await storage.get(`subscription:${email}`) || null;
          if (subscription?.periodEnd && subscription.periodEnd * 1000 <= Date.now()) subscription.status = 'expired';
          return Response.json({ balance_usd: await this.initial(email), unlimited_balance: await this.unlimited(email), subscription });
        }
        if (action === 'grantTestCredit' || action === 'grantSpecialOffer') {
          throw new Error('Promotional credit grants are disabled.');
        }
        if (action === 'deduct') {
          if (!Number.isFinite(delta) || delta >= 0 || !operationId || operationId.length > 100) throw new Error('Only authenticated usage deductions are accepted.');
          const key = `deduct:${email}:${operationId}`;
          if (!await storage.get(key)) {
            const unlimited = await this.unlimited(email);
            await this.write({ [key]: unlimited ? { unlimited: true, usageDelta: delta, billedMicros: 0, createdAt: Date.now() } : true }, unlimited ? {} : { [email]: Number(((await this.initial(email)) + delta).toFixed(6)) });
          }
          return Response.json({ balance_usd: await this.initial(email) });
        }
        if (action === 'settle') {
          const saved = await storage.get(`order:${session.id}`);
          assertSession(session, saved);
          const charge = assertCharge(session);
          const tombstone = await storage.get(`refund:${charge.id}`);
          if (tombstone && (tombstone.hold || tombstone.amount_refunded > charge.amount_refunded)) throw new Error("Payment was refunded or disputed before fulfillment.");
          const key = `payment:${session.id}`;
          const previous = await storage.get(key);
          if (previous && (previous.disputed || charge.amount_refunded < (previous.refundedCents || 0))) throw new Error("Stale payment evidence; retry with current Stripe state.");
          const legacy = await this.env.GIFTS.get(`stripe_session:${session.id}`);
          // Do not retroactively change already fulfilled historical payments.
          if (legacy && !previous) throw new Error('Legacy payment requires manual reconciliation.');
          const owner = saved.email;
          if (saved.mode === 'subscription') {
            if (await storage.get(`stripeSubscriptionStatus:${session.subscription.id}`) === 'canceled') throw new Error('Canceled subscription cannot be reactivated.');
            if (charge.amount_refunded) throw new Error('Refunded subscription requires review.');
            const subscription = { ...saved.subscription, id: session.subscription.id, status: 'active', currency: 'usd', periodEnd: session.subscription.latest_invoice.lines?.data?.[0]?.period?.end || session.subscription.latest_invoice.period_end, invoiceId: session.subscription.latest_invoice.id };
            await this.write({ [key]: { ...previous, subscription: true }, [`subscription:${owner}`]: subscription, [`subscriptionOwner:${session.subscription.id}`]: owner });
            return Response.json({ verified: true, payment_status: 'paid', mode: 'subscription', subscription, balance_usd: await this.initial(owner) });
          }
          const net = netCreditCents(saved, charge);
          if (!previous && charge.amount_refunded) throw new Error('Refunded payment requires review before fulfillment.');
          const target = saved.isGift ? previous?.claimedBy : owner;
          const credited = previous?.creditedCents || 0;
          const change = target ? net - credited : 0;
          const balances = target && change ? { [target]: Number(((await this.initial(target)) + change / 100).toFixed(6)) } : {};
          const record = { ...previous, chargeId: charge.id, refundedCents: charge.amount_refunded, creditedCents: target ? net : 0, availableCents: net, email: owner, isGift: saved.isGift };
          await this.write({ [key]: record, [`charge:${charge.id}`]: session.id }, balances);
          return Response.json({ verified: true, payment_status: 'paid', currency: 'usd', isGift: saved.isGift, alreadyProcessed: Boolean(previous), net_deposited_usd: saved.netCents / 100, gross_charged_usd: saved.amountCents / 100, balance_usd: await this.initial(owner) });
        }
        if (action === 'adoptGift') {
          // Preserve redeemability of pre-ledger gifts using fresh Stripe evidence.
          // This registers provenance only; claiming remains a separate atomic action.
          const legacy = JSON.parse(await this.env.GIFTS.get(`gift:${gift.code}`) || 'null');
          if (!legacy || legacy.claimed || legacy.stripeSessionId !== session.id || legacy.recipientEmail !== email) throw new Error('Legacy gift needs review.');
          const quote = depositQuote(legacy.amountUsd);
          const owner = session.metadata?.userEmail || session.metadata?.senderEmail;
          const expected = { id: session.id, policy: BILLING_POLICY, mode: 'payment', email: owner, amountCents: quote.grossAmountCents, netCents: Math.round(legacy.amountUsd * 100), isGift: true, recipientEmail: email };
          if (session.metadata?.isGift !== 'true' || session.metadata?.recipientEmail !== email || Number(session.metadata?.netDepositUsd || session.metadata?.topUpAmount) !== legacy.amountUsd || !owner) throw new Error('Legacy gift provenance mismatch.');
          assertSession(session, expected);
          const evidence = assertCharge(session);
          const tombstone = await storage.get(`refund:${evidence.id}`);
          if (evidence.amount_refunded || tombstone?.hold || tombstone?.amount_refunded) throw new Error('Refunded or disputed gift cannot be adopted.');
          const existing = await storage.get(`order:${session.id}`);
          if (!existing) await this.write({ [`order:${session.id}`]: expected, [`payment:${session.id}`]: { chargeId: evidence.id, refundedCents: 0, creditedCents: 0, availableCents: expected.netCents, email: owner, isGift: true }, [`charge:${evidence.id}`]: session.id });
          return Response.json({ verified: true });
        }
        if (action === 'giftCredit') {
          let amountCents = 0;
          const entries = {};
          const seen = new Set();
          for (const gift of gifts) {
            if (seen.has(gift.stripeSessionId)) continue;
            seen.add(gift.stripeSessionId);
            const saved = await storage.get(`order:${gift.stripeSessionId}`);
            const payment = await storage.get(`payment:${gift.stripeSessionId}`);
            if (!saved || !payment || !saved.isGift || saved.recipientEmail !== email || (payment.refundedCents || payment.disputed)) throw new Error('Gift payment needs verification or manual review.');
            if (payment.claimedBy && payment.claimedBy !== email) throw new Error('Gift already claimed.');
            if (!payment.claimedBy) {
              amountCents += payment.availableCents;
              entries[`payment:${gift.stripeSessionId}`] = { ...payment, claimedBy: email, creditedCents: payment.availableCents };
            }
          }
          if (amountCents) await this.write(entries, { [email]: Number(((await this.initial(email)) + amountCents / 100).toFixed(6)) });
          return Response.json({ balance_usd: await this.initial(email), amount: amountCents / 100 });
        }
        if (action === 'refund') {
          const id = await storage.get(`charge:${session.id}`);
          if (!id) {
            const prior = await storage.get(`refund:${session.id}`);
            await storage.put(`refund:${session.id}`, { amount_refunded: Math.max(prior?.amount_refunded || 0, session.amount_refunded || 0), hold: hold === undefined ? prior?.hold : hold });
            return Response.json({ received: true, manualReview: true });
          }
          const saved = await storage.get(`order:${id}`);
          const previous = await storage.get(`payment:${id}`);
          if (previous.subscription) return Response.json({ received: true, manualReview: true });
          if (session.currency !== 'usd' || session.amount !== saved.amountCents || !Number.isSafeInteger(session.amount_refunded) || session.amount_refunded < (previous.refundedCents || 0) || session.amount_refunded > session.amount) throw new Error('Refund evidence is invalid or stale.');
          const disputed = hold === undefined ? previous.disputed : hold;
          const net = disputed ? 0 : netCreditCents(saved, session);
          const target = saved.isGift ? previous.claimedBy : saved.email;
          const change = target ? net - previous.creditedCents : 0;
          await this.write({ [`payment:${id}`]: { ...previous, disputed, refundedCents: session.amount_refunded, availableCents: net, creditedCents: target ? net : 0 } }, target && change ? { [target]: Number(((await this.initial(target)) + change / 100).toFixed(6)) } : {});
          return Response.json({ received: true });
        }
        throw new Error('Unknown billing operation.');
      } catch (error) { return Response.json({ message: error.message }, { status: 409 }); }
    });
  }
}
