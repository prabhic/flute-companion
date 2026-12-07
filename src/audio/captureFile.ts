import type { Capture } from './pipeline.ts';

export function encodeCapture(c: Capture) {
  const hop = c.chunks[0]?.data.length ?? 0;
  const all = new Float32Array(hop * c.chunks.length);
  c.chunks.forEach((ch, i) => all.set(ch.data, i * hop));
  const bytes = new Uint8Array(all.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const { chunks: _, ...meta } = c;
  return JSON.stringify({ kind: 'echo-flute-capture', version: 1, ...meta, hop, ts: c.chunks.map((ch) => ch.t), samples: btoa(bin) });
}

export function decodeCapture(text: string): Capture {
  const j = JSON.parse(text);
  if (j.kind !== 'echo-flute-capture' || j.version !== 1 || !Array.isArray(j.ts)) throw new Error('Not an echo-flute capture file.');
  const bin = atob(j.samples);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const all = new Float32Array(bytes.buffer);
  if (all.length !== j.hop * j.ts.length) throw new Error('Capture file is truncated.');
  return {
    chunks: j.ts.map((t: number, i: number) => ({ t, data: all.slice(i * j.hop, (i + 1) * j.hop) })),
    sampleRate: j.sampleRate, saHz: j.saHz, floor: j.floor, peakBefore: j.peakBefore ?? -Infinity, exchange: j.exchange ?? 0,
  };
}
