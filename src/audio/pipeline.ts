// The flute analysis pipeline as tunable, replayable stages (pure: runs in Node for `npm run check`).
// Live: useCompanion calls analyseWindow() per worklet window with the active Tuning.
// Ultra engineering view: replay() re-runs the identical chain on a captured phrase with any Tuning.
import { cmndf, rms, yin } from './pitch.ts';
import { PHRASE_DEFAULTS, segmentNotes, type Frame } from './phrase.ts';
import { hzToCents } from '../music/swara.ts';
import { addToHistogram, rankRagas, type Raga } from '../music/ragas.ts';
import { composeResponse, type Note, type Response } from '../music/companion.ts';

export const REPLY_PAUSE_MS = { min: 300, max: 60_000, initial: 2_000 };
export const normalizeReplyPause = (ms: unknown) =>
  typeof ms === 'number' && Number.isFinite(ms)
    ? Math.min(REPLY_PAUSE_MS.max, Math.max(REPLY_PAUSE_MS.min, Math.round(ms)))
    : REPLY_PAUSE_MS.initial;

export const TUNING_DEFAULTS = {
  gate: { floorMin: 0.012, onTimesFloor: 3, offRatio: 0.6 }, // rms: on = max(floorMin, floor·k), off = on·ratio
  yin: { minHz: 120, maxHz: 2400, threshold: 0.15 },
  // Airy tone still counts at clarity ≥ 0.6. Lowest bansuri note is mandra Pa (−500¢); every tanpura
  // string sits at or below −1200¢, so anything under −700¢ is the drone (or a hum), never the flute.
  voicing: { clarity: 0.6, fluteLow: -700 },
  phrase: { silenceToEnd: REPLY_PAUSE_MS.initial / 1000, maxPhrase: 12 }, // s
  segment: PHRASE_DEFAULTS,
};
export type Tuning = typeof TUNING_DEFAULTS;
// Reserve time for a configured pause in addition to the base capture budget.
export const phraseCaptureLimit = ({ silenceToEnd, maxPhrase }: Tuning['phrase']) => maxPhrase + silenceToEnd;

// Dry Echo needs room for device and acoustic delay, without the synthetic reverb tail.
export const ECHO_FEEDBACK_GUARD = 0.2;

/** Trim only terminal quiet. Scan waveform energy so unlabelled touches and breath can survive. */
export function echoPlaybackDuration(samples: Float32Array, sampleRate: number, quietFrom: number, noiseFloor: number) {
  const hop = Math.round(sampleRate * 0.02);
  const start = Math.min(samples.length, Math.max(0, Math.ceil(quietFrom * sampleRate)));
  const threshold = Math.max(0.003, noiseFloor * 1.2);
  let end = samples.length;
  while (end > start) {
    const from = Math.max(start, end - hop);
    if (rms(samples.subarray(from, end)) > threshold) break;
    end = from;
  }
  // Leave a little quiet for the natural release and playback edge fade.
  return Math.min(samples.length, end + Math.round(0.12 * sampleRate)) / sampleRate;
}

export const cloneTuning = (t: Tuning): Tuning => JSON.parse(JSON.stringify(t));

/** One worklet window → loudness, gate thresholds, YIN pitch, voicing decision. */
export function analyseWindow(buf: Float32Array, sr: number, saHz: number, floor: number, T: Tuning) {
  const lvl = rms(buf);
  const on = Math.max(T.gate.floorMin, floor * T.gate.onTimesFloor);
  const off = on * T.gate.offRatio;
  const p = lvl > off ? yin(buf, sr, T.yin.minHz, T.yin.maxHz, T.yin.threshold) : null;
  const raw = p && p.clarity > T.voicing.clarity ? hzToCents(p.hz, saHz) : null;
  const cents = raw !== null && raw >= T.voicing.fluteLow ? raw : null;
  return { lvl, on, off, p, cents, db: 20 * Math.log10(Math.max(lvl, 1e-6)), air: p ? 1 - p.clarity : 1 };
}

/** What a live phrase leaves behind so it can be replayed: the hops the worklet delivered. */
export interface Capture {
  chunks: { t: number; data: Float32Array }[]; // consecutive hops (pre-roll + phrase)
  sampleRate: number;
  saHz: number;
  floor: number; // noise floor (rms) during the phrase — constant while playing
  peakBefore: number; // session peak dB before this phrase
  exchange: number;
}

/** Why a window did or didn't become a note frame — the first stage that dropped it. */
export type Fate = 'quiet' | 'aperiodic' | 'unclear' | 'low' | 'voiced';
export const FATES: Fate[] = ['quiet', 'aperiodic', 'unclear', 'low', 'voiced'];

export interface WindowTrace {
  t: number; db: number; onDb: number; offDb: number;
  hz: number | null; clarity: number | null; cents: number | null;
  fate: Fate; inPhrase: boolean; ms: number;
}

export interface Replay {
  windows: WindowTrace[];
  frames: Frame[];
  start: number | null;
  end: number | null;
  endReason: 'silence' | 'limit' | 'data' | 'never started';
  refDb: number;
  notes: Note[];
  hist: number[];
  ranking: { raga: Raga; score: number }[];
  response: Response | null;
  ms: { yinAvg: number; yinMax: number; segment: number; match: number; compose: number };
  hopMs: number;
}

const seeded = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

/** The window ending at chunk i is the previous hop followed by this one (capture.worklet.js). */
export function windowAt(c: Capture, i: number): Float32Array | null {
  const a = c.chunks[i - 1];
  const b = c.chunks[i];
  if (!a || !b || Math.abs(b.t - a.t - b.data.length / c.sampleRate) > 1e-3) return null;
  const w = new Float32Array(a.data.length + b.data.length);
  w.set(a.data);
  w.set(b.data, a.data.length);
  return w;
}

export const curveAt = (c: Capture, i: number, T: Tuning) => {
  const w = windowAt(c, i);
  return w ? cmndf(w, c.sampleRate, T.yin.minHz) : null;
};

/** Re-run gate → YIN → frames → segmentNotes → raga ranking → response on a captured phrase. */
export function replay(c: Capture, T: Tuning, now: () => number = () => performance.now()): Replay {
  const windows: WindowTrace[] = [];
  const frames: Frame[] = [];
  let start: number | null = null;
  let end: number | null = null;
  let silence: number | null = null;
  let endReason: Replay['endReason'] = 'never started';
  let yinTotal = 0, yinMax = 0, yinCount = 0;

  for (let i = 1; i < c.chunks.length; i++) {
    const w = windowAt(c, i);
    if (!w) continue;
    const t = c.chunks[i].t;
    const t0 = now();
    const a = analyseWindow(w, c.sampleRate, c.saHz, c.floor, T);
    const ms = now() - t0;
    if (a.p) { yinTotal += ms; yinMax = Math.max(yinMax, ms); yinCount++; }
    const ended = end !== null;
    if (!ended && start === null && a.lvl > a.on && a.cents !== null) start = t;
    const inPhrase = start !== null && !ended;
    windows.push({
      t, db: a.db, onDb: 20 * Math.log10(a.on), offDb: 20 * Math.log10(a.off),
      hz: a.p?.hz ?? null, clarity: a.p?.clarity ?? null, cents: a.cents, inPhrase, ms,
      fate: a.lvl <= a.off ? 'quiet' : !a.p ? 'aperiodic' : a.p.clarity <= T.voicing.clarity ? 'unclear' : a.cents === null ? 'low' : 'voiced',
    });
    if (!inPhrase) continue;
    const sounding = a.lvl > a.off && a.cents !== null;
    frames.push({ t, cents: sounding ? a.cents : null, db: a.db, air: a.air });
    if (!sounding) silence ??= t;
    else silence = null;
    if (silence !== null && t - silence > T.phrase.silenceToEnd) { end = t; endReason = 'silence'; }
    else if (t - start! > phraseCaptureLimit(T.phrase)) { end = t; endReason = 'limit'; }
  }
  if (start !== null && end === null) endReason = 'data';

  const refDb = frames.length ? Math.max(c.peakBefore - 1, ...frames.map((f) => f.db)) : c.peakBefore;
  let t0 = now();
  const notes = frames.length ? segmentNotes(frames, refDb, T.segment) : [];
  const segment = now() - t0;
  t0 = now();
  const hist = addToHistogram(Array(12).fill(0), notes);
  const ranking = rankRagas(hist);
  const match = now() - t0;
  t0 = now();
  // Free dialogue with a fixed seed: baseline and tuned differ only by what analysis heard.
  const response = notes.length ? composeResponse(notes, { raga: ranking[0]?.raga ?? null, exchange: c.exchange }, seeded(7)) : null;
  const compose = now() - t0;

  return {
    windows, frames, start, end, endReason, refDb, notes, hist, ranking, response,
    ms: { yinAvg: yinCount ? yinTotal / yinCount : 0, yinMax, segment, match, compose },
    hopMs: ((c.chunks[0]?.data.length ?? 1024) / c.sampleRate) * 1000,
  };
}

/** Per-field differences between two note lists — what a tuning change actually changed. */
export function diffNotes(a: Note[], b: Note[]) {
  const keys = ['semi', 'glide', 'pulse', 'accent', 'shape', 'tremolo', 'shake', 'bend'] as const;
  const rows: { i: number; field: string; from: unknown; to: unknown }[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (!a[i] || !b[i]) { rows.push({ i, field: 'note', from: a[i]?.semi ?? '—', to: b[i]?.semi ?? '—' }); continue; }
    for (const k of keys) if ((a[i][k] ?? null) !== (b[i][k] ?? null)) rows.push({ i, field: k, from: a[i][k] ?? '—', to: b[i][k] ?? '—' });
  }
  return rows;
}
