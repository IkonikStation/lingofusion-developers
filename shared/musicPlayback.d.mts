export function completedMusicUrl(result: { status?: string; audio_url?: string; error?: string }): string | null;
export function toggleMusicPlayback(audio: HTMLAudioElement): Promise<void>;
