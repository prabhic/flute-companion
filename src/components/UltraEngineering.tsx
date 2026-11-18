import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity, Compass, Filter, Gauge, MessageCircle, Mic, Music, Scissors, Volume2, type LucideIcon } from 'lucide-react';
import {
  cloneTuning, curveAt, diffNotes, FATES, replay, TUNING_DEFAULTS,
  type Capture, type Fate, type Replay, type Tuning,
} from '@/audio/pipeline';
import type { useCompanion } from '@/hooks/useCompanion';
import type { Note } from '@/music/companion';
import { swara } from '@/music/swara';

type CompanionEngine = ReturnType<typeof useCompanion>;
type Group = keyof Tuning;
type StageId = 'capture' | 'gate' | 'yin' | 'voicing' | 'phrase' | 'segment' | 'raga' | 'compose' | 'voice';

const BASE = '#8fb3d1';
const TUNED = '#ffc183';
const FATE: Record<Fate, { color: string; label: string; stage: StageId; why: string }> = {
  quiet: { color: '#2b3546', label: 'quiet', stage: 'gate', why: 'below the off-gate — YIN never ran' },
  aperiodic: { color: '#5d677c', label: 'no pitch', stage: 'yin', why: 'YIN found nothing periodic (d′ > 0.5)' },
  unclear: { color: '#b48ead', label: 'too airy', stage: 'voicing', why: 'pitch found, clarity under the voicing bar' },
  low: { color: '#d08770', label: 'below flute', stage: 'voicing', why: 'pitch under fluteLow — drone or hum' },
  voiced: { color: '#7fd1ae', label: 'voiced', stage: 'phrase', why: 'became a note frame' },
};

/** Parameter docs: label, [min, max, step], what it does. */
const PARAMS: Record<Group, Record<string, [string, [number, number, number], string]>> = {
  gate: {
    floorMin: ['Minimum "on" level (rms)', [0.001, 0.05, 0.001], 'The gate never opens below this, however quiet the room.'],
    onTimesFloor: ['On = floor × k', [1, 10, 0.1], 'A note must be this many times louder than the tracked noise floor.'],
    offRatio: ['Off = on × r', [0.2, 1, 0.05], 'Hysteresis. Lower keeps a fading note alive longer.'],
  },
  yin: {
    minHz: ['Lowest pitch (Hz)', [60, 400, 5], 'τmax = sr / minHz. Also the CPU cost: O(W·τmax).'],
    maxHz: ['Highest pitch (Hz)', [800, 4000, 50], 'τmin = sr / maxHz.'],
    threshold: ['Dip threshold on d′(τ)', [0.02, 0.5, 0.01], 'First dip under this wins; otherwise the global minimum.'],
  },
  voicing: {
    clarity: ['Clarity to count as a note', [0.3, 0.99, 0.01], 'clarity = 1 − d′(τ). Airy bansuri sits around 0.6–0.8.'],
    fluteLow: ['Lowest pitch (¢ from Sa)', [-1200, 0, 50], 'Rejects tanpura and hum. Mandra Pa = −500¢.'],
  },
  phrase: {
    silenceToEnd: ['Silence that ends a phrase (s)', [0.2, 2, 0.05], 'Shorter = faster reply; a mid-phrase breath may split it.'],
    maxPhrase: ['Phrase length limit (s)', [3, 20, 1], 'A phrase that never pauses still gets an answer.'],
  },
  segment: {
    tol: ['Same-note wander (¢)', [20, 150, 5], 'Frames within this of the run median stay one note.'],
    minNote: ['Shortest note (s)', [0.02, 0.3, 0.01], 'Shorter runs are dropped as transitions.'],
    meendMinTime: ['Meend: min gap (s)', [0.02, 0.3, 0.01], 'Voiced monotonic gap at least this long = glide.'],
    meendMinSpan: ['Meend: min span (¢)', [50, 400, 10], 'Closer notes never count as a glide.'],
    pulseDip: ['Pulse: dip (dB)', [2, 15, 0.5], 'Loudness drop below the running peak…'],
    pulseRise: ['Pulse: rise (dB)', [1, 10, 0.5], '…then back up by this much…'],
    pulseWindow: ['Pulse: window (s)', [0.1, 0.6, 0.01], '…within this time = new note, same swara.'],
    dynRange: ['Dynamic range (dB)', [10, 50, 1], 'Below the session peak, mapped to dyn 0…1.'],
    accentDb: ['Accent: attack over body (dB)', [1, 10, 0.5], 'First 120 ms vs 120–300 ms.'],
    swellSlope: ['Swell / fade (dB/s)', [2, 20, 0.5], 'Slope of the settled body.'],
  },
};

const STAGES: { id: StageId; name: string; icon: LucideIcon; file: string; group?: Group; purpose: string; algo: string[] }[] = [
  { id: 'capture', name: 'Capture', icon: Mic, file: 'public/capture.worklet.js', purpose: 'Slices the mic into overlapping windows on the audio clock.', algo: [
    '128-sample render quanta → 2048-sample ring on the audio thread.',
    'Every 1024 samples: post window + end time (AudioContext clock).',
    'Main thread keeps each newest hop — the recording and this replay’s input.',
  ] },
  { id: 'gate', name: 'Level gate', icon: Gauge, file: 'src/audio/pipeline.ts · analyseWindow', group: 'gate', purpose: 'Skips silence so YIN only runs on sound.', algo: [
    'lvl = rms(window); on = max(floorMin, floor·k); off = on·r.',
    'floor: EMA (0.98) of quiet windows, frozen while you play.',
    'Phrase starts at lvl > on with pitch; frames sound while lvl > off.',
  ] },
  { id: 'yin', name: 'YIN pitch', icon: Activity, file: 'src/audio/pitch.ts', group: 'yin', purpose: 'Finds the period that best repeats the window.', algo: [
    'd(τ) = Σ (x[j] − x[j+τ])² over W = 1024.',
    'd′(τ) = d(τ)·τ / Σd — normalised so τ = 0 is not a dip.',
    'First τ with d′ < threshold (to its local min), else global min if d′ ≤ 0.5.',
    'Parabolic interpolation → hz = sr / τ̂; clarity = 1 − d′(τ).',
  ] },
  { id: 'voicing', name: 'Voicing', icon: Filter, file: 'src/audio/pipeline.ts · analyseWindow', group: 'voicing', purpose: 'Decides whether a pitch is the flute.', algo: [
    'cents = 1200·log2(hz / Sa) if clarity > threshold.',
    'Below fluteLow → null: drone and hum never trigger a reply.',
    'air = 1 − clarity is kept per frame for breath expression.',
  ] },
  { id: 'phrase', name: 'Phrase', icon: Scissors, file: 'src/hooks/useCompanion.ts · onWindow', group: 'phrase', purpose: 'Cuts the stream into one phrase to answer.', algo: [
    'Each in-phrase window → Frame { t, cents | null, db, air }.',
    'Ends after silenceToEnd without sound, or at maxPhrase.',
    'refDb = max(session peak − 1, phrase peak).',
  ] },
  { id: 'segment', name: 'Notes', icon: Music, file: 'src/audio/phrase.ts · segmentNotes', group: 'segment', purpose: 'Turns frames into swaras with breath expression.', algo: [
    'Runs within tol ¢ of their median → a note; breath pulses split same-swara runs.',
    'Same-swara fragments merge only if loudness held (dropout, not breath).',
    'Meend, dyn, accent, swell/fade, tremolo vs andolan, air, bend per note.',
  ] },
  { id: 'raga', name: 'Raga', icon: Compass, file: 'src/music/ragas.ts · rankRagas', purpose: 'Guesses the raga from time spent on each swara.', algo: [
    'Duration-weighted 12-bin pitch-class histogram.',
    'score = inside · (0.6 + 0.4·coverage).',
    'Replay: this phrase only. Live: session histogram, decay 0.85.',
  ] },
  { id: 'compose', name: 'Reply', icon: MessageCircle, file: 'src/music/companion.ts · composeResponse', purpose: 'Chooses what to play back.', algo: [
    'echo / extend / answer / ornament / pakad / breath / lead.',
    'Replay: free dialogue, fixed seed — differences come only from analysis.',
    'Live guided practice uses practice.ts; Evolve together uses evolution.ts. This replay is a free-response simulation, not the actual live decision.',
  ] },
  { id: 'voice', name: 'Voice', icon: Volume2, file: 'src/audio/voice.ts', purpose: 'Sounds the reply — your recording where it can.', algo: [
    'Notes that came from you replay from your recording; the rest are synthesised.',
    'Scheduled on the audio clock; mic gated until reply end + reverb tail.',
    'Live only — shows the last real reply.',
  ] },
];
const GROUPS: { label: string; ids: StageId[] }[] = [
  { label: 'SIGNAL · every 21 ms', ids: ['capture', 'gate', 'yin', 'voicing'] },
  { label: 'PHRASE · once per breath', ids: ['phrase', 'segment'] },
  { label: 'MUSIC · once per reply', ids: ['raga', 'compose', 'voice'] },
];

const fmt = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !isFinite(x) ? '—' : x.toFixed(d));
const sargam = (ns: Note[]) => ns.map((n) => swara(n.semi).short).join(' ') || '—';
const count = (r: Replay, f: Fate) => r.windows.filter((w) => w.fate === f).length;

function encodeCapture(c: Capture) {
  const hop = c.chunks[0]?.data.length ?? 0;
  const all = new Float32Array(hop * c.chunks.length);
  c.chunks.forEach((ch, i) => all.set(ch.data, i * hop));
  const bytes = new Uint8Array(all.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const { chunks: _, ...meta } = c;
  return JSON.stringify({ kind: 'echo-flute-capture', version: 1, ...meta, hop, ts: c.chunks.map((ch) => ch.t), samples: btoa(bin) });
}

function decodeCapture(text: string): Capture {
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

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Headline of each block: big value + unit + context. Deterministic (no timings) — it decides divergence. */
function headline(id: StageId, r: Replay, c: Capture): [string, string, string] {
  switch (id) {
    case 'capture': return [String(c.chunks.length), 'hops', `${(c.chunks.length * r.hopMs / 1000).toFixed(2)} s of audio`];
    case 'gate': return [String(r.windows.length - count(r, 'quiet')), 'to YIN', `on ${fmt(r.windows[0]?.onDb, 0)} dB`];
    case 'yin': return [String(r.windows.filter((w) => w.hz !== null).length), 'pitched', `of ${r.windows.length - count(r, 'quiet')} tried`];
    case 'voicing': return [String(count(r, 'voiced')), 'voiced', `${count(r, 'unclear')} airy · ${count(r, 'low')} low`];
    case 'phrase': return [String(r.frames.length), 'frames', r.start === null ? 'never started' : `ended: ${r.endReason}`];
    case 'segment': return [String(r.notes.length), 'notes', sargam(r.notes)];
    case 'raga': return [r.ranking[0]?.raga.name ?? '—', '', r.ranking[0] ? `${(r.ranking[0].score * 100).toFixed(0)}% fit` : ''];
    case 'compose': return [r.response?.move ?? '—', '', r.response ? sargam(r.response.notes) : ''];
    case 'voice': return ['', '', ''];
  }
}

const PAYLOAD: Record<StageId, string> = {
  capture: 'Float32Array[2048] every 21.3 ms', gate: '{ lvl, on, off }', yin: '{ hz, clarity } | null',
  voicing: 'cents | null, air', phrase: 'Frame[] { t, cents, db, air }', segment: 'Note[] { semi, dur, dyn, … }',
  raga: 'hist[12] → { raga, score }[]', compose: 'Response { move, notes, offer }', voice: 'AudioBuffer → speakers',
};

/** How much data crosses each edge — drawn as band thickness. */
function flow(id: StageId, r: Replay): number {
  switch (id) {
    case 'capture': return r.windows.length;
    case 'gate': return r.windows.length - count(r, 'quiet');
    case 'yin': return r.windows.filter((w) => w.hz !== null).length;
    case 'voicing': return count(r, 'voiced');
    case 'phrase': return r.frames.length;
    case 'segment': return r.notes.length;
    case 'raga': return r.ranking.length ? 1 : 0;
    case 'compose': return r.response?.notes.length ?? 0;
    default: return 0;
  }
}

function FlowStrip({ base, tuned, capture, stage, onStage, voice }: {
  base: Replay; tuned: Replay; capture: Capture; stage: StageId; onStage: (s: StageId) => void; voice: string;
}) {
  const max = Math.max(1, flow('capture', tuned), flow('capture', base));
  const budget = tuned.ms.yinMax / tuned.hopMs;
  const first = STAGES.find((s) => headline(s.id, base, capture).join() !== headline(s.id, tuned, capture).join())?.id;
  return (
    <div className="overflow-x-auto pb-1">
      <div className="flex gap-5 min-w-max">
        {GROUPS.map((g) => (
          <div key={g.label}>
            <p className="text-[10px] tracking-[0.18em] text-slate-500 mb-1.5">{g.label}</p>
            <div className="flex items-center">
              {g.ids.map((id, k) => {
                const s = STAGES.find((x) => x.id === id)!;
                const [v, unit, sub] = id === 'voice' ? [voice.split(' · ')[0], '', voice.split(' · ')[1] ?? ''] : headline(id, tuned, capture);
                const [bv] = headline(id, base, capture);
                const changed = id !== 'voice' && headline(id, base, capture).join() !== headline(id, tuned, capture).join();
                const n = flow(id, tuned);
                const Icon = s.icon;
                return (
                  <div key={id} className="flex items-center">
                    <button onClick={() => onStage(id)} aria-pressed={stage === id} aria-label={`${s.name} block`}
                      className={`relative w-[112px] h-[92px] text-left rounded-lg border px-2.5 py-2 transition-colors ${stage === id ? 'border-[#ffc183] bg-[#ffc183]/10' : changed ? 'border-[#ffc183]/50 bg-white/[0.02]' : 'border-white/10 bg-white/[0.02] hover:border-white/25'}`}>
                      <span className="flex items-center gap-1.5 text-[11px] text-slate-400"><Icon size={12} />{s.name}
                        {id === 'yin' && <span title={`slowest window ${fmt(tuned.ms.yinMax, 2)} ms of ${fmt(tuned.hopMs)} ms budget`} className="ml-auto h-2 w-2 rounded-full" style={{ background: budget < 0.25 ? '#7fd1ae' : budget < 0.6 ? TUNED : '#f87171' }} />}
                      </span>
                      <span className="block mt-1 leading-none">
                        <span className="text-xl font-medium tabular-nums">{v || '—'}</span>
                        {unit && <span className="text-[11px] text-slate-400 ml-1">{unit}</span>}
                      </span>
                      {changed && <span className="block text-[10px] tabular-nums" style={{ color: BASE }}>was {bv}</span>}
                      <span className="block text-[10px] text-slate-500 truncate mt-0.5" title={sub}>{sub}</span>
                      {first === id && <span className="absolute -top-2 right-2 rounded bg-[#ffc183] text-black text-[9px] px-1">FIRST CHANGE</span>}
                    </button>
                    {k < g.ids.length - 1 && (
                      <span className="w-8 flex flex-col items-center" title={`${PAYLOAD[id]} · ${n}`}>
                        <span className="text-[9px] text-slate-500 tabular-nums">{n}</span>
                        <span className="w-full rounded-full bg-slate-400/40" style={{ height: Math.max(1.5, Math.sqrt(n / max) * 14) }} />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Totals of each window's fate, baseline vs tuned: where the signal is lost. */
function FateTotals({ base, tuned }: { base: Replay; tuned: Replay }) {
  const row = (r: Replay, label: string, color: string) => (
    <div className="flex items-center gap-2">
      <span className="w-14 text-[10px]" style={{ color }}>{label}</span>
      <div className="flex-1 flex h-3 rounded overflow-hidden">
        {FATES.map((f) => <span key={f} title={`${FATE[f].label}: ${count(r, f)}`} style={{ flexGrow: count(r, f), background: FATE[f].color }} />)}
      </div>
    </div>
  );
  return (
    <div className="space-y-1">
      {row(base, 'baseline', BASE)}
      {row(tuned, 'tuned', TUNED)}
      <div className="flex flex-wrap gap-x-4 gap-y-1 pl-16 text-[11px] text-slate-400">
        {FATES.map((f) => (
          <span key={f} title={FATE[f].why} className="flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-sm" style={{ background: FATE[f].color }} />{FATE[f].label}
            <span className="tabular-nums text-slate-300">{count(tuned, f)}</span>
            {count(base, f) !== count(tuned, f) && <span className="tabular-nums" style={{ color: BASE }}>({count(base, f)})</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/** One timeline: window fate, level vs gate, clarity vs bar, pitch on a sargam grid, notes by name. */
function Timeline({ base, tuned, bt, tt, pick, onPick }: { base: Replay; tuned: Replay; bt: Tuning; tt: Tuning; pick: number; onPick: (i: number) => void }) {
  const ws = tuned.windows;
  if (!ws.length) return null;
  const W = 1000, G = 92, PW = W - G - 8;
  const t0 = ws[0].t, step = ws.length > 1 ? (ws[ws.length - 1].t - t0) / (ws.length - 1) : 0.02;
  const span = Math.max(1e-3, ws[ws.length - 1].t + step - t0);
  const x = (t: number) => G + ((t - t0) / span) * PW;
  const cw = Math.max(0.5, (step / span) * PW);

  // Rows (top → bottom).
  const FATE_Y = 4, FATE_H = 9;
  const LV_Y = 34, LV_H = 54;
  const CL_Y = 104, CL_H = 40;
  const voicedCents = [...base.windows, ...ws].map((w) => w.cents).filter((c): c is number => c !== null);
  const lo = voicedCents.length ? Math.floor(Math.min(...voicedCents) / 100) * 100 - 150 : -200;
  const hi = voicedCents.length ? Math.ceil(Math.max(...voicedCents) / 100) * 100 + 150 : 1400;
  const PI_Y = 160, PI_H = Math.min(190, Math.max(100, ((hi - lo) / 100) * 12));
  const NT_Y = PI_Y + PI_H + 8, NT_H = 15;
  const H = NT_Y + NT_H * 2 + 22;

  const dbs = ws.map((w) => w.db);
  const dbLo = Math.max(Math.floor(Math.min(...dbs) / 10) * 10, Math.floor((ws[0].offDb - 25) / 10) * 10), dbHi = Math.min(0, Math.ceil(Math.max(...dbs) / 10) * 10 + 5);
  const yLv = (v: number) => LV_Y + LV_H - ((Math.max(dbLo, Math.min(dbHi, v)) - dbLo) / (dbHi - dbLo)) * LV_H;
  const yCl = (v: number) => CL_Y + CL_H - ((Math.max(0.4, Math.min(1, v)) - 0.4) / 0.6) * CL_H;
  const yPi = (v: number) => PI_Y + PI_H - ((v - lo) / (hi - lo)) * PI_H;
  const path = (pts: [number, number | null][]) => {
    let d = '', pen = false;
    for (const [px, py] of pts) {
      if (py === null) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)} `;
      pen = true;
    }
    return d;
  };
  const label = (y: number, text: string, sub?: string) => (
    <g>
      <text x={0} y={y} className="fill-slate-300 text-[11px]">{text}</text>
      {sub && <text x={0} y={y + 12} className="fill-slate-500 text-[9px]">{sub}</text>}
    </g>
  );
  const threshold = (y: number, color: string, text: string, dash = '5 4', below = false) => (
    <g>
      <line x1={G} x2={G + PW} y1={y} y2={y} stroke={color} strokeDasharray={dash} strokeWidth={1.2} />
      <text x={G + PW - 2} y={below ? y + 10 : y - 3} textAnchor="end" className="text-[9px]" fill={color}>{text}</text>
    </g>
  );
  const phraseBand = (r: Replay, color: string) => r.start !== null &&
    <rect x={x(r.start)} width={Math.max(1, x(r.end ?? ws[ws.length - 1].t) - x(r.start))} y={LV_Y - 4} height={NT_Y + NT_H * 2 - LV_Y + 4} fill={color} opacity={0.05} />;
  const pills = (r: Replay, y: number, color: string) => r.notes.map((n, i) => {
    const x0 = x(n.at!), w = Math.max(2, x(n.at! + n.dur) - x0);
    return (
      <g key={i}>
        <rect x={x0} y={y + 1} width={w} height={NT_H - 2} rx={3} fill={color} opacity={0.85} />
        {w > 16 && <text x={x0 + w / 2} y={y + NT_H - 4} textAnchor="middle" className="text-[9px] font-medium" fill="#0c1019">{swara(n.semi).short}{n.glide ? '⌒' : ''}</text>}
      </g>
    );
  });
  const gridSemis = [];
  for (let c = Math.ceil(lo / 100) * 100; c <= hi; c += 100) gridSemis.push(c / 100);
  const sel = ws[pick];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto cursor-crosshair select-none" role="img"
      aria-label="Timeline: window fate, level against the gate, clarity against the voicing bar, pitch on the sargam grid, and notes"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const t = t0 + (((e.clientX - box.left) / box.width) * W - G) / PW * span;
        let best = 0;
        ws.forEach((w, i) => { if (Math.abs(w.t - t) < Math.abs(ws[best].t - t)) best = i; });
        onPick(best);
      }}>
      {phraseBand(base, BASE)}
      {phraseBand(tuned, TUNED)}

      {label(FATE_Y + 8, 'window fate')}
      {[base, tuned].map((r, row) => r.windows.map((w, i) => (
        <rect key={`${row}-${i}`} x={x(w.t)} y={FATE_Y + row * (FATE_H + 2)} width={cw + 0.3} height={FATE_H} fill={FATE[w.fate].color} />
      )))}
      <text x={G - 4} y={FATE_Y + 8} textAnchor="end" className="text-[8px]" fill={BASE}>B</text>
      <text x={G - 4} y={FATE_Y + FATE_H + 10} textAnchor="end" className="text-[8px]" fill={TUNED}>T</text>

      {label(LV_Y + 10, 'level', `dB · ${dbLo}…${dbHi}`)}
      <rect x={G} y={LV_Y} width={PW} height={LV_H} fill="#ffffff04" />
      <path d={path(ws.map((w) => [x(w.t), yLv(w.db)]))} stroke="#e2e8f0" fill="none" strokeWidth={1.3} />
      {base.windows[0].onDb !== ws[0].onDb && threshold(yLv(base.windows[0].onDb), BASE, `on ${fmt(base.windows[0].onDb, 0)}`)}
      {threshold(yLv(ws[0].onDb), TUNED, `on ${fmt(ws[0].onDb, 0)} dB`)}
      {threshold(yLv(ws[0].offDb), TUNED, `off ${fmt(ws[0].offDb, 0)} dB`, '1.5 3', true)}

      {label(CL_Y + 10, 'clarity', '0.4…1')}
      <rect x={G} y={CL_Y} width={PW} height={CL_H} fill="#ffffff04" />
      <rect x={G} y={yCl(tt.voicing.clarity)} width={PW} height={CL_Y + CL_H - yCl(tt.voicing.clarity)} fill="#b48ead" opacity={0.1} />
      <path d={path(ws.map((w) => [x(w.t), w.clarity === null ? null : yCl(w.clarity)]))} stroke="#e2e8f0" fill="none" strokeWidth={1.3} />
      {bt.voicing.clarity !== tt.voicing.clarity && threshold(yCl(bt.voicing.clarity), BASE, `${bt.voicing.clarity}`)}
      {threshold(yCl(tt.voicing.clarity), TUNED, `bar ${tt.voicing.clarity} · below = too airy`)}

      {label(PI_Y + 10, 'pitch', 'sargam from Sa')}
      {gridSemis.map((s) => {
        const sw = swara(s), strong = ((s % 12) + 12) % 12 === 0 || ((s % 12) + 12) % 12 === 7;
        return (
          <g key={s}>
            <line x1={G} x2={G + PW} y1={yPi(s * 100)} y2={yPi(s * 100)} stroke="#9babc5" opacity={strong ? 0.25 : 0.08} />
            <text x={G - 4} y={yPi(s * 100) + 3} textAnchor="end" className={strong ? 'fill-slate-300 text-[9px]' : 'fill-slate-500 text-[9px]'}>{sw.short}</text>
          </g>
        );
      })}
      <path d={path(base.windows.map((w) => [x(w.t), w.cents === null ? null : yPi(w.cents)]))} stroke={BASE} fill="none" strokeWidth={2.5} opacity={0.45} />
      <path d={path(ws.map((w) => [x(w.t), w.cents === null ? null : yPi(w.cents)]))} stroke={TUNED} fill="none" strokeWidth={1.3} />

      {label(NT_Y + 11, 'notes')}
      <text x={G - 4} y={NT_Y + 11} textAnchor="end" className="text-[8px]" fill={BASE}>B</text>
      <text x={G - 4} y={NT_Y + NT_H + 11} textAnchor="end" className="text-[8px]" fill={TUNED}>T</text>
      {pills(base, NT_Y, BASE)}
      {pills(tuned, NT_Y + NT_H, TUNED)}

      {sel && <line x1={x(sel.t) + cw / 2} x2={x(sel.t) + cw / 2} y1={0} y2={NT_Y + NT_H * 2} stroke="#fff" opacity={0.55} />}
      <text x={G} y={H - 4} className="fill-slate-500 text-[10px]">0 s</text>
      <text x={G + PW} y={H - 4} textAnchor="end" className="fill-slate-500 text-[10px]">{span.toFixed(2)} s · click anywhere to open that window in YIN</text>
    </svg>
  );
}

/** YIN's own view of one window: d′(τ) on a Hz axis, the accept zone, and the pitch it chose. */
function YinView({ capture, tuning, r, index }: { capture: Capture; tuning: Tuning; r: Replay; index: number }) {
  const w = r.windows[index];
  const ci = capture.chunks.findIndex((ch) => ch.t === w?.t);
  const d = ci > 0 ? curveAt(capture, ci, tuning) : null;
  if (!d || !w) return <p className="text-xs text-slate-400">Click the timeline to choose a window.</p>;
  const W = 1000, G = 40, H = 170, PW = W - G - 8, sr = capture.sampleRate, n = d.length;
  const top = Math.min(3, Math.max(1.2, ...Array.from(d.subarray(1))));
  const x = (tau: number) => G + (tau / n) * PW;
  const y = (v: number) => 8 + (1 - Math.min(top, v) / top) * (H - 30);
  let pts = '';
  for (let t = 1; t < n; t++) pts += `${t === 1 ? 'M' : 'L'}${x(t).toFixed(1)},${y(d[t]).toFixed(1)} `;
  const tauMin = Math.max(2, Math.floor(sr / tuning.yin.maxHz));
  const tau = w.hz ? sr / w.hz : null;
  const ticks = [2000, 1000, 600, 400, 300, 200, 150, 120].filter((hz) => sr / hz < n);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: FATE[w.fate].color }} />{FATE[w.fate].label}</span>
        <span className="text-slate-400">at <b className="text-slate-200 tabular-nums">{fmt(w.t - r.windows[0].t, 2)} s</b></span>
        <span className="text-slate-400">pitch <b className="text-slate-200 tabular-nums">{fmt(w.hz)} Hz</b>{w.cents !== null && <> · {swara(Math.round(w.cents / 100)).short} {w.cents - Math.round(w.cents / 100) * 100 >= 0 ? '+' : ''}{fmt(w.cents - Math.round(w.cents / 100) * 100, 0)}¢</>}</span>
        <span className="text-slate-400">clarity <b className="text-slate-200 tabular-nums">{fmt(w.clarity, 3)}</b></span>
        <span className="text-slate-500">{FATE[w.fate].why}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="YIN difference curve for the selected window">
        <rect x={G} width={x(tauMin) - G} y={8} height={H - 30} fill="#ffffff06" />
        <text x={G + 4} y={20} className="fill-slate-500 text-[9px]">above maxHz</text>
        <rect x={G} width={PW} y={y(tuning.yin.threshold)} height={y(0) - y(tuning.yin.threshold)} fill="#7fd1ae" opacity={0.1} />
        <text x={G + PW - 2} y={y(tuning.yin.threshold) - 3} textAnchor="end" className="text-[9px]" fill="#7fd1ae">accept dips below {tuning.yin.threshold}</text>
        <line x1={G} x2={G + PW} y1={y(0.5)} y2={y(0.5)} stroke="#9babc5" opacity={0.3} strokeDasharray="2 4" />
        <text x={G + PW - 2} y={y(0.5) - 3} textAnchor="end" className="fill-slate-500 text-[9px]">0.5 · above this = no pitch</text>
        {[0, 0.5, 1].map((v) => <text key={v} x={G - 4} y={y(v) + 3} textAnchor="end" className="fill-slate-500 text-[9px]">{v}</text>)}
        <path d={pts} stroke="#e2e8f0" fill="none" strokeWidth={1.2} />
        {tau && <>
          <line x1={x(tau)} x2={x(tau)} y1={8} y2={H - 22} stroke={TUNED} opacity={0.6} />
          <circle cx={x(tau)} cy={y(1 - (w.clarity ?? 0))} r={4} fill={TUNED} />
          <text x={x(tau) + (x(tau) > W - 90 ? -6 : 6)} y={y(1 - (w.clarity ?? 0)) - 6} textAnchor={x(tau) > W - 90 ? 'end' : 'start'} className="text-[10px]" fill={TUNED}>{fmt(w.hz)} Hz</text>
        </>}
        {ticks.map((hz) => (
          <g key={hz}>
            <line x1={x(sr / hz)} x2={x(sr / hz)} y1={H - 22} y2={H - 18} stroke="#64748b" />
            <text x={x(sr / hz)} y={H - 6} textAnchor="middle" className="fill-slate-500 text-[9px]">{hz}</text>
          </g>
        ))}
        <text x={G} y={H - 6} className="fill-slate-500 text-[9px]">Hz →</text>
      </svg>
    </div>
  );
}

function Param({ group, k, value, onChange }: { group: Group; k: string; value: number; onChange: (v: number) => void }) {
  const [label, [min, max, step], help] = PARAMS[group][k];
  const def = (TUNING_DEFAULTS[group] as Record<string, number>)[k];
  const changed = value !== def;
  const pos = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <div className="py-2 border-b border-white/5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px]" title={`${group}.${k}`}>{label}</span>
        <span className="flex items-baseline gap-2">
          <span className={`font-mono text-sm tabular-nums ${changed ? 'text-[#ffc183]' : 'text-slate-300'}`}>{value}</span>
          {changed && <button type="button" onClick={() => onChange(def)} className="text-[10px] text-slate-400 hover:text-slate-200">↺ {def}</button>}
        </span>
      </div>
      <div className="relative mt-1">
        <span className="absolute top-0 h-4 w-px bg-slate-400/60 pointer-events-none" style={{ left: pos(def) }} title="default" />
        <input type="range" min={min} max={max} step={step} value={value} aria-label={`${group}.${k}`}
          onChange={(e) => onChange(+e.target.value)} className="w-full accent-[#ffc183]" />
      </div>
      <p className="text-[11px] text-slate-500 leading-snug">{help}</p>
    </div>
  );
}

const Pills = ({ notes, color }: { notes: Note[]; color: string }) => (
  <span className="flex flex-wrap gap-1">
    {notes.length ? notes.map((n, i) => (
      <span key={i} className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#0c1019]" style={{ background: color, minWidth: 22 + Math.min(40, n.dur * 30) }}>
        {swara(n.semi).short}{n.glide ? '⌒' : ''}{n.accent ? '›' : ''}{n.pulse ? '·' : ''}
      </span>
    )) : <span className="text-xs text-slate-500">nothing</span>}
  </span>
);

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.015] p-3">
      <p className="text-[10px] tracking-[0.18em] text-slate-500 mb-2">{title}</p>
      {children}
    </section>
  );
}

export function UltraEngineering({ c }: { c: CompanionEngine }) {
  const [loaded, setLoaded] = useState<Capture | null>(null);
  const [draft, setDraft] = useState<Tuning>(() => cloneTuning(c.tuning()));
  const [stage, setStage] = useState<StageId>('yin');
  const [pick, setPick] = useState(-1);
  const [note, setNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const tuning = useDeferredValue(draft);

  const capture = loaded ?? c.lastPhrase?.capture ?? null;
  const baseTuning = loaded ? TUNING_DEFAULTS : c.lastPhrase?.tuning ?? TUNING_DEFAULTS;
  const base = useMemo(() => capture && replay(capture, baseTuning), [capture, baseTuning]);
  const tuned = useMemo(() => capture && replay(capture, tuning), [capture, tuning]);
  const changes = base && tuned ? diffNotes(base.notes, tuned.notes) : [];
  const reproduces = !loaded && base && c.lastPhrase ? diffNotes(c.lastPhrase.notes, base.notes).length === 0 : null;
  const live = JSON.stringify(c.tuning()) === JSON.stringify(draft);
  const edited = JSON.stringify(draft) !== JSON.stringify(TUNING_DEFAULTS);
  const current = STAGES.find((s) => s.id === stage)!;
  const sel = pick >= 0 ? pick : Math.max(0, tuned?.windows.findIndex((w) => w.fate === 'voiced') ?? 0);
  const t = c.telemetry.current;
  const voice = t.voice ? `${t.ownNotes + t.synthNotes} · ${t.ownNotes} yours + ${t.synthNotes} synth` : '— · no reply yet';
  const set = (g: Group, k: string, v: number) => setDraft((d) => ({ ...d, [g]: { ...d[g], [k]: v } }));
  const Icon = current.icon;
  const btn = 'rounded-md border border-white/15 px-3 py-1.5 text-sm hover:border-white/30 disabled:opacity-40';

  return (
    <div className="w-full max-w-[1440px] mx-auto text-slate-200 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] tracking-[0.2em] text-[#ffc183]">ULTRA · PIPELINE LAB</p>
          <p className="text-sm text-slate-400">
            Your last phrase, replayed through the live code. <span style={{ color: BASE }}>■ baseline</span> = what the engine heard ·{' '}
            <span style={{ color: TUNED }}>■ tuned</span> = with your changes.
            {reproduces !== null && (reproduces
              ? <span className="ml-2 text-emerald-300/80">✓ baseline matches live</span>
              : <span className="ml-2 text-rose-300">✗ baseline differs from live — replay not faithful here</span>)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={btn} disabled={!capture} onClick={() => capture && download(`capture-${Date.now()}.json`, encodeCapture(capture))}>Save capture</button>
          <button className={btn} onClick={() => file.current?.click()}>Load capture</button>
          {loaded && <button className={btn} onClick={() => setLoaded(null)}>Use live phrase</button>}
          <input ref={file} type="file" accept="application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try { setLoaded(decodeCapture(await f.text())); setPick(-1); setNote(`Loaded ${f.name}`); }
            catch (err) { setNote(err instanceof Error ? err.message : 'Could not read that file.'); }
          }} />
          <button className={btn} disabled={!edited} onClick={() => setDraft(cloneTuning(TUNING_DEFAULTS))}>Reset all</button>
          <button className={btn} onClick={() => { navigator.clipboard?.writeText(JSON.stringify(draft, null, 2)); setNote('Tuning copied as JSON.'); }}>Copy tuning</button>
          <button className={`rounded-md px-3 py-1.5 text-sm ${live ? 'border border-white/15 text-slate-400' : 'bg-[#ffc183] text-black'}`} disabled={live} onClick={() => { c.applyTuning(draft); setNote('Live engine now uses this tuning (this session only).'); }}>
            {live ? 'Live = this tuning' : 'Apply to live engine'}
          </button>
        </div>
      </div>
      {note && <p role="status" className="text-xs text-slate-400">{note}</p>}

      {!capture || !base || !tuned ? (
        <p className="rounded-lg border border-white/10 p-6 text-slate-400">Begin and play one phrase (or load a saved capture). Its raw audio is kept in memory so every block can be replayed here.</p>
      ) : (
        <>
          <FlowStrip base={base} tuned={tuned} capture={capture} stage={stage} onStage={setStage} voice={voice} />

          <section className="grid lg:grid-cols-[1fr_340px] gap-4 items-start">
            <div className="space-y-4 min-w-0">
              <Card title="WHERE THE SIGNAL GOES · every window, by the first block that dropped it">
                <FateTotals base={base} tuned={tuned} />
              </Card>
              <Card title="TIMELINE">
                <Timeline base={base} tuned={tuned} bt={baseTuning} tt={tuning} pick={sel} onPick={(i) => { setPick(i); setStage('yin'); }} />
              </Card>
              {stage === 'yin' && <Card title="INSIDE YIN · the selected window"><YinView capture={capture} tuning={tuning} r={tuned} index={sel} /></Card>}

              <Card title="WHAT THE COMPANION WOULD DO">
                <div className="grid sm:grid-cols-[70px_1fr_1fr_1fr] gap-x-4 gap-y-2 items-start text-sm">
                  <span />
                  <span className="text-[10px] text-slate-500">HEARD</span>
                  <span className="text-[10px] text-slate-500">RAGA</span>
                  <span className="text-[10px] text-slate-500">REPLY</span>
                  {([['baseline', base, BASE], ['tuned', tuned, TUNED]] as const).map(([name, r, color]) => (
                    <div key={name} className="contents">
                      <span className="text-xs pt-0.5" style={{ color }}>{name}</span>
                      <Pills notes={r.notes} color={color} />
                      <span className="space-y-0.5">
                        {r.ranking.slice(0, 3).map((x) => (
                          <span key={x.raga.id} className="flex items-center gap-2 text-[11px]">
                            <span className="w-16 truncate">{x.raga.name}</span>
                            <span className="h-1.5 rounded-full" style={{ width: `${x.score * 70}px`, background: color, opacity: 0.8 }} />
                            <span className="tabular-nums text-slate-400">{(x.score * 100).toFixed(0)}</span>
                          </span>
                        ))}
                        {!r.ranking.length && <span className="text-xs text-slate-500">—</span>}
                      </span>
                      <span className="space-y-1">
                        <span className="block text-[11px] text-slate-400">{r.response?.move ?? '—'}</span>
                        {r.response && <Pills notes={r.response.notes} color={color} />}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-slate-400">
                  <span className="flex items-center gap-2">YIN slowest window
                    <span className="relative inline-block w-28 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (tuned.ms.yinMax / tuned.hopMs) * 100)}%`, background: tuned.ms.yinMax / tuned.hopMs < 0.25 ? '#7fd1ae' : TUNED }} />
                    </span>
                    <span className="tabular-nums">{fmt(tuned.ms.yinMax, 2)} / {fmt(tuned.hopMs)} ms</span>
                  </span>
                  <span>segmentNotes <span className="tabular-nums">{fmt(tuned.ms.segment, 2)} ms</span></span>
                  <span>›accent ⌒meend ·pulse</span>
                </div>
                {changes.length > 0 && (
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer text-slate-400">{changes.length} field changes, note by note</summary>
                    <table className="mt-2 w-full font-mono">
                      <tbody>{changes.slice(0, 40).map((r, i) => (
                        <tr key={i}><td className="pr-3 text-slate-500">#{r.i + 1}</td><td className="pr-3">{r.field}</td><td className="pr-3" style={{ color: BASE }}>{String(r.from)}</td><td style={{ color: TUNED }}>{String(r.to)}</td></tr>
                      ))}</tbody>
                    </table>
                  </details>
                )}
              </Card>
            </div>

            <aside className="rounded-lg border border-white/10 bg-white/[0.015] p-4 space-y-3 lg:sticky lg:top-4">
              <div className="flex items-start gap-3">
                <span className="rounded-md bg-[#ffc183]/10 p-2 text-[#ffc183]"><Icon size={18} /></span>
                <div>
                  <h3 className="text-lg font-medium leading-tight">{current.name}</h3>
                  <p className="text-sm text-slate-400">{current.purpose}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                <span className="rounded bg-white/5 px-1.5 py-0.5">{STAGES.indexOf(current) ? PAYLOAD[STAGES[STAGES.indexOf(current) - 1].id] : 'microphone'}</span>
                <span>→</span>
                <span className="rounded bg-white/5 px-1.5 py-0.5">{PAYLOAD[stage]}</span>
              </div>
              {current.group ? (
                <div>
                  {Object.entries(draft[current.group]).map(([k, v]) => <Param key={k} group={current.group!} k={k} value={v as number} onChange={(x) => set(current.group!, k, x)} />)}
                </div>
              ) : <p className="text-xs text-slate-500">Nothing to tune in this block yet.</p>}
              <details className="text-sm">
                <summary className="cursor-pointer text-slate-400 text-xs">How it works · <code className="text-[10px]">{current.file}</code></summary>
                <ol className="mt-2 list-decimal pl-4 space-y-1 text-[13px] text-slate-300">{current.algo.map((a) => <li key={a}>{a}</li>)}</ol>
              </details>
              <details className="text-xs">
                <summary className="cursor-pointer text-slate-400">Raw output (tuned)</summary>
                <pre className="mt-2 max-h-72 overflow-auto font-mono text-[10px] text-slate-300">{JSON.stringify(
                  stage === 'phrase' ? tuned.frames.slice(0, 40)
                    : stage === 'segment' ? tuned.notes
                    : stage === 'raga' ? { hist: tuned.hist, ranking: tuned.ranking.map((x) => ({ raga: x.raga.id, score: x.score })) }
                    : stage === 'compose' ? tuned.response
                    : stage === 'voice' ? { move: t.move, voice: t.voice, ownNotes: t.ownNotes, synthNotes: t.synthNotes, starts: t.starts, replyEnd: t.replyEnd, processingMs: t.processingMs }
                    : tuned.windows.slice(Math.max(0, sel - 4), sel + 4),
                  (_, v) => (typeof v === 'number' ? +v.toFixed(4) : v), 1)}</pre>
              </details>
            </aside>
          </section>
        </>
      )}
    </div>
  );
}
