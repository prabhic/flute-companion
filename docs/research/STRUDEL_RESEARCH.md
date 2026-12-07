# Strudel and TidalCycles for Music Cursor

Music Cursor should borrow time queries and composable transformations from
Strudel and TidalCycles. The first milestone can use a small, native operation
engine on the app's existing `Note` representation. Neither runtime is required
for that workflow.

## What carries over

| Topic | What the projects offer | Fit for Music Cursor |
| --- | --- | --- |
| Pattern algebra and composition | Strudel patterns describe events over time as functions. Tidal composes patterns by intersecting event spans or choosing which side supplies the event structure. [Strudel pattern model](https://strudel.cc/technical-manual/patterns/) · [Tidal pattern structure](https://tidalcycles.org/docs/reference/pattern_structure/) | Make scope and timing ownership explicit. A pitch change can retain the source note's durations and rests. A timing edit should declare its boundary and report any downstream shift. |
| Time-based queries | Strudel's `queryArc` returns events within the requested interval. The scheduler can query overlapping time windows as a pattern changes. [Pattern internals](https://strudel.cc/technical-manual/internals/) · [REPL scheduler](https://strudel.cc/technical-manual/repl/) | Use a finite, half-open time range in seconds against the recorded phrase, then select intersecting events. Keep source offsets in seconds and convert to the audio clock only during preview. |
| Variation | Tidal's mini-notation can repeat, slow, choose alternatives, add rests, and stack patterns. [Tidal mini-notation](https://tidalcycles.org/docs/reference/mini_notation/) | Represent a variation with validation-friendly operation records. For example, a repeat has a count and a selected range. Record any seed when a future operation uses randomness. |
| Microtonal frequencies | Strudel accepts frequency controls and offers experimental xenharmonic mappings from scale steps or ratios. [Frequency controls](https://strudel.cc/understand/pitch/) · [Xenharmonic functions](https://strudel.cc/learn/xen/) | Keep the existing tonic, swara, measured offsets, and pitch contour. A tuning map could produce frequencies later. This leaves ornament and transition evidence in the original recording and analyzed frames. |
| Serialization | Tidal parses a compact notation into pattern functions. Strudel's REPL can share editable source through an encoded URL. [Tidal mini-notation](https://tidalcycles.org/docs/reference/mini_notation/) · [Strudel sharing and embedding](https://strudel.cc/technical-manual/project-start/) | Save the versioned edit list and source reference as data. This supports previews, undo and comparable histories without evaluating user or agent code. |
| Live editing and rendering | Strudel has a scheduler and several output packages, including Web Audio and OSC. [REPL scheduler](https://strudel.cc/technical-manual/repl/) · [Output packages](https://strudel.cc/technical-manual/packages/) | Test changes by rendering a proposal against the existing audio backend. A cycle scheduler is a candidate for later looping and accompaniment. |

## Existing path and boundary

`Note` already provides seconds-based duration and breath spacing, tonic-relative
pitch, expression, and an optional recording onset. Frames provide time-stamped
pitch and energy observations. Retain the source waveform, frame trace and note
observation together. Apply operations to a derived note timeline and preserve
links from edited events back to recorded intervals. This lets a visual diff
distinguish pitch, duration and breath changes from uncertain or unvoiced
source regions. [Note model](../../src/music/companion.ts) ·
[Frame model](../../src/audio/phrase.ts)

For preview, the existing renderer can play the original PCM, reuse recorded
segments, or render a symbolic phrase. Segment pitch shift currently changes
duration along with frequency, so a rendered preview that promises both
acoustic timbre and unchanged timing needs further audio work. Keep the render
choice visible. The operation engine remains independent of the scheduler,
provider and preview renderer. [Audio playback](../../src/audio/voice.ts)

## Dependency decision

A direct Strudel integration could be valuable once the app needs repeating
or layered patterns evaluated over time while playback continues. It would
bring a cycle-based pattern language and schedulable controls. It would also
require an adapter for seconds-based recordings, the existing playback
clock and the app's edit history. Tidal's reference examples connect to
SuperDirt, adding a runtime boundary for the desktop workflow.
[Strudel REPL scheduler](https://strudel.cc/technical-manual/repl/) ·
[Tidal output examples](https://tidalcycles.org/docs/reference/patterns/)

Strudel's integration guide identifies AGPL-3.0 and describes source-sharing
conditions for published or distributed integrations. The Tidal repository
contains the GPLv3 license text. Evaluate the exact packages and versions,
distribution model, and license compatibility before embedding either runtime.
[Strudel integration license](https://strudel.cc/technical-manual/project-start/#respect-the-license) ·
[Tidal license](https://github.com/tidalcycles/Tidal/blob/main/LICENSE)

Start with a finite event sequence, scoped deterministic operations, and the
current Web Audio renderer. Revisit an optional adapter when a real flute
session calls for overlapping parts or live accompaniment that the native
engine would otherwise have to implement. Test the candidate with rubato,
breathing room, microtonal transitions, reproducibility, and switching back to
uninterrupted Companion playback.
