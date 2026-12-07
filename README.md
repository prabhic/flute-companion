# Flute Companion

**Vision:** develop a shared musical language through play. Read [our anchor](docs/COMPANION_ANCHOR.md).

## Desktop Agent Control

After installing dependencies, run `npm run desktop`. The desktop app saves recent
flute turns as local WAVs with exportable note logs. Open **Agent Control** to replay
a turn, ask a connected ACP agent about it, or save an app or skill proposal.
See [Desktop Agent Control](docs/DESKTOP_AGENT_CONTROL.md) for setup and recording details.

## Play

```sh
npm ci
npm run dev
```

Open http://localhost:5180 (microphone access needs localhost or HTTPS). Choose **Begin**,
allow your microphone, and hold a comfortable home note until the companion finds your tuning. Let it
rest, then play a short phrase. A pause of about a breath ends your turn.

- **Play together** (default) reflects your phrases, remembers recurring motifs, and tries small
  variations. **More like this** and **Another direction** change future gesture preferences.
  No required imitation; note names are optional in Settings.
- **Echo me** returns your notes, timing and breath. By default it uses your own recording.
- **Small variation** keeps your phrase and changes one note. Listen for the little turn.
- **Guided practice** begins by echoing you, then offers small phrases to repeat. It revisits
  each phrase before adding another note. If a phrase isn't heard back, it slows down;
  after a few attempts it returns to free play and revisits the same material later.
- **You lead** asks for the current practice phrase; **Play it again** repeats the last reply.
  **Again, slower** plays it on the companion's synthesized flute without lowering pitch.
- **Rest** ends the exchange, fades playback and the drone, and releases the microphone.

In Guided practice, **Discover together** starts with Bhupali and gradually explores the
existing raga collection. Choosing a particular raga keeps practice there. Phrase familiarity,
Sa, and settings are remembered on this device. Settings includes **Forget our history**.
In the browser, audio recordings are temporary in-memory buffers.
Headphones help, especially with the optional tanpura. The Drum control retains the separate
rhythm call-and-response mode.

Choose **Engineering** in the header (or open `/?engineering`) to watch the real audio
pipeline while you play. Switching between Companion and Engineering keeps the same
microphone and playback session. The view remembers your choice on this device.

- Six inspectable stages show capture, pitch/breath or stroke analysis, phrase segmentation,
  musical response, voice rendering and output. Click a stage for its implementation details.
- Microphone and final-mix waveforms, a six-second pitch trail, note sequences and a bounded
  event trace come from actual audio samples and engine events. Silent input stays flat.
- Replies distinguish your recorded sound, flute synthesis, hybrid replies and percussion.
  The feedback guard shows when input analysis is paused and when it will reopen.
- **Stage view** removes the explanatory panels for filming; **Fullscreen** expands the
  app. Escape leaves Stage view. Use your screen recorder to capture the performance.

Instrumentation is observational: the worklet still drives analysis on audio-clock time.
The visual scopes render separately; UI telemetry samples at 12.5 Hz only while Engineering
is mounted. The output analyser taps the master bus in parallel and never changes its gain.
Audio runs through local DSP and musical rules. Optional [agent reflection](docs/AGENT_REFLECTION.md)
can propose a later musical gesture; its latency is separate from local processing time.

## How it works

`AudioWorklet → YIN pitch / breath analysis → phrase segmentation → musical response → Web Audio`

The microphone is gated during the reply and its tail so the companion does not answer
itself. `src/music/evolution.ts` owns shared motif memory and explicit preference adaptation.
`src/music/practice.ts` owns the remembered note-by-note practice path; only a
recognized imitation advances it. Matching checks pitch-class order and relative note
lengths, allowing a slower tempo and octave slips. `src/music/companion.ts` owns mirroring,
small variations and freer musical answers. The hook coordinates microphone, memory and turns.

## Verify

Use Node 22.6+ for the pure TypeScript checks.

```sh
npm run check
npm run check:agent
npm run typecheck
npm run lint
npm run build
```

For browser regression checks, start the dev server, then:

```sh
npx playwright install chromium
npm run check:browser
```

Alternatively set `CHROME_PATH` to an installed Chrome executable. `APP_URL` overrides the
local test URL. The browser checks supply synthetic microphone audio through a real Web Audio
graph and capture worklet: tuning, echo, replay, slower playback, learning, persistence,
permission cancellation/recovery, Rest, and mobile overflow. They never request a real mic.
They also check Engineering input/output telemetry, recorded versus synthesized replies,
switching views during playback, Stage view at 1440×900, view persistence and 375px layout.

For real-playing evidence, open `/?heard` and follow [fixtures/README.md](fixtures/README.md).

## Current limits

This is a **turn-taking duet**, not simultaneous listening and accompaniment. Full duplex
playing needs echo cancellation designed for music. Raga exercises currently model note sets
and short fragments of the existing pakad data, not full raga grammar or mastery. That data
and the teaching sequence still need a bansuri teacher's review. Imitation tolerances and DSP
thresholds have synthetic coverage; there are no real bansuri fixtures yet. Safari/iOS and
musical sound quality still need hands-on validation. Own-recording pitch changes also change
duration slightly; slower replay uses synthesis to avoid that pitch/time coupling.
