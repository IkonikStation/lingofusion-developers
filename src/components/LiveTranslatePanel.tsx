import { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Mic, Video, Monitor, Volume2, Square, AudioLines } from 'lucide-react';
import { getCurrentUser } from '../data/auth';
import { DEFAULT_EDGE_GATEWAY_URL, recordBrowserTranscriptionUsage } from '../data/browserApi';
import { playgroundLanguages } from '../data/playgroundLanguages';

import {
  liveTranslateCost,
  liveTranslateLabels as labels,
  liveTranslateRates as rates,
  liveTranslateModes,
  type LiveTranslateMode as Mode,
} from '../data/liveTranslatePricing';

const control =
  'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium transition-all duration-200 disabled:opacity-45';
const selectBase =
  'min-w-0 rounded-xl border border-neutral-200 bg-transparent px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 disabled:opacity-50 dark:border-white/15 dark:focus:ring-white/20';
const languages = playgroundLanguages.map(({ name }) => <option key={name}>{name}</option>);

const SOURCE_IDLE_GAIN = 0.5;
const SOURCE_DUCKED_GAIN = 0.14;
const TRANSLATION_BOOST_GAIN = 1.65;

export function LiveTranslatePanel({
  onBalance,
  onSignIn,
}: {
  onBalance: (amount: number) => void;
  onSignIn?: () => void;
}) {
  const [from, setFrom] = useState('English'),
    [to, setTo] = useState('French');
  const [videoSource, setVideoSource] = useState<'none' | 'camera' | 'screen'>('none');
  const [desktopAudio, setDesktopAudio] = useState(false);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'closing' | Mode>('idle');
  const [speaking, setSpeaking] = useState(false);
  const [lines, setLines] = useState<{ input: boolean; text: string }[]>([]);
  const [error, setError] = useState(''),
    [cost, setCost] = useState(0),
    [duration, setDuration] = useState(0);
  const preview = useRef<HTMLVideoElement>(null),
    output = useRef<HTMLAudioElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const end = useRef<((dispose?: boolean) => void) | null>(null);
  const idle = status === 'idle';
  const hasVideo = videoSource !== 'none';
  const live = status === 'audio' || status === 'video' || status === 'standby';

  useEffect(() => {
    const leave = () => end.current?.(true);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);

  useEffect(() => {
    const el = transcript.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [lines]);

  async function start() {
    const user = getCurrentUser();
    if (!user.sessionToken) {
      onSignIn?.();
      return;
    }
    if (end.current || from === to) return;
    setError('');
    setCost(0);
    setDuration(0);
    setSpeaking(false);
    setLines([]);
    setStatus('connecting');

    const tracks: MediaStreamTrack[] = [];
    let audioContext: AudioContext | undefined;
    let sourceMonitorGain: GainNode | undefined;
    let peer: RTCPeerConnection | undefined;
    let ws: WebSocket | undefined;
    let closed = false,
      stopping = false,
      received = false;
    let ping: number | undefined,
      timeout: number | undefined,
      meterFrame: number | undefined;

    const release = () => {
      clearInterval(ping);
      clearTimeout(timeout);
      if (meterFrame !== undefined) cancelAnimationFrame(meterFrame);
      meterFrame = undefined;
      tracks.forEach((t) => {
        t.onended = null;
        t.onmute = null;
        t.stop();
      });
      tracks.length = 0;
      sourceMonitorGain = undefined;
      audioContext?.close().catch(() => {});
      audioContext = undefined;
      peer?.close();
      if (preview.current) preview.current.srcObject = null;
      if (output.current) {
        output.current.srcObject = null;
        output.current.muted = false;
      }
    };

    const finish = (dispose = false) => {
      if (closed) return;
      closed = true;
      release();
      ws?.close();
      end.current = null;
      if (!dispose) {
        setStatus('idle');
        setSpeaking(false);
        setDuration(0);
        setCost(0);
      }
    };

    const stop = (dispose = false) => {
      if (closed) return;
      if (!stopping && ws?.readyState === WebSocket.OPEN) {
        stopping = true;
        ws.send('stop');
        release();
        if (closed) return;
        if (!dispose) {
          setStatus('closing');
          setSpeaking(false);
          timeout = window.setTimeout(() => {
            setError('Check your wallet for the final charge.');
            finish();
          }, 8000);
          return;
        }
      }
      finish(dispose);
    };

    end.current = stop;
    const fail = (message: string) => {
      if (!closed && !stopping) {
        setError(message);
        stop();
      }
    };

    try {
      let displayStream: MediaStream | undefined;
      if (videoSource === 'screen' || desktopAudio) {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          fail('Screen share and desktop audio are not supported in this browser.');
          return;
        }
        const displayOptions: DisplayMediaStreamOptions & {
          systemAudio?: string;
          selfBrowserSurface?: string;
        } = {
          video:
            videoSource === 'screen'
              ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } }
              : true,
          audio: desktopAudio
            ? ({
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
                suppressLocalAudioPlayback: true,
              } as MediaTrackConstraints)
            : false,
          ...(desktopAudio ? { systemAudio: 'include' } : {}),
          selfBrowserSurface: 'exclude',
        };
        displayStream = await navigator.mediaDevices.getDisplayMedia(displayOptions);
        if (closed) {
          displayStream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoSource !== 'screen') {
          displayStream.getVideoTracks().forEach((t) => t.stop());
        }
        if (desktopAudio && !displayStream.getAudioTracks().length) {
          displayStream.getTracks().forEach((t) => t.stop());
          fail('No desktop audio was shared. Enable audio in the share prompt and try again.');
          return;
        }
        if (videoSource === 'screen') {
          const screenTrack = displayStream.getVideoTracks()[0];
          if (screenTrack) {
            tracks.push(screenTrack);
            screenTrack.onended = () => fail('Screen sharing stopped.');
          }
        }
        if (desktopAudio) {
          const desktopTrack = displayStream.getAudioTracks()[0];
          if (desktopTrack) {
            tracks.push(desktopTrack);
            desktopTrack.onended = () => fail('Desktop audio stopped.');
          }
        }
      }

      const userStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video:
          videoSource === 'camera'
            ? { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 20 } }
            : false,
      });
      if (closed) {
        userStream.getTracks().forEach((t) => t.stop());
        return;
      }
      userStream.getTracks().forEach((t) => {
        tracks.push(t);
        t.onended = () => fail('Media device disconnected.');
      });

      const videoTrack =
        videoSource === 'screen'
          ? displayStream?.getVideoTracks()[0]
          : videoSource === 'camera'
            ? userStream.getVideoTracks()[0]
            : undefined;
      if (videoTrack && preview.current) {
        preview.current.srcObject = new MediaStream([videoTrack]);
        if (videoSource === 'camera') {
          videoTrack.onmute = () => fail('Camera paused. Restart when video is available.');
        }
      }

      const micTrack = userStream.getAudioTracks()[0];
      const desktopTrack = desktopAudio ? displayStream?.getAudioTracks()[0] : undefined;
      let outboundAudioTrack = micTrack;
      let outboundAudioStream = userStream;

      const ensureAudioContext = async () => {
        if (!audioContext) audioContext = new AudioContext();
        if (audioContext.state === 'suspended') await audioContext.resume();
        return audioContext;
      };

      if (micTrack && desktopTrack) {
        const ctx = await ensureAudioContext();
        const destination = ctx.createMediaStreamDestination();
        const micSource = ctx.createMediaStreamSource(new MediaStream([micTrack]));
        const desktopSource = ctx.createMediaStreamSource(new MediaStream([desktopTrack]));
        micSource.connect(destination);
        desktopSource.connect(destination);
        outboundAudioTrack = destination.stream.getAudioTracks()[0];
        outboundAudioStream = destination.stream;
        if (outboundAudioTrack) tracks.push(outboundAudioTrack);

        // When sharing a browser tab with local playback suppressed, monitor it at a lowered
        // level and smoothly duck it further whenever the translated voice speaks.
        const settings = desktopTrack.getSettings() as MediaTrackSettings & {
          displaySurface?: string;
          suppressLocalAudioPlayback?: boolean;
        };
        if (settings.displaySurface === 'browser' && settings.suppressLocalAudioPlayback !== false) {
          sourceMonitorGain = ctx.createGain();
          sourceMonitorGain.gain.setValueAtTime(SOURCE_IDLE_GAIN, ctx.currentTime);
          desktopSource.connect(sourceMonitorGain);
          sourceMonitorGain.connect(ctx.destination);
        }
      }

      const pc = (peer = new RTCPeerConnection());
      if (outboundAudioTrack) pc.addTrack(outboundAudioTrack, outboundAudioStream);
      if (videoTrack) {
        pc.addTransceiver(videoTrack, { direction: 'sendonly', streams: [new MediaStream([videoTrack])] });
      }

      pc.ontrack = (e) => {
        if (e.track.kind !== 'audio' || !output.current || closed || stopping) return;
        const remoteStream = new MediaStream([e.track]);
        output.current.srcObject = remoteStream;
        void (async () => {
          try {
            const ctx = await ensureAudioContext();
            if (closed || stopping) return;
            const remoteSource = ctx.createMediaStreamSource(remoteStream);
            const boost = ctx.createGain();
            boost.gain.setValueAtTime(TRANSLATION_BOOST_GAIN, ctx.currentTime);
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.setValueAtTime(-8, ctx.currentTime);
            limiter.knee.setValueAtTime(12, ctx.currentTime);
            limiter.ratio.setValueAtTime(4, ctx.currentTime);
            limiter.attack.setValueAtTime(0.005, ctx.currentTime);
            limiter.release.setValueAtTime(0.12, ctx.currentTime);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            remoteSource.connect(analyser);
            analyser.connect(boost);
            boost.connect(limiter);
            limiter.connect(ctx.destination);

            // Keep the <audio> element attached (muted) so Chromium keeps decoding the WebRTC track.
            if (output.current) {
              output.current.muted = true;
              await output.current.play();
            }

            const samples = new Float32Array(analyser.fftSize);
            let isDucked = false;
            let quietSince = 0;
            const pollLevel = () => {
              if (closed || stopping) return;
              analyser.getFloatTimeDomainData(samples);
              let sum = 0;
              for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
              const rms = Math.sqrt(sum / samples.length);
              const now = performance.now();
              const active = rms > 0.015;
              if (active) {
                quietSince = 0;
                if (!isDucked) {
                  isDucked = true;
                  setSpeaking(true);
                  sourceMonitorGain?.gain.setTargetAtTime(SOURCE_DUCKED_GAIN, ctx.currentTime, 0.06);
                }
              } else if (isDucked) {
                if (!quietSince) quietSince = now;
                if (now - quietSince > 350) {
                  isDucked = false;
                  setSpeaking(false);
                  sourceMonitorGain?.gain.setTargetAtTime(SOURCE_IDLE_GAIN, ctx.currentTime, 0.25);
                }
              }
              meterFrame = requestAnimationFrame(pollLevel);
            };
            meterFrame = requestAnimationFrame(pollLevel);
          } catch {
            if (output.current) {
              output.current.muted = false;
              output.current.volume = 1;
              output.current.play().catch(() => fail('Allow audio playback and try again.'));
            }
          }
        })();
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')
          fail('Media connection lost.');
      };

      const channel = pc.createDataChannel('oai-events');
      channel.onmessage = (e) => {
        if (stopping || closed) return;
        let d;
        try {
          d = JSON.parse(e.data);
        } catch {
          return;
        }
        if (
          !['session.input_transcript.delta', 'session.output_transcript.delta'].includes(d.type) ||
          typeof d.delta !== 'string'
        )
          return;
        const input = d.type === 'session.input_transcript.delta';
        setLines((prev) => {
          const last = prev[prev.length - 1];
          return last?.input === input
            ? [...prev.slice(0, -1), { input, text: last.text + d.delta }]
            : [...prev.slice(-199), { input, text: d.delta }];
        });
      };

      await pc.setLocalDescription(await pc.createOffer());
      if (closed) return;
      const socket = (ws = new WebSocket(
        DEFAULT_EDGE_GATEWAY_URL.replace(/^http/, 'ws') + '/api/playground/live-translate',
      ));
      timeout = window.setTimeout(() => fail('Connection timed out. Please try again.'), 30000);
      socket.onopen = () => {
        socket.send(JSON.stringify({ token: user.sessionToken, from, to, sdp: pc.localDescription?.sdp }));
        ping = window.setInterval(() => {
          if (socket.readyState === 1) socket.send('ping');
        }, 8000);
      };
      socket.onmessage = async (e) => {
        if (closed) return;
        const data = JSON.parse(e.data);
        if (data.type === 'settled') {
          received = true;
          if (data.message) setError(data.message);
          finish();
          if (user.id === getCurrentUser().id) {
            recordBrowserTranscriptionUsage(data);
            onBalance(data.balance_usd);
          }
        } else if (data.type === 'error') {
          setError(data.message);
          finish();
        } else if (!stopping && data.type === 'answer') {
          try {
            await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
            if (!closed && !stopping) {
              setStatus((s) => (s === 'connecting' ? (data.mode || (hasVideo ? 'video' : 'audio')) : s));
            }
          } catch {
            fail('Could not connect to the live interpreter.');
          }
        } else if (!stopping && (data.type === 'mode' || data.type === 'usage')) {
          setStatus(data.mode);
          setDuration(data.duration_seconds);
          if (data.type === 'usage') setCost(data.cost_usd);
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (['connected', 'completed'].includes(pc.iceConnectionState)) clearTimeout(timeout);
        if (pc.iceConnectionState === 'failed') fail('Could not establish a media connection.');
      };
      socket.onclose = () => {
        if (!closed && !received) {
          setError('Live connection ended. Check your wallet for usage.');
          finish();
        }
      };
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError') {
        fail(
          videoSource === 'screen' || desktopAudio
            ? 'Share prompt or microphone permission was cancelled.'
            : 'Check microphone and camera permissions and try again.',
        );
      } else {
        fail('Check microphone, camera, and screen share permissions and try again.');
      }
    }
  }

  const toggleClass = (active: boolean) =>
    control +
    (active
      ? ' border border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-950'
      : ' border border-neutral-200 text-neutral-700 hover:bg-neutral-100 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/[.06]');

  return (
    <section className="mt-6 text-neutral-950 dark:text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-xl font-semibold tracking-tight">LingoFusion Live Translate</h2>
          {live && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900/5 px-2.5 py-0.5 text-xs font-medium text-neutral-700 dark:bg-white/10 dark:text-neutral-200">
              <span
                className={
                  'h-1.5 w-1.5 rounded-full transition-colors duration-300 ' +
                  (speaking
                    ? 'animate-pulse bg-blue-500'
                    : status === 'standby'
                      ? 'bg-neutral-400'
                      : 'bg-emerald-500')
                }
              />
              {labels[status]}
            </span>
          )}
        </div>
        <span className="text-sm tabular-nums text-neutral-600 dark:text-neutral-300">
          {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')} · {liveTranslateCost(cost)}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <select
          aria-label="First language"
          className={selectBase}
          disabled={!idle}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        >
          {languages}
        </select>
        <button
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 transition-colors duration-150 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-white/[.08]"
          aria-label="Swap languages"
          disabled={!idle}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <ArrowRightLeft size={16} />
        </button>
        <select
          aria-label="Second language"
          className={selectBase}
          disabled={!idle}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        >
          {languages}
        </select>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm transition-shadow duration-300 dark:border-white/15 dark:bg-white/[.02]">
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 bg-neutral-50/80 px-6 py-7 transition-colors duration-300 dark:bg-white/[.025]">
          <audio ref={output} autoPlay />
          <video
            ref={preview}
            muted
            autoPlay
            playsInline
            className={
              hasVideo && !idle
                ? 'max-h-56 rounded-xl border border-neutral-200/80 shadow-sm transition-opacity duration-300 dark:border-white/10'
                : 'hidden'
            }
          />
          {(!hasVideo || idle) && (
            <div
              className={
                'flex h-20 w-20 items-center justify-center rounded-full transition-all duration-300 ' +
                (speaking
                  ? 'scale-110 bg-blue-500/15 text-blue-500 shadow-[0_0_28px_rgba(59,130,246,0.28)]'
                  : live
                    ? 'bg-blue-500/10 text-blue-500'
                    : 'bg-neutral-200/70 text-neutral-500 dark:bg-white/[.07] dark:text-neutral-400')
              }
            >
              <AudioLines size={34} strokeWidth={1.5} />
            </div>
          )}
          <strong role="status" className="text-base font-medium tracking-tight">
            {idle
              ? 'Ready to translate'
              : status === 'connecting'
                ? 'Connecting…'
                : status === 'closing'
                  ? 'Finishing…'
                  : speaking
                    ? 'Translating…'
                    : labels[status]}
          </strong>
          <p className="max-w-md text-center text-sm text-neutral-500 dark:text-neutral-400">
            {desktopAudio && idle
              ? 'Enable audio in the browser share prompt. Source audio automatically lowers while translations play.'
              : 'Speak in either language. After 10 quiet seconds, standby resumes.'}
          </p>
        </div>

        {!!lines.length && (
          <div
            ref={transcript}
            role="log"
            className="max-h-64 space-y-3 overflow-y-auto border-t border-neutral-200/80 px-6 py-4 dark:border-white/10"
          >
            {lines.map((line, i) => (
              <p
                key={i}
                dir="auto"
                className={
                  'break-words text-sm leading-relaxed ' +
                  (line.input
                    ? 'text-neutral-500 dark:text-neutral-400'
                    : 'font-medium text-neutral-950 dark:text-white')
                }
              >
                <span className="mb-0.5 block text-[11px] uppercase tracking-wider opacity-60">
                  {line.input ? 'Original' : 'Translation'}
                </span>
                {line.text}
              </p>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200/80 px-5 py-4 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-2">
            <button
              aria-pressed={videoSource === 'camera'}
              disabled={!idle}
              className={toggleClass(videoSource === 'camera')}
              onClick={() => setVideoSource((v) => (v === 'camera' ? 'none' : 'camera'))}
            >
              <Video size={16} />
              Camera
            </button>
            <button
              aria-pressed={videoSource === 'screen'}
              disabled={!idle}
              className={toggleClass(videoSource === 'screen')}
              onClick={() => setVideoSource((v) => (v === 'screen' ? 'none' : 'screen'))}
            >
              <Monitor size={16} />
              Screen
            </button>
            <button
              aria-pressed={desktopAudio}
              disabled={!idle}
              className={toggleClass(desktopAudio)}
              onClick={() => setDesktopAudio((a) => !a)}
            >
              <Volume2 size={16} />
              Desktop audio
            </button>
          </div>
          <button
            disabled={status === 'closing' || from === to}
            className={
              control +
              (idle
                ? ' bg-neutral-950 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200'
                : ' bg-red-600 text-white hover:bg-red-500')
            }
            onClick={() => (idle ? void start() : end.current?.())}
          >
            {idle ? <Mic size={16} /> : <Square size={14} />}
            {idle ? 'Start translating' : 'Stop'}
          </button>
        </div>
      </div>

      {(error || from === to) && (
        <p role="alert" className="mt-3 text-sm text-red-500">
          {error || 'Choose two different languages.'}
        </p>
      )}

      <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs">
        {liveTranslateModes.map((m) => (
          <span
            key={m}
            className={
              'transition-colors duration-200 ' +
              (m === status
                ? 'font-semibold text-neutral-950 dark:text-white'
                : 'text-neutral-500 dark:text-neutral-400')
            }
          >
            {labels[m]} ${rates[m].toFixed(2)}/min
          </span>
        ))}
      </div>
    </section>
  );
}
