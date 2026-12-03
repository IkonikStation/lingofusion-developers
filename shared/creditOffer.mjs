export const CREDIT_OFFER_KEY = 'credit-offer:active';
export function parseCreditOffer(raw) {
  try {
    const offer = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!offer || !/^[a-z0-9_-]{1,80}$/.test(offer.id) || offer.amountCents !== 100 ||
        !Number.isSafeInteger(offer.startsAt) || !Number.isSafeInteger(offer.endsAt) ||
        offer.endsAt - offer.startsAt !== 300000) return null;
    return { id: offer.id, amountCents: 100, startsAt: offer.startsAt, endsAt: offer.endsAt };
  } catch { return null; }
}
export async function readCreditOffer(env) {
  return parseCreditOffer(await env.GIFTS?.get(CREDIT_OFFER_KEY));
}
export const creditOfferActive = (offer, now = Date.now()) => !!offer && now >= offer.startsAt && now < offer.endsAt;
