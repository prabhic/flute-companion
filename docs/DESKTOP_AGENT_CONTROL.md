# Desktop Agent Control

Run `npm install` and `npm run desktop` from this checkout. The command builds the app and opens an Electron window. It uses port 5182 on loopback so the desktop profile keeps the same storage across launches.

## Play, review, and ask

1. Click **Begin**, play a flute phrase, and leave a pause. Each completed turn goes into the local archive. **Play together** updates its motif memory as you play and uses explicit reactions to steer future replies.
2. Press **Rest** to save the **Full-session microphone recording**. It starts once the microphone connects after **Begin** and includes tuning, pauses and sound reaching the mic during replies. Select **Play full session** or **Download session WAV** in **Agent Control → Session archive**.
3. Open **Agent Control → Session archive** and pick a saved session and turn. **Session log** exports notes, reactions and review verdicts for all retained turns in that session. Opening it rests the flute session so previews and speech stay out of the microphone. Play the heard recording or the reply, or export each as WAV with its matching JSON note log.
4. Choose **Codex**, **Claude**, or **Configured adapter**. Type a message or use system dictation in the message field. Select **Include this turn’s note log** to share the selected turn's detected and scheduled notes. The PCM stays local.
5. Use **Read aloud** on macOS to hear the agent text, or **Play flute example** to audition a validated musical idea at the saved Sa. Use **Evolve the app or a skill** to ask for an experiment and **Save proposal** to review it as Markdown.

Codex uses the project’s pinned ACP adapter and the existing Codex sign-in. Claude uses the installed, signed-in `claude-agent-acp` executable. For another ACP adapter, launch with `ECHO_ACP_COMMAND` set to its executable, and optionally set `ECHO_ACP_ARGS` to a JSON array of arguments and `ECHO_ACP_MODEL` to a supported model ID. Choose **Configured adapter** in the window. Inference can run through the adapter's provider. The desktop keeps the latest 30 conversation messages per agent on the device and sends at most the latest 10 for conversational continuity. Clear a conversation or the turn archive from Agent Control.

## Stage playback speed

In Stage view, **Speed** sets the tempo of the next flute reply and **Replay**
plays the last reply again at that speed. At 1× the app uses its normal playback.
Other speeds use flute synthesis to keep the detected pitches while scaling note
lengths and breath gaps. If a literal echo has no labelled notes, it plays the
capture at normal speed.

## Verify note labels

Open **Review detected notes** under a turn. **Hear excerpt** plays the original capture at the detected onset. **Play reference** plays the named swara at the saved Sa and register. Mark the match, wrong note, or uncertainty as a separate observation. Use the full heard WAV to look for notes the detector omitted. A reference tone cannot resolve an ambiguous glide or confirm what you intended to play.

New sessions are grouped from Begin to Rest. Older turns are grouped by gaps of more than ten minutes and marked approximate. Note review verdicts are exported with the session log and kept separate from the detector's labels and the companion's musical preferences.

For a detector accuracy check, record a short phrase with a known Sa and write down the expected swaras, register, and repeated attacks before viewing the app's labels. Review the raw audio against that reference. Count wrong labels, missed notes and extra labels separately, and leave ambiguous bends uncertain. Repeat on a later session before changing detector thresholds so the same recording does not serve as both tuning and validation.

## Recording and evolution

- The latest 48 completed flute turns live in the desktop profile's IndexedDB. Heard WAVs contain mono Float32 PCM from the app's capture window. Reply WAVs contain stereo Float32 PCM tapped from the master bus, through the reply and its feedback-guard tail. A running drone may be audible in the reply mix. Pressing Rest during playback preserves the part captured up to the stop. These files represent the app's digital input and output and cannot measure room or speaker acoustics. Browser practice does not create this archive.
- The versioned JSON export uses semitones relative to Sa, durations and timing in seconds, captured expression where available, style, scheduled reply, and explicit reaction. Heard and reply times are relative to their respective clips. Note labels can miss short or unstable sounds that remain in the waveform. Incomplete phrases stopped before segmentation and percussion turns are outside this archive.
- Local motif memory evolves from symbolic recurrence and explicit reactions on each exchange. This is separate from the archive and keeps working if a recording cannot be saved. Clearing the archive deletes WAVs and note logs. Use **Forget our history** in flute settings to clear learned motif and preference memory.
- The agent reads the selected skill from disk on every request. The **Explore a phrase** and **Evolve the app or a skill** procedures live under `.claude/skills/`. Proposal requests use the project vision and the player’s chosen context. Separate observations, stated preferences, and hypotheses in a proposal before implementing or testing it. Agent Control opens isolated ACP requests with a bounded text history and denied tool permissions. Source and skill changes remain reviewable development work.
- Enable **Agent reflection** in flute settings to let the desktop ask for bounded suggestions on future replies while you play. It uses the configured adapter if set and Codex otherwise. Local sound and note learning continue independently of either agent path.

## Checks

`npm run check:desktop` launches Electron with a temporary profile, a synthetic flute and the local ACP protocol fixture. `npm run check:agent` covers the background bridge. The synthetic fixtures cannot validate real bansuri tone, room playback, or live provider authentication.

## First real-session review

On 29 November 2026 the archive held nine turns. The latest Small variation turn
had seven detected notes at Sa 436.4 Hz. Its planned reply changed note six
from Sa to Re. The microphone and master WAVs measured 3.52 and 3.74 seconds.
The archived move previously said echo, and the first recorded reply note used
the segment boundary even though that segment began with pre-roll. New turns
distinguish a variation from an echo and report the detected onset within the
recorded segment. The archive also displays the corrected label for older
Small variation turns with one changed pitch. The original files are unchanged.

The reply WAV measured about 7.6 dB higher RMS than the input across the saved
clips. A 55 ms sample of the opening matched the input waveform at the expected
offset (normalized correlation above 0.999) with about 7.7 dB of gain. Recorded
variations use peak normalization and the clips cover different windows. Before
changing gain or pitch segmentation, compare a level-matched
replay with the player and ask whether the changed note and surrounding breath
sound as intended. These measurements do not establish a listening preference.

### Recorded variation attack

Record-based variations used to start 40 ms before the first labelled note,
which could drop an earlier captured breath or pickup. They now start at the
beginning of the capture with a 4 ms edge fade. If the first labelled note
changes pitch, a captured lead-in of at least 20 ms plays at its original pitch
and crossfades into the variation. A synthetic short pickup followed by a
labelled note reproduced the cut and verified the scheduled fix. Compare a
fresh real-flute turn by ear to judge how naturally the attack comes back.

### Short replies in the saved 29 November sessions

The 31-turn Small variation session around 20:38–20:41 IST contains seven
one- or two-note replies. Each scheduled reply has the same number of notes
as the detected phrase. At 20:40:15 the archive has two detected notes totaling
213 ms and no reply WAV, consistent with the 250 ms minimum total detected note
duration for Small variation. The newest saved session, around 20:55–20:58 IST,
has 16 matching heard and reply counts ranging from 3 to 14 notes.

These counts locate the short replies in the detected phrase supplied to the
composer. Whether the detector missed played notes, the phrase ended early,
or the player played a short phrase requires comparing the heard WAV with the
detected notes. The scheduled reply and reply WAV can then be compared for
audible omissions. This review used archive metadata and did not assess the
recordings by ear.

### Fast notes in the 6 December session

The archive has 15 turns. The final turn at 15:29:41 IST used Echo mode.
Replaying its heard WAV through the default detector reproduces the single
saved note. The pitch tracker also sees a neighboring pitch about 170–235 ms
into the clip. That run spans about 64 ms, below the 70 ms segmentation
minimum. The same passage is present in the digital reply at the same timing
with a waveform correlation of 0.991. An earlier Echo at 15:29:18 contains
a fast passage with three additional short segments when tested at 40 ms.
That passage also plays in the archived output at its original timing.
The Echo at 15:29:24 has zero labels and still renders its captured audio.

The WAV replay reconstructs windows using the default tuning and an estimated
noise floor. Lowering the duration threshold also admits brief pitches in
transitions. The saved audio establishes which portions reached the reply
mix. Player confirmation is needed to classify the short segments as intended
notes or ornamentation. The archive cannot resolve notes played outside the
capture windows or assess what reached the listener through the speakers.

### Full-session microphone recording

The desktop archive retains the eight most recent full-session microphone
recordings, including sessions with no detected turns. The WAV contains raw
mono Float32 PCM from the capture worklet before software pitch detection
or reply gating. It can include room sounds and acoustic pickup from the
speakers. Reply WAVs remain available on individual turns. The continuous
recording is saved at Rest, or when opening Agent Control ends an active
session. Closing the app before ending a session can lose that recording.
The session WAV stays on this device unless explicitly exported. Clearing
the archive removes session and turn recordings together. Long takes use
more space and are subject to local storage and WAV size limits.

### Full-session recording confirmed a reply-gate cutoff

In the 6 December 15:51 IST session, both turn clips aligned sample-for-sample
with the continuous recording. The second phrase starts around 14.65 s into
the full take. The preceding reply keeps the detector gated until about
16.97 s, and the second turn's input clip starts at 16.98 s, during its
final pitch. Replaying the complete second phrase from the full-session WAV
recovers the preceding pitches with the default detector. The start of this
phrase fell inside the mic gate during the first Echo reply's quiet ending.
The quiet time used to detect the end of the first turn was included in the
literal Echo's playback duration, followed by the feedback tail.

[View the timeline and debugging case study](debugging/echo-reply-gate-cuts-off-next-phrase.html).

Literal Echo now plays the captured performance through the dry master output.
It trims the quiet endpoint wait by inspecting waveform level, keeps a short
release margin, and uses a 200 ms feedback guard after playback. Heard WAVs
and full-session WAVs retain the original input. Synthetic replies and recorded
variations still use the reverberant path and its existing guard. Speaker
behavior and the perceived handoff still need a fresh real-flute test.

An offline reconstruction using the archived microphone PCM estimates the
updated gate would open at 14.49 s into the case-study take, before the
second phrase at 14.65 s. Running the detector from that point recovers all
seven notes. This retests the timing on the original input. Playback with
the new mix still needs to be checked in the room.

### Headphone interruption experiment

In Settings, turn on **Interrupt Echo with headphones** and select **Echo me**.
Try **Pause before reply** at 300 ms for short exchanges. During an automatic
literal reply and its feedback guard, the live input keeps the existing pre-roll.
Two consecutive voiced hops above the onset threshold start the next turn and
fade the current reply. The first qualifying frame and the audio leading up to
it are retained. Use headphones to keep Echo out of the mic. The option defaults
to off. Speaker playback and real bansuri attacks still need listening checks.

### Speaker handoff

Automatic literal Echo sends its post-mix output to the mic capture worklet as
a silent timing reference. With headphone interruption off, the detector can
reopen once the scheduled reply has ended, the output has been quiet for at
least 100 ms, and the latest mic window is below the existing release
threshold. Otherwise the existing 200 ms guard applies. An audible drone can
keep the mixed output above the quiet threshold. Continuous session WAVs still
retain the raw mic signal. This experiment covers the transition after
playback. Speaker overlap and the range of real room tails still need separate
validation.

### Live Looper

Open **Looper** from the app header or the Stage toolbar. Select **Record first
loop**, play, and choose **Close loop**. The first take trims quiet at the edges
and keeps rests between notes. The trimmed take sets the length. **Add layer**
waits for the next loop boundary, then
records one pass while the other layers keep playing. Use the position ring to
anticipate the entry. You can undo the newest overdub or pause and restart the
stack. The looper supports up to eight layers and a 60-second first take. It
keeps the recordings in memory until you confirm clearing the layers or leaving.

**Reduce speaker bleed** requests platform echo cancellation for the looper
microphone. Speaker recapture and input/output latency vary by device and room.
Verify timing and flute fidelity with a real speaker take.

### Session listeners

The three icons in the top-right corner show local observations from the latest
saved session. **Rasa** offers a musical question, **Laya** looks at detected
note lengths and phrasing, and **Setu** reviews the app's behavior. Hover or
focus an icon to read its observation. Select it to open Agent Control with
that perspective selected.

When sending a message, you can attach the selected session’s note summary.
It contains up to 12 retained turns, note counts, short excerpts of the
symbolic logs, explicit reactions, and any player note reviews. The audio
stays local. Choose a different listener to review a proposal from another
perspective. **Use as handoff** puts Setu’s proposal into an editable message
for another listener or configured agent, and **Save proposal** saves the
full text for later use. Changes to the app are reviewable proposals.
