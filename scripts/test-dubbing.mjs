import assert from "node:assert/strict";
import test from "node:test";
import { harness } from "./billing-test-harness.mjs";

for (const [model, modelId, target] of [
  ["LingoFusion Dubbing", "dubbing_v2.5", { target_language: "es-ES", voice_settings: { cloning_strength: 8 } }],
  ["LingoFusion Dubbing Mini", "dubbing_v1", { target_language: "es" }],
]) {
  test(`Playground routes ${model} to ElevenLabs ${modelId}`, async (t) => {
    const { api, env, records } = harness();
    const user = "dub@example.com";
    env.VOICE_API_KEY = "test-voice";
    records.set(`user_balance:${user}`, "10");
    const base = "https://api.elevenlabs.io/v1/dubbing/project";
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      calls.push({ url, ...init });
      if (url === base) return Response.json({ project_id: "proj_test", status: "queued" });
      return Response.json({ language_id: "lang_test", status: "queued" });
    });

    const response = await api("/api/playground/dubbing", {
      model, target_lang: "es-ES", source_lang: "auto", voice_settings: { cloning_strength: 8 },
      file_base64: "data:audio/wav;base64,AQID", file_name: "sample.wav", media_type: "audio/wav",
    }, user, { Origin: "https://ikonikstation.github.io" });
    const job = await response.json();
    assert.equal(response.status, 200, JSON.stringify(job));
    assert.deepEqual(calls.map(({ method, url }) => [method, url]), [
      ["POST", base], ["POST", `${base}/proj_test/language`],
    ]);
    assert.equal(calls[0].body.get("model_id"), modelId);
    assert.deepEqual(JSON.parse(calls[1].body), target);
    assert.equal(job.upstream_model, modelId);
    assert.equal(job.language_id, "lang_test");
  });
}

test("Mini shows 29 distinct base languages and resolves regional and unavailable selections", async () => {
  const { miniDubbingLanguages: mini, dubbingLanguagesWithFlags: full, dubbingTargetFor: pick } =
    await import("../src/data/playgroundLanguages.ts");
  assert.equal(mini.length, 29);
  assert.equal(new Set(mini.map(({ name }) => name)).size, 29);
  for (const { code } of mini) {
    assert.match(code, /^[a-z]{2,3}$/);
    assert.equal(pick(mini, code).code, code);
    assert.equal(pick(full, code).code.split("-")[0], code);
  }
  assert.equal(pick(mini, "fr-CA").code, "fr");
  assert.equal(pick(mini, "af").code, "es");
  assert.equal(pick(full, "fr-CA").code, "fr-CA");
  assert.equal(pick(full, "af").code, "af");
});
