# Voice turn-taking and barge-in for Echo Flute Flow

Research note · 6 December 2026

The closest analogue for the flute companion is an **interruptible turn-taking system with continuous input**. It can keep replying in phrases while the mic, speaker reference, and audio clock keep running. True simultaneous musical interaction is a separate behavior to evaluate when overlap is musically welcome.

## What established systems do

| System | Mechanism | Flute counterpart |
| --- | --- | --- |
| OpenAI Realtime, hosted speech-to-speech | Server VAD has configurable onset sensitivity, end silence, and input prefix padding. Semantic VAD estimates end of turn. With interruption enabled the WebSocket client stops and clears playback at speech onset and truncates the conversation item to audio actually played. WebRTC and SIP handle output truncation on the server. [VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) · [Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations) | Preserve a bounded pickup buffer. When yielding, stop scheduled sound and remember the portion delivered. |
| Google Gemini Live, hosted audio | Automatic activity detection can cancel generation on an interruption. The application stops its player and clears queued playback when it receives the interruption signal. The API also supports client-supplied activity boundaries. [Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities#interruptions) | Let the local audio engine own the boundaries. Clear scheduled sources when a new player turn takes priority. |
| ElevenAgents, hosted STT / LLM / TTS | The conversation layer controls turn eagerness and interruptions. ElevenLabs describes distinguishing acknowledgments from genuine interruptions. This is a provider-reported design, with no independent performance comparison here. [Conversation flow settings](https://elevenlabs.io/docs/eleven-agents/customization/conversation-flow) · [Turn-taking design](https://elevenlabs.io/blog/what-is-turn-taking) | Keep the policy above playback. An overlap can be a pickup, noise, or an invitation to play together. |
| Pipecat and LiveKit Agents, open-source frameworks | Pipecat uses separate start and stop strategies and can emit an interruption event on confirmed onset. Smart Turn estimates the end of speech from PCM and prosodic cues. LiveKit supports VAD, turn detection, and interruption policy as separate controls. Its adaptive interruption model is a hosted capability under documented deployment conditions. It can resume on false interruptions. [Pipecat turn strategies](https://github.com/pipecat-ai/docs/blob/main/api-reference/server/utilities/turn-management/user-turn-strategies.mdx) · [Pipecat Smart Turn](https://github.com/pipecat-ai/smart-turn) · [LiveKit turn handling](https://docs.livekit.io/agents/logic/turns/) · [Adaptive interruptions](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling/) | Keep phrase completion separate from deciding whether to yield. Treat music-specific end-of-phrase inference as a later experiment. |
| Kyutai Moshi, open full-duplex dialogue research | Models the user's and system's audio streams in parallel, including overlap. The paper establishes the duplex dialogue architecture. Acoustic separation still belongs to the audio path. [Moshi paper](https://arxiv.org/abs/2410.00037) · [Moshi implementation](https://github.com/kyutai-labs/moshi) | Useful analogue for eventual simultaneous musical interaction. The confirmed cutoff can be repaired at the audio and turn-control layers. |
| WebRTC Audio Processing Module, open-source audio infrastructure | Processes microphone capture alongside a reverse stream carrying rendered audio. The render stream is a reference for acoustic echo cancellation (AEC). [WebRTC audio processing interface](https://webrtc.googlesource.com/src/+/refs/heads/main/api/audio/audio_processing.h) | Use the actual post-mix output as the reference near the device, including drone, effects, and fades. Test whether cancellation preserves flute attacks, bends, and breath during overlap. |

These sources describe mechanisms and public interfaces. They do not establish comparative quality or reveal how each hosted service handles acoustic separation on every device.

## What the flute session established

At 14.65 s the player started the second phrase. The raw microphone WAV captured it. The live gate reopened at about 16.97 s and the short turn clip began at 16.98 s. Offline replay of the complete second phrase found seven notes with the current detector. The live turn had one. Echo included the trailing endpoint wait in playback, then applied the feedback guard. [Visual case study](../debugging/echo-reply-gate-cuts-off-next-phrase.html)

The proposed design below is an inference from that recording and the voice architectures. It requires validation with real flute audio.

## Proposed local flow

```text
Mic ────────→ continuous raw session recording
  └─────────→ echo-aware analysis ─→ bounded pickup buffer ─→ phrase tracker
                       ↑                        └──────────→ onset during reply
Post-mix output ───────┘                                      │
                                                              ↓
Flute phrase complete ─→ compose locally ─→ play reply ←─ fade / yield
```

1. **Separate the three decisions.** Phrase completion determines when to reply. Render completion determines when scheduled audio ends. Player onset determines when the companion should yield. Use the local audio clock for all three.
2. **Fix the confirmed regression first.** Keep the configurable two-second default for phrase completion. End literal Echo at the actual performed ending with a short fade, preserving internal rests, ornaments with no labels, and breath decay. Sync “Your turn” and feedback protection to actual output. A fixed guard can still catch a fast pickup after the trim, so measure that interval separately.
3. **Prototype barge-in with headphones.** Continue analyzing mic input during reply. Keep a rolling pickup buffer and commit from the detected onset with pre-roll when fresh flute activity is sustained. Fade the reply locally and clear queued sources. Record what actually played, so motif memory and the archive can distinguish a planned response from one interrupted by the player.
4. **Test speaker playback with a render reference.** Estimate acoustic echo or use AEC with the actual render path. Check output-only cases for self-triggering and simultaneous flute-plus-output cases for lost attacks. A microphone hearing a replay of the player's own flute makes pitch or loudness alone unreliable for identifying a new entry. Preserve raw microphone audio for comparison with processed analysis. The browser echoCancellation constraint does not guarantee suppression of the local Web Audio mix. Verify the actual Electron route and bansuri fidelity before relying on it. [W3C Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/#def-constraint-echoCancellation)
5. **Explore musical endings after the handoff works.** The speech systems motivate testing breath, rhythmic position, and contour as cues to a rest or a phrase boundary. Keep the player's pause control and treat inferred intent as a hypothesis. Simultaneous playing can become an explicit interaction choice if listening tests show it adds to reciprocal play.

## Verification

- Replay the 6 December failure using aligned mic and output tracks. Measure the interval from audible reply end to detector availability, and from player onset to the start of the saved turn. Check whether the pickup and the seven detected events survive. Validate the timing with new playing on the device as well.
- Run a headphone case with a pickup during playback and one immediately after it. Confirm that both are captured and that the first fades and cancels scheduled output. Log player onset, output stop, and input commit on the same clock.
- Run a speaker-only case with reply and drone to check for false interruptions. Then repeat with real flute on top at similar pitch. Compare raw and processed attacks, breaths, and bends. Ask the player whether yielding or overlap felt appropriate. Log that feedback separately from the detector's measurements.
