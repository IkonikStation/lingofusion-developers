import { useEffect, useState } from 'react';
import { getCurrentUser } from '../data/auth';
import { DEFAULT_EDGE_GATEWAY_URL } from '../data/browserApi';
type OfferState = { offer: { id: string; startsAt: number; endsAt: number } | null; claimed: boolean; serverTime: number };
export function CreditOfferBanner({ userId, onSignIn, onClaim }: { userId: string; onSignIn: () => void; onClaim: () => void }) {
  const [state, setState] = useState<OfferState>();
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setState(undefined); setError('');
    const refresh = async () => {
      try {
        const token = getCurrentUser().sessionToken;
        const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/credit-offer`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const data: OfferState = await response.json();
        if (!controller.signal.aborted) { setState(data); setOffset(data.serverTime - Date.now()); setNow(Date.now()); }
      } catch { /* Hide unavailable offers. */ }
    };
    void refresh();
    const poll = window.setInterval(refresh, 10000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { controller.abort(); clearInterval(poll); clearInterval(tick); };
  }, [userId]);
  const offer = state?.offer;
  if (!offer || now + offset < offer.startsAt || now + offset >= offer.endsAt) return null;
  const seconds = Math.max(0, Math.ceil((offer.endsAt - now - offset) / 1000));
  async function claim() {
    const token = getCurrentUser().sessionToken;
    if (!token) { onSignIn(); return; }
    const ownerId = getCurrentUser().id;
    setBusy(true); setError('');
    try {
      const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/credit-offer`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (getCurrentUser().id !== ownerId) return;
      if (response.status === 410) { setState(undefined); return; }
      if (!response.ok) throw new Error(data.message || 'Unable to claim credit.');
      setState(previous => previous ? { ...previous, claimed: true } : previous);
      onClaim();
    } catch (cause) { if (getCurrentUser().id === ownerId) setError(cause instanceof Error ? cause.message : 'Unable to claim credit.'); }
    finally { setBusy(false); }
  }
  return <aside className="credit-offer-banner" aria-label="Free API credit offer">
    <div><strong>{state?.claimed ? '$1.00 API credit claimed' : 'Claim $1.00 in free API credit'}</strong><p>{state?.claimed ? 'Your credit stays in your balance after this offer ends.' : 'One claim per account. Claimed credit stays in your balance.'}</p>{error && <p role="alert">{error}</p>}</div>
    <div className="credit-offer-actions"><span role="timer" aria-label="Time left to claim">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span><button type="button" disabled={busy || state?.claimed} onClick={() => void claim()}>{state?.claimed ? 'Claimed' : busy ? 'Claiming…' : 'Claim $1.00'}</button></div>
  </aside>;
}
