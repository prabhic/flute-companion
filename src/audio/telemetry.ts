/** Read-only instrumentation for the engineering view. Never drives audio decisions. */
export type PipelineStage =
  "capture" | "analysis" | "phrase" | "response" | "voice" | "output";
export interface PipelineEvent {
  id: number;
  at: number;
  stage: PipelineStage;
  label: string;
  detail: string;
}

export interface AudioTelemetry {
  context: AudioContext | null;
  output: AnalyserNode | null;
  input: Float32Array;
  connected: boolean;
  windows: number;
  hz: number | null;
  clarity: number | null;
  cents: number | null;
  db: number;
  thresholdDb: number;
  gate: "off" | "open" | "reply" | "settling";
  // Wall-clock runtime of completed synchronous work. null means it has not run.
  processingMs: Record<'analysis' | 'phrase' | 'response' | 'voice', number | null>;
  phraseSeconds: number;
  phraseFrames: number;
  silenceSeconds: number;
  silenceTarget: number;
  noteCount: number;
  move: string | null;
  voice: "recording" | "synthesis" | "hybrid" | "percussion" | null;
  replyStart: number;
  replyEnd: number;
  muteUntil: number;
  ownNotes: number;
  synthNotes: number;
  starts: number[];
  history: { at: number; cents: number | null; db: number }[];
  events: PipelineEvent[];
  sequence: number;
}

export const createTelemetry = (): AudioTelemetry => ({
  context: null,
  output: null,
  input: new Float32Array(2048),
  connected: false,
  windows: 0,
  hz: null,
  clarity: null,
  cents: null,
  db: -120,
  thresholdDb: -36.5,
  gate: "off",
  processingMs: { analysis: null, phrase: null, response: null, voice: null },
  phraseSeconds: 0,
  phraseFrames: 0,
  silenceSeconds: 0,
  silenceTarget: 0.7,
  noteCount: 0,
  move: null,
  voice: null,
  replyStart: 0,
  replyEnd: 0,
  muteUntil: 0,
  ownNotes: 0,
  synthNotes: 0,
  starts: [],
  history: [],
  events: [],
  sequence: 0,
});

export function trace(
  t: AudioTelemetry,
  stage: PipelineStage,
  label: string,
  detail: string,
) {
  t.events = [
    { id: ++t.sequence, at: t.context?.currentTime ?? 0, stage, label, detail },
    ...t.events,
  ].slice(0, 8);
}

/** Keep the visual phrase state aligned when a user changes the musical context. */
export function clearPhraseTelemetry(t: AudioTelemetry) {
  Object.assign(t, {
    processingMs: { analysis: null, phrase: null, response: null, voice: null },
    phraseSeconds: 0,
    phraseFrames: 0,
    silenceSeconds: 0,
    noteCount: 0,
    move: null,
    voice: null,
    ownNotes: 0,
    synthNotes: 0,
    replyStart: 0,
    replyEnd: 0,
    starts: [],
    history: [],
  });
}
