# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Essential Commands
- `npm run dev` - Start development server on port 5180 with hot reload
- `npm run build` - Build for production
- `npm run build:dev` - Build in development mode
- `npm run lint` - Run ESLint to check code quality
- `npm run preview` - Preview production build locally

### Environment Setup
- Uses **Node.js with npm** for package management (not Bun, despite bun.lockb presence)
- Development server runs on `localhost:5180` with IPv6 support (`::`)
- Microphone access requires localhost or HTTPS for browser security

## Accepted direction (18 November 2026)

Read `docs/COMPANION_ANCHOR.md`. **Play together** is the default: reciprocal musical discovery,
not a prescribed syllabus. Theory supplies possibilities; the player's material and explicit
preferences shape our shared vocabulary. `src/music/evolution.ts` owns bounded motif memory,
preference adaptation and constrained actions. Agent reflection is optional and asynchronous;
see `docs/AGENT_REFLECTION.md`. A model proposal is not an observation or a tool to rewrite code.
The earlier research audit's teacher-led priority is superseded by this user clarification.

## Architecture Overview

A **bansuri companion** (see `VISION.md`) listens to a phrase and responds. The default
**Play together** path reflects the player's material, tries small transformations, and
remembers motifs and explicit preferences across sessions. Eligible echoes use the player's
recorded sound. Guided offers and imitation matching are opt-in. Engineering observes the
same running audio path. Agent reflection is an optional background ACP connection.

Engineering and Stage share the centered play-mode selector. Stage hides the app
header, Engineering title, and session controls for recording. Use Escape or the
close button to restore the Engineering controls. In Stage view the center
starts, cancels, or stops microphone capture.

The desktop Agent Control archives completed flute turns as note logs and Float32 WAVs.
It can send selected symbolic context to an ACP agent and audition its suggestions locally.
See `docs/DESKTOP_AGENT_CONTROL.md` for data retention, adapter setup, and the review loop.

### Expert skills (load before working in that area)
`.claude/skills/` holds project skills — use them:
- `bansuri-raga-teaching` — raga data, sargam, just intonation, ornaments, pedagogy
- `realtime-pitch-dsp` — YIN, phrase gating, segmentation, mic/feedback rules
- `breath-expression-analysis` — HOW a note is blown: strength, breath pulses, accent, swell/fade,
  tremolo vs andolan, airy tone, lip shading. On bansuri the mouth is the instrument — never
  drop loudness or merge same-swara notes without checking this skill.
- `flute-sound-synthesis` — breathy voice, meend/kan playback, tanpura, reverb
- `musical-companion-dialogue` — response moves, raga emergence, whispers
- `calm-practice-ux` — orb-centred, metric-free UI and copy
- `musical-companion-evaluation` — listening/playback fidelity and teaching reviews using
  real recordings, teacher annotations, uncertainty and learner outcomes; see
  `docs/research/companion-intelligence-review.md` for the initial audit and improvement plan
- `rhythm-companion` — beat mode: stroke onsets (tabla, table, anything), grid/cycle inference,
  tabla replies (echo/fill/roll/answer/tihai) that land on the player's own sam

### Flow
```
mic → capture worklet (audio thread, 2048/1024 hop, audio-clock time)
    → rms + yin() → flute-range gate (≥ −700¢; drone can't trigger) → frames {cents, db, air}
    → phrase recorded + (2s without a detected tone by default) segmentNotes() (pitch + breath expression, note `at`)
    → matchRaga() → composeResponse() (echo/extend/answer/ornament/pakad/breath/lead)
    → playOwnVoice() for mirrored notes + playPhrase() synth for the rest
      (mic muted until reply + reverb tail; Rest fades out and clears timers)
```

In Settings, Pause before reply accepts 300–60,000 ms in 1 ms increments and
persists on this device. The flute capture limit adds the configured pause to
the 12-second base budget so the default limit cannot preempt a long pause
setting. Ultra can adjust the base budget for the current run. Input is still
gated during replies and their tail.

### Files
```
src/music/swara.ts      sargam labels, just ratios, bansuri keys (pure)
src/music/ragas.ts      7 beginner ragas, matchRaga, histogram (pure)
src/music/evolution.ts  evolveTurn: shared motifs, explicit preferences, constrained agent proposals
src/music/companion.ts  composeResponse: echo/extend/answer/ornament/pakad (pure, seeded rng)
src/music/rhythm.ts     beat mode: toBeat (grid + cycle), respondBeat, nextSam (pure)
src/music/check.ts      runnable self-check for all pure code → `npm run check`
src/audio/pitch.ts      yin(), rms() (pure)
src/audio/pipeline.ts   Tuning + analyseWindow() (live gate→YIN→voicing) + replay() of a captured phrase (pure)
src/audio/phrase.ts     segmentNotes(): notes + meend + breath expression (pure)
src/audio/onset.ts      detectOnsets(): stroke onsets + low/high class (pure)
src/audio/voice.ts      Web Audio: output bus + reverb, playPhrase(), playOwnVoice(), playBeat(), startDrone()
public/capture.worklet.js  audio-thread capture (served as a file: worklets can't load data: URLs)
src/components/UltraEngineering.tsx  ?ultra: per-block algorithms, edge payloads, tunable params, baseline-vs-tuned replay
src/components/HeardPanel.tsx  hidden "What I heard" view (?heard or H) + fixture export
fixtures/               real-playing fixtures; npm run check fails if analysis disagrees
src/hooks/useCompanion.ts  the listen → respond state machine (loop state in refs!)
src/components/Companion.tsx  the whole UI
```

### Rules
- Pure modules in `src/music` and `src/audio/{pitch,phrase,onset,pipeline}.ts` use relative `.ts` imports
  so `npm run check` runs them in Node without a bundler. Keep them free of DOM/Web Audio.
- Analysis runs in `onWindow` (called by the worklet), never a rAF loop. Its state lives in
  the `s` ref in `useCompanion`, never React state.
- **Thresholds are tuned against `fixtures/`, not synthetic tests.** Each skill has a
  "Validation status" table: update it when real evidence arrives, and don't present a guess
  as fact.
- One AudioContext for mic and output; create/resume it inside a click handler.
- `raga-server/` + `raga-models/` (Carnatic deep model) are **not wired in**: the model
  expects 5000-token tonic-normalised sequences from long recordings, not live phrases.

## Commands
- `npm run dev` (port 5180) · `npm run build` · `npm run lint` · `npm run check`
- Node + npm (not Bun). Mic requires localhost or HTTPS.
- TS is relaxed (`strict: false`); path alias `@/*` → `src/*`.

## Not done yet (from the review)
- **Tala**: beat mode is call-and-response only (Drum button). No theka under the flute, no
  playing *along* while you play (needs echo cancellation), low/high split untested on real strokes.
- **Authentic dhuns**: lead phrases come from pakad fragments and scale walks; real tunes
  need a bansuri teacher's input, not invention.
- **Pitch correction without time change** (PSOLA / phase vocoder) for own-voice echoes.
- **Hearing while the companion plays** (turn-taking is strict; needs echo cancellation).
- Never tested on a real bansuri, iOS/Safari, or listened to by a musician.

## Remembered practice path

`src/music/practice.ts` owns optional **Guided practice**: two free echoes, a short
Sa-relative offer, two recognized imitations on separate offers before advancing. Missed
phrases replay more slowly, then give way to free play without advancing. Per-raga progress
is validated and persisted in journey memory. Discover together moves through existing
ragas; an explicitly chosen raga stays selected. These are note-familiarity exercises, not
claims of complete raga grammar or mastery.

**Echo me** preserves the entire phrase. **Small variation** changes one note by at most two
semitones and favors the surrounding contour. **Raga palette** is a distinct experimental
response: it maps detected pitches to a selected or suggested raga note set, then may turn one
nearby scale degree while preserving phrase timing and breath. It models a note set, not full
raga grammar or a verified raga identification. These styles override random dialogue moves.
**You lead**, replay, and slower synthesized replay do not count as learning attempts.
`restAfter` preserves breath gaps in synthesized replies; synthesis returns actual note start
times to synchronize the ribbon.

Run `npm run typecheck`, `npm run check`, `npm run lint`, and `npm run build`. With the dev
server running, `npm run check:browser` checks a synthetic microphone through the real
AudioWorklet (requires Playwright Chromium or CHROME_PATH). No real flute has been validated.
