import type { Note, Response } from './companion.ts';
import type { Raga } from './ragas.ts';
import { pc } from './swara.ts';

export const ACTIONS = ['mirror', 'turn', 'tail', 'recall'] as const;
export type Exploration = typeof ACTIONS[number];
export type Reaction = 'more' | 'different';
export interface Motif {
  id: number;
  notes: Note[]; // symbolic memory, never audio or stale AudioContext timestamps
  visits: number;
  liked: number;
  lastTurn: number;
  origin: 'you' | 'together';
}
export interface SharedTurn {
  turn: number;
  action: Exploration;
  notes: Note[];
  reaction: Reaction | null;
}
export interface EvolutionMemory {
  version: 2;
  turns: number;
  nextId: number;
  motifs: Motif[];
  preferences: Record<Exploration, { more: number; different: number }>;
  returns: number; // recognizable responses the player returned to; not a liking score
  last: SharedTurn | null;
}
export interface Reflection {
  basedOnTurn: number;
  action: Exploration;
  reason: string; // a suggestion, shown as such only in engineering
}
export interface EvolutionDecision {
  action: Exploration;
  source: 'local' | 'agent';
  reason: string;
  recurring: boolean;
  returned: boolean;
}
const MAX_MOTIFS = 24;
const MAX_NOTES = 32;
const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1e6, Math.floor(v))) : 0;
const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export const isExploration = (v: unknown): v is Exploration => ACTIONS.includes(v as Exploration);
export const freshEvolution = (): EvolutionMemory => ({
  version: 2, turns: 0, nextId: 1, motifs: [], returns: 0, last: null,
  preferences: Object.fromEntries(ACTIONS.map((a) => [a, { more: 0, different: 0 }])) as EvolutionMemory['preferences'],
});

/** Keep bounded musical data only, including expression. Never retain recording offsets. */
export function rememberedNotes(value: unknown): Note[] {
  if (!Array.isArray(value) || value.length > MAX_NOTES) return [];
  const notes: Note[] = [];
  for (const item of value) {
    const n = object(item);
    if (typeof n.semi !== 'number' || !Number.isInteger(n.semi) || n.semi < -12 || n.semi > 36 ||
        typeof n.dur !== 'number' || !Number.isFinite(n.dur) || n.dur < 0.03 || n.dur > 12) return [];
    const note: Note = { semi: n.semi, dur: n.dur };
    for (const key of ['glide', 'pulse', 'accent'] as const) if (n[key] === true) note[key] = true;
    if (n.shape === 'swell' || n.shape === 'fade') note.shape = n.shape;
    const limits = { dyn: [0, 1], air: [0, 1], restAfter: [0, 3], bend: [-100, 100], tremolo: [0, 24], shake: [0, 200], kan: [-12, 36] };
    for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
      const v = n[key];
      if (typeof v === 'number' && Number.isFinite(v) && v >= limits[key][0] && v <= limits[key][1]) note[key] = v;
    }
    notes.push(note);
  }
  return notes;
}

export function restoreEvolution(value: unknown): EvolutionMemory {
  const v = object(value), m = freshEvolution();
  if (v.version !== 1 && v.version !== 2) return m;
  m.turns = count(v.turns);
  m.returns = count(v.returns);
  const prefs = object(v.preferences);
  for (const action of ACTIONS) {
    const p = object(prefs[action]);
    m.preferences[action] = { more: Math.min(20, count(p.more)), different: Math.min(20, count(p.different)) };
  }
  if (Array.isArray(v.motifs)) for (const raw of v.motifs.slice(0, MAX_MOTIFS)) {
    const motif = object(raw), notes = rememberedNotes(motif.notes), id = count(motif.id);
    if (!notes.length || !id || m.motifs.some((x) => x.id === id)) continue;
    const liked = count(motif.liked);
    // In v1 every like also counted as a visit, including when it created the motif.
    const visits = Math.max(0, count(motif.visits) - (v.version === 1 ? liked : 0));
    m.motifs.push({ id, notes, visits, liked,
      lastTurn: Math.min(m.turns, count(motif.lastTurn)), origin: motif.origin === 'together' ? 'together' : 'you' });
  }
  m.nextId = Math.max(count(v.nextId), ...m.motifs.map((x) => x.id + 1), 1);
  // A new session must not infer a reaction to an unheard response from an old session.
  return m;
}

function alignedSimilarity(a: Note[], b: Note[]): number {
  const total = (notes: Note[]) => notes.reduce((s, n) => s + n.dur + (n.restAfter ?? 0), 0);
  const ta = total(a), tb = total(b);
  if (!ta || !tb) return 0;
  let error = 0;
  for (let i = 0; i < a.length; i++) {
    // Transposition and whole-phrase tempo changes belong to the same family.
    error += Math.min(1, Math.abs((a[i].semi - a[0].semi) - (b[i].semi - b[0].semi)) / 3);
    error += Math.min(1, Math.abs(Math.log2((a[i].dur / ta) / (b[i].dur / tb)))) * 0.6;
    error += Math.min(1, Math.abs((a[i].restAfter ?? 0) / ta - (b[i].restAfter ?? 0) / tb) * a.length) * 0.4;
  }
  return Math.max(0, 1 - error / a.length);
}

/** Compare relative pitch and timing, allowing one brief extra note in a multi-note phrase. */
export function motifSimilarity(a: Note[], b: Note[]): number {
  if (!a.length || !b.length) return 0;
  if (a.length === b.length) return alignedSimilarity(a, b);
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  if (shorter.length < 2 || longer.length !== shorter.length + 1 || longer.length > MAX_NOTES) return 0;

  const total = longer.reduce((duration, n) => duration + n.dur, 0);
  let best = 0;
  for (const [i, note] of longer.entries()) {
    const neighbour = Math.max(longer[i - 1]?.dur ?? 0, longer[i + 1]?.dur ?? 0);
    if (note.dur > neighbour / 3 || note.dur > total * 0.12 || (note.restAfter ?? 0) > note.dur) continue;
    const aligned = longer.filter((_, index) => index !== i);
    best = Math.max(best, alignedSimilarity(shorter, aligned) - 0.06);
  }
  return best;
}

function remember(m: EvolutionMemory, notes: Note[], origin: Motif['origin'], liked = false) {
  const clean = rememberedNotes(notes);
  if (!clean.length) return null;
  const found = m.motifs.find((x) => motifSimilarity(x.notes, clean) >= 0.9);
  if (found) {
    if (!liked) found.visits++;
    found.lastTurn = m.turns;
    found.liked += Number(liked);
    if (liked) { found.notes = clean; found.origin = origin; }
    return found;
  }
  const motif: Motif = { id: m.nextId++, notes: clean, visits: Number(!liked), liked: Number(liked), lastTurn: m.turns, origin };
  m.motifs.push(motif);
  if (m.motifs.length > MAX_MOTIFS) {
    const weakest = [...m.motifs].sort((a, b) => (a.liked * 8 + a.visits + a.lastTurn / 100) - (b.liked * 8 + b.visits + b.lastTurn / 100))[0];
    m.motifs = m.motifs.filter((x) => x !== weakest);
  }
  return motif;
}

export function reactToEvolution(memory: EvolutionMemory, turn: number, reaction: Reaction): EvolutionMemory {
  if (!memory.last || memory.last.turn !== turn || memory.last.reaction) return memory;
  const m = structuredClone(memory);
  m.last!.reaction = reaction;
  const preference = m.preferences[m.last!.action];
  preference[reaction] = Math.min(20, preference[reaction] + 1);
  // Explicit appreciation can save a jointly created phrase. Silence never does.
  if (reaction === 'more') remember(m, m.last!.notes, 'together', true);
  return m;
}

export function parseReflection(value: unknown): Reflection | null {
  const v = object(value);
  if (!Number.isInteger(v.basedOnTurn) || (v.basedOnTurn as number) < 1 || !isExploration(v.action) ||
      typeof v.reason !== 'string' || !v.reason.trim() || v.reason.length > 240) return null;
  return { basedOnTurn: v.basedOnTurn as number, action: v.action, reason: v.reason.trim() };
}

export function evolveTurn(played: Note[], memory: EvolutionMemory, raga: Raga | null = null,
  rng: () => number = Math.random, reflection: Reflection | null = null,
): { memory: EvolutionMemory; response: Response; decision: EvolutionDecision } {
  const m = structuredClone(memory);
  const recurring = m.motifs.some((x) => motifSimilarity(x.notes, played) >= 0.9);
  const returned = !!m.last && motifSimilarity(m.last.notes, played) >= 0.9;
  if (returned) m.returns++;
  m.turns++;
  const current = remember(m, played, 'you');
  const echo = played.map((n) => ({ ...n }));
  // Theory is a palette only when selected. Otherwise discover from the player's vocabulary.
  const palette = raga?.notes ?? [...new Set(played.map((n) => pc(n.semi)))];
  const index = played.length > 2 ? played.length - 2 : played.length - 1;
  const target = played[index];
  const neighbours = target ? Array.from({ length: 25 }, (_, i) => i - 5)
    .filter((semi) => palette.includes(pc(semi)) && semi !== target.semi && Math.abs(semi - target.semi) <= 4)
    .sort((a, b) => Math.abs(a - target.semi) - Math.abs(b - target.semi)) : [];
  const recalled = m.motifs.filter((x) => x.id !== current?.id && (x.liked > 0 || x.visits > 1) &&
    (!raga || x.notes.every((n) => raga.notes.includes(pc(n.semi)))))
    .sort((a, b) => (b.liked * 4 + b.visits) - (a.liked * 4 + a.visits))[0];
  const available: Exploration[] = ['mirror'];
  if (neighbours.length) available.push('turn');
  if (played.length > 1 && played.length <= 24) available.push('tail');
  if (recalled) available.push('recall');
  let action: Exploration = 'mirror';
  let source: EvolutionDecision['source'] = 'local';
  let reason = 'Listen first: reflect the opening phrases without imposing a lesson.';
  if (played.length && m.turns > 2) {
    const weights = available.map((a) => {
      const p = m.preferences[a];
      const base = a === 'mirror' ? 3 : a === 'recall' ? 0.8 : 1.5;
      return base * Math.max(0.15, Math.min(4, (1 + p.more) / (1 + p.different * 2)));
    });
    let pick = rng() * weights.reduce((sum, w) => sum + w, 0);
    action = available[available.length - 1];
    for (let i = 0; i < available.length; i++) if ((pick -= weights[i]) <= 0) { action = available[i]; break; }
    reason = 'Sampled from available gestures, weighted by your explicit reactions; recurrence is tracked separately.';
    if (reflection && reflection.basedOnTurn < m.turns && m.turns - reflection.basedOnTurn <= 3 && available.includes(reflection.action)) {
      const p = m.preferences[reflection.action];
      // Local preference evidence has precedence over a model's suggestion.
      if (p.different <= p.more) {
        action = reflection.action;
        source = 'agent';
        reason = `Agent proposal: ${reflection.reason}`;
      }
    }
  }
  let response: Response = { notes: echo, move: 'echo', offer: null,
    whisper: recurring ? 'That shape is returning. Here it is again.' : 'Your phrase, reflected back. Let’s see where it goes.' };
  if (action === 'turn') {
    echo[index] = { ...echo[index], semi: neighbours[0], bend: undefined, kan: undefined };
    response = { notes: echo, move: 'variation', offer: null, whisper: 'The same idea, with one small turn. Keep it if it feels good.' };
  } else if (action === 'tail') {
    // Keep the recorded prefix intact. Only the little added ending is synthesized.
    const tail = rememberedNotes(played.slice(-2));
    response = { notes: [...echo, ...tail], move: 'extend', offer: null, whisper: 'I let your ending come around once more.' };
  } else if (action === 'recall' && recalled) {
    response = { notes: recalled.notes.map((n) => ({ ...n })), move: 'answer', offer: null,
      whisper: recalled.liked ? 'An idea you liked, returning in my voice.' : 'A shape you returned to before, in my voice.' };
  }
  m.last = played.length ? { turn: m.turns, action, notes: rememberedNotes(response.notes), reaction: null } : null;
  return { memory: m, response, decision: { action, source, reason, recurring, returned } };
}

/** Compact observations, not audio. Used only when the player enables agent reflection. */
export function reflectionContext(memory: EvolutionMemory, selectedRaga: string) {
  return {
    basedOnTurn: memory.turns,
    selectedRaga,
    preferences: memory.preferences,
    returnedResponses: memory.returns,
    last: memory.last,
    motifs: [...memory.motifs].sort((a, b) => b.lastTurn - a.lastTurn).slice(0, 6),
  };
}
