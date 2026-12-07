import type { ReactNode } from 'react';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from "react";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  AudioLines,
  Braces,
  Check,
  ChevronRight,
  CircuitBoard,
  Headphones,
  Maximize2,
  Mic,
  Minimize2,
  Play,
  Radio,
  X,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Volume2,
} from "lucide-react";
import type { AudioTelemetry, PipelineStage } from "@/audio/telemetry";
import type { useCompanion } from "@/hooks/useCompanion";
import { EvolutionControls } from "@/components/EvolutionControls";
import { swara } from "@/music/swara";
import { bol } from "@/music/rhythm";
import "./engineering.css";

type CompanionEngine = ReturnType<typeof useCompanion>;
type Snapshot = AudioTelemetry & { now: number; outputDb: number };
const bounded = (n: number) => Math.max(0, Math.min(1, n));
const dbLabel = (db: number) => (db <= -100 ? "−∞" : db.toFixed(1));
const voiceLabels = {
  recording: "Your recording",
  synthesis: "Flute synthesis",
  hybrid: "Recording + synth",
  percussion: "Percussion synth",
};

function useTelemetry(ref: MutableRefObject<AudioTelemetry>) {
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    ...ref.current,
    now: ref.current.context?.currentTime ?? 0,
    outputDb: -120,
  }));
  useEffect(() => {
    const samples = new Float32Array(2048);
    const update = () => {
      const t = ref.current;
      t.output?.getFloatTimeDomainData(samples);
      const power =
        samples.reduce((total, v) => total + v * v, 0) / samples.length;
      setSnapshot({
        ...t,
        now: t.context?.currentTime ?? 0,
        outputDb: 20 * Math.log10(Math.max(1e-6, Math.sqrt(power))),
      });
    };
    update();
    const id = window.setInterval(update, 80);
    return () => window.clearInterval(id);
  }, [ref]);
  return snapshot;
}

/** Scope reads samples only. Analysis and playback never depend on animation frames. */
function Scope({
  telemetry,
  output = false,
}: {
  telemetry: MutableRefObject<AudioTelemetry>;
  output?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext("2d");
    if (!context) return;
    let width = 1,
      height = 1,
      frame = 0,
      last = 0;
    const samples = new Float32Array(2048);
    const resize = () => {
      width = element.clientWidth;
      height = element.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      element.width = width * scale;
      element.height = height * scale;
      context.setTransform(scale, 0, 0, scale, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (time - last < 32 || document.hidden) return;
      last = time;
      const t = telemetry.current;
      if (output) t.output?.getFloatTimeDomainData(samples);
      const data = output ? samples : t.input;
      context.clearRect(0, 0, width, height);
      context.strokeStyle = "rgba(157,180,204,.09)";
      context.lineWidth = 1;
      for (let x = 0; x < width; x += 32) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, height);
        context.stroke();
      }
      for (let y = 0; y < height; y += 24) {
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(width, y);
        context.stroke();
      }
      context.strokeStyle = output ? "#a1d6f5" : "#ffbe7c";
      context.shadowColor = output ? "#70b9e5" : "#ffac62";
      context.shadowBlur = 9;
      context.lineWidth = 1.6;
      context.beginPath();
      // Fixed visual gain, not normalization: a quiet input remains visibly quiet.
      for (let x = 0; x < width; x++) {
        const index = Math.floor((x / width) * data.length);
        const y =
          height / 2 -
          Math.max(-1, Math.min(1, data[index] * 2)) * height * 0.43;
        if (!x) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
      context.shadowBlur = 0;
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [telemetry, output]);
  return (
    <canvas
      ref={canvas}
      className="eng-scope"
      aria-label={
        output
          ? "Live waveform of the final audio output"
          : "Live microphone waveform"
      }
      role="img"
    />
  );
}

function PitchTrace({ meter }: { meter: Snapshot }) {
  const points = meter.history.filter((f) => meter.now - f.at <= 6);
  const paths: string[] = [];
  let current = "";
  let previousAt = -Infinity;
  for (const p of points) {
    if (p.at - previousAt > 0.08 && current) {
      paths.push(current);
      current = "";
    }
    previousAt = p.at;
    if (p.cents === null) {
      if (current) paths.push(current);
      current = "";
      continue;
    }
    const x = bounded(1 - (meter.now - p.at) / 6) * 600;
    const y = 104 - bounded((p.cents + 700) / 2600) * 94;
    current += `${current ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
  }
  if (current) paths.push(current);
  return (
    <svg
      className="eng-pitch-trace"
      viewBox="0 0 600 120"
      preserveAspectRatio="none"
      role="img"
      aria-label="Six seconds of detected pitch relative to Sa"
    >
      {[0, 700, 1200].map((cents) => (
        <g key={cents}>
          <line
            x1="0"
            x2="600"
            y1={104 - ((cents + 700) / 2600) * 94}
            y2={104 - ((cents + 700) / 2600) * 94}
          />
          <text x="3" y={100 - ((cents + 700) / 2600) * 94}>
            {cents === 0 ? "Sa" : cents === 700 ? "Pa" : "Sa′"}
          </text>
        </g>
      ))}
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

const STAGES = [
  { id: "capture", name: "Capture", subtitle: "Microphone → PCM", icon: Mic },
  {
    id: "analysis",
    name: "Understand",
    subtitle: "Pitch + breath",
    icon: Activity,
  },
  {
    id: "phrase",
    name: "Remember",
    subtitle: "Frames → notes",
    icon: ScanLine,
  },
  {
    id: "response",
    name: "Compose",
    subtitle: "Musical dialogue",
    icon: Braces,
  },
  { id: "voice", name: "Render", subtitle: "Notes → sound", icon: AudioLines },
  {
    id: "output",
    name: "Play back",
    subtitle: "Sound → speakers",
    icon: Volume2,
  },
] as const;

function explanation(
  stage: PipelineStage,
  beat: boolean,
  meter: Snapshot,
  c: CompanionEngine,
) {
  switch (stage) {
    case "capture":
      return {
        title: "A sample-accurate ear.",
        body: "The browser microphone feeds an AudioWorklet on the audio thread. It sends a 2,048-sample window every 1,024 samples, stamped with the audio clock. Echo cancellation, noise suppression and automatic gain are requested off to preserve the instrument.",
        source: "capture.worklet.js → useCompanion.onWindow",
        tags: [
          "Mono PCM",
          "Audio-clock timestamps",
          "No microphone monitoring",
        ],
      };
    case "analysis":
      return beat
        ? {
            title: "Finding the attack in every stroke.",
            body: "The onset detector tracks energy changes and separates low and high strokes. These timestamped hits feed the rhythm engine. Pitch detection is bypassed in Drum mode.",
            source: "audio/onset.ts → detectOnsets",
            tags: ["Energy envelope", "Low / high classification", "Local DSP"],
          }
        : {
            title: "Frequency becomes musical meaning.",
            body: "YIN estimates the fundamental frequency and periodicity clarity. Pitch is measured in cents relative to your Sa. RMS captures breath strength; an adaptive noise gate and a flute-range filter reject quiet or low input. Three agreeing frames stabilize the displayed swara.",
            source: "audio/pitch.ts → yin + rms",
            tags: [
              "YIN pitch detection",
              "Sa-relative cents",
              "Breath dynamics",
            ],
          };
    case "phrase":
      return beat
        ? {
            title: "Strokes become a rhythmic idea.",
            body: "The app gathers stroke timestamps, infers a grid and cycle, then waits for a pause of 0.8–1.6 seconds. The reply is aligned with the next sam inferred from your beat.",
            source: "music/rhythm.ts → toBeat + nextSam",
            tags: ["Adaptive pause", "Grid inference", "8-second limit"],
          }
        : {
            title: "A breath marks the end of a thought.",
            body: "Frames accumulate while you play. A 0.7-second pause closes the phrase, or 12 seconds caps a continuous one. Segmentation extracts notes, durations, glides and breath expression. The original audio stays in an in-memory buffer for your own-sound echo.",
            source: "audio/phrase.ts → segmentNotes",
            tags: [
              "0.7 s breath boundary",
              "Pitch + expression",
              "Temporary audio buffer",
            ],
          };
    case "response":
      return {
        title: c.settings.style === "evolve" ? "A shared vocabulary, growing through play." : "A musical partner, built from rules.",
        body: beat
          ? "The rhythm engine chooses an echo, fill, roll, answer or tihai from your inferred beat. It schedules the response against the same AudioContext clock."
          : c.settings.style === "evolve" ? "The local partner remembers recurring motifs and explicit preferences. It mirrors, changes one turn, repeats an ending or recalls a shared idea. A selected raga is a palette; no exercise is imposed. Optional background agent proposals are validated and expire. Audio never waits for them." : `The ${c.settings.style === "learn" ? "practice engine uses remembered phrase familiarity and imitation matching to choose what to offer next" : c.settings.style === "echo" ? "echo engine preserves the notes, timing and breath of your phrase" : c.settings.style === "raga" ? "raga palette experiment maps notes to a selected or suggested note set, then turns one nearby note; it does not model full raga grammar" : "variation engine keeps your phrase and changes one note"}. This path runs locally as musical rules; it does not call a language model or the separate raga server.`,
        source: beat
          ? "music/rhythm.ts → respondBeat"
          : c.settings.style === "evolve" ? "music/evolution.ts → evolveTurn" : "music/practice.ts + music/companion.ts",
        tags: [
          "Local response engine",
          c.settings.style === "evolve" ? "Explicit preferences" : "Raga-aware rules",
          "Device-only memory",
        ],
      };
    case "voice":
      return {
        title: "Two ways to give a phrase its voice.",
        body: beat
          ? "The percussion synthesizer schedules each stroke on the audio clock, with low and high voices and accent dynamics."
          : "Eligible echoes replay slices of your recording with short crossfades. Moved notes change playback rate, which also changes duration. New notes and slower replays use a breathy oscillator voice with envelopes, filtered noise and ornaments. Both can appear in one reply.",
        source: beat
          ? "audio/voice.ts → playBeat"
          : "audio/voice.ts → playOwnVoice + playPhrase",
        tags: [
          meter.voice ? voiceLabels[meter.voice] : "Awaiting a reply",
          "Audio-clock scheduling",
          "Click-free envelopes",
        ],
      };
    case "output":
      return {
        title: "A reply with room to breathe.",
        body: "The dry voice and generated convolution reverb meet at the master bus. The output scope taps that final mix, including the tanpura when enabled. During replies, input capture continues but analysis is gated until the scheduled end plus a 0.8-second guard, so the app does not answer itself.",
        source: "audio/voice.ts → createOutput",
        tags: ["Dry + reverb", "Final mix monitor", "Feedback guard"],
      };
  }
}

export function Engineering({ c, onOpenLooper, stageListeners }: { c: CompanionEngine; onOpenLooper: () => void; stageListeners?: ReactNode }) {
  const meter = useTelemetry(c.telemetry);
  const [selected, setSelected] = useState<PipelineStage>("analysis");
  const [stage, setStage] = useState(false);
  const [fullscreen, setFullscreen] = useState(() =>
    Boolean(document.fullscreenElement),
  );
  const [displayError, setDisplayError] = useState("");
  const resting = c.phase === "idle";
  const stageAction = resting ? "Begin" : c.phase === "starting" ? "Cancel" : "Stop";
  const Orbit = stage ? "button" : "div";
  const beat = c.settings.mode === "beat";
  const active = c.phase !== "idle" && c.phase !== "starting";
  const responding = c.phase === "responding";
  const sounding =
    responding && meter.now >= meter.replyStart && meter.now < meter.replyEnd;
  const tail = responding && meter.now >= meter.replyEnd;
  const gating = active && (meter.gate === "reply" || responding);
  const incoming = active && !gating && meter.gate !== "settling";
  const recent = (id: PipelineStage) =>
    meter.events.some((e) => e.stage === id && meter.now - e.at < 0.9) &&
    active;
  const lit = {
    capture: active,
    analysis: incoming,
    phrase: c.phase === "playing" || recent("phrase"),
    response: recent("response"),
    voice: sounding,
    output: sounding || tail || c.droneOn,
  };
  const semi = responding
    ? sounding && c.replyIdx !== null
      ? c.reply[c.replyIdx]?.semi
      : null
    : c.phase === "tuning"
      ? null
      : c.liveSemi;
  const currentSwara = semi == null || beat ? null : swara(semi);
  const status =
    c.phase === "idle"
      ? "Ready when you are"
      : c.phase === "starting"
        ? "Opening the microphone"
        : c.phase === "tuning"
          ? "Finding your Sa"
          : tail
            ? "Letting the reply settle"
            : responding
              ? "The companion is answering"
              : c.phase === "playing"
                ? "Your phrase is taking shape"
                : "Listening for your next phrase";
  const detail = explanation(selected, beat, meter, c);
  const metrics = [
    meter.connected
      ? `${((meter.context?.sampleRate ?? 0) / 1000).toFixed(1)} kHz`
      : "Awaiting input",
    beat
      ? "Onset detection"
      : incoming && meter.hz
        ? `${meter.hz.toFixed(1)} Hz`
        : gating
          ? "Analysis gated"
          : "YIN · ready",
    c.phase === "playing"
      ? `${meter.phraseSeconds.toFixed(1)} s collected`
      : meter.noteCount
        ? `${meter.noteCount} ${beat ? "strokes" : "notes"} captured`
        : "Waiting for a phrase",
    meter.move
      ? beat
        ? "Rhythm response"
        : c.settings.style === "evolve" && c.decision ? `${c.decision.action} · ${c.decision.source}` : `${meter.move} · ${c.reply.length} notes`
      : "Local musical rules",
    meter.voice
      ? voiceLabels[meter.voice]
      : beat
        ? "Percussion synthesis"
        : "Recording / synthesis",
    c.droneOn && !responding
      ? "Tanpura drone"
      : tail
        ? "Reverb tail"
        : sounding
          ? "Reply sounding"
          : "Dry + reverb",
  ];
  const latest = (stage: "analysis" | "phrase" | "response" | "voice") => meter.processingMs[stage];
  const processing = (stage: "analysis" | "phrase" | "response" | "voice") => {
    const value = latest(stage);
    return value === null ? "— ms" : `${value < 10 ? value.toFixed(2) : value.toFixed(1)} ms`;
  };
  const timings = [
    meter.connected ? `${(2048 / (meter.context?.sampleRate ?? 48000) * 1000).toFixed(1)} ms window` : "Awaiting mic",
    processing("analysis"), processing("phrase"), processing("response"), processing("voice"),
    sounding ? `${Math.max(0, meter.replyEnd - meter.replyStart).toFixed(2)} s scheduled` : meter.outputDb > -75 ? "Mix active" : "Awaiting audio",
  ];
  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", changed);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStage(false);
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      setDisplayError("");
    } catch {
      setDisplayError(
        "Fullscreen is unavailable in this browser. Stage view still works.",
      );
    }
  };

  return (
    <div
      className={`engineering ${stage ? "eng-stage-view" : ""}`}
      data-phase={c.phase}
    >
      <div className="eng-mode-bar">
        {stage && !beat && (
          <div className="eng-stage-speed" title="Adjusted speeds use the flute synth to keep the same pitches">
            <label>
              Speed
              <select aria-label="Speed" value={c.replySpeed} onChange={(event) => c.setReplySpeed(Number(event.target.value))}>
                <option value={0.5}>0.5×</option>
                <option value={0.75}>0.75×</option>
                <option value={1}>1× Normal</option>
                <option value={1.25}>1.25×</option>
                <option value={1.5}>1.5×</option>
              </select>
            </label>
            <button type="button" onClick={() => c.replay()} disabled={!c.canReplay || c.phase !== "listening"}>
              <Play size={13} /> Replay
            </button>
          </div>
        )}
        {!beat && (
          <div
            className="eng-style-selector"
            role="group"
            aria-label="How we play"
          >
            {(
              [
                { id: "evolve", label: "Play together" },
                { id: "echo", label: "Echo me" },
                { id: "vary", label: "Small variation" },
                { id: "raga", label: "Raga palette" },
                { id: "learn", label: "Guided practice" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                onClick={() => c.setStyle(s.id)}
                aria-pressed={c.settings.style === s.id}
                disabled={c.phase !== "idle" && c.phase !== "listening"}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
        <div className="eng-view-tools">
          {stage && stageListeners}
          {stage && <button type="button" onClick={onOpenLooper}>Looper</button>}
          <button
            aria-pressed={stage}
            aria-label={stage ? "Exit stage view" : "Stage view"}
            title={stage ? "Exit stage view" : undefined}
            onClick={() => setStage(!stage)}
          >
            {stage ? <X size={16} /> : <Radio size={15} />}
            {!stage && "Stage view"}
          </button>
          <button
            className="eng-icon-button"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            title="Fullscreen"
          >
            {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>
      {!stage && (
        <div className="eng-heading">
          <div>
            <p className="eng-eyebrow">
              <span /> ENGINEERING MODE{" "}
              <span className="eng-heading-divider">/</span> THE LIVE AUDIO ENGINE
            </p>
            <h2>
              Hear the music.
              <br className="eng-mobile-break" /> <em>See the machinery.</em>
            </h2>
            <p className="eng-intro">
              From your first breath to the answering note. Every stage, as it
              happens.
            </p>
          </div>
        </div>
      )}
      {displayError && (
        <p role="status" className="eng-display-error">
          {displayError}
        </p>
      )}

      <section
        className={`eng-console ${responding ? "is-reply" : ""}`}
        aria-label="Live engineering pipeline"
      >
        <div className="eng-console-top">
          <span className="eng-eyebrow">
            <CircuitBoard size={14} /> SIGNAL PATH
          </span>
          <span className="eng-local">
            <span /> ON-DEVICE <span className="eng-top-divider">·</span> WEB
            AUDIO
          </span>
        </div>
        <div className="eng-live-heading">
          <div>
            <span className={`eng-status-dot ${active ? "is-live" : ""}`} />
            <h3>{status}</h3>
          </div>
          <span className="eng-clock">
            {active ? "LIVE" : "STANDBY"}{" "}
            <span>
              {meter.context && active ? `${meter.now.toFixed(1)} s` : "—"}
            </span>
          </span>
        </div>
        <div
          className="eng-pipeline"
          role="group"
          aria-label="Inspect a pipeline stage"
        >
          {STAGES.map(({ id, name, subtitle, icon: Icon }, i) => (
            <button
              key={id}
              className={`eng-node ${lit[id] ? "is-active" : ""} ${i >= 4 ? "eng-node-blue" : ""} ${selected === id ? "is-selected" : ""}`}
              onClick={() => {
                setSelected(id);
                if (stage) setStage(false);
              }}
              aria-pressed={selected === id}
              aria-label={`Inspect ${name}`}
            >
              <span className="eng-node-top">
                <span>0{i + 1}</span>
                <Icon size={20} strokeWidth={1.4} />
              </span>
              <strong>{name}</strong>
              <span className="eng-node-subtitle">
                {beat && id === "analysis"
                  ? "Stroke onsets"
                  : beat && id === "phrase"
                    ? "Hits → rhythm"
                    : subtitle}
              </span>
              <span className="eng-node-metric">{metrics[i]}</span>
              <span className="eng-node-timing">{timings[i]}</span>
              <span className="eng-node-indicator">
                <span />
                {lit[id]
                  ? id === "response"
                    ? "JUST COMPOSED"
                    : id === "phrase" && c.phase !== "playing"
                      ? "JUST SEGMENTED"
                      : "ACTIVE"
                  : active
                    ? "WAITING"
                    : "STANDBY"}
              </span>
              {i < 5 && (
                <span
                  className={`eng-connector ${lit[id] && (lit[STAGES[i + 1].id] || recent(STAGES[i + 1].id)) ? "is-flowing" : ""}`}
                  aria-hidden
                >
                  <ChevronRight size={13} />
                </span>
              )}
            </button>
          ))}
        </div>
        <div className={`eng-feedback ${gating ? "is-gated" : ""}`}>
          <span className="eng-feedback-line" />
          <ShieldCheck size={13} />
          <span>
            {gating
              ? `INPUT ANALYSIS GATED · ${Math.max(0, meter.muteUntil - meter.now).toFixed(1)} s TO REOPEN`
              : meter.gate === "settling" && active
                ? "WAITING FOR THE HELD Sa TO END"
                : "FEEDBACK GUARD · LISTEN → REPLY → LISTEN"}
          </span>
          <span className="eng-feedback-line" />
          <ArrowDown size={11} />
        </div>

        <div className={`eng-instruments ${incoming ? "is-input-flow" : ""} ${sounding || tail ? "is-output-flow" : ""}`}>
          <section className="eng-instrument eng-input">
            <div className="eng-instrument-heading">
              <span>
                <Mic size={13} /> MICROPHONE
              </span>
              <span>
                {meter.connected ? `${dbLabel(meter.db)} dBFS` : "DISCONNECTED"}
              </span>
            </div>
            <Scope telemetry={c.telemetry} />
            <div className="eng-instrument-foot">
              <span>
                {meter.connected
                  ? gating
                    ? "Capture continues · analysis gated"
                    : "Raw input · fixed 2× display gain"
                  : "Begin to connect your microphone"}
              </span>
              <span>PCM</span>
            </div>
          </section>
          <section
            className="eng-live-note"
            aria-label="Current musical signal"
          >
            <Orbit
              type={stage ? "button" : undefined}
              aria-label={stage ? stageAction : undefined}
              onClick={stage ? resting ? c.begin : c.rest : undefined}
              className={`eng-note-orbit ${active ? "is-live" : ""} ${responding ? "is-blue" : ""}`}
              style={{ "--signal": c.level } as CSSProperties}
            >
              <span className="eng-note-core">
                {currentSwara && !(stage && resting) ? (
                  <>
                    <strong className="font-deva">{currentSwara.deva}</strong>
                    <span>{currentSwara.roman}</span>
                  </>
                ) : (
                  <>
                    <AudioLines size={35} strokeWidth={1} />
                    <span>
                      {stage
                        ? stageAction
                        : c.phase === "tuning"
                            ? "Hold your Sa"
                            : beat
                              ? "Rhythm"
                              : tail
                                ? "Reverb tail"
                                : responding
                                  ? "Reply"
                                  : resting ? "Standby" : "Listening"}
                    </span>
                  </>
                )}
                {stage && currentSwara && !resting && <span>{stageAction}</span>}
              </span>
            </Orbit>
            <span className="eng-note-caption">
              {c.phase === "tuning"
                ? `CALIBRATING · ${Math.round(c.tuneProgress * 100)}%`
                : responding
                  ? "COMPANION → YOU"
                  : active
                    ? "YOU → COMPANION"
                    : "A TWO-WAY CONVERSATION"}
            </span>
            {stage && c.error && (
              <p className="eng-stage-mic-error" role="status">{c.error}</p>
            )}
          </section>
          <section className="eng-instrument eng-output">
            <div className="eng-instrument-heading">
              <span>
                <Volume2 size={13} /> MASTER OUTPUT
              </span>
              <span>{dbLabel(meter.outputDb)} dBFS</span>
            </div>
            <Scope telemetry={c.telemetry} output />
            <div className="eng-instrument-foot">
              <span>
                {sounding
                  ? voiceLabels[meter.voice ?? "synthesis"]
                  : tail
                    ? "Generated reverb decaying"
                    : c.droneOn
                      ? "Tanpura drone in the mix"
                      : "Waiting for the companion"}
              </span>
              <span>DRY + WET</span>
            </div>
          </section>
        </div>
        <div className={`eng-signal-route ${incoming ? "is-input-flow" : ""} ${sounding || tail ? "is-output-flow" : ""}`} aria-hidden="true">
          <span className="eng-route-endpoint eng-route-in"><Mic size={13} /><i /></span>
          <span className="eng-route-rail"><i /><i /><i /></span>
          <span className="eng-route-label">{incoming ? "INPUT · CAPTURE → ANALYSIS" : sounding || tail ? "OUTPUT · RENDER → SPEAKERS" : "SIGNAL ROUTE · WAITING"}</span>
          <span className="eng-route-rail"><i /><i /><i /></span>
          <span className="eng-route-endpoint eng-route-out"><Volume2 size={13} /><i /></span>
        </div>
        <div className="eng-telemetry-strip">
          <span>
            <i className="eng-key-dot amber" />
            {beat ? "STROKE ANALYSIS" : "PITCH CLARITY"}
            <b>
              {!beat && incoming && meter.clarity !== null
                ? `${Math.round(meter.clarity * 100)}%`
                : "—"}
            </b>
          </span>
          <span>
            {beat ? "ONSET" : "YIN"} / WINDOW
            <b>{processing("analysis")}</b>
          </span>
          <span>
            WINDOW / HOP<b>2,048 / 1,024</b>
          </span>
          <span>
            CAPTURED WINDOWS<b>{meter.windows.toLocaleString()}</b>
          </span>
          <span>
            <i className="eng-key-dot blue" />
            Sa REFERENCE
            <b>
              {c.settings.saHz.toFixed(1)} Hz
              {!c.settings.tuned ? " · untuned" : ""}
            </b>
          </span>
        </div>
      </section>

      <div className="eng-workbench">
        <section className="eng-phrase-panel">
          <div className="eng-panel-title">
            <span className="eng-eyebrow">
              <ScanLine size={14} /> THE MUSICAL MEMORY
            </span>
            <span>{beat ? "STROKES + TIMING" : "PITCH + TIME + BREATH"}</span>
          </div>
          {!beat && (
            <div className="eng-pitch-wrap">
              <PitchTrace meter={meter} />
              <div className="eng-pitch-label">
                <span>Sa-relative pitch</span>
                <span>−6 s → now</span>
              </div>
            </div>
          )}
          <div className="eng-phrase-row">
            <span className="eng-row-label">
              <i className="eng-key-dot amber" /> YOU
            </span>
            <div className="eng-note-sequence">
              {(beat ? c.beat.heard : c.played).length ? (
                beat ? (
                  c.beat.heard.map((s, i) => (
                    <span className="eng-note-chip" key={i}>
                      {bol(s)}
                    </span>
                  ))
                ) : (
                  c.played.map((n, i) => (
                    <span
                      className="eng-note-chip"
                      key={i}
                      style={{ flexGrow: n.dur }}
                      title={`${swara(n.semi).roman} · ${n.dur.toFixed(2)} s`}
                    >
                      {swara(n.semi).short}
                      <small>{n.dur.toFixed(2)}s</small>
                    </span>
                  ))
                )
              ) : (
                <span className="eng-empty">
                  {c.phase === "playing"
                    ? "Collecting frames… notes appear when your phrase ends."
                    : "Your next phrase will take shape here."}
                </span>
              )}
            </div>
          </div>
          <div className="eng-phrase-row eng-reply-row">
            <span className="eng-row-label">
              <i className="eng-key-dot blue" /> REPLY
            </span>
            <div className="eng-note-sequence">
              {(beat ? c.beat.reply : c.reply).length ? (
                beat ? (
                  c.beat.reply.map((s, i) => (
                    <span
                      className={`eng-note-chip ${sounding && c.replyIdx === i ? "is-current" : ""}`}
                      key={i}
                    >
                      {bol(s)}
                    </span>
                  ))
                ) : (
                  c.reply.map((n, i) => (
                    <span
                      className={`eng-note-chip ${sounding && c.replyIdx === i ? "is-current" : ""}`}
                      key={i}
                      style={{ flexGrow: n.dur }}
                      title={`${swara(n.semi).roman} · scheduled note ${i + 1}`}
                    >
                      {swara(n.semi).short}
                      <small>
                        {meter.voice === "recording" || i < meter.ownNotes
                          ? "recorded"
                          : "synth"}
                      </small>
                    </span>
                  ))
                )
              ) : (
                <span className="eng-empty">
                  The response appears after the breath boundary.
                </span>
              )}
            </div>
          </div>
          <div className="eng-boundary">
            <span>
              {c.phase === "tuning" ? "Steady Sa hold" : "Breath boundary"}
            </span>
            <div>
              <i
                style={{
                  width: `${bounded(c.phase === "tuning" ? c.tuneProgress : c.phase === "playing" ? meter.silenceSeconds / meter.silenceTarget : 0) * 100}%`,
                }}
              />
            </div>
            <span>
              {c.phase === "tuning"
                ? "1.5 s"
                : `${meter.silenceTarget.toFixed(1)} s`}
            </span>
          </div>
        </section>
        <section className="eng-inspector" aria-label="Pipeline stage details">
          <div className="eng-panel-title">
            <span className="eng-eyebrow">INSIDE THE ENGINE</span>
            <span>0{STAGES.findIndex((s) => s.id === selected) + 1} / 06</span>
          </div>
          <h3>{detail.title}</h3>
          <p>{detail.body}</p>
          <div className="eng-tags">
            {detail.tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
          <div className="eng-source">
            <Braces size={13} />
            <code>{detail.source}</code>
          </div>
        </section>
      </div>

      <section className="eng-event-log" aria-label="Live engine events">
        <div className="eng-log-title">
          <span className="eng-eyebrow">
            <Radio size={13} /> LIVE TRACE
          </span>
          <span>Actual engine events · audio-clock time</span>
        </div>
        <div className="eng-log-entries">
          {meter.events.length ? (
            meter.events.slice(0, 3).map((event) => (
              <div key={event.id} title={event.detail}>
                <time>{event.at.toFixed(2)}s</time>
                <span
                  className={`eng-event-stage ${event.stage === "voice" || event.stage === "output" ? "is-blue" : ""}`}
                >
                  {event.stage}
                </span>
                <span>{event.label}</span>
                <Check size={12} />
              </div>
            ))
          ) : (
            <div className="eng-log-empty">
              <span>—</span> The trace starts when you Begin. No simulated
              activity.
            </div>
          )}
        </div>
      </section>

      {!stage && (
        <div className="eng-session">
          <div className="eng-session-copy">
            <span className={`eng-whisper-dot ${responding ? "is-blue" : ""}`} />
            <p aria-live="polite">
              {c.error ??
                (c.whisper ||
                  "Bring your flute. Begin, find your Sa, and watch the conversation unfold.")}
            </p>
          </div>
          <div className="eng-session-controls">
            {!beat && c.settings.style === "learn" && (
              <p className="eng-focus">{c.focus}</p>
            )}
            {!beat && active && (
              <div className="eng-replay-controls">
                {c.settings.style === "learn" && (
                  <button disabled={c.phase !== "listening"} onClick={c.lead}>
                    <Sparkles size={13} />
                    You lead
                  </button>
                )}
                <button
                  disabled={!c.canReplay || c.phase !== "listening"}
                  onClick={() => c.replay()}
                >
                  Play it again
                </button>
                <button
                  disabled={!c.canReplaySlower || c.phase !== "listening"}
                  onClick={() => c.replay(true)}
                >
                  Again, slower
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {!stage && <EvolutionControls c={c} engineering />}
      <div className="eng-bottom-note">
        <span>
          <Headphones size={13} /> Headphones keep your microphone clear.
        </span>
        <span>
          CAPTURE <ArrowRight size={10} /> UNDERSTAND <ArrowRight size={10} />{" "}
          RESPOND <ArrowRight size={10} /> REPEAT
        </span>
      </div>
    </div>
  );
}
