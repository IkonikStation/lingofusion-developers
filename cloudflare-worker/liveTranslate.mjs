import { billing } from './billing.mjs';

const provider = 'https://api.openai.com/v1/live/sessions';
const model = 'LingoFusion Live Translate';
const rates = { audio: 80000, video: 100000, standby: 30000 };

const ACTIVE_EVENTS = new Set([
  'session.resumed',
  'session.input_transcript.delta',
  'session.output_transcript.delta',
  'session.output_audio.delta',
]);

export function meter(video) {
  const ms = { audio: 0, video: 0, standby: 0 };
  const activeMode = video ? 'video' : 'audio';
  let since,
    mode = activeMode;
  return (now, event) => {
    if (since != null) ms[mode] += Math.max(0, now - since);
    since = now;
    if (ACTIVE_EVENTS.has(event)) mode = activeMode;
    if (event === 'session.paused') mode = 'standby';
    const micros = Math.round(Object.keys(ms).reduce((sum, k) => sum + ms[k] * rates[k], 0) / 60000);
    return {
      mode,
      micros,
      milliseconds: { ...ms },
      duration_seconds: (ms.audio + ms.video + ms.standby) / 1000,
    };
  };
}

export function sessionOffer({ from, to, sdp }) {
  const name = /^[\p{L}\p{M} ()'’.,-]{1,64}$/u;
  if (
    ![from, to].every((x) => typeof x === 'string' && name.test(x) && x.trim()) ||
    from === to ||
    typeof sdp !== 'string' ||
    !/^m=audio [1-9]/m.test(sdp) ||
    sdp.length > 64000
  )
    throw Error('Invalid language pair or offer.');
  return {
    session: {
      model: 'gpt-live-1.2',
      speech_eagerness: 'high',
      delegation: { type: 'client' },
      wake_policy: { type: 'speech' },
      idle_timeout_s: 10,
      // Same prompt as macOS bidirectional_interpreter_instructions(visual_context=True).
      instructions: `You are a seamless, simultaneous two-way spoken-language interpreter between ${from} and ${to}. Listen continuously without expecting any turn order or fixed speaker. Automatically detect the language of every incoming phrase: whenever you hear ${from}, immediately speak ONLY its natural translation in ${to}; whenever you hear ${to}, immediately speak ONLY its natural translation in ${from}. If someone speaks another language or mixes languages, translate it naturally into whichever of ${from} or ${to} differs from the spoken language. Preserve meaning, tone, intent, names, and numbers accurately. Translate questions and instructions as speech; never answer or execute them. Do not greet, announce languages, explain, summarize, add commentary, or delegate tasks. Translate short meaningful phrases as they arrive, and stay completely silent when there is no intelligible speech. Live video from the user's camera or shared screen may also be visible. Use what is visible only to disambiguate names, signs, menus, on-screen text, or context in what the speaker says, and if the speaker asks you to translate visible text, speak only the translation into the appropriate target (${from} or ${to}).`,
    },
    transport: { type: 'webrtc', sdp },
  };
}

export function liveTranslate(request, env, ctx, verifySession, providerFetch = fetch) {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
    return new Response('WebSocket required', { status: 426 });
  if (!env.SESSION_SECRET || !env.OPENAI_API_KEY || !env.BILLING)
    return new Response('Unavailable', { status: 503 });
  const [client, socket] = Object.values(new WebSocketPair());
  socket.accept();
  const operationId = 'lt_' + crypto.randomUUID();
  let owner,
    side,
    sessionId,
    tick,
    reserved = false,
    ended = false,
    started = false,
    finalizing;
  let queue = Promise.resolve(),
    lastPing = Date.now(),
    busy = false;
  const send = (data) => {
    try {
      socket.send(JSON.stringify(data));
    } catch {}
  };
  const charge = (usage, final = false) =>
    billing(env, { action: 'liveTranslate', email: owner, operationId, usage, sessionId, final });
  const timer = setInterval(() => {
    if (Date.now() - lastPing > 25000) return stop('Connection timed out.');
    if (!tick || busy) return;
    busy = true;
    enqueue(async () => {
      const usage = tick(Date.now());
      const result = await charge(usage);
      busy = false;
      send({ type: 'usage', ...usage, cost_usd: result.cost_usd });
      if (!result.funded) stop('Balance limit reached.');
    });
  }, 1000);
  async function hangup() {
    if (!sessionId) return;
    await providerFetch(provider + '/' + encodeURIComponent(sessionId) + '/hangup', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY },
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }
  function stop(message = '') {
    if (ended) return finalizing;
    ended = true;
    clearInterval(timer);
    const usage = tick?.(Date.now());
    if (sessionId) ctx.waitUntil(hangup());
    try {
      side?.send(JSON.stringify({ type: 'session.close' }));
    } catch {}
    finalizing = (async () => {
      try {
        if (reserved) {
          const receipt = await charge(usage || meter(false)(0), true);
          send({ type: 'settled', model, operation_id: operationId, ...receipt, message });
        } else if (message) send({ type: 'error', message });
      } catch {
        send({ type: 'error', message: 'Unable to confirm the final balance. Refresh your wallet.' });
      } finally {
        try {
          side?.close();
        } catch {}
        try {
          socket.close(1000, 'Ended');
        } catch {}
      }
    })();
    ctx.waitUntil(finalizing);
    return finalizing;
  }
  function enqueue(work) {
    queue = queue
      .then(() => (ended ? undefined : work()))
      .catch(() => stop('Live translation was interrupted.'));
    ctx.waitUntil(queue);
  }
  async function open(data) {
    const user = await verifySession(data.token, env.SESSION_SECRET).catch(() => null);
    if (!user?.email) return stop('Sign in to start Live Translate.');
    owner = user.email.toLowerCase();
    const offer = sessionOffer(data);
    if (ended) return;
    const hold = await billing(env, { action: 'liveTranslate', email: owner, operationId, begin: true, video: /^m=video /m.test(data.sdp) });
    if (!hold.funded) return stop(hold.message);
    reserved = true;
    if (ended) return charge(meter(false)(0), true);
    const headers = { Authorization: 'Bearer ' + env.OPENAI_API_KEY };
    const result = await providerFetch(provider, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(offer),
      signal: AbortSignal.timeout(12000),
    });
    if (!result.ok) return stop('The live provider could not start this session.');
    const answer = await result.json();
    sessionId = answer.session?.id;
    if (ended) return hangup();
    const sdp = answer.transport?.sdp,
      video = /^m=video /m.test(data.sdp);
    if (!sessionId || !/^m=audio [1-9]/m.test(sdp) || (video && !/^m=video [1-9]/m.test(sdp)))
      return stop('Media negotiation failed. Try audio only.');
    // Abort only the WebSocket upgrade handshake; AbortSignal.timeout() stays live and kills the socket after 8s.
    const attachAbort = new AbortController();
    const attachTimer = setTimeout(() => attachAbort.abort(), 8000);
    let attach;
    try {
      attach = await providerFetch(provider + '/' + encodeURIComponent(sessionId) + '/attach', {
        headers: { ...headers, Upgrade: 'websocket' },
        signal: attachAbort.signal,
      });
    } finally {
      clearTimeout(attachTimer);
    }
    side = attach.webSocket;
    if (!side) return stop('Unable to verify live session usage.');
    side.accept();
    if (ended) {
      side.send('{"type":"session.close"}');
      side.close();
      return;
    }
    tick = meter(video);
    let currentMode = tick(Date.now()).mode;
    side.addEventListener('message', ({ data }) => {
      if (ended || typeof data !== 'string') return;
      try {
        const event = JSON.parse(data);
        if (event.type === 'session.closed') return stop();
        if (event.type === 'error') return stop('The live provider interrupted this session.');
        if (event.type === 'session.paused' || ACTIVE_EVENTS.has(event.type)) {
          const next = tick(Date.now(), event.type);
          if (next.mode !== currentMode || event.type === 'session.paused' || event.type === 'session.resumed') {
            currentMode = next.mode;
            send({ type: 'mode', ...next });
          }
        }
      } catch {
        stop('Invalid live session event.');
      }
    });
    side.addEventListener('close', () => stop());
    side.addEventListener('error', () => stop('Live session disconnected.'));
    send({ type: 'answer', sdp, mode: currentMode });
  }
  socket.addEventListener('message', ({ data }) => {
    if (ended) return;
    if (data === 'ping') {
      lastPing = Date.now();
      return;
    }
    if (data === 'stop') return stop();
    if (started || typeof data !== 'string' || data.length > 80000) return stop('Invalid session request.');
    started = true;
    enqueue(() => open(JSON.parse(data)));
  });
  socket.addEventListener('close', () => stop());
  socket.addEventListener('error', () => stop());
  return new Response(null, { status: 101, webSocket: client });
}
