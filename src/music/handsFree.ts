import type { Note } from './companion.ts';

export type HandsFreeCommand = 'again' | 'variation' | 'bhupali';

// Three short notes introduce the request. Hold the final note to confirm it.
export function fluteCommand(notes: Note[]): HandsFreeCommand | null {
  if (notes.length !== 4) return null;
  const [sa, pa, ga, ending] = notes;
  if (sa.semi !== 0 || pa.semi !== 7 || ga.semi !== 4 ||
      notes.slice(0, 3).some(n => n.dur < 0.12 || n.dur > 0.45 || (n.restAfter ?? 0) > 0.25) ||
      ending.dur < 0.65 || ending.dur > 1.6) return null;
  return ending.semi === 0 ? 'again' : ending.semi === 2 ? 'variation' : ending.semi === -3 ? 'bhupali' : null;
}

export function voiceCommand(transcript: string): HandsFreeCommand | null {
  const words = transcript.toLowerCase().replace(/[^a-z\s]/g, '').trim().replace(/\s+/g, ' ');
  if (/^echo (again|play that again)$/.test(words)) return 'again';
  if (/^echo (vary|try a small variation)$/.test(words)) return 'variation';
  if (/^echo (play )?(bhupali|bhoopali|bhoop|bhopali)$/.test(words)) return 'bhupali';
  return null;
}
