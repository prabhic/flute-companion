# Music AI options for the bansuri companion

Research date: 17 November 2026. Sources below are project repositories, official documentation, research papers, and research-group pages. Recommendations are engineering judgments; none of these sources establishes that this app already teaches bansuri effectively. No live flute recording or listening study was performed for this research.

## Recommended direction

Build a trustworthy musical listener and a small, teacher-approved teaching loop before introducing a larger generative model. Keep the browser responsible for capture, faithful replay, continuous expression measurements, and audio scheduling. Use optional heavier analysis after a phrase. Give a language model structured musical evidence and approved lesson material so it can explain, encourage, and select exercises; do not make an unvalidated speech model the authority on flute intonation, ornament quality, or raga correctness.

The essential partnership is a **bansuri teacher plus a music information retrieval (MIR) / audio DSP engineer**. A general AI application engineer can connect models and build the experience, but the musical judgments and evidence require these two specialties.

## Candidate technologies and their actual scope

| Option | Verified capability and maturity | Recommended use and limits |
| --- | --- | --- |
| **CREPE / torchcrepe** | CREPE is a monophonic waveform-based neural pitch estimator. Its original publication is from 2018; the repository's historical performance claim is not evidence of current superiority. torchcrepe provides converted tiny/full models, pitch and periodicity, and Viterbi decoding. torchcrepe is MIT licensed. [CREPE](https://github.com/marl/crepe), [torchcrepe](https://github.com/maxrmorrison/torchcrepe) | Compare against the current YIN tracker on actual bansuri recordings before replacing it. Start as an offline reference or optional postphrase service. The README's 5 ms hop is prediction spacing, **not measured live latency**. Its documented upper frequency limit is 2006 Hz. Silence gating is still needed: the README warns that silent regions can receive high confidence. Python/PyTorch deployment is not a browser integration. |
| **pYIN** | Probabilistic YIN followed by Viterbi decoding produces an F0 sequence, voiced flags, and voiced probabilities. librosa's implementation defaults to centered 2048-sample frames, approximately 93 ms at 22.05 kHz. [librosa 0.11 documentation](https://librosa.org/doc/0.11.0/generated/librosa.pyin.html) | A useful second offline reference with a different failure profile. Centered frames and sequence decoding require an explicit streaming adaptation and latency evaluation. Do not present its frame duration as end-to-end latency. Neither it nor CREPE is ground truth without checked annotations. |
| **Spotify Basic Pitch** | Available Python and TypeScript/npm software for audio-to-MIDI transcription, including pitch bends. Supports polyphony, but the project says it works best on one instrument at a time. Apache-2.0 license. [Official TypeScript project](https://github.com/spotify/basic-pitch-ts) | A practical browser-oriented experiment for postphrase transcription and note boundary comparison. Validate meend, fast ornaments, breathy attacks, and octave changes. MIDI transcription alone does not establish preservation of breath or expressive phrasing. No bansuri-specific accuracy or target-device live latency was verified here. |
| **DDSP** | A research-backed library combining learned models with differentiable synthesizers and effects, including harmonic/noise modeling and timbre-transfer examples. Apache-2.0 license. [Library](https://github.com/magenta/ddsp), [paper](https://arxiv.org/abs/2001.04643), [license](https://raw.githubusercontent.com/magenta/ddsp/main/LICENSE) | A later experiment for learned bansuri timbre controlled by pitch and loudness trajectories. Requires suitable recordings, training, integration, and listening evaluation; it is not a ready-made bansuri teacher or a guarantee of ornament fidelity. First establish whether original audio or teacher recordings already solve the perceived sound gap. |
| **DDSP-VST** | Real VST3/AU plugins and desktop applications using JUCE/DDSP, with macOS/Windows downloads. The repository was archived on 9 October 2024; Apache-2.0 license. [Official project](https://github.com/magenta/ddsp-vst) | Evidence that real-time neural timbre processing can be engineered. It is an archived desktop reference, not a maintained browser SDK. Hardware latency, dependencies, and model suitability still need measurement. |
| **IRCAM Somax2 / DYCI2** | Somax2 is downloadable improvisation software using machine listening, corpus memory, and generation responding to live context; it supports audio and MIDI. It uses Max and Python. Its repository carries GPL-3.0. DYCI2's research combines listening, learned symbolic sequences, and reactive/planned generation. [Somax2](https://github.com/DYCI2/Somax2), [license](https://raw.githubusercontent.com/DYCI2/Somax2/master/LICENSE), [IRCAM DYCI2](https://www.ircam.fr/fr/recherche/projets/186) | Strong architecture inspiration for a companion that remembers and develops the player's motifs. Explore a separate performance prototype before considering integration. It is not a browser component or a bansuri pedagogy engine; assess software license obligations and corpus rights before shipping an integration. |

## Indian art music resources

**CompMusic / Music Technology Group, Universitat Pompeu Fabra:** The official catalogue includes tonic, raga-recognition, and time-aligned melody/rhythm/structure datasets. These are useful foundations for culturally specific analysis, phrase retrieval, and evaluation design. They do not, by themselves, supply beginner-error labels or validated lessons for this companion. [CompMusic datasets](https://compmusic.upf.edu/datasets)

**Saraga:** Its Hindustani loader describes 108 tracks, manual section/tempo, sama and phrase annotations, plus automatically extracted pitch and tonic. Automatic pitch annotations should not be treated as manually verified ground truth. The loader identifies the dataset files as **CC BY-NC-SA 4.0**; the noncommercial restriction matters when choosing material for a product. Verify the rights attached to each intended recording and annotation before use. Saraga's official access page recommends mirdata and compIAM; its old access notebooks are unmaintained. [Hindustani dataset documentation](https://mirdata.readthedocs.io/en/latest/source/mirdata.html#saraga-hindustani), [official access guidance](https://mtg.github.io/saraga/access.html)

For a teaching product, commission or otherwise obtain suitable rights to a focused bansuri collection: clean teacher demonstrations, intentional mistakes, matched corrections, and short follow-up exercises. Include performer, flute key, tonic, recording conditions, intended skill, acceptable variations, and annotation confidence. Keep training and evaluation performers separate to test generalization.

## Architecture to aim for

```text
Microphone → timestamped PCM → local pitch / voicing / loudness / onsets
                   │                         │
                   └── faithful replay       └── continuous phrase representation
                                                        │
                           teacher rules + learner history + approved examples
                                                        │
                                      grounded response / exercise decision
                                                        │
                              recording retrieval or expressive renderer
                                                        │
                                           local audio-clock scheduler

Optional after phrase: stronger transcription / alignment / LLM explanation
```

Preserve the continuous pitch curve alongside any note labels. A musical response can then retain timing, slides, amplitude shape, attacks, and breath breaks instead of reconstructing a phrase only from discrete note names. Keep the original recording available as the fidelity reference.

Represent uncertainty explicitly. “Pitch unclear here; try once more” is a valid outcome. A confidence score needs calibration against examples; it should not silently become confidence in a musical teaching claim.

Keep cloud calls out of audio scheduling. An optional LLM receives a bounded observation such as “held target pitch, reliable voiced interval, drift estimate, teacher-approved tolerance, previous attempts” and can explain it or choose from approved actions. Its output must not invent measurements or schedule individual audio samples. This separation is a proposed architecture, not a claim that any general model has been validated for this task.

## Sequence of improvements and acceptance evidence

1. **Establish a listening benchmark.** Collect a small initial set of real phrases across keys, registers, dynamics, ornaments, microphones, and room noise. Include silence and speaker leakage. A proposed starting scope is 50–100 short clips, not a statistical guarantee. Have a teacher annotate what matters and retain untouched examples for evaluation. Compare current output with faithful original replay in blinded listening.
2. **Make perception auditable.** Compare current YIN with pYIN and CREPE on the same clips. Report cents error only where reference pitch is reliable, octave mistakes, missed/false voiced regions, onset/breath-boundary errors, and false teaching corrections. Check slides and ornament speed separately: smoothing can hide real musical detail. Select a tracker by the accuracy/latency tradeoff on target devices.
3. **Deliver one convincing lesson.** Start with a teacher-selected skill such as sustaining Sa. Listen, identify one reliable issue, play a licensed teacher demonstration, invite another attempt, and compare the relevant measure. Then test a short phrase imitation task. A teacher should judge whether the feedback is correct and actionable; learner improvement should be checked on a later attempt, not merely on immediate repetition.
4. **Add phrase memory and contextual responses.** Store approved phrase descriptors and retrieve a relevant example or a small, musically valid variation. Separate faithful echo, demonstration, correction, and improvisation as explicit response intents. Track learner evidence per skill and revisit it after a delay. A retrieval baseline will reveal whether a generative model adds value.
5. **Improve musical interaction.** Add reliable interruption, phrase-end prediction, and tempo/beat alignment before simultaneous accompaniment. Evaluate speaker leakage and self-listening; use headphones for early full-duplex experiments. Measure end-of-user-phrase to audible reply, accidental interruptions, and timing drift. Small compute durations alone do not show that the interaction feels immediate.
6. **Evaluate advanced generation.** Trial DDSP or a corpus-driven improviser only after the earlier baselines work. Compare fidelity, stylistic validity, controllability, latency, and teaching value. Adopt the advanced option only where it improves those outcomes.

Engineering mode should expose capture/window delay, compute time, optional network wait, phrase-end waiting, scheduling delay, and estimated output delay as separate quantities. Report actual measurements and label estimates. The browser's processing duration is not the same measurement as microphone-to-speaker latency.

## Who should review and build this

| Role | Concrete first deliverable |
| --- | --- |
| Practising bansuri teacher familiar with the intended tradition and learner level | Review real input/output pairs; define acceptable intonation and ornament variation; design the first lessons; annotate an evaluation set. |
| MIR/audio DSP engineer with monophonic wind-instrument and Indian art music experience | Benchmark perception, preserve expression, align phrases, calibrate uncertainty, and investigate octave/breath/ornament failures. |
| Real-time audio engineer | Make capture, playback, interruption, echo handling, and synchronization reliable across target browsers and devices. This may be the same person as the MIR engineer. |
| Learning-science/HCI collaborator, once the core loop works | Test whether learners understand feedback, improve, retain skills, and continue practising. |

For research expertise, **UPF's MTG/CompMusic network** is a relevant lead for Indian art music analysis; **IRCAM's Musical Representations team** is a relevant lead for machine listening and live co-improvisation. These are evidence-based directions for finding collaborators, not claims that a particular researcher is available for hire. [CompMusic](https://compmusic.upf.edu/datasets), [IRCAM Musical Representations](https://www.ircam.fr/fr/research/research-teams/representations-musicales)

In an expert trial, give candidates the same real recordings and current replies. Ask them to identify failures, propose measurable fixes, and demonstrate one improvement. Prefer evidence of listening and working audio over a proposal that only swaps in a larger model.
