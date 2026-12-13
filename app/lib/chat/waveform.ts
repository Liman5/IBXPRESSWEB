export function summarizeWaveform(samples: number[]): number[] {
  const count = Math.min(32, samples.length);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * samples.length / count);
    const end = Math.floor((index + 1) * samples.length / count);
    return Math.round(Math.max(...samples.slice(start, end)) * 100) / 100;
  });
}
