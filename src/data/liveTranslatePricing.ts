export const liveTranslateRates = { audio: 0.08, video: 0.10, standby: 0.03 };
export type LiveTranslateMode = keyof typeof liveTranslateRates;
export const liveTranslateModes = Object.keys(liveTranslateRates) as LiveTranslateMode[];
export const liveTranslateLabels = { audio: "Active audio", video: "Active video", standby: "Standby" };
