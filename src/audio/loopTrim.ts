import { rms } from './pitch.ts';

/** Find sustained sound at both edges. The audio between them, including rests, stays intact. */
export function loopSoundBounds(samples: Float32Array, sampleRate: number) {
  const hop = Math.round(sampleRate * 0.01);
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += hop) {
    levels.push(rms(samples.subarray(at, at + hop)));
  }
  const sorted = [...levels].sort((a, b) => a - b);
  const room = sorted[Math.floor(sorted.length * 0.15)] ?? 0;
  const peak = sorted.at(-1) ?? 0;
  const threshold = Math.max(0.0015, Math.min(room * 2.8, peak * 0.22));
  let first = -1;
  let last = -1;
  for (let i = 1; i < levels.length; i++) {
    // Two adjacent blocks reject short handling clicks at the ends.
    if (levels[i - 1] >= threshold && levels[i] >= threshold) {
      if (first < 0) first = i - 1;
      last = i;
    }
  }
  if (first < 0) return null;
  return {
    from: Math.max(0, first * hop - Math.round(sampleRate * 0.015)),
    to: Math.min(samples.length, (last + 1) * hop + Math.round(sampleRate * 0.035)),
  };
}
