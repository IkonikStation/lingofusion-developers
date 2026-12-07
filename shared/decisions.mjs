export const DECISIONS_MODEL = 'LingoFusion Decisions';
export const DECISIONS_UPSTREAM_MODEL = 'gpt-6-luna';
export const DECISIONS_ENDPOINT = 'https://api.openai.com/v1/decisions';
export const DECISIONS_PRICING_VERSION = 'decisions-input-v1';
export const MAX_DECISIONS_QUESTIONS = 400;
export const MAX_DECISIONS_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_TOKEN_UPPER_BOUND = 8192;

// Retail: $0.25 / 1M input tokens (250 nanodollars/token), $0.00 / 1M output tokens.
// Upstream OpenAI Decisions API (gpt-6-luna): $0.10 / 1M input (100 nanodollars/token), $0.00 output.
export const DECISIONS_POLICY = Object.freeze({
  model: DECISIONS_MODEL,
  upstream: DECISIONS_UPSTREAM_MODEL,
  ri: 250,
  ro: 0,
  wi: 100,
  wo: 0,
  cached: 0,
  write: 0,
  inputUsdPerMillion: 0.25,
  outputUsdPerMillion: 0.0,
});

const encoder = new TextEncoder();
const byteBound = (text) => encoder.encode(String(text || '')).length;

const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const HTTP_URL_RE = /^https?:\/\/[^\s]+$/i;

function validateImageUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (DATA_IMAGE_RE.test(value)) {
    const commaIdx = value.indexOf(',');
    const base64Len = value.length - commaIdx - 1;
    const approxBytes = Math.ceil((base64Len * 3) / 4);
    if (approxBytes > MAX_DECISIONS_IMAGE_BYTES) {
      throw new Error('Image exceeds the 10 MB size limit');
    }
    return value;
  }
  if (HTTP_URL_RE.test(value) && value.length <= 4096) {
    return value;
  }
  throw new Error('Image must be a valid base64 image data URL (PNG, JPEG, WebP, GIF) or an HTTP(S) URL');
}

function normalizeQuestion(raw, seenNames) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Each question must be an object');
  }
  const type = String(raw.type || '').trim().toLowerCase();
  if (!['predicate', 'choice', 'score'].includes(type)) {
    throw new Error(`Unsupported question type "${raw.type}". Allowed types: predicate, choice, score`);
  }
  const name = String(raw.name || '').trim();
  if (!name || name.length > 128) {
    throw new Error('Each question requires a unique name (1–128 characters)');
  }
  if (seenNames.has(name)) {
    throw new Error(`Duplicate question name "${name}"`);
  }
  seenNames.add(name);

  const instructions = String(raw.instructions || '').trim();
  if (!instructions || instructions.length > 8000) {
    throw new Error(`Question "${name}" requires instructions (1–8,000 characters)`);
  }

  if (type === 'predicate') {
    return { type: 'predicate', name, instructions };
  }

  if (type === 'choice') {
    const rawChoices = raw.choices;
    if (Array.isArray(rawChoices)) {
      if (rawChoices.length < 2 || rawChoices.length > 255) {
        throw new Error(`Choice question "${name}" must include between 2 and 255 choices`);
      }
      const seenValues = new Set();
      const choices = rawChoices.map((item) => {
        if (typeof item === 'string') {
          const value = item.trim();
          if (!value) throw new Error(`Choice question "${name}" contains an empty choice`);
          if (seenValues.has(value)) throw new Error(`Choice question "${name}" has duplicate choice "${value}"`);
          seenValues.add(value);
          return { value };
        }
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const value = String(item.value ?? item.label ?? '').trim();
          const description = item.description != null ? String(item.description).trim() : '';
          if (!value) throw new Error(`Choice question "${name}" contains a choice without a value`);
          if (seenValues.has(value)) throw new Error(`Choice question "${name}" has duplicate choice "${value}"`);
          seenValues.add(value);
          return description ? { value, description } : { value };
        }
        throw new Error(`Choice question "${name}" contains an invalid choice item`);
      });
      return { type: 'choice', name, instructions, choices };
    }
    if (rawChoices && typeof rawChoices === 'object') {
      const entries = Object.entries(rawChoices);
      if (entries.length < 2 || entries.length > 255) {
        throw new Error(`Choice question "${name}" must include between 2 and 255 choices`);
      }
      const choices = entries.map(([key, desc]) => {
        const value = String(key || '').trim();
        const description = desc != null ? String(desc).trim() : '';
        if (!value) throw new Error(`Choice question "${name}" contains an empty choice key`);
        return description ? { value, description } : { value };
      });
      return { type: 'choice', name, instructions, choices };
    }
    throw new Error(`Choice question "${name}" requires a choices array or object`);
  }

  // type === 'score'
  const rawLevels = raw.levels;
  if (!Array.isArray(rawLevels) || rawLevels.length < 2 || rawLevels.length > 10) {
    throw new Error(`Score question "${name}" must include between 2 and 10 ordered levels`);
  }
  const levels = rawLevels.map((item) => {
    if (typeof item === 'string' || typeof item === 'number') {
      const label = String(item).trim();
      if (!label) throw new Error(`Score question "${name}" contains an empty level`);
      return label;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const label = String(item.label ?? item.value ?? '').trim();
      const description = item.description != null ? String(item.description).trim() : '';
      if (!label) throw new Error(`Score question "${name}" contains a level without a label`);
      return description ? { label, description } : { label };
    }
    throw new Error(`Score question "${name}" contains an invalid level item`);
  });
  return { type: 'score', name, instructions, levels };
}

function buildInputMessages(body) {
  const systemPrompt = String(body.system_prompt ?? body.systemPrompt ?? body.developer ?? '').trim();
  const prompt = String(body.prompt ?? '').trim();
  const rawImage = body.image ?? body.image_url ?? body.imageUrl ?? null;
  const imageUrl = rawImage ? validateImageUrl(rawImage) : null;

  let imageCount = 0;
  let textChars = 0;
  const textParts = [];

  if (body.input !== undefined && body.input !== null && body.input !== '') {
    const messages = [];
    if (systemPrompt) {
      messages.push({ role: 'developer', content: systemPrompt });
      textParts.push(systemPrompt);
      textChars += systemPrompt.length;
    }
    if (typeof body.input === 'string') {
      const userContent = [];
      userContent.push({ type: 'input_text', text: body.input });
      textParts.push(body.input);
      textChars += body.input.length;
      if (imageUrl) {
        userContent.push({ type: 'input_image', image_url: imageUrl });
        imageCount += 1;
      }
      messages.push({
        role: 'user',
        content: imageUrl ? userContent : body.input,
      });
    } else if (Array.isArray(body.input)) {
      if (!body.input.length) throw new Error('Input message array cannot be empty');
      for (const item of body.input) {
        if (!item || typeof item !== 'object') throw new Error('Invalid input item');
        const rawRole = String(item.role || '').trim().toLowerCase();
        const role = rawRole === 'system' ? 'developer' : rawRole;
        if (!['developer', 'user', 'assistant'].includes(role)) {
          throw new Error(`Unsupported input message role "${item.role}"`);
        }
        if (typeof item.content === 'string') {
          messages.push({ role, content: item.content });
          textParts.push(item.content);
          textChars += item.content.length;
        } else if (Array.isArray(item.content)) {
          const normalizedBlocks = [];
          for (const block of item.content) {
            if (!block || typeof block !== 'object') throw new Error('Invalid input content block');
            const bType = String(block.type || '').trim();
            if (bType === 'input_text' || bType === 'text') {
              const text = String(block.text ?? '');
              normalizedBlocks.push({ type: 'input_text', text });
              textParts.push(text);
              textChars += text.length;
            } else if (bType === 'input_image' || bType === 'image_url') {
              if (role === 'developer') {
                throw new Error('System/developer messages in Decisions API only allow text content');
              }
              const url = validateImageUrl(typeof block.image_url === 'string' ? block.image_url : block.image_url?.url);
              if (!url) throw new Error('Invalid input_image block');
              normalizedBlocks.push({ type: 'input_image', image_url: url });
              imageCount += 1;
            } else if (bType === 'input_json') {
              if (role === 'developer') {
                throw new Error('System/developer messages in Decisions API only allow text content');
              }
              const serialized = JSON.stringify(block.json ?? block.data ?? {});
              normalizedBlocks.push({ type: 'input_json', json: block.json ?? block.data ?? {} });
              textParts.push(serialized);
              textChars += serialized.length;
            } else {
              throw new Error(`Unsupported input content block type "${bType}"`);
            }
          }
          messages.push({ role, content: normalizedBlocks });
        } else {
          throw new Error('Input message content must be a string or an array of content blocks');
        }
      }
      if (imageUrl) {
        messages.push({
          role: 'user',
          content: [{ type: 'input_image', image_url: imageUrl }],
        });
        imageCount += 1;
      }
    } else {
      throw new Error('Input must be a string or an array of messages');
    }
    if (textChars > 1000000) throw new Error('Decisions request text exceeds maximum size');
    return { input: messages, imageCount, textParts };
  }

  // Construct input from system_prompt + prompt + image
  if (!prompt && !imageUrl) {
    throw new Error('Provide a prompt, an image, or an input payload');
  }
  const messages = [];
  if (systemPrompt) {
    messages.push({ role: 'developer', content: systemPrompt });
    textParts.push(systemPrompt);
    textChars += systemPrompt.length;
  }
  const userBlocks = [];
  if (prompt) {
    userBlocks.push({ type: 'input_text', text: prompt });
    textParts.push(prompt);
    textChars += prompt.length;
  }
  if (imageUrl) {
    userBlocks.push({ type: 'input_image', image_url: imageUrl });
    imageCount += 1;
  }
  messages.push({
    role: 'user',
    content: userBlocks.length === 1 && userBlocks[0].type === 'input_text' ? userBlocks[0].text : userBlocks,
  });

  if (textChars > 1000000) throw new Error('Decisions request text exceeds maximum size');
  return { input: messages, imageCount, textParts };
}

export function priceDecisionsUsage({ inputTokens, outputTokens = 0 }) {
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0) {
    throw new Error('Invalid provider input token usage');
  }
  if (!Number.isSafeInteger(outputTokens) || outputTokens < 0) {
    throw new Error('Invalid provider output token usage');
  }
  const tokenCost = BigInt(inputTokens) * BigInt(DECISIONS_POLICY.ri);
  const providerCost = BigInt(inputTokens) * BigInt(DECISIONS_POLICY.wi);
  const chargeMicros = Number((tokenCost + 999n) / 1000n);
  return {
    chargeMicros,
    cost_usd: chargeMicros / 1e6,
    pricing_version: DECISIONS_PRICING_VERSION,
    service_fee_usd: 0,
    token_cost_usd: Number(tokenCost) / 1e9,
    provider_cost_upper_bound_usd: Number(providerCost) / 1e9,
    gross_profit_lower_bound_usd: chargeMicros / 1e6 - Number(providerCost) / 1e9,
    billed_input_tokens: inputTokens,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: inputTokens + outputTokens,
  };
}

export function prepareDecisionsRequest(body, count = byteBound) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Request body must be a JSON object');
  }
  const requestedModel = String(body.model || DECISIONS_MODEL).trim();
  const normalizedModel = requestedModel.toLowerCase();
  if (normalizedModel !== 'lingofusion decisions' && normalizedModel !== 'lingofusion-decisions') {
    throw new Error(`Unsupported decisions model "${requestedModel}". Use "${DECISIONS_MODEL}".`);
  }

  const rawQuestions = body.questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('At least one question is required in "questions"');
  }
  if (rawQuestions.length > MAX_DECISIONS_QUESTIONS) {
    throw new Error(`Up to ${MAX_DECISIONS_QUESTIONS} questions are supported per request`);
  }
  const seenNames = new Set();
  const questions = rawQuestions.map((q) => normalizeQuestion(q, seenNames));

  const { input, imageCount, textParts } = buildInputMessages(body);
  const questionsText = JSON.stringify(questions);
  const textTokens = textParts.reduce((sum, part) => sum + count(part), 0) + count(questionsText);
  const imageTokens = imageCount * IMAGE_TOKEN_UPPER_BOUND;
  const overheadTokens = 512 + input.length * 16 + questions.length * 16;
  const rawMaximum = textTokens + imageTokens + overheadTokens;
  const maximum = priceDecisionsUsage({ inputTokens: rawMaximum, outputTokens: 0 });

  if (body.max_cost_usd !== undefined && (!Number.isFinite(body.max_cost_usd) || body.max_cost_usd < maximum.cost_usd)) {
    throw new Error('The full price exceeds your approved spending cap. Refresh the quote.');
  }

  const payload = {
    model: DECISIONS_UPSTREAM_MODEL,
    input,
    questions,
  };

  return {
    policy: DECISIONS_POLICY,
    pricingVersion: DECISIONS_PRICING_VERSION,
    input,
    questions,
    imageCount,
    textTokens,
    rawMaximum,
    maximum,
    payload,
  };
}

export function verifyAndPriceDecisions(prepared, data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid provider response');
  }
  const model = String(data.model || '');
  if (!(model === DECISIONS_UPSTREAM_MODEL || model.startsWith(`${DECISIONS_UPSTREAM_MODEL}-`))) {
    throw new Error('Missing provider provenance');
  }
  if (!Array.isArray(data.answers)) {
    throw new Error('Provider response missing answers array');
  }
  const usage = data.usage;
  const inputTokens = usage?.input_tokens ?? usage?.prompt_tokens;
  const outputTokens = usage?.output_tokens ?? usage?.completion_tokens ?? 0;
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0 || inputTokens > prepared.rawMaximum) {
    throw new Error('Provider usage outside reservation');
  }
  if (!Number.isSafeInteger(outputTokens) || outputTokens < 0) {
    throw new Error('Invalid provider output usage');
  }
  return priceDecisionsUsage({ inputTokens, outputTokens });
}

export function formatDecisionsResult(prepared, data, price, operationId) {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : `dec_${operationId}`,
    object: 'decision',
    model: DECISIONS_MODEL,
    answers: data.answers,
    usage: {
      input_tokens: price.input_tokens,
      output_tokens: price.output_tokens,
      total_tokens: price.total_tokens,
      billed_input_tokens: price.billed_input_tokens,
      cost_usd: price.cost_usd,
      token_cost_usd: price.token_cost_usd,
      service_fee_usd: 0,
    },
    cost_usd: price.cost_usd,
    token_cost_usd: price.token_cost_usd,
    service_fee_usd: 0,
    pricing_version: DECISIONS_PRICING_VERSION,
    operation_id: operationId,
  };
}

// Deterministic local simulation used only when local dev server runs without LINGOFUSION_REAL_MODELS=true.
export function simulateDecisionsResponse(prepared, operationId = 'sim') {
  const seedText = JSON.stringify(prepared.payload);
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const nextFloat = () => {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    return ((hash >>> 0) % 10000) / 10000;
  };

  const answers = prepared.questions.map((q) => {
    if (q.type === 'predicate') {
      const probability = Number((0.15 + nextFloat() * 0.78).toFixed(4));
      return {
        type: 'predicate',
        name: q.name,
        probability,
      };
    }
    if (q.type === 'choice') {
      const rawWeights = q.choices.map(() => 0.1 + nextFloat() * 2.5);
      const sum = rawWeights.reduce((a, b) => a + b, 0);
      const probabilities = q.choices.map((c, idx) => ({
        value: c.value,
        probability: Number((rawWeights[idx] / sum).toFixed(4)),
      }));
      probabilities.sort((a, b) => b.probability - a.probability);
      const top = probabilities[0];
      return {
        type: 'choice',
        name: q.name,
        choice: top.value,
        confidence: top.probability,
        probabilities,
      };
    }
    // score
    const rawWeights = q.levels.map(() => 0.1 + nextFloat() * 2.5);
    const sum = rawWeights.reduce((a, b) => a + b, 0);
    const probabilities = q.levels.map((lvl, idx) => ({
      level: idx,
      label: typeof lvl === 'string' ? lvl : lvl.label,
      probability: Number((rawWeights[idx] / sum).toFixed(4)),
    }));
    const weightedScore = probabilities.reduce((acc, item) => acc + item.level * item.probability, 0);
    const topProb = Math.max(...probabilities.map((p) => p.probability));
    return {
      type: 'score',
      name: q.name,
      score: Number(weightedScore.toFixed(4)),
      confidence: topProb,
      probabilities,
    };
  });

  const simulatedInputTokens = Math.min(
    prepared.rawMaximum,
    Math.max(12, Math.ceil(prepared.textTokens * 0.35) + prepared.imageCount * 1024 + 32),
  );

  return {
    id: `dec_sim_${String(operationId).slice(0, 16)}`,
    model: DECISIONS_UPSTREAM_MODEL,
    answers,
    usage: {
      input_tokens: simulatedInputTokens,
      input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
      output_tokens: 0,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: simulatedInputTokens,
    },
  };
}
