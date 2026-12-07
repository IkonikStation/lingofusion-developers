import {
  DECISIONS_ENDPOINT,
  DECISIONS_MODEL,
  DECISIONS_PRICING_VERSION,
  formatDecisionsResult,
  prepareDecisionsRequest,
  verifyAndPriceDecisions,
} from '../shared/decisions.mjs';
import { billing } from './billing.mjs';

const hash = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');

export async function meteredDecisions(request, env, auth, respond, quoteOnly = false, providerFetch = fetch) {
  let prepared;
  try {
    prepared = prepareDecisionsRequest(await request.json());
  } catch (error) {
    return respond({ error: 'invalid_decisions_request', message: error.message }, 400);
  }

  const { maximum, policy, payload } = prepared;
  if (quoteOnly) {
    return respond({
      model: DECISIONS_MODEL,
      pricing_version: DECISIONS_PRICING_VERSION,
      maximum_cost_usd: maximum.cost_usd,
      maximum_service_fee_usd: 0,
      input_tokens: maximum.billed_input_tokens,
      output_tokens: 0,
      billed_input_tokens: maximum.billed_input_tokens,
      input_rate_per_million: policy.inputUsdPerMillion,
      output_rate_per_million: policy.outputUsdPerMillion,
      image_count: prepared.imageCount,
      question_count: prepared.questions.length,
      notice: 'Billed on input tokens only at $0.25 / 1M input tokens and $0.00 / 1M output tokens. Final charges round up once to six decimal USD places.',
    });
  }

  if (!env.BILLING || !env.GIFTS || !env.OPENAI_API_KEY) {
    return respond({ error: 'decisions_not_configured', message: 'LingoFusion Decisions is not configured on this gateway.' }, 503);
  }

  const operationId = request.headers.get('Idempotency-Key') || crypto.randomUUID();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(operationId)) {
    return respond({ error: 'invalid_idempotency_key', message: 'Idempotency-Key must be 1–100 alphanumeric, hyphen, or underscore characters.' }, 400);
  }

  const fingerprint = await hash(JSON.stringify({ pricingVersion: DECISIONS_PRICING_VERSION, payload }));
  const identity = { email: auth.email, operationId, fingerprint };

  let held;
  try {
    held = await billing(env, { action: 'usageReserve', ...identity, maximumMicros: maximum.chargeMicros });
  } catch (error) {
    return respond({ error: 'reservation_failed', message: error.message }, /Insufficient/.test(error.message) ? 402 : 409);
  }

  if (held.replay) {
    if (held.status !== 'settled') {
      return respond({ error: 'request_pending_reconciliation', operation_id: operationId }, 409);
    }
    const usage = { ...held.result.usage, balance_usd: held.balance_usd };
    return respond({
      ...held.result,
      balance_usd: held.balance_usd,
      billed_usd: held.billedMicros / 1e6,
      usage,
      replay: true,
    });
  }

  const uncertain = () => billing(env, { action: 'usageUncertain', ...identity }).catch(() => {});

  let upstream;
  try {
    upstream = await providerFetch(DECISIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    await uncertain();
    return respond({
      error: 'provider_outcome_unknown',
      operation_id: operationId,
      message: `Funds remain reserved while request ${operationId} is reconciled. Retry with the same request ID; do not submit it as new work.`,
    }, 502);
  }

  if (!upstream.ok) {
    const errBody = await upstream.text().catch(() => '');
    await uncertain();
    return respond({
      error: 'provider_request_failed',
      operation_id: operationId,
      status: upstream.status,
      message: `Request ${operationId} could not be completed by the provider${errBody ? `: ${errBody.slice(0, 300)}` : '.'}`,
    }, 502);
  }

  try {
    const data = await upstream.json();
    const price = verifyAndPriceDecisions(prepared, data);
    const result = formatDecisionsResult(prepared, data, price, operationId);
    const providerRequestId = data.id || upstream.headers.get('x-request-id') || `dec_${operationId}`;
    const settled = await billing(env, {
      action: 'usageFinish',
      ...identity,
      actualMicros: price.chargeMicros,
      result,
      evidence: {
        providerRequestId,
        upstreamModel: data.model,
        rawUsage: data.usage,
        ...price,
      },
    });
    return respond({
      ...result,
      billed_usd: settled.billedMicros / 1e6,
      balance_usd: settled.balance_usd,
      usage: { ...result.usage, balance_usd: settled.balance_usd },
    });
  } catch (error) {
    await uncertain();
    return respond({
      error: 'usage_requires_reconciliation',
      message: error.message,
      operation_id: operationId,
    }, 502);
  }
}
