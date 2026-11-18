# Building a convincing bansuri companion

> Direction update, 18 November 2026: the user clarified reciprocal discovery through play as the core. The teacher-led priority below is superseded by [the companion anchor](../COMPANION_ANCHOR.md). Implementation findings remain relevant; this is a historical review.

Reviewed 2026-11-17. Scope: code and product-vision audit plus primary-source research. No user performance audio was supplied for this review; causes of the reported listening/playback mismatch remain hypotheses until A/B listening. No application behavior was changed during this review.

## Recommendation

Build a high-fidelity musical ear and a teacher-designed response loop first, then add a conversational AI coach. The strongest small team is an applied music information retrieval (MIR) / real-time DSP engineer working with a practicing Hindustani bansuri teacher. Treat expert performance, teaching, audio engineering and language-model integration as different competencies.

## Findings in the current implementation

| Evidence | Consequence / gap | Next discriminating experiment |
|---|---|---|
| `fixtures/` contains its README but no real-playing fixtures. Current README describes synthetic browser coverage. | Engineering correctness is covered better than actual bansuri fidelity. We cannot identify the user's particular failure from code alone. | Capture 20 short, locally exported audio examples, annotated by player and teacher, including the exact phrases that disappointed the user. |
| `audio/pipeline.ts` runs RMS, adaptive gates and YIN; low-clarity or low-range frames are discarded. `air` is 1 − periodicity clarity. | Breath/noise, room effects, quiet notes, harmonics and transitions can affect detection. `air` is a proxy, not a validated breath-quality diagnosis. | Compare raw audio against frame pitch, gate decisions and human boundaries before tuning segmentation. Include speaker/drone trials separately. |
| `audio/phrase.ts` reduces frames to median note pitch, duration and a handful of expression values. Short fragments are discarded; meend is a flag; bend is a per-note estimate. | Continuous ornaments and very fast touches can lose detail before generation. | Preserve continuous cents and amplitude curves with confidence; compare contour reconstruction with the original, especially meend and repeated same-note attacks. |
| `audio/voice.ts:playOwnVoice` normalizes peak gain, slices audio, fades joins/endings and uses playbackRate for pitch shifts. The output bus adds reverb. | Even own-sound replies are processed; moved pitches change duration. Relative within-phrase dynamics may survive, while absolute loudness across phrases changes. | Add a diagnostic dry, unmodified full-phrase replay and level-matched A/B against the processed reply. Separate recording, segmentation, gain and rendering defects. |
| `useCompanion.ts:soundReply` permits own recordings only for eligible moves at normal speed; slower replay is synthesized. `playPhrase` reconstructs notes with oscillator harmonics, filtered noise, fixed gesture envelopes and just-ratio targets. | A slow teaching example can have a different voice, pitch contour and articulation from the player's performance. | Compare tempo-independent time stretching with synthesis and teacher recordings on identical phrases. Retain a bypass for literal echo. |
| `music/practice.ts:caughtPhrase` requires equal note counts, matching pitch-class order and relative duration tolerances. Register is deliberately ignored. | Extra/missed segmentation can reject a good imitation; intonation, actual register, rest timing, breath trajectory and ornament quality are not independently diagnosed. | Align phrases with constrained sequence alignment / dynamic time warping, preserving a penalty for missing/extra notes. Produce separate evidence for each teaching dimension; abstain when the input is unreliable. |
| `practice.ts:lessons` uses note introductions and pakad fragments; progress advances after two recognized imitations on separate offers. Misses mainly produce slower replay. | There is adaptation, but little diagnosis of *why* the learner struggled. This is note familiarity, not validated raga mastery or technique instruction. | Teacher authors a small lesson bank with prerequisites, demonstrations, common difficulties, easier variants and revisit criteria; evaluate a single skill end to end. |
| `music/ragas.ts` and response rules use note sets/histograms and limited phrases. Local musical skills explicitly request teacher review of pakad and grammar. | Knowing allowed notes does not establish characteristic movement, ornament placement or raga identity. | Start with one teacher-reviewed raga and phrase vocabulary. Retrieve approved phrase demonstrations before attempting unconstrained generation. |
| Input analysis is gated during replies. Phrase-ending defaults include 0.7 s of quiet; scheduling adds lead-in; synthesis and feedback protection include release/tail time. | It is a turn-taking exchange; gestures during its reply are not interpreted. Fast computation alone will not make it feel conversational. | Measure time from last intended note to audible reply and from reply ending to listening reopening. Adapt breath boundaries, then prototype headphone-first interruption separately. |
| `audio/pipeline.ts:replay` chooses a seeded free response with the top raga candidate; live use can choose `practiceTurn`, Echo or Vary. | Debug response replay is not necessarily the exact live teaching decision. | Export the actual live settings, selected response, offer/practice state and input capture when diagnosing a teaching failure. |
| `raga-server/app.py:preprocess_audio_features` uses simplified vocabulary scaling/repetition and random tokens on failure; this server is not the live browser intelligence. | Wiring it in does not create a valid trained inference pipeline. | Reproduce the model's original feature contract and evaluation independently before integration. Do not silently return random predictions. |

## What intelligence should feel like

Example product target, not a diagnosis of this user's playing: the player attempts a glide; the app locates the relevant passage, indicates uncertainty if necessary, plays a teacher-approved slower example, asks for just that transition, and remembers to revisit it. The learner hears one meaningful difference. The app can answer “why did you change that?” by referencing its actual action and the matching evidence.

Maintain an internal learner model for intonation, rhythm, breath continuity, articulation, ornaments, phrase memory, preferred pace and uncertainty. Keep numerical scoring out of the ordinary Companion interface. Correction must respect expressive choices and the selected teaching objective; do not automatically snap intentional raga inflection to a universal tuning grid.

## Architecture to grow toward

Local AudioWorklet → pitch/amplitude/onset trajectories + uncertainty → phrase alignment and musical interpretation → learner state → teacher-approved exercise/response selection → recorded example or controllable audio renderer.

A conversational model sits alongside this loop. It receives structured, timestamped observations, the current goal and approved teaching material. Tools can replay a passage, slow an example, select an easier exercise, explain one change and request another attempt. A validator checks permitted notes/range, exercise identity and evidence for the feedback before execution. Audio scheduling remains local; model/network delays need a predictable fallback. Keys stay server-side. Uploading user recordings should be an explicit product choice with retention controls.

Voice interfaces support conversation and tool calling, but their documentation is not evidence of accurate bansuri grading. Evaluate raw-audio multimodal assessment on held-out teacher labels before granting it authority. [OpenAI realtime conversation documentation](https://developers.openai.com/api/docs/guides/realtime-conversations).

## Ordered development plan

These are proposed milestones, not delivery estimates or achieved quality targets.

1. **Trustworthy mirror.** Add optional local export of original audio, analysis, actual response and rendered audio; add literal dry replay. Record 20 diagnostic examples with the user and teacher. Extend to multiple sessions, microphones and players before broad quality claims. Acceptance: teacher can attribute each mismatch to capture, interpretation, response or rendering, and literal replay preserves the phrase within agreed boundaries.
2. **One complete teaching loop.** Choose one raga and one skill with a teacher, such as a stable held note or repeated breath articulation. Implement alignment and independent timing/intonation/breath evidence. Add teacher demonstrations, one targeted suggestion, repeat, and delayed revisit. Acceptance: feedback matches teacher labels and learners improve on a new phrase, not merely the trained example.
3. **Authentic response sound.** Compare own recording, independently stretched audio, a licensed teacher phrase library and improved synthesis. Preserve continuous pitch/dynamics contours. Acceptance: level-matched teacher/player listening prefers the new output for the intended task, without timing regressions.
4. **Conversational coaching.** Add requests like “repeat only the last two notes”, “slower”, “give me a simpler phrase” and “why that correction?”. Ground the model in the approved bank and measurable evidence. Acceptance: commands invoke the right tools, no unsupported technique claims, silence/uncertainty handled gracefully.
5. **Adaptive musical partnership.** Retrieve appropriate phrases and variations conditioned on motif, contour, rhythm and recent interaction; learn preferences from explicit user choices. Later explore constrained generative phrase models and teacher preference data. Acceptance: a musician judges the responses relevant, varied and stylistically appropriate.
6. **Playing together.** After the turn-taking loop works, prototype beat/phase tracking and optional accompaniment with headphones, then echo-aware speaker use. Keep this separate from listening accuracy and teaching releases. Acceptance: measured synchronization and reliable self-echo rejection on target devices.

For every milestone use held-out recordings, report failures and confidence, and distinguish synthetic checks from musician listening and learner studies. Capture onset/offset error, octave error, missed/repeated notes, false corrections, contour fidelity, turn latency distribution, dropout rate and later retention. Agree thresholds with the musical owner before optimizing them.

## Methods worth evaluating

See [primary-source model/tool comparison](music-ai-options.md) for detailed candidate evidence.

- Keep YIN as the inexpensive baseline; compare pYIN and neural pitch trackers on exactly the same bansuri recordings. Better general benchmarks do not establish better flute performance.
- Sequence alignment / dynamic time warping for imitation; do not let alignment erase the particular timing mistake being taught.
- Teacher-recorded examples and retrieval for authentic phrases; small, controlled phrase generation for variation. Full-song generators are an awkward first fit for exact, interactive corrective examples.
- Time stretching and pitch shifting with independent controls for slowing the player's sound. Rubber Band explicitly supports independent tempo/pitch and has GPL/commercial licensing; browser packaging and latency need investigation. [Vendor documentation](https://breakfastquay.com/rubberband/).
- Sample-based or hybrid synthesis first; learned expressive synthesis such as DDSP as a research track with bansuri training recordings and held-out listening evaluation.
- Camera-based fingering/posture feedback only as an opt-in later experiment. Audio alone cannot uniquely identify the physical cause of a pitch or breath issue.
- Richer raga representations should include movement, phrase context, register, characteristic ornaments and teacher attribution. CompMusic covers Indian art music; Saraga is useful research material, not automatically a beginner bansuri teaching dataset or unrestricted training asset. [CompMusic datasets](https://compmusic.upf.edu/datasets), [Saraga repository](https://github.com/MTG/saraga).

## Who should own the work

| Role | Required evidence of competence | First deliverable |
|---|---|---|
| Applied MIR / real-time audio engineer (technical lead) | Instrument pitch/contour estimation, alignment, uncertainty, AudioWorklet/native audio scheduling, profiling on real devices | Diagnose and improve the same recorded phrases from input through reply |
| Practicing Hindustani bansuri teacher (musical co-owner) | Teaching actual beginners; ability to distinguish expressive choice, detection failure and a useful correction | Annotated phrase set and one approved teaching unit |
| Audio/synthesis specialist | Musical time stretching, pitch shifting, articulation, sample libraries or expressive synthesis | Blind comparison of literal, processed, synthetic and teacher sound |
| Music learning / HCI researcher | Studies of feedback, retention and practice; not only engagement metrics | A small repeated-session learner study with a transfer task |
| AI product engineer | Grounded tool use, retrieval, model evaluation, conversational UX | Coach that performs reliable musical actions and cites its observed evidence |

With limited resources, start with one MIR/DSP engineer and paid recurring sessions with a bansuri teacher; add synthesis and learning specialists as reviewers. A generic full-stack/LLM engineer alone would leave the central musical risks uncovered.

Research communities to approach for referrals or collaboration (availability and engagement terms not checked):
- **UPF Music Technology Group / CompMusic.** Relevant mix of signal processing, machine learning, Indian art music, alignment and web audio; Xavier Serra is a relevant research contact, not a claimed available contractor. [MTG research](https://www.upf.edu/web/mtg/research), [Xavier Serra](https://www.upf.edu/web/xavier-serra/home).
- **IRCAM co-improvisation / DYCI2–Dicy2 ecosystem.** Relevant for learning from a musician and generating structured interactive responses. This is a research/design reference, not proof of bansuri pedagogy. [IRCAM DYCI2](https://www.ircam.fr/fr/recherche/projets/186), [IRCAM software](https://www.ircam.fr/fr/logiciels).

A useful paid trial brief: “Given these 20 bansuri recordings and our current app, distinguish listening, response and rendering failures; preserve meend and repeated breath notes; demonstrate one teaching loop validated by a bansuri teacher. Show before/after audio and failure cases.” Select for evidence from recordings rather than model brand names or a polished demo.

## Skills review

Existing project skills cover pitch DSP, breath analysis, bansuri/raga teaching, dialogue, synthesis and calm UI. They contain useful constraints but also provisional claims and some older implementation descriptions. They do not replace domain validation.

The skills.sh directory and a `music information retrieval` search did not establish a specialist package with verified bansuri-teaching competence. Search results included generic audio/music tools. No third-party package was installed on that basis.

Added `.claude/skills/musical-companion-evaluation/SKILL.md` to make evidence-based review repeatable: isolate failure stages, retain audio/contours, require teacher labels for musical claims, and assess learning transfer. It is a project-local review procedure; its existence does not make the runtime app more intelligent.
