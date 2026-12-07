import assert from 'node:assert/strict';
import { compareAttempt, noteSelection, parseMusicalOperation, proposeMusic, transformPhrase } from './musicCursor.ts';

const phrase = [0, 2, 4, 7, 4].map((semi, i) => ({
  semi, at: i * 0.9, dur: 0.7, restAfter: 0.2, dyn: 0.4,
}));
const before = structuredClone(phrase);
const selection = { start: 3, end: 5 };
assert.deepEqual(noteSelection(phrase, 2.8, 4.4), selection);
const endings = proposeMusic(phrase, selection, 'give me three different endings');
assert.equal(endings.length, 3);
assert.equal(new Set(endings.map((proposal) => proposal.notes.at(-1)?.semi)).size, 3);
for (const ending of endings) {
  assert.deepEqual(ending.notes.slice(0, 4), phrase.slice(0, 4));
  assert.deepEqual(ending.notes, transformPhrase(phrase, selection, ending.operation));
}
assert.deepEqual(phrase, before);
assert.equal(parseMusicalOperation({ kind: 'stretch', factor: Infinity }), null);
assert.equal(parseMusicalOperation({ kind: 'execute', command: 'ignored' }), null);
assert.throws(() => transformPhrase(phrase, { start: -1, end: 2 }, { kind: 'repeat' }));
assert.throws(() => transformPhrase(phrase, selection, { kind: 'transpose', semitones: 1 }, [0, 2, 4, 7, 9]));
assert.equal(transformPhrase(phrase, selection, { kind: 'breath', seconds: 0.4 })[4].restAfter?.toFixed(1), '0.6');
const aligned = compareAttempt(phrase, [phrase[0], ...phrase.slice(2)]);
assert.deepEqual(aligned.rows.map((row) => row.samePitch), [true, false, true, true, true]);
console.log('✓ Music Cursor: scoped deterministic proposals, constraints, immutability and attempt alignment');
