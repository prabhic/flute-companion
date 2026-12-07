import type { Frame } from '../audio/phrase.ts';
import type { Note } from './companion.ts';
import { pc } from './swara.ts';

export interface MusicalSource {
  id: string;
  createdAt: number;
  saHz: number;
  ragaId: string;
  sampleRate: number;
  pcm: Float32Array;
  audibleSeconds: number;
  frames: Frame[];
  notes: Note[];
}

export interface MusicalSelection { start: number; end: number }
export type MusicalOperation =
  | { kind: 'ending'; direction: 'settle' | 'rise' | 'fall' }
  | { kind: 'stretch'; factor: number }
  | { kind: 'breath'; seconds: number }
  | { kind: 'transpose'; semitones: number }
  | { kind: 'repeat' | 'reverse' | 'simplify' };
export interface MusicalVersion {
  id: string;
  parentId: string | null;
  title: string;
  notes: Note[];
  edit?: { selection: MusicalSelection; operation: MusicalOperation };
}
export interface MusicalProject {
  source: MusicalSource;
  versions: MusicalVersion[];
  activeId: string;
  updatedAt: number;
  attempts?: { versionId: string; source: MusicalSource }[];
}
export const originalProject = (source: MusicalSource): MusicalProject => ({
  source, versions: [{ id: 'original', parentId: null, title: 'Original', notes: source.notes }],
  activeId: 'original', updatedAt: source.createdAt,
});

export const durationOf = (note: Note) => note.dur + (note.restAfter ?? 0);

export function noteTimes(notes: Note[], fromRecording = false) {
  let time = notes[0]?.at ?? 0;
  return notes.map((note, i) => {
    const start = fromRecording ? note.at ?? time : time;
    time = start + durationOf(note);
    const next = fromRecording ? notes[i + 1]?.at ?? time : time;
    return { start, end: start + note.dur, next };
  });
}

export function noteSelection(notes: Note[], from: number, to: number): MusicalSelection | null {
  const times = noteTimes(notes, true);
  const start = times.findIndex((n) => n.next > from && n.start < to);
  if (start === -1) return null;
  let end = start + 1;
  while (end < times.length && times[end].start < to) end++;
  return { start, end };
}

export function parseMusicalOperation(value: unknown): MusicalOperation | null {
  if (!value || typeof value !== 'object' || !('kind' in value)) return null;
  const input = value as Record<string, unknown>;
  switch (input.kind) {
    case 'ending':
      if (input.direction === 'settle' || input.direction === 'rise' || input.direction === 'fall')
        return { kind: 'ending', direction: input.direction };
      break;
    case 'stretch':
      if (typeof input.factor === 'number' && input.factor >= 0.6 && input.factor <= 2)
        return { kind: 'stretch', factor: input.factor };
      break;
    case 'breath':
      if (typeof input.seconds === 'number' && input.seconds >= 0 && input.seconds <= 2)
        return { kind: 'breath', seconds: input.seconds };
      break;
    case 'transpose':
      if (typeof input.semitones === 'number' && Number.isInteger(input.semitones) && Math.abs(input.semitones) <= 12)
        return { kind: 'transpose', semitones: input.semitones };
      break;
    case 'repeat': case 'reverse': case 'simplify': return { kind: input.kind };
  }
  return null;
}

function changePitch(note: Note, semi: number): Note {
  return semi === note.semi ? note : { ...note, semi, bend: undefined, kan: undefined, at: undefined };
}

export function transformPhrase(
  notes: Note[], selection: MusicalSelection, raw: MusicalOperation, palette: number[] = [],
): Note[] {
  const op = parseMusicalOperation(raw);
  const { start, end } = selection;
  if (!op || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > notes.length || start >= end)
    throw new Error('Select a group of detected notes first.');
  const region = notes.slice(start, end);
  const low = Math.min(-5, ...region.map((n) => n.semi));
  const high = Math.max(19, ...region.map((n) => n.semi));
  const allowed = (semi: number) => semi >= low && semi <= high && (!palette.length || palette.includes(pc(semi)));
  const last = region[region.length - 1];
  let edited: Note[];
  switch (op.kind) {
    case 'ending': {
      const previous = notes[end - 2]?.semi ?? last.semi;
      const tonic = Math.round(previous / 12) * 12;
      const target = op.direction === 'settle' ? tonic : previous + (op.direction === 'rise' ? 3 : -3);
      const candidates = Array.from({ length: high - low + 1 }, (_, i) => low + i)
        .filter((semi) => allowed(semi) && (op.direction === 'settle' ||
          (op.direction === 'rise' ? semi > previous : semi < previous)));
      const cost = (semi: number) => Math.abs(semi - target) +
        (op.direction !== 'settle' && (semi === tonic || semi === last.semi) ? 4 : 0);
      candidates.sort((a, b) => cost(a) - cost(b) || Math.abs(a - last.semi) - Math.abs(b - last.semi));
      if (candidates[0] === undefined) throw new Error('This ending has no candidate in the selected pitch range.');
      const final = candidates[0] === last.semi
        ? { ...last, dur: last.dur * 1.2, at: undefined }
        : changePitch(last, candidates[0]);
      edited = [...region.slice(0, -1), final];
      break;
    }
    case 'stretch':
      edited = region.map((n) => ({ ...n, dur: n.dur * op.factor, restAfter: (n.restAfter ?? 0) * op.factor, at: undefined }));
      break;
    case 'breath':
      edited = [...region.slice(0, -1), { ...last, restAfter: (last.restAfter ?? 0) + op.seconds }];
      break;
    case 'transpose':
      if (region.some((n) => !allowed(n.semi + op.semitones))) throw new Error('This transposition leaves the pitch range or selected palette.');
      edited = region.map((n) => changePitch(n, n.semi + op.semitones));
      break;
    case 'repeat': edited = [...region, ...region.map((n) => ({ ...n, at: undefined }))]; break;
    case 'reverse': edited = [...region].reverse().map((n) => ({ ...n, at: undefined, glide: undefined })); break;
    case 'simplify': edited = region.map((n) => ({ ...n, kan: undefined, glide: undefined, shake: undefined, tremolo: undefined, at: undefined })); break;
  }
  const result = [...notes.slice(0, start), ...edited, ...notes.slice(end)];
  if (result.length > 96 || result.reduce((sum, note) => sum + durationOf(note), 0) > 60)
    throw new Error('Keep a variation within 96 notes and one minute.');
  return result;
}

export interface MusicalProposal {
  title: string;
  operation: MusicalOperation;
  notes: Note[];
}

export function proposeMusic(notes: Note[], selection: MusicalSelection, instruction: string, palette: number[] = []): MusicalProposal[] {
  const command = instruction.toLowerCase().trim();
  let choices: Array<[string, MusicalOperation]>;
  if (/^\/(continue|variation|resolve)$|\bendings?\b/.test(command)) {
    choices = [
      ['Settle toward Sa', { kind: 'ending', direction: 'settle' }],
      ['Lift the ending', { kind: 'ending', direction: 'rise' }],
      ['Let the ending descend', { kind: 'ending', direction: 'fall' }],
    ];
  } else if (/slow|stretch/.test(command)) choices = [['Give the notes more time', { kind: 'stretch', factor: 1.25 }]];
  else if (/breathe|breath|pause/.test(command)) choices = [['Leave more breathing room', { kind: 'breath', seconds: 0.35 }]];
  else if (/repeat/.test(command)) choices = [['Repeat the selection', { kind: 'repeat' }]];
  else if (/reverse/.test(command)) choices = [['Reverse the selection', { kind: 'reverse' }]];
  else if (/simplif/.test(command)) choices = [['Simplify ornaments', { kind: 'simplify' }]];
  else if (/^\/transpose\s+[+-]?\d+$/.test(command)) choices = [['Transpose the selection', { kind: 'transpose', semitones: Number(command.split(/\s+/)[1]) }]];
  else throw new Error('Try “three different endings”, “slow the selection”, “add a breath”, or /transpose -2.');
  const proposals: MusicalProposal[] = [];
  for (const [title, operation] of choices) {
    try {
      const result = transformPhrase(notes, selection, operation, palette);
      if (choices.length > 1 && proposals.some((other) => {
        const a = other.notes[selection.end - 1], b = result[selection.end - 1];
        return a.semi === b.semi && a.dur === b.dur;
      })) continue;
      proposals.push({ title, operation, notes: result });
    } catch (error) {
      if (choices.length === 1) throw error;
    }
  }
  return proposals;
}

export function compareAttempt(target: Note[], attempt: Note[]) {
  // Align note sequences independently of absolute tempo. Gaps keep a missed note
  // from shifting the comparison of every subsequent swara.
  const score = Array.from({ length: target.length + 1 }, (_, i) =>
    Array.from({ length: attempt.length + 1 }, (_, j) => i && j ? 0 : i + j));
  const cost = (a: Note, b: Note) => a.semi === b.semi ? 0 : Math.abs(a.semi - b.semi) <= 2 ? 1 : 1.5;
  for (let i = 1; i <= target.length; i++) {
    for (let j = 1; j <= attempt.length; j++) {
      score[i][j] = Math.min(score[i - 1][j] + 1, score[i][j - 1] + 1,
        score[i - 1][j - 1] + cost(target[i - 1], attempt[j - 1]));
    }
  }
  const rows: { target: Note; heard?: Note; samePitch: boolean }[] = [];
  let i = target.length, j = attempt.length, extra = 0;
  while (i || j) {
    if (i && j && score[i][j] === score[i - 1][j - 1] + cost(target[i - 1], attempt[j - 1])) {
      const a = target[--i], b = attempt[--j];
      rows.push({ target: a, heard: b, samePitch: a.semi === b.semi });
    } else if (i && score[i][j] === score[i - 1][j] + 1) {
      rows.push({ target: target[--i], samePitch: false });
    } else { j--; extra++; }
  }
  return { rows: rows.reverse(), extra };
}
