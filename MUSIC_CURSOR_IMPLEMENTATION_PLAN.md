# Music Cursor implementation plan

## First milestone

1. Open Companion and play a five-to-ten-second flute idea. Pause naturally.
2. Open Explore, choose Use latest phrase, then rest the microphone for preview.
3. Drag over the ending or use Ending. Press Command or Ctrl + K.
4. Ask for three different endings. Audition each and compare with the original.
5. Accept a variation, undo, redo, and save it on the device.
6. Choose Learn This Variation. Listen at a comfortable speed, then record and
   replay an attempt. Compare the detected sequence and durations by ear.

The independent transformation suite runs with `npm run check`. The synthetic
microphone workflow runs with `node scripts/check-music-cursor.mjs` against the
dev server, using `CHROME_PATH` when needed. Real flute validation should cover
ornaments, breathy attacks, speaker leakage and altered endings whose acoustic
and synthesized regions meet.

## Next increments

- Add acoustic crossfade evaluation, selected-region replay and event corrections.
- Compare two arbitrary versions and accept individual changes from a proposal.
- Preserve exact continuous contours for a corrected event and align attempts
  by pitch trajectory and phrasing, including breath placement.
- Ask the player about one difficult transition across several recordings before
  carrying a practice hypothesis into future companion turns.
- Add composition sequences and an instrument-specific render and detection
  profile when a second instrument provides a concrete test case.
- Evaluate hands-free entry points that keep the spontaneous companion available.
