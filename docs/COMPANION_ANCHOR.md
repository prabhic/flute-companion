# A shared musical language

Accepted direction: 18 November 2026. Read this with `VISION.md` before changing the companion.

## The anchor

**Stay faithful to the player's sound, use musical structure to offer coherent possibilities, and let shared discoveries shape the companion over time.**

The app is an evolving expression of this position. The player enjoys learning by listening, trying, repeating and making small changes. A prescribed Sa–Re–Ga sequence felt unnatural; free exploration made patterns meaningful. The companion should grow alongside that process. Its central question is “what can we discover together?”, not “did the player reproduce the lesson?”.

This supersedes the teacher-led development priority in the 17 November research review. That review remains useful evidence about audio fidelity and implementation limitations. Teacher demonstrations and expert review can be optional resources; they are not prerequisites for this product's central experience.

## The backbone: knowledge as priors, experience as evidence

- **Musical relationships:** relative intervals, contour, repetition and variation, motif development, phrase boundaries, tension and release, rhythmic proportions and breath. Start from the player's material and change one understandable thing at a time.
- **Instrument and acoustics:** register, airflow, attacks, dynamic shape, continuous pitch movement and playable range. Preserve these where measured; a discrete note label is not the whole musical event.
- **Musical traditions:** Hindustani and Carnatic ideas can inform optional palettes and discoveries. They contain contextual and lineage-specific distinctions; note-set similarity alone cannot establish a raga. Do not automatically “correct” free exploration to an inferred scale.
- **Human experience:** agency, familiarity, curiosity, manageable surprise and room to pause are design hypotheses to test with this player. There is no universal mathematical beauty score. Repetition may mean enjoyment, practice, difficulty, or coincidence.
- **Mathematics and algorithms:** use relative representations, similarity, bounded memory, retrieval, explicit preference updates and controlled exploration. Report what the algorithm actually measured. Mathematical neatness does not establish musical value.
- **AI reasoning:** a model can propose interpretations and musical experiments using theory and history. General musical knowledge does not confer direct access to the player's feelings or guarantee precise listening. Ground proposals in actual observations; allow uncertainty and rejection.

## The reciprocal loop

1. The player introduces an idea, in sound.
2. The companion reflects enough of it to feel connected.
3. It offers a small variation or recalls a shared idea.
4. The player continues freely, adopts something, changes direction, or explicitly says what they enjoyed.
5. The companion updates its memory and preferences. Future replies change because of that history.
6. Across sessions, a shared repertoire can emerge. The player can inspect and forget it.

Do not turn this into a reward-maximization loop that merely repeats favorites. Familiarity and surprise both need room. A rejected experiment is useful preference evidence, not a mistake by the player. No required imitation, pass/fail, scores, streaks or forced naming in the default experience.

## Three kinds of information must remain distinct

| Kind | Example | How to use it |
| --- | --- | --- |
| Observation | Similar relative contour appeared again | Record recurrence, with detector/representation limitations |
| Explicit preference | Player selected “More like this” | Increase that response gesture's likelihood and remember the shared phrase |
| Hypothesis | A small change to the ending may be interesting | Try a bounded experiment; do not present it as a diagnosis |

Silence is not dislike. Repetition is not proof of liking. A model's explanation is not an audio measurement. A familiar phrase is not proof of mastery.

## What evolves, and on which clock

- **Immediate/local:** capture, pitch/breath analysis, phrase response and audio scheduling. These continue without a model connection.
- **Across turns/sessions:** symbolic motif memory, explicit gesture preferences, recalled ideas and the history used to choose responses.
- **Background reflection:** an optional ACP-connected agent receives a bounded summary and suggests an upcoming experiment. Suggestions expire, are checked against available musical actions, and cannot override negative preference evidence.
- **Application development:** changes to algorithms, representations and UI are deliberate code changes with tests and listening evaluation. The live app does not silently rewrite its executable or claim that a model's weights are training during play.

ACP is transport to an agent, not a guarantee of immediate inference or offline computation. A locally running agent may call a cloud model. Audio scheduling must never depend on its response time.

## Implemented foundation (18 November)

`src/music/evolution.ts` provides motif-family memory, explicit preference updates and four controlled actions: mirror, one nearby turn, a repeated ending, and recall. The first two exchanges mirror. A remembered motif stores note-level expression, not the original recording or complete continuous contours. Similarity is a provisional relative-pitch/timing heuristic, not a trained listener.

Evolve together is the default. Note names are optional. Guided practice remains an explicit alternative. Existing legacy `learn` settings migrate once to the new default; guided practice chosen after migration persists. Memory is bounded and device-local. Forget clears it. Input still pauses during the companion's reply; simultaneous duet listening is not implemented.

Optional ACP reflection proposes one supported action. This first version uses model reasoning only to propose a gesture; it does not yet accept generated contours, arbitrary phrases or new algorithms. The bridge and fallback are tested with a protocol fixture, not evidence of a real model's musical quality.

## Next experiments, in order

1. Listen together: do mirrors preserve the identity of the actual flute phrase, and are variations related enough to invite a response?
2. Improve continuous contour retention and tempo-independent recorded playback. These remain fidelity gaps regardless of the learning philosophy.
3. Test motif families on real phrases: repetition, transposition, rhythm changes and expressive ornaments. Let the player correct mistaken grouping.
4. Expand the model's action vocabulary with constrained phrase transformations and clearly attributed theoretical inspiration. Compare against the local baseline.
5. Offer optional natural-language direction: “stay with that feeling”, “more space”, “surprise me”, “bring back yesterday's idea”. Translate this into transparent, reversible preferences.
6. Evaluate phrase-end prediction, interruption and headphone-first shared timing before full simultaneous playing.

The success criterion is a musically connected, enjoyable and increasingly personal dialogue. Better detection and measurable adaptation support that experience; they do not substitute for listening to it.

## Continuity rule

Future sessions should read this anchor and inspect the current code before proposing a teacher-led syllabus or a model swap. Record important decisions with date, rationale, implemented behavior, evidence and remaining uncertainty. Preserve the distinction between the vision and what has actually been built.

## Validation recorded for this implementation

On 18 November 2026, TypeScript checks, music/DSP checks, the ACP protocol-fixture suite,
production build and Chromium integration checks passed. Lint reported no errors and seven
existing Fast Refresh warnings in shared UI components. Browser coverage includes preference
persistence, an opt-in mocked reflection influencing a subsequent reply, late-result rejection
after Rest, history deletion, guided-mode regression checks, Engineering stage fit and mobile
layout. Desktop/mobile screenshots were inspected. No real bansuri audio or live provider
inference was used for these checks; musical quality and provider latency remain unvalidated.
