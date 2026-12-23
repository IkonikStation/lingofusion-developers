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

const button =
  'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-50';
const border = ' border border-neutral-200 dark:border-white/15';
const languages = playgroundLanguages.map(({ name }) => <option key={name}>{name}</option>);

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
    if (el) el.scrollTop = el.scrollHeight;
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
    setLines([]);
    setStatus('connecting');
    const tracks: MediaStreamTrack[] = [];
    let audioContext: AudioContext | undefined, peer: RTCPeerConnection | undefined, ws: WebSocket | undefined;
    let closed = false,
      stopping = false,
      received = false;
    let ping: number | undefined, timeout: number | undefined;
    const release = () => {
      clearInterval(ping);
      clearTimeout(timeout);
      tracks.forEach((t) => {
        t.onended = null;
        t.onmute = null;
        t.stop();
      });
      tracks.length = 0;
      audioContext?.close().catch(() => {});
      audioContext = undefined;
      peer?.close();
      if (preview.current) preview.current.srcObject = null;
      if (output.current) output.current.srcObject = null;
    };
    const finish = (dispose = false) => {
      if (closed) return;
      closed = true;
      release();
      ws?.close();
      end.current = null;
      if (!dispose) {
        setStatus('idle');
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
            ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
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
      if (micTrack && desktopTrack) {
        audioContext = new AudioContext();
        if (audioContext.state === 'suspended') await audioContext.resume();
        const destination = audioContext.createMediaStreamDestination();
        audioContext.createMediaStreamSource(new MediaStream([micTrack])).connect(destination);
        audioContext.createMediaStreamSource(new MediaStream([desktopTrack])).connect(destination);
        outboundAudioTrack = destination.stream.getAudioTracks()[0];
        outboundAudioStream = destination.stream;
        if (outboundAudioTrack) tracks.push(outboundAudioTrack);
      }
      const pc = (peer = new RTCPeerConnection());
      if (outboundAudioTrack) pc.addTrack(outboundAudioTrack, outboundAudioStream);
      if (videoTrack) {
        pc.addTransceiver(videoTrack, { direction: 'sendonly', streams: [new MediaStream([videoTrack])] });
      }
      pc.ontrack = (e) => {
        if (e.track.kind !== 'audio' || !output.current || closed || stopping) return;
        output.current.srcObject = new MediaStream([e.track]);
        output.current.play().catch(() => fail('Allow audio playback and try again.'));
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
              setStatus((s) => (s === 'connecting' ? 'standby' : s));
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

  return (
    <section className="mt-6 text-neutral-950 dark:text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight">LingoFusion Live Translate</h2>
        <span className="text-sm tabular-nums">
          {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')} · {liveTranslateCost(cost)}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <select
          aria-label="First language"
          className={button + border + ' min-w-0 bg-transparent'}
          disabled={!idle}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        >
          {languages}
        </select>
        <button
          className={button}
          aria-label="Swap languages"
          disabled={!idle}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <ArrowRightLeft size={17} />
        </button>
        <select
          aria-label="Second language"
          className={button + border + ' min-w-0 bg-transparent'}
          disabled={!idle}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        >
          {languages}
        </select>
      </div>
      <div className={'mt-4 overflow-hidden rounded-2xl' + border}>
        <div className="flex min-h-52 flex-col items-center justify-center gap-3 bg-neutral-50 p-5 dark:bg-white/[.025]">
          <audio ref={output} autoPlay />
          <video
            ref={preview}
            muted
            autoPlay
            playsInline
            className={hasVideo && !idle ? 'max-h-52 rounded-xl' : 'hidden'}
          />
          {(!hasVideo || idle) && <AudioLines size={42} strokeWidth={1.4} className="text-neutral-500" />}
          <strong role="status" className="font-medium">
            {idle
              ? 'Ready to translate'
              : status === 'connecting'
                ? 'Connecting…'
                : status === 'closing'
                  ? 'Finishing…'
                  : labels[status]}
          </strong>
          <p className="text-center text-sm text-neutral-500 dark:text-neutral-400">
            {desktopAudio && idle
              ? 'Speak or play desktop audio to activate translation. Enable audio in the browser share prompt.'
              : 'Speak to activate translation. After 10 quiet seconds, standby resumes.'}
          </p>
        </div>
        {!!lines.length && (
          <div ref={transcript} role="log" className="max-h-64 space-y-3 overflow-y-auto p-5">
            {lines.map((line, i) => (
              <p
                key={i}
                dir="auto"
                className={
                  'break-words ' + (line.input ? 'text-neutral-500 dark:text-neutral-400' : 'font-medium')
                }
              >
                <span className="block text-xs opacity-75">{line.input ? 'Original' : 'Translation'}</span>
                {line.text}
              </p>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3 p-4">
          <button
            aria-pressed={videoSource === 'camera'}
            disabled={!idle}
            className={
              button +
              border +
              (videoSource === 'camera' ? ' bg-neutral-900/5 dark:bg-white/10' : '')
            }
            onClick={() => setVideoSource((v) => (v === 'camera' ? 'none' : 'camera'))}
          >
            <Video size={17} />
            {videoSource === 'camera' ? 'Camera on' : 'Camera off'}
          </button>
          <button
            aria-pressed={videoSource === 'screen'}
            disabled={!idle}
            className={
              button +
              border +
              (videoSource === 'screen' ? ' bg-neutral-900/5 dark:bg-white/10' : '')
            }
            onClick={() => setVideoSource((v) => (v === 'screen' ? 'none' : 'screen'))}
          >
            <Monitor size={17} />
            {videoSource === 'screen' ? 'Screen on' : 'Screen off'}
          </button>
          <button
            aria-pressed={desktopAudio}
            disabled={!idle}
            className={
              button +
              border +
              (desktopAudio ? ' bg-neutral-900/5 dark:bg-white/10' : '')
            }
            onClick={() => setDesktopAudio((a) => !a)}
          >
            <Volume2 size={17} />
            {desktopAudio ? 'Desktop audio on' : 'Desktop audio off'}
          </button>
          <button
            disabled={status === 'closing' || from === to}
            className={button + ' bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'}
            onClick={() => (idle ? void start() : end.current?.())}
          >
            {idle ? <Mic size={17} /> : <Square size={15} />}
            {idle ? 'Start translating' : 'Stop'}
          </button>
        </div>
      </div>
      {(error || from === to) && (
        <p role="alert" className="mt-3 text-sm text-red-500">
          {error || 'Choose two different languages.'}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
        {liveTranslateModes.map((m) => (
          <span key={m} className={m === status ? 'font-semibold' : 'text-neutral-500 dark:text-neutral-400'}>
            {labels[m]} ${rates[m].toFixed(2)}/min
          </span>
        ))}
      </div>
    </section>
  );
}
