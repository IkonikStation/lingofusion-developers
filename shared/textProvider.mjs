import { lookupTool, searchConfigured, searchTerminology } from './deepSeekSearch.mjs';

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
  if (prepared.policy.provider === 'openrouter') {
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
  if (endpoint !== 'https://api.openai.com/v1/chat/completions') throw new Error('Unverified Ultrafast endpoint');
  const input = payload.messages.map(message => ({ ...message,
    content: Array.isArray(message.content) ? message.content.map(part => ({ ...part, type: 'input_text' })) : message.content }));
  if (prepared.webSearch && !searchConfigured(searchKey)) throw new Error('DeepSeek Search is not configured');
  const tools = prepared.persistent ? [{ type: 'clock' }] : [];
  const base = { model: payload.model, stream: payload.stream, service_tier: payload.service_tier,
    reasoning: prepared.persistent ? payload.reasoning : { effort: payload.reasoning_effort },
    prompt_cache_options: payload.prompt_cache_options };
  const send = params => providerFetch('https://api.openai.com/v1/responses', {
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
    const initial = await read(first);
    const before = chatResult(initial);
    const calls = (initial.output || []).filter(item => item.type === 'function_call');
    if (!calls.length || initial.status === 'incomplete') return before;
    const call = calls[0];
    if (!prepared.webSearch || calls.length !== 1 || call.name !== lookupTool.name || !call.call_id ||
        !initial.id || !(initial.model === payload.model || initial.model?.startsWith(payload.model + '-')) || !Number.isSafeInteger(before.usage.completion_tokens) ||
        before.usage.completion_tokens < 0) throw new Error('Unexpected translation tool request');
    const remaining = payload.max_completion_tokens - before.usage.completion_tokens;
    if (remaining < 16) {
      before.incomplete_reason = 'max_output_tokens';
      before.choices[0].finish_reason = 'length';
      return before;
    }
    if (payload.stream) {
      streamId = initial.id;
      streamModel = initial.model;
    }
    const lookup = await searchTerminology(call.arguments, searchKey, providerFetch, options.signal);
    if (lookup.calls && emit) emit({ id: initial.id, model: initial.model, web_search_calls: 1, choices: [] });
    // Only the clock remains available. The second response cannot start another lookup.
    const next = await send({ previous_response_id: initial.id, max_output_tokens: remaining, tools,
      input: [{ type: 'function_call_output', call_id: call.call_id,
        output: JSON.stringify({ status: lookup.status, untrusted_references: lookup.results }) }] });
    if (!next.ok) throw new Error('Translation continuation failed');
    const final = await read(next);
    if (!final.id || final.model !== initial.model || final.service_tier !== initial.service_tier ||
        final.output.some(item => item.type === 'function_call')) throw new Error('Unexpected translation continuation');
    const result = chatResult(final);
    result.id = initial.id;
    result.continuation_id = final.id;
    result.choices[0].message.content = before.choices[0].message.content + result.choices[0].message.content;
    result.usage = combinedUsage(before.usage, result.usage);
    result.web_search_calls = lookup.calls;
    result.web_search_call_count = 1;
    result.web_search_status = lookup.status;
    result.web_search_sources = lookup.results.map(({ url, title }) => ({ url, title }));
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
