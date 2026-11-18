---
name: musical-companion-evaluation
description: Review Echo Flute Flow's musical fidelity and reciprocal adaptation using real recordings, player reactions, and observable response changes. Use for listening/playback mismatch, co-evolution or music AI reviews, and optional guided pedagogy; not routine visual changes.
---

# Musical companion evaluation

**Direction update — 18 November 2026:** Read `docs/COMPANION_ANCHOR.md`. Evolve together is
the default: shared discovery through sound, with optional note names and no imposed lesson.
The user's explicit reactions guide preferences; recurrence alone does not prove enjoyment.
Teacher-led progression below applies only to optional Guided practice. Musical experts are
useful reviewers, not a prerequisite for free exploration. Preserve audio fidelity, and label
observations, hypotheses and subjective preference separately.

Treat listening, reproduction, musical response, and teaching as separate capabilities. A passing synthetic DSP test or an attractive live visualization does not validate musical quality.

## Review method

1. Read VISION.md and the current live path, including audio/pipeline.ts, audio/phrase.ts, audio/voice.ts, music/evolution.ts, optional music/practice.ts and hooks/useCompanion.ts. Check whether debug replay uses the same response policy as the live session. Local skill prose can lag behind code.
2. For a reported mismatch, compare the original captured PCM, exported analysis, selected response, and rendered output. Inspect gain normalization, trim boundaries, pitch/rate changes, timing, ornaments, and synthesis separately. If audio is unavailable, label likely causes as hypotheses; do not claim to have heard a defect.
3. Evaluate raw capture before derived frames. Frame-only fixtures cannot reveal a pitch detector or microphone failure upstream. Retain audio only through an explicit local export or a user-authorized storage flow.
4. Build a small set annotated with the player: held notes, repeated breath pulses, soft/airy attacks, register changes, meend, andolan, fast phrases, pauses, and room/drone interference. Keep intended expressive variation distinct from a mistake. Record flute, tonic, player, microphone, room, date and applicable rights.
5. Evaluate detectors on the same recordings. Hold out players or recording sessions when tuning thresholds. Report pitch errors and octave errors, note insertions/deletions, boundary error, contour fidelity, false phrase triggers, and uncertainty. Check tolerances against actual recordings; seek domain review when making technique-specific claims.
6. Evaluate output by level-matched listening: original, literal dry replay, own-voice processed replay, synthesized reply, and an optional reference example. Verify rhythm and contour separately from timbre. A rendering change must improve the intended case without silently changing the musical intent.
7. Evaluate reciprocal play first: can the player recognize their idea, enjoy or decline a variation, and observe an appropriate change in future replies? Check persistence, recovery from a mistaken preference, and space for novelty. Do not equate more repetitions with enjoyment.
8. For optional guided practice, evaluate teaching with a complete loop: hear → locate one difficulty → demonstrate → imitate → reassess → revisit later. Separate detection uncertainty, intonation, rhythm, breath and ornament evidence. Test whether learning transfers to a new phrase and persists in a later session; two matched exercises are not proof of mastery.

## AI integration boundaries

- Keep real-time audio decisions on the local audio path. Use a conversational model for requests, explanations and proposing bounded musical experiments. Explicit preferences and the current musical context take precedence; guided exercises belong only to that selected mode.
- Give the partner timestamped evidence and uncertainty. It must not invent what it heard, certify raga correctness from a pitch histogram, or diagnose finger/embouchure mechanics from ambiguous audio alone.
- Verify candidate models on bansuri material, target hardware, licensing, deployment footprint and end-to-end latency before recommending replacement. Distinguish a research prototype from a supported application dependency.
- Continuous pitch and amplitude trajectories must survive where the musical task depends on them. A glide flag or average bend is not a measured meend contour.
- Model inference speed, phrase-end wait, playback lead-in, release/tail, and perceived turn delay are distinct measurements.

## Deliverable

For each finding give: observed evidence and source; user-visible consequence; confidence; smallest discriminating experiment; owner (player, MIR/DSP engineer, synthesis engineer, or, for guided learning, teacher); acceptance criterion. Separate confirmed behavior, likely causes, and untested proposals. Do not modify audio thresholds just to make one recording pass.

Read docs/COMPANION_ANCHOR.md for current direction. The historical audit is in docs/research/companion-intelligence-review.md. This skill is a review procedure; the player remains the authority on their own enjoyment.
