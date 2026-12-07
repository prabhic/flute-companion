import type { Note } from '../music/companion.ts';
import type { PracticeStyle } from '../music/practice.ts';

export type NoteReview = 'matches' | 'wrong' | 'uncertain';

export interface ArchivedTurn {
  session?: { id: string; startedAt: number };
  noteReviews?: Record<number, { verdict: NoteReview; reviewedAt: number }>;
  id: string;
  timestamp: number;
  saHz: number;
  style: PracticeStyle;
  heard: Note[];
  reply: Note[];
  move: string | null;
  reaction: 'more' | 'different' | null;
  input: Blob | null;
  output: Blob | null;
}

export interface SessionRecording {
  id: string;
  startedAt: number;
  input: Blob;
}

export function groupSessions(turns: ArchivedTurn[], recordings: SessionRecording[] = []) {
  const sessions = new Map<string, { id: string; startedAt: number; approximate: boolean; turns: ArchivedTurn[] }>();
  let earlier: ReturnType<typeof sessions.get>;
  for (const turn of [...turns].sort((a, b) => a.timestamp - b.timestamp)) {
    if (turn.session) {
      earlier = undefined;
      const { id, startedAt } = turn.session;
      const session = sessions.get(id) ?? { id, startedAt, approximate: false, turns: [] };
      session.turns.unshift(turn);
      sessions.set(id, session);
    } else {
      // Older builds stored only turn times. A long break is the best available boundary.
      if (!earlier || turn.timestamp - earlier.turns[0].timestamp > 10 * 60 * 1000) {
        earlier = { id: turn.id, startedAt: turn.timestamp, approximate: true, turns: [] };
        sessions.set(earlier.id, earlier);
      }
      earlier.turns.unshift(turn);
    }
  }
  for (const { id, startedAt } of recordings) {
    if (!sessions.has(id)) sessions.set(id, { id, startedAt, approximate: false, turns: [] });
  }
  return [...sessions.values()].sort((a, b) => b.startedAt - a.startedAt);
}

const STORE = 'turns';
const SESSIONS = 'recordings';

let database: Promise<IDBDatabase> | undefined;
function openArchive() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('echo-flute-flow:archive', 2);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (event.oldVersion < 1) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('timestamp', 'timestamp');
      db.createObjectStore(SESSIONS, { keyPath: 'id' }).createIndex('startedAt', 'startedAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = undefined;
    throw error;
  });
  return database;
}

export async function loadTurns() {
  const db = await openArchive();
  return new Promise<ArchivedTurn[]>((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).index('timestamp').getAll();
    request.onsuccess = () => resolve((request.result as ArchivedTurn[]).reverse().map((turn) => {
      // Older Vary a little turns used the echo label for a one-note change.
      if (turn.style === 'vary' && turn.move === 'echo' && turn.heard.length === turn.reply.length &&
          turn.heard.filter((note, i) => note.semi !== turn.reply[i].semi).length === 1) {
        return { ...turn, move: 'variation' };
      }
      return turn;
    }));
    request.onerror = () => reject(request.error);
  });
}

// Serialize whole-turn updates with oldest-first retention in one transaction.
export async function saveTurn(turn: ArchivedTurn) {
  const db = await openArchive();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    store.put(turn);
    const keys = store.index('timestamp').getAllKeys();
    keys.onsuccess = () => keys.result.slice(0, -48).forEach((key) => store.delete(key));
    tx.oncomplete = () => {
      window.dispatchEvent(new Event(TURN_ARCHIVE_CHANGED));
      resolve();
    };
    tx.onabort = () => reject(tx.error);
  });
}

export async function clearTurns() {
  const db = await openArchive();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE, SESSIONS], 'readwrite');
    tx.objectStore(STORE).clear();
    tx.objectStore(SESSIONS).clear();
    tx.oncomplete = () => {
      window.dispatchEvent(new Event(TURN_ARCHIVE_CHANGED));
      resolve();
    };
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadSessionRecordings() {
  const db = await openArchive();
  return new Promise<SessionRecording[]>((resolve, reject) => {
    const request = db.transaction(SESSIONS).objectStore(SESSIONS).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveSessionRecording(recording: SessionRecording) {
  const db = await openArchive();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SESSIONS, 'readwrite');
    const store = tx.objectStore(SESSIONS);
    store.put(recording);
    const keys = store.index('startedAt').getAllKeys();
    keys.onsuccess = () => keys.result.slice(0, -8).forEach((key) => store.delete(key));
    tx.oncomplete = () => {
      window.dispatchEvent(new Event(TURN_ARCHIVE_CHANGED));
      resolve();
    };
    tx.onabort = () => reject(tx.error);
  });
}

function wavHeader(length: number, channelCount: number, sampleRate: number) {
  const blockAlign = channelCount * 4;
  const bytes = length * blockAlign;
  if (bytes > 0xffffffff - 48) throw new RangeError('Recording exceeds the WAV size limit');
  const buffer = new ArrayBuffer(56);
  const view = new DataView(buffer);
  const label = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  label(0, 'RIFF');
  view.setUint32(4, bytes + 48, true);
  label(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 32, true);
  label(36, 'fact');
  view.setUint32(40, 4, true);
  view.setUint32(44, length, true);
  label(48, 'data');
  view.setUint32(52, bytes, true);
  return buffer;
}

export function encodeSessionWav(chunks: Blob[], sampleRate: number) {
  const frames = chunks.reduce((sum, chunk) => sum + chunk.size / 4, 0);
  return new Blob([wavHeader(frames, 1, sampleRate), ...chunks], { type: 'audio/wav' });
}

/** Interleaved IEEE Float32 WAV preserves the samples supplied by Web Audio. */
export function encodeWav(channels: Float32Array[], sampleRate: number) {
  const length = channels[0].length;
  const blockAlign = channels.length * 4;
  const buffer = new ArrayBuffer(length * blockAlign);
  const view = new DataView(buffer);
  for (let i = 0; i < length; i++) {
    for (let channel = 0; channel < channels.length; channel++) {
      view.setFloat32(i * blockAlign + channel * 4, channels[channel][i], true);
    }
  }
  return new Blob([wavHeader(length, channels.length, sampleRate), buffer], { type: 'audio/wav' });
}

export function updateTurn(id: string, patch: Partial<Pick<ArchivedTurn, 'output' | 'reaction'>>) {
  return editTurn(id, (turn) => ({ ...turn, ...patch }));
}

export function reviewHeardNote(id: string, index: number, verdict: NoteReview | '') {
  return editTurn(id, (turn) => {
    if (!turn.heard[index]) return turn;
    const noteReviews = { ...turn.noteReviews };
    if (verdict) noteReviews[index] = { verdict, reviewedAt: Date.now() };
    else delete noteReviews[index];
    return { ...turn, noteReviews };
  });
}

async function editTurn(id: string, edit: (turn: ArchivedTurn) => ArchivedTurn) {
  const db = await openArchive();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put(edit(request.result));
    };
    tx.oncomplete = () => {
      window.dispatchEvent(new Event(TURN_ARCHIVE_CHANGED));
      resolve();
    };
    tx.onabort = () => reject(tx.error);
  });
}

export const TURN_ARCHIVE_CHANGED = 'echo:archive-changed';

/** Accumulate raw worklet hops for a single opt-in microphone recording. */
export function createSessionWavWriter(recording: Omit<SessionRecording, 'input'>, sampleRate: number) {
  const chunks: Blob[] = [];
  let batch = new Float32Array(256 * 1024);
  let written = 0;
  const flush = () => {
    if (!written) return;
    chunks.push(new Blob([batch.subarray(0, written)]));
    written = 0;
  };
  return {
    append(samples: Float32Array) {
      if (written + samples.length > batch.length) flush();
      batch.set(samples, written);
      written += samples.length;
    },
    async save() {
      flush();
      if (!chunks.length) return;
      const input = encodeSessionWav(chunks, sampleRate);
      chunks.length = 0;
      batch = new Float32Array(0);
      await saveSessionRecording({ ...recording, input });
    },
  };
}
