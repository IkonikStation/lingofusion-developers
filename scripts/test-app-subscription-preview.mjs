import assert from "node:assert/strict";
import test from "node:test";
import { quoteAppSubscription } from "../src/data/appSubscriptionQuote.ts";

test("desktop quote parity for model access and monthly vs yearly billing", () => {
  for (const [model, monthly, yearly] of [["free", 90, 918], ["pro", 540, 5508], ["ultra", 3020, 30804]]) {
    assert.equal(quoteAppSubscription(model, "monthly", { text: 100_000 }).totalCents, monthly);
    assert.equal(quoteAppSubscription(model, "yearly", { text: 100_000 }).totalCents, yearly);
  }
  assert.equal(quoteAppSubscription("ultra", "monthly", { text: 10_000_000 }).totalCents, 203_000);
  assert.equal(quoteAppSubscription("ultra", "yearly", { text: 10_000_000 }).totalCents, 2_070_600);
  assert.equal(quoteAppSubscription("ultra", "monthly", { text: 100_000, tts: 50_000, live_dictation_minutes: 60, transcription_minutes: 120, image_translations: 20, web_lookups: 100, dubbing_minutes: 10 }).totalCents, 10_816);
});

test("allowance caps, integer values, and enterprise threshold", () => {
  for (const quotas of [{ text: -1 }, { tts: 1.5 }, { text: 10_000_001 }, { web_lookups: 251 }, { live_translation: 1 }]) {
    assert.throws(() => quoteAppSubscription("ultra", "yearly", quotas), RangeError);
  }
  assert.equal(quoteAppSubscription("free", "monthly", {}).totalCents, 0);
  assert.equal(quoteAppSubscription("ultra", "yearly", { dubbing_minutes: 2_000 }).invoice, true);
});
