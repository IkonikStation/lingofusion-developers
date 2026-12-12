export function completedMusicUrl(result: { status?: string; audio_url?: string; error?: string }): string | null;
export function toggleMusicPlayback(audio: HTMLAudioElement): Promise<void>;
export function streamingMusicUrl(result: { status?: string; stream_url?: string; audio_url?: string }): string | null;
export function availableMusicSeconds(audio: HTMLAudioElement): number;
