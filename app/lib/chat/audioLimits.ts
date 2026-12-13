export const DEFAULT_AUDIO_MAX_SECONDS = 120;

export function parseAudioMaxSeconds(value: unknown): number {
  const seconds = Number(value);
  return Number.isInteger(seconds) && seconds >= 15 && seconds <= 600
    ? seconds
    : DEFAULT_AUDIO_MAX_SECONDS;
}
