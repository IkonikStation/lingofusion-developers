// Temporary generation streams can terminate early and are not replayable.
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
