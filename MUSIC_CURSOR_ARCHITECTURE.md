# Music Cursor architecture

## Existing implementation

The capture worklet supplies clocked PCM to the companion. The pitch pipeline
estimates voiced frames and `segmentNotes` derives Sa-relative events with
durations, breath, ornament and expression fields. Evolution uses mirror,
turn, tail and recall with separate recurrence and preference memory. Web Audio
renders literal recordings, recording segments or synthesized responses. The
desktop archive stores recent turns and session WAVs, and ACP supplies optional
background reflection.

## Explore and Practice

Explore explicitly imports the latest completed phrase. It snapshots original
PCM, approximate pitch frames and symbolic events with source-relative onset
times and the recorded tonic. Waveform and contour share a seconds axis;
dragging selects whole intersecting note-and-breath events. The original
version is retained when accepting edits and is always available for playback.

A version stores its parent, selected region, operation and resulting notes.
Undo and redo move the active version pointer. Restoring an older version and
accepting an edit creates a branch. Save stores the entire project in a dedicated
IndexedDB database. Original PCM, versions and up to eight attempts are saved
only through Save phrase. The existing desktop turn archive has its own policy.

Preview uses the companion's AudioContext while the live microphone is idle.
Literal playback uses the full musical capture with its terminal wait trimmed.
At normal speed a changed version can reuse the original acoustic opening
up to the first edited onset. The edited remainder uses synthesis. Slower
practice uses the symbolic render. This keeps pitch and timing changes
predictable while acoustic time stretching is evaluated.

Practice uses the established capture and tuning path for a single attempt.
The result is routed back to Explore before flute commands, musical memory
updates or an automatic response. Sequence alignment exposes estimated swara
and duration differences without a grade. Its display is relative to Sa.

`src/music/musicCursor.ts` owns pure edits and alignment.
`src/audio/musicCursorPlayback.ts` schedules audition.
`src/audio/musicCursorStore.ts` owns local persistence.
`src/components/MusicCursor.tsx` owns workspace interaction.
See [Strudel research](docs/research/STRUDEL_RESEARCH.md) for the engine decision.
