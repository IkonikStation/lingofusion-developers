import { useEffect, useRef, useState } from "react";
import { Music, Pause, Play } from "lucide-react";
import { availableMusicSeconds, toggleMusicPlayback } from "../../shared/musicPlayback.mjs";

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

export function MusicPlayer({ preview, finished }: { preview: string | null; finished: string | null }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const wantsPlayback = useRef(true);
  const position = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [previewDone, setPreviewDone] = useState(!preview || !!finished);
  const streaming = !!preview && !previewDone;
  const source = streaming ? preview : finished;

  function play(audio: HTMLAudioElement, toggle = false) {
    wantsPlayback.current = !toggle || audio.paused || audio.ended;
    const request = toggle ? toggleMusicPlayback(audio) : audio.play();
    void request.catch(error => {
      // A source change cancels the old play promise. Mobile autoplay can
      // also require a tap, in which case leave Listen available.
      if (error.name === "AbortError" || audio.error || audio !== audioRef.current) return;
      wantsPlayback.current = false;
      setPlaying(false);
    });
  }

  function measure(audio: HTMLAudioElement) {
    if (!source || audio.error) return;
    // Loading a new source can emit progress at zero before loadedmetadata.
    // Keep the last preview position until the finished file has sought.
    if (streaming) position.current = Math.max(position.current, audio.currentTime);
    setElapsed(audio.currentTime);
    if (streaming) {
      const end = availableMusicSeconds(audio);
      if (Number.isFinite(end)) setDuration(previous => Math.max(previous, end));
    } else if (Number.isFinite(audio.duration)) {
      setDuration(audio.duration);
    }
  }

  function finishPreview(audio: HTMLAudioElement) {
    position.current = Math.max(position.current, audio.currentTime);
    setPlaying(false);
    setPreviewDone(true);
  }

  // A finished job needn't interrupt the listener. Only recover a preview
  // that stops advancing, including streams whose connection never closes.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !streaming || !finished) return;
    if (audio.paused) {
      finishPreview(audio);
      return;
    }
    let last = audio.currentTime;
    const timer = window.setInterval(() => {
      if (audio.currentTime === last && !audio.seeking) finishPreview(audio);
      last = audio.currentTime;
    }, 750);
    return () => window.clearInterval(timer);
  }, [streaming, finished]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => queueMicrotask(() => {
      if (audio?.isConnected) return;
      audio?.pause();
      audio?.removeAttribute("src");
      audio?.load();
    });
  }, []);

  return (
    <div className="w-full min-w-0 max-w-md rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-neutral-900">
      <div className="mb-3 flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2 font-semibold">
          <Music className="h-4 w-4 text-purple-600 dark:text-purple-400" /> Music audio
        </span>
        <span className="font-mono tabular-nums">{clock(elapsed)} / {clock(duration)}</span>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          data-testid="playground-music-play-toggle-btn"
          disabled={!source}
          className="pressable inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-neutral-950 px-4 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-neutral-950"
          onClick={() => {
            const audio = audioRef.current;
            if (!audio) return;
            if (audio.error) {
              setFailed(false);
              audio.load();
            }
            if (duration && elapsed >= duration && !streaming) audio.currentTime = 0;
            play(audio, true);
          }}
        >
          {playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Listen</>}
        </button>
        <input type="range" aria-label="Song position" min={0} max={duration} step={0.01}
          value={Math.min(elapsed, duration)} disabled={streaming || !source || !duration}
          className="h-11 w-full min-w-0 accent-purple-600"
          onChange={event => {
            const audio = audioRef.current;
            if (audio) audio.currentTime = event.currentTarget.valueAsNumber;
          }} />
      </div>
      {!source && <p role="status" className="mt-2 text-xs">Finishing the track…</p>}
      {failed && <p role="alert" className="mt-2 text-xs">Unable to load the song. Try Listen again or download the audio.</p>}
      <audio ref={audioRef} src={source ?? undefined} preload="auto" playsInline
        data-testid="playground-music-audio-player"
        onLoadedMetadata={({ currentTarget: audio }) => {
          if (!source) return;
          const resume = position.current;
          if (!streaming) position.current = 0;
          if (!streaming && resume > 0 && Number.isFinite(audio.duration)) {
            // A normal preview ending may differ by a few MP3 frames.
            if (resume >= audio.duration - 0.35) {
              wantsPlayback.current = false;
              audio.currentTime = audio.duration;
            } else {
              audio.currentTime = resume;
            }
          }
          measure(audio);
          if (wantsPlayback.current) play(audio);
        }}
        onProgress={event => { if (event.currentTarget.readyState) measure(event.currentTarget); }}
        onTimeUpdate={event => { if (event.currentTarget.readyState) measure(event.currentTarget); }}
        onWaiting={({ currentTarget: audio }) => {
          if (streaming && finished && !audio.seeking && audio.currentTime > 0) finishPreview(audio);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={event => {
          if (streaming) finishPreview(event.currentTarget);
          else {
            wantsPlayback.current = false;
            setPlaying(false);
          }
        }}
        onError={event => {
          if (!source || !event.currentTarget.error) return;
          if (streaming) finishPreview(event.currentTarget);
          else {
            setPlaying(false);
            setFailed(true);
          }
        }}
      />
    </div>
  );
}
