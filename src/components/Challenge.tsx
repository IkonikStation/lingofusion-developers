import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, ChevronDown, Hand, Loader2, Move, RotateCcw, ShieldCheck, Trophy, Volume2, VolumeX, X, ZoomIn, ZoomOut } from 'lucide-react';
import { getCurrentUser, subscribeAuth } from '../data/auth';
import { DEFAULT_EDGE_GATEWAY_URL } from '../data/browserApi';
import { CHALLENGE_DESCRIPTION } from '../../shared/challengeRules.mjs';
import './challenge.css';

type Proof = { verified: boolean; method: string; version: string; states?: number; pairs?: number; lines?: number };
type Game = { id: string; size: number; first: string; board: number[]; revision: number; eligible: boolean; status: 'playing' | 'draw' | 'defeat' | 'victory' | 'abandoned'; line: number[] };
type Score = { attempts: number; wins: number; losses: number; draws: number };
type Reply = { proof: Proof; game?: Game; scoreboard?: Score; claim?: { id: string; status: string } };
const blankScore = { attempts: 0, wins: 0, losses: 0, draws: 0 };

function Mark({ mark }: { mark: number }) {
  return <svg className="challenge-mark" viewBox="0 0 40 40" aria-hidden="true">
    {mark === 1 ? <path d="M11 11 29 29 M29 11 11 29" /> : <circle cx="20" cy="20" r="12" />}
  </svg>;
}

function guestToken() {
  const key = 'lingofusion-challenge-guest';
  try {
    let token = sessionStorage.getItem(key);
    if (!token) { token = crypto.randomUUID(); sessionStorage.setItem(key, token); }
    return token;
  } catch { return crypto.randomUUID(); }
}

export function ChallengeLauncher({ onSignIn, compact = false, className = '', testId }: { onSignIn?: () => void; compact?: boolean; className?: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} type="button" aria-label="$1,000 Challenge" data-testid={testId || (compact ? 'header-challenge' : 'playground-challenge')} onClick={() => setOpen(true)} className={`challenge-launch ${compact ? 'challenge-launch-compact' : ''} ${className}`}><Trophy aria-hidden="true" size={14} /><span>$1,000 Challenge</span></button>
    {open && createPortal(<ChallengeDialog onClose={() => { setOpen(false); trigger.current?.focus(); }} onSignIn={() => { setOpen(false); onSignIn?.(); }} />, document.body)}
  </>;
}

function ChallengeDialog({ onClose, onSignIn }: { onClose: () => void; onSignIn: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const token = useRef(guestToken());
  const [user, setUser] = useState(getCurrentUser);
  const [size, setSize] = useState(3);
  const [sizeInput, setSizeInput] = useState('3');
  const [first, setFirst] = useState('human');
  const [game, setGame] = useState<Game | null>(null);
  const [score, setScore] = useState<Score>(blankScore);
  const [proof, setProof] = useState<Proof | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sound, setSound] = useState(false);
  const [pan, setPan] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [view, setView] = useState({ x: 0, y: 0, width: 600, height: 400 });
  const [screen, setScreen] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [focusCell, setFocusCell] = useState(0);
  const [recording, setRecording] = useState('');
  const [attested, setAttested] = useState(false);
  const [claim, setClaim] = useState<Reply['claim']>();
  const audio = useRef<AudioContext | null>(null);
  const requestNumber = useRef(0);
  const restoredOwner = useRef('');
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const signedIn = user.provider !== 'guest' && !!user.sessionToken;
  const gameSize = game?.size || size;
  const stageHeight = Math.min(screen.width <= 760 ? 420 : 460, Math.max(200, screen.height - (screen.width <= 760 ? 345 : 420)));
  const baseCell = gameSize <= 5 ? Math.min(112, (view.width - 40) / gameSize, (stageHeight - 40) / gameSize) : 48;
  const cellSize = Math.max(16, baseCell * zoom);

  const api = useCallback(async (body?: Record<string, unknown>, selectedSize = size): Promise<Reply> => {
    const current = getCurrentUser();
    const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/challenge?size=${selectedSize}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-LingoFusion-Challenge-Token': token.current, ...(current.sessionToken ? { Authorization: `Bearer ${current.sessionToken}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'The challenge server is unavailable. Please retry.');
    return data;
  }, [size]);

  useEffect(() => {
    dialog.current?.showModal();
    const resize = () => setScreen({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', resize);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const unsubscribe = subscribeAuth(() => setUser(getCurrentUser()));
    return () => { unsubscribe(); window.removeEventListener('resize', resize); document.body.style.overflow = overflow; audio.current?.close(); requestNumber.current++; };
  }, []);
  useEffect(() => {
    let active = true;
    requestNumber.current++;
    setBusy(false);
    setLoading(true); setProof(null); setError('');
    const owner = `${user.id}:${user.sessionToken || 'guest'}`;
    if (restoredOwner.current !== owner) { setGame(null); setScore(blankScore); setClaim(undefined); }
    api().then(data => {
      if (!active) return;
      setProof(data.proof); setGame(data.game || null); setScore(data.scoreboard || blankScore);
      const owner = `${user.id}:${user.sessionToken || 'guest'}`;
      if (restoredOwner.current !== owner) {
        restoredOwner.current = owner;
        if (data.game) { setSize(data.game.size); setSizeInput(String(data.game.size)); setFirst(data.game.first); }
      }
    }).catch(err => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, user.id, user.sessionToken]);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const update = () => setView({ x: el.scrollLeft, y: el.scrollTop, width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(el); update();
    return () => observer.disconnect();
  }, [!!game]);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(v => Math.min(2.5, Math.max(0.35, v * (event.deltaY > 0 ? 0.9 : 1.1))));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const beep = (terminal = false) => {
    if (!sound) return;
    try {
      const context = audio.current || (audio.current = new AudioContext());
      void context.resume();
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(terminal ? 660 : 440, context.currentTime);
      gain.gain.setValueAtTime(0.035, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
      oscillator.start(); oscillator.stop(context.currentTime + 0.17);
    } catch { /* Audio availability never blocks a move. */ }
  };
  const accept = (data: Reply) => {
    if (data.game) setGame(data.game);
    if (data.scoreboard) setScore(data.scoreboard);
    if (data.proof) setProof(data.proof);
  };
  const start = async () => {
    if (busy) return;
    setBusy(true); setError(''); setClaim(undefined);
    const request = ++requestNumber.current;
    try {
      const data = await api({ action: 'start', size, first });
      if (request !== requestNumber.current) return;
      accept(data); setZoom(1); setFocusCell(0); setPan(false); setSettingsOpen(false); viewport.current?.scrollTo(0, 0); content.current?.scrollTo(0, 0);
    } catch (err) { if (request === requestNumber.current) setError((err as Error).message); }
    finally { if (request === requestNumber.current) setBusy(false); }
  };
  const move = async (cell: number) => {
    if (!game || busy || loading || game.board[cell] || game.status !== 'playing' || pan) return;
    setBusy(true); setError(''); beep();
    const request = ++requestNumber.current;
    try {
      const data = await api({ action: 'move', gameId: game.id, cell, revision: game.revision });
      if (request !== requestNumber.current) return;
      accept(data); beep(data.game?.status !== 'playing');
    } catch (err) {
      if (request !== requestNumber.current) return;
      setError((err as Error).message);
      // A dropped response may already have committed. Recover the authoritative
      // position instead of resubmitting a possibly duplicated move.
      try { const data = await api(); if (request === requestNumber.current) accept(data); } catch { /* Explicit retry remains available. */ }
    } finally { if (request === requestNumber.current) setBusy(false); }
  };
  const submitClaim = async () => {
    if (!game || busy) return;
    setBusy(true); setError('');
    try { const result = await api({ action: 'claim', gameId: game.id, recordingUrl: recording, unedited: attested, screenCapture: attested, facecam: attested, handcam: attested }); setClaim(result.claim); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  const visible: number[] = [];
  const left = Math.max(0, Math.floor(view.x / cellSize) - 1), top = Math.max(0, Math.floor(view.y / cellSize) - 1);
  for (let row = top; row < Math.min(gameSize, Math.ceil((view.y + view.height) / cellSize) + 1); row++)
    for (let col = left; col < Math.min(gameSize, Math.ceil((view.x + view.width) / cellSize) + 1); col++) visible.push(row * gameSize + col);
  const resultText = !game ? 'Ready when you are' : busy ? 'LingoFusion is thinking…' : game.status === 'playing' ? 'Your turn' : game.status === 'draw' ? 'A perfect draw' : game.status === 'victory' ? 'You won. Submit your recording.' : game.status === 'defeat' ? 'LingoFusion wins this round' : 'Ready for another round';
  const settingsChanged = !!game && (game.size !== size || game.first !== first);
  const startDisabled = busy || loading || !proof?.verified;
  const startLabel = game ? 'New attempt' : 'Start challenge';
  const selectSize = (value: number) => { setSize(value); setSizeInput(String(value)); };
  const resetView = () => { setZoom(1); viewport.current?.scrollTo(0, 0); };
  const navigateCell = (event: React.KeyboardEvent<HTMLButtonElement>, cell: number) => {
    const row = Math.floor(cell / gameSize), col = cell % gameSize;
    let next = cell;
    if (event.key === 'ArrowRight') next = row * gameSize + Math.min(gameSize - 1, col + 1);
    else if (event.key === 'ArrowLeft') next = row * gameSize + Math.max(0, col - 1);
    else if (event.key === 'ArrowDown') next = Math.min(gameSize - 1, row + 1) * gameSize + col;
    else if (event.key === 'ArrowUp') next = Math.max(0, row - 1) * gameSize + col;
    else if (event.key === 'Home') next = event.ctrlKey ? 0 : row * gameSize;
    else if (event.key === 'End') next = event.ctrlKey ? gameSize * gameSize - 1 : (row + 1) * gameSize - 1;
    else return;
    event.preventDefault();
    setFocusCell(next);
    const el = viewport.current;
    if (!el) return;
    const x = next % gameSize * cellSize, y = Math.floor(next / gameSize) * cellSize;
    el.scrollTo({ left: Math.max(0, x - el.clientWidth / 2), top: Math.max(0, y - el.clientHeight / 2) });
    requestAnimationFrame(() => el.querySelector<HTMLButtonElement>(`[data-cell="${next}"]`)?.focus({ preventScroll: true }));
  };
  const startButton = (mobile = false) => <button
    type="button" className={`challenge-primary ${mobile ? '' : 'challenge-start-desktop'}`}
    disabled={startDisabled} onClick={start}>
    {busy ? <Loader2 size={16} className="animate-spin" /> : game ? <RotateCcw size={16} /> : <ArrowRight size={16} />}
    {startLabel}
  </button>;

  return <dialog ref={dialog} className="challenge-dialog" aria-labelledby="challenge-title" aria-describedby="challenge-description" onCancel={onClose}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <div className="challenge-shell">
      <header className="challenge-header">
        <div className="challenge-heading">
          <div className="challenge-emblem"><Trophy size={22} strokeWidth={1.6} /></div>
          <div>
            <p className="challenge-eyebrow">THE LINGOFUSION CHALLENGE</p>
            <h2 id="challenge-title">Your move. <span>$1,000 in credits.</span></h2>
          </div>
          <button type="button" className="challenge-icon challenge-close" aria-label="Close challenge" onClick={onClose}><X size={20} /></button>
        </div>
        <p id="challenge-description" className="challenge-description">{CHALLENGE_DESCRIPTION}</p>
      </header>

      <div className="challenge-body" ref={content}>
        <div className="challenge-layout">
          <aside className="challenge-settings" data-expanded={settingsOpen}>
            <button type="button" className="challenge-settings-toggle" aria-expanded={settingsOpen} aria-controls="challenge-settings-content" onClick={() => setSettingsOpen(v => !v)}>
              <span><strong>Game settings</strong><small>{size} × {size} · {first === 'human' ? 'You go first' : 'LingoFusion goes first'}</small></span>
              <ChevronDown size={18} />
            </button>
            <div id="challenge-settings-content" className="challenge-settings-content">
              <div className="challenge-section-heading"><span>Match setup</span><span className="challenge-free-badge">Free to play</span></div>
              <div className="challenge-control">
                <label htmlFor="challenge-size">Board size <strong>{size} × {size}</strong></label>
                <div className="challenge-presets" role="group" aria-label="Board size presets">
                  {[3, 4, 5, 10].map(n => <button type="button" key={n} aria-pressed={size === n} disabled={busy} onClick={() => selectSize(n)}>{n}×{n}</button>)}
                </div>
                <div className="challenge-range-row">
                  <input id="challenge-size" type="range" min="3" max="100" value={size} disabled={busy} onChange={event => selectSize(+event.target.value)} />
                  <input aria-label="Custom board size" type="number" min="3" max="100" value={sizeInput} disabled={busy}
                    onChange={event => { setSizeInput(event.target.value); const n = Number(event.target.value); if (Number.isInteger(n) && n >= 3 && n <= 100) setSize(n); }}
                    onBlur={() => setSizeInput(String(size))} />
                </div>
                <div className="challenge-range-labels"><span>3 × 3</span><span>Up to 100 × 100</span></div>
              </div>
              <fieldset className="challenge-control challenge-first">
                <legend>Who goes first?</legend>
                <div className="challenge-first-options">
                  <button type="button" aria-pressed={first === 'human'} disabled={busy} onClick={() => setFirst('human')}><Mark mark={1} /><span>You first</span></button>
                  <button type="button" aria-pressed={first === 'ai'} disabled={busy} onClick={() => setFirst('ai')}><Mark mark={2} /><span>AI first</span></button>
                </div>
              </fieldset>
              <div className="challenge-rule"><span>Winning streak</span><strong>{size} in a row</strong><p>A complete row, column or diagonal.</p></div>
              {startButton()}
              <p className="challenge-settings-note">{settingsChanged ? 'New settings apply to your next attempt.' : 'Unlimited attempts. No entry fee.'}</p>
            </div>
            <div className="challenge-entry-note">
              <div className="challenge-entry-icon"><Trophy size={16} /></div>
              <div><strong>{signedIn ? 'You’re ready to compete' : 'Just exploring? Play as a guest.'}</strong>
                <p>{signedIn ? 'Record your complete game before the first move to claim a verified victory.' : <>Guest games are practice. <button type="button" className="challenge-link" onClick={onSignIn}>Sign in</button> before starting to compete for credits.</>}</p>
              </div>
            </div>
          </aside>

          <section className="challenge-play" aria-label="Tic-tac-toe game">
            <div className="challenge-match-heading">
              <div className="challenge-status" role="status"><span className={`challenge-dot ${busy || loading ? 'thinking' : ''}`} />
                <div><strong>{loading ? 'Checking the challenge…' : resultText}</strong><span>{game ? `${game.size}×${game.size} board · ${game.size} in a row to win` : `${size}×${size} board · Choose your settings and begin`}</span></div>
              </div>
              {signedIn
                ? <span className="challenge-game-label">{game?.eligible ? <><ShieldCheck size={12} /> Prize eligible</> : game ? 'Practice mode' : 'Ready to compete'}</span>
                : <button type="button" className="challenge-game-label challenge-sign-in" aria-label="Sign in for prize eligibility" onClick={onSignIn}>Guest · Sign in <ArrowRight size={10} /></button>}
            </div>
            <div className="challenge-arena">
              <div className="challenge-players"><span><span className="challenge-player-mark"><Mark mark={1} /></span>You</span><span className="challenge-versus">VS</span><span>LingoFusion<span className="challenge-player-mark ai"><Mark mark={2} /></span></span></div>
              <div className={`challenge-board-viewport ${pan ? 'is-panning' : ''}`} ref={viewport}
                style={{ height: Math.min(stageHeight, Math.max(Math.min(280, stageHeight), gameSize * cellSize + 40)) }}
                onScroll={event => { const { scrollLeft: x, scrollTop: y } = event.currentTarget; setView(v => ({ ...v, x, y })); }}
                onPointerDown={event => {
                  if (!pan || event.pointerType === 'touch') return;
                  const el = event.currentTarget;
                  drag.current = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop };
                  el.setPointerCapture(event.pointerId);
                }}
                onPointerMove={event => {
                  if (!drag.current) return;
                  event.currentTarget.scrollLeft = drag.current.left - event.clientX + drag.current.x;
                  event.currentTarget.scrollTop = drag.current.top - event.clientY + drag.current.y;
                }}
                onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
                <div className="challenge-grid" role="grid" aria-label={`${gameSize} by ${gameSize} tic-tac-toe board`} aria-rowcount={gameSize} aria-colcount={gameSize}
                  style={{ width: gameSize * cellSize, height: gameSize * cellSize }}>
                  {visible.map(cell => {
                    const mark = game?.board[cell] || 0;
                    return <button key={`${game?.id || 'empty'}:${cell}`} type="button" role="gridcell"
                      aria-rowindex={Math.floor(cell / gameSize) + 1} aria-colindex={cell % gameSize + 1}
                      aria-label={`Row ${Math.floor(cell / gameSize) + 1}, column ${cell % gameSize + 1}: ${mark === 1 ? 'X, you' : mark === 2 ? 'O, LingoFusion' : 'empty'}`}
                      aria-disabled={!game || busy || loading || game.status !== 'playing' || !!mark}
                      tabIndex={cell === focusCell || (!visible.includes(focusCell) && cell === visible[0]) ? 0 : -1}
                      className={`challenge-cell ${mark === 1 ? 'human' : mark === 2 ? 'ai' : ''} ${game?.line.includes(cell) ? 'winning' : ''}`}
                      style={{ width: cellSize, height: cellSize, left: cell % gameSize * cellSize, top: Math.floor(cell / gameSize) * cellSize }}
                      onFocus={() => setFocusCell(cell)} onClick={() => void move(cell)} onKeyDown={event => navigateCell(event, cell)} data-cell={cell}>
                      {mark ? <Mark mark={mark} /> : <span className="challenge-empty" />}
                    </button>;
                  })}
                </div>
              </div>
              <div className="challenge-toolbar">
                <div className="challenge-zoom-controls" role="group" aria-label="Board navigation">
                  <button type="button" className="challenge-icon" aria-label="Zoom out" disabled={zoom <= 0.35} onClick={() => setZoom(v => Math.max(0.35, v / 1.25))}><ZoomOut size={17} /></button>
                  <button type="button" className="challenge-zoom" aria-label="Reset board view" title="Reset board view" onClick={resetView}>{Math.round(zoom * 100)}%</button>
                  <button type="button" className="challenge-icon" aria-label="Zoom in" disabled={zoom >= 2.5} onClick={() => setZoom(v => Math.min(2.5, v * 1.25))}><ZoomIn size={17} /></button>
                  <span className="challenge-tool-divider" />
                  <button type="button" className="challenge-icon" aria-label="Drag to pan" aria-pressed={pan} onClick={() => setPan(v => !v)}><Hand size={17} /></button>
                </div>
                <button type="button" className="challenge-icon" aria-label={sound ? 'Mute sound' : 'Enable sound'} aria-pressed={sound} onClick={() => setSound(v => !v)}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
              </div>
            </div>
            <div className="challenge-score" aria-label="Scoreboard">
              {[['Attempts', score.attempts], ['Your wins', score.wins], ['AI wins', score.losses], ['Draws', score.draws]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
            </div>
            <p className="challenge-board-help"><Move size={12} /><span>{gameSize > 5
              ? `Rows ${Math.floor(view.y / cellSize) + 1}–${Math.min(gameSize, Math.ceil((view.y + view.height) / cellSize))} · Columns ${Math.floor(view.x / cellSize) + 1}–${Math.min(gameSize, Math.ceil((view.x + view.width) / cellSize))}`
              : 'Swipe or scroll to explore large boards.'} <span className="challenge-keyboard-help">Arrow keys to move between cells.</span></span></p>
            {error && <div className="challenge-error" role="alert">{error} <button type="button" onClick={() => { setError(''); setLoading(true); api().then(accept).catch(err => setError(err.message)).finally(() => setLoading(false)); }}>Refresh game</button></div>}
            {game?.status === 'victory' && game.eligible && <form className="challenge-claim" onSubmit={event => { event.preventDefault(); void submitClaim(); }}>
              <h3><Trophy size={17} /> Claim $1,000 in API credits</h3>
              <p>Submit a shareable recording link. Credits are issued after server replay and recording review.</p>
              <label>Unedited recording URL<input type="url" required pattern="https://.*" placeholder="https://…" value={recording} onChange={event => setRecording(event.target.value)} /></label>
              <label className="challenge-attestation"><input type="checkbox" required checked={attested} onChange={event => setAttested(event.target.checked)} />The complete, unedited recording includes screen capture, facecam and handcam from before the first move through victory.</label>
              <button className="challenge-primary" disabled={busy || !!claim}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}{claim ? 'Submitted for recording review' : 'Submit claim'}</button>
              {claim && <p role="status">Claim reference: {claim.id}. Status: pending recording review.</p>}
            </form>}
          </section>
        </div>
        <footer className="challenge-assurance">
          <div className={`challenge-proof ${proof?.verified ? 'is-verified' : ''}`}><ShieldCheck size={17} />
            <div><strong>{loading ? 'Checking guarantee…' : proof?.verified ? 'Non-loss guarantee verified' : 'Prize eligibility disabled'}</strong>
              <span>{proof?.verified ? `${proof.method} · both move orders` : 'Server verification is required before play.'}</span>
            </div>
          </div>
          <details className="challenge-details"><summary>Rules & verification <ChevronDown size={14} /></summary>
            <div><p>Win by completing a full row, column or diagonal. Your winning streak must equal the board size.</p>
              <p>3×3 and 4×4 use exact Minimax policies, exhaustively checked against every possible player response. Boards from 5×5 through 100×100 use disjoint pairs covering every winning line. The AI takes the partner cell, preventing a player from completing that line.</p>
              <p>Perfect play guarantees LingoFusion will not lose. Moves and victories are checked on the server. A prize requires a verified victory and review of the complete, unedited recording. Credits are awarded once per approved game.</p>
              <a href="https://www.cs.umd.edu/users/gasarch/COURSES/752/S26/BOOKS/Combgamesttt.pdf#page=65" target="_blank" rel="noreferrer">Pairing-strategy background ↗</a></div>
          </details>
        </footer>
      </div>
      <div className="challenge-mobile-action"><div><strong>{size} in a row</strong><span>{settingsChanged ? 'Updated for your next game' : 'Unlimited attempts · Free to play'}</span></div>{startButton(true)}</div>
    </div>
  </dialog>;
}
