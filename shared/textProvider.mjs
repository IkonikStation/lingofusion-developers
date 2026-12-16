import { LOOKUP_RESULT_BYTES, lookupTool, searchConfigured, searchTerminology } from './deepSeekSearch.mjs';

// Ultrafast is a Responses API tier. Normalize its public events into the
// chat contract used by our existing ledger and clients; retain provider IDs.
function chatResult(response) {
  if (!['completed', 'incomplete'].includes(response?.status) || response.error || !response.usage) {
    throw new Error('Provider response did not complete with usage');
  }
  const usage = response.usage;
  const content = (response.output || []).filter(x => x.type === 'message')
    .flatMap(x => x.content || []).filter(x => x.type === 'output_text').map(x => x.text).join('');
  return { ...(response.status === 'incomplete' ? { incomplete_reason: response.incomplete_details?.reason || 'incomplete' } : {}),
    id: response.id, model: response.model, service_tier: response.service_tier,
    web_search_sources: [], web_search_call_count: 0, web_search_calls: 0,
    choices: [{ index: 0, message: { role: 'assistant', content },
      finish_reason: response.status === 'incomplete' ? 'length' : 'stop' }],
    usage: { prompt_tokens: usage.input_tokens, completion_tokens: usage.output_tokens,
      total_tokens: usage.total_tokens, prompt_tokens_details: usage.input_tokens_details,
      completion_tokens_details: usage.output_tokens_details } };
}

export async function fetchTextProvider(prepared, options, providerFetch = fetch,
  endpoint = 'https://api.openai.com/v1/chat/completions', searchKey) {
  const payload = prepared.payload;
  const openRouter = prepared.policy.provider === 'openrouter';
  if (openRouter && !prepared.webSearch) {
    return providerFetch('https://openrouter.ai/api/v1/chat/completions', {
      ...options,
      body: JSON.stringify({
        model: payload.model,
        messages: payload.messages,
        stream: payload.stream,
        max_tokens: payload.max_completion_tokens,
        reasoning: { enabled: false },
        ...(payload.stream ? { stream_options: { include_usage: true } } : {}),
      }),
    });
  }
  if (prepared.mode !== 'ultrafast' && !prepared.webSearch && !prepared.persistent) {
    return providerFetch(endpoint, { ...options, body: JSON.stringify(payload) });
  }
  if (!openRouter && endpoint !== 'https://api.openai.com/v1/chat/completions') throw new Error('Unverified Ultrafast endpoint');
  const input = payload.messages.map(message => ({ ...(openRouter && { type: 'message' }), ...message,
    content: Array.isArray(message.content) ? message.content.map(part => ({ ...part, type: 'input_text' })) : message.content }));
  if (prepared.webSearch && !searchConfigured(searchKey)) throw new Error('DeepSeek Search is not configured');
  const tools = prepared.persistent ? [{ type: 'clock' }] : [];
  const base = { model: payload.model, stream: payload.stream, service_tier: payload.service_tier,
    reasoning: openRouter ? { enabled: false } : prepared.persistent ? payload.reasoning : { effort: payload.reasoning_effort },
    prompt_cache_options: payload.prompt_cache_options };
  const responsesUrl = openRouter ? 'https://openrouter.ai/api/v1/responses' : 'https://api.openai.com/v1/responses';
  const send = params => providerFetch(responsesUrl, {
    ...options, body: JSON.stringify({ ...base, ...params }),
  });
  const first = await send({ input, max_output_tokens: payload.max_completion_tokens,
    ...(prepared.webSearch ? { tools: [lookupTool, ...tools], tool_choice: 'auto', parallel_tool_calls: false }
      : tools.length ? { tools } : {}) });
  if (!first.ok) return first;

  async function translate(emit) {
    let streamId, streamModel;
    const read = async response => payload.stream ? readStream(response, (event, identity) => {
      streamId ||= identity?.id;
      streamModel ||= identity?.model;
      emit({ ...event, id: streamId, model: streamModel });
    }) : response.json();
    let current = await read(first);
    const result = chatResult(current);
    if (!prepared.webSearch) return result;

    streamId = result.id;
    streamModel = result.model;
    const queries = new Set(), sources = new Map(), responseIds = new Set();
    let canSearch = true;
    while (true) {
      const calls = (current.output || []).filter(item => item.type === 'function_call');
      if (!calls.length || current.status === 'incomplete') break;
      const call = calls[0];
      if (!canSearch || calls.length !== 1 || call.name !== lookupTool.name || !call.call_id ||
          !current.id || responseIds.has(current.id) ||
          !(current.model === payload.model || current.model?.startsWith(payload.model + '-')) ||
          !Number.isSafeInteger(current.usage.output_tokens) || current.usage.output_tokens <= 0 ||
          !Number.isSafeInteger(current.usage.input_tokens) || current.usage.input_tokens < 0) {
        throw new Error('Unexpected translation tool request');
      }
      responseIds.add(current.id);
      const remaining = payload.max_completion_tokens - result.usage.completion_tokens;
      if (prepared.stopSearch) {
        result.incomplete_reason = 'cancelled';
        result.choices[0].finish_reason = 'stop';
        break;
      }
      if (remaining < 16) {
        result.incomplete_reason = 'max_output_tokens';
        result.choices[0].finish_reason = 'length';
        break;
      }
      const progress = status => emit?.({ id: streamId, model: streamModel, choices: [],
        web_search_status: status, web_search_calls: result.web_search_calls });
      const lookup = await searchTerminology(call.arguments, searchKey, providerFetch, options.signal, queries,
        () => progress('searching'));
      result.web_search_calls += lookup.calls;
      result.web_search_call_count++;
      result.web_search_status = lookup.status;
      for (const { url, title } of lookup.results) sources.set(url, { url, title });
      progress(lookup.status);
      const output = JSON.stringify({ status: lookup.status, untrusted_references: lookup.results });
      // Fund another optional lookup AND the final answer before reoffering the tool.
      canSearch = !prepared.stopSearch && lookup.status !== 'unavailable' && lookup.status !== 'duplicate' && remaining > 16 &&
        await fundContinuation(prepared, result, current.usage, output, remaining);
      const toolResult = { type: 'function_call_output', call_id: call.call_id, output };
      // OpenRouter is stateless. Replay the conversation and each matched tool exchange.
      if (openRouter) input.push(call, toolResult);
      const next = await send({
        ...(openRouter ? { input } : { previous_response_id: current.id, input: [toolResult] }),
        max_output_tokens: remaining,
        ...(canSearch ? { tools: [lookupTool, ...tools], tool_choice: 'auto', parallel_tool_calls: false } : { tools }),
      });
      if (!next.ok) throw new Error('Translation continuation failed');
      current = await read(next);
      if (!current.id || responseIds.has(current.id) || current.model !== result.model || current.service_tier !== result.service_tier) {
        throw new Error('Unexpected translation continuation');
      }
      const part = chatResult(current);
      result.continuation_id = current.id;
      result.choices[0].message.content += part.choices[0].message.content;
      result.choices[0].finish_reason = part.choices[0].finish_reason;
      result.incomplete_reason = part.incomplete_reason;
      result.usage = combinedUsage(result.usage, part.usage);
    }
    result.web_search_sources = [...sources.values()];
    return result;
  }
  if (!payload.stream) return Response.json(await translate());
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      const emit = data => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      const result = await translate(emit);
      emit({ ...result, choices: [{ index: 0, delta: {}, finish_reason: result.choices[0].finish_reason }] });
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}

// A continuation reuses the preceding context. Bound the next two inputs separately
// from the shared output allowance. Search is only offered at Standard speed.
async function fundContinuation(prepared, result, last, output, remaining) {
  const nextInput = last.input_tokens + last.output_tokens + new TextEncoder().encode(output).length + 1024;
  const lastInput = nextInput + remaining + LOOKUP_RESULT_BYTES + 1024;
  if (lastInput > 272000 && !prepared.longContext) return false;
  const rawMaximum = result.usage.prompt_tokens + nextInput + lastInput;
  const fees = (result.web_search_calls + 1) * prepared.searchFeeMicros;
  const amount = Math.ceil((rawMaximum * prepared.policy.ri + prepared.maxOutput * prepared.policy.ro) / 1000) + fees;
  if (amount > prepared.maximum.chargeMicros) {
    if (!prepared.extendSearch || (prepared.spendingCap != null && amount / 1e6 > prepared.spendingCap)) return false;
    if (!await prepared.extendSearch(amount)) return false;
    prepared.maximum.chargeMicros = amount;
    prepared.maximum.cost_usd = amount / 1e6;
  }
  prepared.rawMaximum = Math.max(prepared.rawMaximum, rawMaximum);
  return true;
}

function combinedUsage(a, b) {
  const count = n => {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid translation usage');
    return n;
  };
  for (const u of [a, b]) {
    if (u.total_tokens != null && u.total_tokens !== u.prompt_tokens + u.completion_tokens) throw new Error('Invalid token total');
    if ((u.completion_tokens_details?.reasoning_tokens ?? 0) > u.completion_tokens) throw new Error('Invalid reasoning usage');
  }
  const sum = key => count(a[key]) + count(b[key]);
  const details = (key, fields) => Object.fromEntries(fields.map(field =>
    [field, count(a[key]?.[field] ?? 0) + count(b[key]?.[field] ?? 0)]));
  return { prompt_tokens: sum('prompt_tokens'), completion_tokens: sum('completion_tokens'),
    total_tokens: sum('prompt_tokens') + sum('completion_tokens'),
    prompt_tokens_details: details('prompt_tokens_details', ['cached_tokens', 'cache_write_tokens', 'cache_write_tokens_12h']),
    completion_tokens_details: details('completion_tokens_details', ['reasoning_tokens']) };
}

async function readStream(response, emit) {
  const decoder = new TextDecoder();
  let buffer = '', final, identity;
  for await (const value of response.body) {
    buffer += decoder.decode(value, { stream: true });
    buffer = buffer.replace(/\r\n/g, '\n');
    if (buffer.length > 2000000) throw new Error('Provider frame too large');
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue;
        const event = JSON.parse(line.slice(5).trim());
        if (event.type === 'response.created') identity = event.response;
        if (event.type === 'response.output_text.delta') emit({ choices: [{ index: 0, delta: { content: event.delta } }] }, identity);
        if (event.type === 'response.completed' || event.type === 'response.incomplete') final = event.response;
        if (event.type === 'error' || event.type === 'response.failed') throw new Error('Provider response failed');
      }
    }
  }
  if (!final || buffer.trim()) throw new Error('Provider stream ended without final usage');
  return final;
}
