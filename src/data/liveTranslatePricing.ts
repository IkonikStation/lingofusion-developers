export const liveTranslateRates = { audio: 0.08, video: 0.10, standby: 0.03 };
export type LiveTranslateMode = keyof typeof liveTranslateRates;
export const liveTranslateModes = Object.keys(liveTranslateRates) as LiveTranslateMode[];
export const liveTranslateLabels = { audio: "Active audio", video: "Active video", standby: "Standby" };

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export function liveTranslateCost(amount: number) {
  // Count completed cents only. The ledger keeps the unrounded session amount.
  const micros = Math.round(amount * 1e6);
  if (micros > 0 && micros < 10000) return "<$0.01";
  return usd.format(Math.floor(micros / 10000) / 100);
}
