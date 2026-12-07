import { playOwnVoice, playPhrase, playRecording } from './voice';
import type { Note } from '../music/companion';
import type { MusicalSource } from '../music/musicCursor';

export function renderMusicalVersion(
  ctx: AudioContext, dry: AudioNode, out: AudioNode, source: MusicalSource, notes: Note[] | null, speed: number,
) {
  const buffer = ctx.createBuffer(1, source.pcm.length, source.sampleRate);
  buffer.getChannelData(0).set(source.pcm);
  const rec = { buffer, t0: 0, echoDuration: source.audibleSeconds };
  if (!notes) return playRecording(ctx, dry, rec);

  const changed = notes.findIndex((note, i) => {
    const original = source.notes[i];
    return !original || note.at === undefined || note.at !== original.at ||
      note.semi !== original.semi || note.dur !== original.dur ||
      note.restAfter !== original.restAfter;
  });
  const prefix = changed === -1 ? notes.length : changed;
  if (speed === 1 && prefix === notes.length && notes.length === source.notes.length)
    return playRecording(ctx, dry, rec);

  const boundary = speed === 1 && prefix > 0 ? source.notes[prefix]?.at : undefined;
  const start = ctx.currentTime + 0.12;
  const acoustic = boundary && boundary > 0
    ? playOwnVoice(ctx, dry, rec, [{ from: 0, to: boundary, shift: 0 }], start)
    : null;
  const generated = (acoustic ? notes.slice(prefix) : notes).map((note) => ({
    ...note, dur: note.dur / speed, restAfter: (note.restAfter ?? 0) / speed,
  }));
  const synth = playPhrase(ctx, out, generated, source.saHz, acoustic?.end ?? start);
  return { end: synth.end, stop: () => { acoustic?.stop(); synth.stop(); } };
}
