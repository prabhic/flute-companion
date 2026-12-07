# Musical transformations

Operations are deterministic, serializable values with a half-open note
selection. The user can select via a drag on the recording, an individual
swara, a shift-click range, or the All and Ending shortcuts.

| Operation | Parameters | Effect |
| --- | --- | --- |
| Ending | settle, rise, fall | Change the final selected note or hold it longer when it already lands on the target |
| Stretch | factor between 0.6 and 2 | Scale note durations and following breath gaps in the selection |
| Breath | seconds between 0 and 2 | Add space after the final selected note |
| Transpose | signed integer semitones through one octave | Shift selected pitches, clearing stale pitch ornaments and source linkage where changed |
| Repeat | none | Append a copy of the region inside its selection |
| Reverse | none | Reverse the selected note order and clear direction-dependent glides |
| Simplify | none | Remove selected ornament and modulation flags |

The existing pitch palette restricts candidate pitches when the player selected
a raga. It represents pitch membership. Raga grammar, exact contour editing
and pitch-independent acoustic time stretching remain future work. Edits are
bounded to 96 events and one minute. Offline instructions include “three
different endings”, “slow the selection”, “add a breath”, “repeat”, and
`/transpose -2`. An unusual selection or restrictive palette can yield fewer
than three different endings.

The visual comparison shows detected swaras, changed duration, and changed
breath spacing. Structural edits use positional comparison. Use audition to
judge the musical effect. Accept creates a new version while retaining the
original PCM.
