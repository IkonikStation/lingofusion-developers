export const LOOKUP_RESULT_BYTES = 12288;
export const lookupTool = {
  type: 'function', name: 'lookup_terminology', strict: true,
  description: 'Look up a translation term. Use distinct follow-up queries to cross-check uncertain meanings as needed. Send only the term and necessary language context, never the full document, private details, or search operators. Maximum 128 characters.',
  parameters: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' } } },
};

export function searchConfigured(key) {
  return typeof key === 'string' && !!key.trim() && !/^(replace|your_|placeholder)/i.test(key.trim());
}

export async function searchTerminology(args, key, providerFetch, signal, queries = new Set(), onStart) {
  const unavailable = { calls: 0, results: [], status: 'unavailable' };
  try {
    const { query } = JSON.parse(args);
    if (typeof query !== 'string' || !query.trim() || [...query].length > 128) return unavailable;
    const normalized = query.trim().replace(/\s+/gu, ' ').toLowerCase();
    if (queries.has(normalized)) return { ...unavailable, status: 'duplicate' };
    queries.add(normalized);
    onStart?.();
    const timeout = AbortSignal.timeout(10000);
    const response = await providerFetch('https://api.deepseek.com/v1/tools/search', {
      method: 'POST', redirect: 'error', signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key.trim() },
      body: JSON.stringify({ query: query.trim(), count: 5 }),
    });
    if (response.status !== 200) return unavailable;
    const { results } = await response.json();
    if (!Array.isArray(results)) return unavailable;
    if (!results.length) return { ...unavailable, status: 'empty' };
    const references = [];
    for (const item of results.slice(0, 5)) {
      if (typeof item?.url !== 'string' || item.url.length > 1024) continue;
      let url;
      try { url = new URL(item.url); } catch { continue; }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      references.push({ url: item.url, title: String(item.title || url.hostname).slice(0, 160),
        snippet: String(item.snippet || '').slice(0, 640) });
    }
    const lookup = { calls: 1, results: references, status: 'completed' };
    while (references.length && new TextEncoder().encode(JSON.stringify(lookup)).length > LOOKUP_RESULT_BYTES - 128) references.pop();
    return lookup;
  } catch {
    return unavailable;
  }
}
