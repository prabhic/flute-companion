import type { Frame } from '../audio/phrase.ts';
import type { Note } from './companion.ts';
import type { PracticeStyle } from './practice.ts';

/** Require more than a single voiced window before trusting a weak transcription. */
export function routeCapturedPhrase(
  style: PracticeStyle, notes: Note[], frames: Frame[], hasRecording: boolean,
): 'respond' | 'recorded-fallback' | 'skip' {
  if (style === 'echo' || notes.reduce((duration, note) => duration + note.dur, 0) >= 0.25) return 'respond';
  if (style === 'evolve' && hasRecording && frames.some((frame, i) =>
    frame.cents !== null && i > 0 && frames[i - 1].cents !== null)) {
    return 'recorded-fallback';
  }
  return 'skip';
}
