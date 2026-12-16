import { Tiktoken } from 'js-tiktoken/lite';
import ranks from 'js-tiktoken/ranks/o200k_base';
import { ASK_LINGOFUSION_PROMPT } from './askLingoFusionPrompt.mjs';
import { SEARCH_MODELS, SEARCH_FEE_MICROS, SEARCH_CONTEXT_BOUND, LOOKUP_POLICY } from './webTranslation.mjs';
import { buildPromptMessages } from './promptMessages.mjs';
import { TEXT_PRICING_VERSION, proReasoningRequested, textPricePolicy, priceTextUsage, resolveEffectivePolicy } from './textPricing.mjs';

// UTF-8 bytes bound byte-level token counts without constructing a tokenizer.
const bytes = new TextEncoder();
const byteBound = text => bytes.encode(text).length;
let conversationEncoder;
const countConversationTokens = text => (conversationEncoder ??= new Tiktoken(ranks)).encode(text, [], []).length;

export function prepareTextRequest(body, count = byteBound, exact = false, nowMs = Date.now()) {
  const acceptedAtMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const mode = String(body.pricing_mode || 'default');
  const policy = textPricePolicy(body.model || 'LingoFusion', proReasoningRequested(body));
  if (mode === 'ultrafast' && policy.key === 'LingoFusion Pro') {
    throw new Error('Ultrafast requires reasoning on LingoFusion Pro. Use Standard or Fast with reasoning off.');
  }
  if (!['default', 'instant', 'batch', 'fast', 'ultrafast'].includes(mode)) throw new Error('Unsupported pricing mode');
  if (policy.model === 'Ask LingoFusion' && mode === 'fast') throw new Error('Ask LingoFusion supports Standard speed');
  if (policy.provider === 'openrouter' && mode === 'fast') throw new Error('Spark supports Standard speed');
  if (mode === 'batch') throw new Error('Batch pricing requires asynchronous Batch processing; it is unavailable on this synchronous route');
  if (mode === 'ultrafast' && !['LingoFusion Pro', 'LingoFusion Ultra'].includes(policy.model)) throw new Error('Ultrafast is only available for Pro and Ultra');
  if (body.tools || body.tool_choice) throw new Error('Client-defined tools are unavailable');
  const webSearch = Boolean(body.allow_web_search || body.web_search);
  // Ultra always uses persistent reasoning, even for legacy fixed-effort clients.
  const persistent = policy.model === 'LingoFusion Ultra';
  if (body.persistent === true && !persistent) throw new Error('Persistent reasoning requires Ultra');
  if (webSearch && (!SEARCH_MODELS.includes(policy.model) || mode !== 'default')) throw new Error('Optional terminology lookup is available on Spark, Lite, LingoFusion, Pro and Ultra at Standard speed');
  if (body.n !== undefined && body.n !== 1) throw new Error('One completion per request is supported');
  const messages = (Array.isArray(body.messages) ? body.messages : []).filter(m => !['system', 'developer'].includes(m?.role));
  if (!messages.length || messages.some(m => !['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string')) throw new Error('Text user/assistant messages are required');
  if (messages.reduce((n, m) => n + m.content.length, 0) > 1000000) throw new Error('Text request too large');
  const settings = { modelName: policy.model,
    fromLanguage: String(body.from_language || body.fromLanguage || body.source_lang || body.source_language || 'English'),
    toLanguage: String(body.to_language || body.toLanguage || body.target_lang || body.target_language || 'Spanish'),
    tone: String(body.tone || 'Natural (Default)') };
  if ([settings.fromLanguage, settings.toLanguage, settings.tone].some(x => x.length > 100 || /[\r\n]/.test(x))) throw new Error('Invalid language or tone');
  // Pro's 6x retail input rate covers Ultrafast input, but not cache writes.
  // Explicit-only caching with no breakpoints creates no reads or writes.
  const cacheWritesEnabled = !(mode === 'ultrafast' && policy.key === 'LingoFusion Pro Reasoning');
  const prompt = policy.model === 'Ask LingoFusion'
    ? { text: ASK_LINGOFUSION_PROMPT, messages: [{ role: 'system', content: ASK_LINGOFUSION_PROMPT }] }
    : buildPromptMessages({ ...settings, webSearch }, policy.provider !== 'openrouter' && cacheWritesEnabled);
  if (!cacheWritesEnabled) prompt.cacheOptions = { mode: 'explicit', ttl: '30m' };
  const system = prompt.text + (webSearch ? "\n\n" + LOOKUP_POLICY : "");
  if (webSearch) prompt.messages.push({role: "system", content: LOOKUP_POLICY});
  if ((policy.model === 'Ask LingoFusion' || policy.conversationInputOnly) && !exact) {
    count = countConversationTokens;
    exact = true;
  }
  const userTokenUpperBound = messages.reduce((n, m) => n + count(m.content), 0);
  const userTokens = exact ? userTokenUpperBound : 0;
  const systemTokens = count(system);
  // Bound framing/hidden provider overhead, and verify the reported count later.
  const inputBound = userTokenUpperBound + systemTokens + messages.length * 8 + 256;
  const maxOutput = body.max_completion_tokens ?? body.max_tokens ?? 512;
  if (!Number.isSafeInteger(maxOutput) || maxOutput < 1 || maxOutput > (policy.provider === 'openrouter' ? 65536 : 128000)) throw new Error('max_completion_tokens exceeds the supported range');
  // A lookup continues the translation with the original context and tool result.
  const rawMaximum = webSearch ? 2 * inputBound + maxOutput + SEARCH_CONTEXT_BOUND : inputBound;
  const longContext = policy.provider !== 'openrouter' && rawMaximum > 272000;
  // Lock in effective retail pricing (including any active promotion) at request acceptance time (UTC).
  const effectivePolicy = resolveEffectivePolicy(policy, { nowMs: acceptedAtMs, mode, longContext });
  const maximum = priceTextUsage({ policy: effectivePolicy, userTokens, outputTokens: maxOutput, rawInputTokens: rawMaximum, ...(cacheWritesEnabled ? {} : { cacheWriteTokens: 0 }), mode, longContext });
  if (webSearch) { maximum.chargeMicros += SEARCH_FEE_MICROS; maximum.cost_usd = maximum.chargeMicros / 1e6; }
  // Do not silently add a fee or change a published price to cover a mode
  // whose input/output rates cannot cover the conservative provider rates.
  const retailMultiplier = mode === 'fast' ? 1.5 : mode === 'ultrafast' ? 6 : 1;
  const providerMultiplier = mode === 'fast' ? 2 : mode === 'ultrafast' ? 6 : 1;
  if (Math.ceil(effectivePolicy.ri * retailMultiplier) < Math.max(effectivePolicy.wi, cacheWritesEnabled ? effectivePolicy.write : 0) * providerMultiplier * (longContext ? 2 : 1) ||
      Math.ceil(effectivePolicy.ro * retailMultiplier) < effectivePolicy.wo * providerMultiplier * (longContext ? 1.5 : 1)) {
    throw new Error('This processing mode or context length is unavailable at the published token rates');
  }
  if (body.max_cost_usd !== undefined && (!Number.isFinite(body.max_cost_usd) || body.max_cost_usd < maximum.cost_usd)) throw new Error('The full price exceeds your approved spending cap. Refresh the quote.');
  const payload = { model: policy.upstream, messages: [...prompt.messages, ...messages],
    ...(prompt.cacheOptions ? { prompt_cache_options: prompt.cacheOptions } : {}),
    stream: Boolean(body.stream), max_completion_tokens: maxOutput,
    ...(body.stream ? { stream_options: { include_usage: true } } : {}),
    service_tier: mode === 'fast' || mode === 'ultrafast' ? mode : 'default',
    ...(persistent ? { reasoning: { experimental: { persistent: { deadline: '24h' } } } } :
      policy.key === 'LingoFusion Pro Reasoning' ? { reasoning_effort: 'medium' } :
      { reasoning_effort: 'none' }) };
  if (body.temperature !== undefined && ['LingoFusion', 'LingoFusion Lite'].includes(policy.model)) {
    if (!Number.isFinite(body.temperature) || body.temperature < 0 || body.temperature > 2) throw new Error('Temperature must be between 0 and 2');
    payload.temperature = body.temperature;
  }
  return { spendingCap: body.max_cost_usd, persistent, cacheWritesEnabled, webSearch, searchFeeMicros: webSearch ? SEARCH_FEE_MICROS : 0, exactInputCount: exact, userTokenUpperBound, policy: effectivePolicy, promotion: effectivePolicy.promotion, acceptedAtMs, acceptedAt: new Date(acceptedAtMs).toISOString(), mode, pricingVersion: TEXT_PRICING_VERSION, userTokens, systemTokens, system, rawMaximum, maxOutput, longContext, maximum, payload, settings };
}

export function verifyAndPrice(prepared, data) {
  const { policy, mode, userTokens, rawMaximum, maxOutput } = prepared;
  const usage = data?.usage;
  if (!data?.id || typeof data.id !== 'string' || typeof data.model !== 'string' ||
      !(data.model === policy.upstream || data.model.startsWith(`${policy.upstream}-`)) || !usage) throw new Error('Missing provider provenance');
  if (!Number.isSafeInteger(usage.prompt_tokens) || usage.prompt_tokens < userTokens || usage.prompt_tokens > rawMaximum ||
      !Number.isSafeInteger(usage.completion_tokens) || usage.completion_tokens < 0 || usage.completion_tokens > maxOutput) throw new Error('Provider usage outside reservation');
  // Both OpenAI endpoints include reasoning in the output total. Never add it again.
  if (policy.model === 'LingoFusion Pro' || policy.model === 'LingoFusion Ultra') {
    const reasoning = usage.completion_tokens_details?.reasoning_tokens;
    if (reasoning != null && (!Number.isSafeInteger(reasoning) || reasoning < 0 || reasoning > usage.completion_tokens)) {
      throw new Error('Inconsistent provider reasoning usage');
    }
    if (usage.total_tokens != null && usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens) {
      throw new Error('Inconsistent provider token total');
    }
  }
  const actualTier = data.service_tier;
  const actualMode = actualTier === 'default' || actualTier === 'flex' ? 'default' : actualTier === 'priority' || actualTier === 'fast' ? 'fast' : actualTier === 'ultrafast' ? 'ultrafast' : actualTier == null && !['fast', 'ultrafast'].includes(mode) ? mode : null;
  if (!actualMode || ({ default: 1, instant: 1, batch: 1, fast: 2, ultrafast: 6 }[actualMode] > { default: 1, instant: 1, batch: 1, fast: 2, ultrafast: 6 }[mode])) throw new Error('Unverified provider service tier');
  if (!prepared.cacheWritesEnabled && ((usage.prompt_tokens_details?.cached_tokens ?? 0) > 0 || (usage.prompt_tokens_details?.cache_write_tokens ?? 0) > 0)) throw new Error('Unexpected provider cache usage');
  if ((usage.prompt_tokens_details?.cache_write_tokens_12h ?? 0) > 0) throw new Error('Unexpected 12-hour cache write');
  const settledMode = actualTier === 'default' && mode === 'batch' ? mode : actualMode;
  const actualLongContext = policy.provider !== 'openrouter' && usage.prompt_tokens > 272000;
  // Honor the server UTC timestamp locked when the request was accepted.
  const settledPolicy = resolveEffectivePolicy(policy, {
    nowMs: prepared.acceptedAtMs ?? Date.now(),
    mode: settledMode,
    longContext: actualLongContext,
  });
  const price = priceTextUsage({ policy: settledPolicy, mode: settledMode, userTokens, outputTokens: usage.completion_tokens,
    rawInputTokens: usage.prompt_tokens, cachedTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: usage.prompt_tokens_details?.cache_write_tokens ?? 0,
    longContext: actualLongContext });
  price.promotion = settledPolicy.promotion;
  if (prepared.webSearch) {
    if (!Number.isSafeInteger(data.web_search_call_count) || data.web_search_call_count < 0 ||
        !Number.isSafeInteger(data.web_search_calls) || data.web_search_calls < 0 ||
        data.web_search_calls > data.web_search_call_count) throw new Error('Unverified search usage');
    const fee = data.web_search_calls * prepared.searchFeeMicros;
    price.chargeMicros += fee; price.cost_usd = price.chargeMicros / 1e6; price.web_search_cost_usd = fee / 1e6;
    if (!Number.isSafeInteger(price.chargeMicros) || price.chargeMicros > prepared.maximum.chargeMicros) {
      throw new Error('Search usage exceeds reservation');
    }
    price.provider_cost_upper_bound_usd += data.web_search_calls * 0.00075;
    price.gross_profit_lower_bound_usd = price.cost_usd - price.provider_cost_upper_bound_usd;
  }
  return price;
}
