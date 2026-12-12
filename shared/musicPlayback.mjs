export function completedMusicUrl(result) {
  if (result?.status === "failed") {
    throw new Error(result.error || "Music generation failed upstream");
  }
  return result?.status === "completed" && typeof result.audio_url === "string" && result.audio_url.trim()
    ? result.audio_url : null;
}

export async function toggleMusicPlayback(audio) {
  if (!audio.paused && !audio.ended) {
    audio.pause();
    return;
  }
  if (audio.ended) audio.currentTime = 0;
  await audio.play();
}

export function streamingMusicUrl(result) {
  if (result?.status !== "streaming") return null;
  const url = result.stream_url || result.audio_url;
  return typeof url === "string" && url.trim() ? url : null;
}

export function availableMusicSeconds(audio) {
  const { buffered, currentTime } = audio;
  return Math.max(currentTime, buffered.length ? buffered.end(buffered.length - 1) : 0);
}
