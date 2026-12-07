import { renderMusicalVersion } from '@/audio/musicCursorPlayback';
import type { MusicalSource } from '@/music/musicCursor';
import { requestReflection } from '@/agent/reflectionClient';
import { routeCapturedPhrase } from '@/music/turnRouting';
import { useVoiceCommands } from './useVoiceCommands';
import { fluteCommand, voiceCommand, type HandsFreeCommand } from '@/music/handsFree';
import { studyById, studyNotes } from '@/music/ragaLibrary';
import { useCallback, useEffect, useRef, useState } from 'react';
import { rms } from '@/audio/pitch';
import { analyseWindow, cloneTuning, echoPlaybackDuration, ECHO_FEEDBACK_GUARD, normalizeReplyPause, phraseCaptureLimit, REPLY_PAUSE_MS, TUNING_DEFAULTS, type Capture, type Tuning } from '@/audio/pipeline';
import { segmentNotes, type Frame } from '@/audio/phrase';
import { createOutput, playBeat, playOwnVoice, playPhrase, playRecording, startDrone, type Recording } from '@/audio/voice';
import { createSessionWavWriter, encodeWav, saveTurn, updateTurn, type ArchivedTurn } from '@/audio/agentArchive';
import { createOnsets, detectOnsets } from '@/audio/onset';
import { clearPhraseTelemetry, createTelemetry, trace, type AudioTelemetry } from '@/audio/telemetry';
import { nextSam, respondBeat, toBeat, type Hit, type Slot } from '@/music/rhythm';
import { composeResponse, type Note, type Offer, type Response, type Technique } from '@/music/companion';
import { addToHistogram, matchRaga, ragaById, type Raga } from '@/music/ragas';
import { BANSURI_KEYS } from '@/music/swara';
import { freshPractice, restorePractice, practiceFocus, practiceTurn, type PracticeMemory, type PracticeStyle } from '@/music/practice';
import { evolveTurn, freshEvolution, restoreEvolution, reactToEvolution, reflectionContext, type EvolutionMemory, type EvolutionDecision, type Reaction, type Reflection } from '@/music/evolution';

export type Phase = 'idle' | 'starting' | 'listening' | 'playing' | 'responding' | 'tuning';

export interface CapturedPhrase { frames: Frame[]; refDb: number; notes: Note[]; saHz: number; ragaId: string; audibleSeconds: number; capture: Capture; tuning: Tuning }

interface Settings {
  playVersion: 2;
  agentReflection: boolean;
  showNotes: boolean;
  replyPauseMs: number;
  headphoneInterrupt: boolean;
  style: PracticeStyle;
  saHz: number;
  tuned: boolean; // Sa was measured from the player's own flute (octave included)
  ownVoice: boolean; // recorded sound for variations; Echo me always uses the full capture
  ragaId: string; // 'follow' = let the raga emerge from the player
  mode: 'flute' | 'beat'; // beat = strokes on a tabla, a table, anything (rhythm-companion skill)
}

const DEFAULTS: Settings = { playVersion: 2, agentReflection: false, showNotes: false, headphoneInterrupt: false, replyPauseMs: REPLY_PAUSE_MS.initial, style: 'evolve', saHz: BANSURI_KEYS.find((k) => k.key === 'E')!.saHz, tuned: false, ownVoice: true, ragaId: 'follow', mode: 'flute' };
const STORE = 'echo-flute-flow:settings';

// What the companion remembers of you between sessions — never a score (VISION: no gamification).
interface Journey {
  evolution: EvolutionMemory;
  practice: PracticeMemory;
  exchanges: number; // how far our dialogue has come
  lastRaga: string | null;
  heard: Record<Technique, number>; // techniques you have played at least once
}
const JOURNEY = 'echo-flute-flow:journey';
const FRESH: Journey = { evolution: freshEvolution(), practice: freshPractice(), exchanges: 0, lastRaga: null, heard: { glide: 0, swell: 0, pulse: 0, shake: 0 } };
const loadJourney = (): Journey => {
  try {
    const j = JSON.parse(localStorage.getItem(JOURNEY) ?? '{}');
    return {
      exchanges: Number.isFinite(j?.exchanges) && j.exchanges >= 0 ? j.exchanges : 0,
      lastRaga: ragaById(j?.lastRaga)?.id ?? null,
      heard: Object.fromEntries(Object.keys(FRESH.heard).map((k) => [k, Number.isFinite(j?.heard?.[k]) && j.heard[k] >= 0 ? j.heard[k] : 0])) as Journey['heard'],
      practice: restorePractice(j?.practice),
      evolution: restoreEvolution(j?.evolution),
    };
  } catch {
    return { ...FRESH, heard: { ...FRESH.heard }, practice: freshPractice(), evolution: freshEvolution() };
  }
};
const saveJourney = (j: Journey) => {
  try {
    localStorage.setItem(JOURNEY, JSON.stringify(j));
  } catch {
    /* private mode: we just won't remember */
  }
};
const MAX_RESUME = 12; // a returning player resumes the dialogue, capped so it still starts gently

const loadSettings = (): Settings => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {};
    const { saHz, tuned, ownVoice, ragaId, mode, style, agentReflection, showNotes } = { ...DEFAULTS, ...stored };
    return {
      saHz: Number.isFinite(saHz) && saHz >= 120 && saHz <= 1200 ? saHz : DEFAULTS.saHz,
      tuned: tuned === true && Number.isFinite(saHz) && saHz >= 120 && saHz <= 1200,
      ownVoice: ownVoice !== false, ragaId: ragaById(ragaId)?.id ?? 'follow',
      mode: mode === 'beat' ? 'beat' : 'flute',
      playVersion: 2, agentReflection: agentReflection === true, showNotes: showNotes === true,
      replyPauseMs: normalizeReplyPause(stored.replyPauseMs),
      headphoneInterrupt: stored.headphoneInterrupt === true,
      style: style === 'echo' || style === 'vary' || style === 'raga' ? style : style === 'learn' && stored.playVersion === 2 ? 'learn' : 'evolve',
    };
  } catch {
    return DEFAULTS;
  }
};

const TAIL = 0.8; // s of reverb the mic must not hear
const TUNE_TIME = 1.5; // s of held Sa for calibration
const TUNE_STEADY = 40; // ¢ a held Sa may wander before the hold starts over
const SPEAKER_QUIET_WAIT = 0.1; // Shortest speaker handoff, measured on the audio clock.
const PREROLL = 8; // windows (~0.17s) kept before a phrase starts, so the attack isn't clipped
// Moves that mirror the player's own notes can be voiced with the player's own recording.
const OWN_MOVES = new Set(['echo', 'variation', 'breath', 'extend']);
const BEAT_WAIT = [0.8, 1.6]; // s of quiet that ends a beat: twice its longest gap, within these bounds
const MAX_BEAT = 8; // s — a beat that never pauses still gets an answer

export function useCompanion(archiveEnabled = false) {
  const telemetry = useRef<AudioTelemetry>(null);
  if (!telemetry.current) telemetry.current = createTelemetry();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [commands, setCommands] = useState({ flute: false, voice: false });
  const commandSettings = useRef(commands);
  const [phase, setPhase] = useState<Phase>('idle');
  const [level, setLevel] = useState(0);
  const [liveSemi, setLiveSemi] = useState<number | null>(null);
  const [played, setPlayed] = useState<Note[]>([]);
  const [reply, setReply] = useState<Note[]>([]);
  const [replyIdx, setReplyIdx] = useState<number | null>(null);
  const [whisper, setWhisper] = useState('');
  const [emerged, setEmerged] = useState<Raga | null>(null);
  const [droneOn, setDroneOn] = useState(false);
  const [tuneProgress, setTuneProgress] = useState(0);
  // The raw material of the last phrase, for the hidden "What I heard" view and fixtures.
  const [lastPhrase, setLastPhrase] = useState<CapturedPhrase | null>(null);
  const practiceCapture = useRef<((attempt: CapturedPhrase) => void) | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const archive = useRef({ tap: null as AudioWorkletNode | null, sink: null as GainNode | null,
    stopRecording: null as (() => void) | null,
    currentId: null as string | null, session: undefined as ArchivedTurn['session'], preview: 0, stopPreview: null as (() => void) | null });
  const reportArchiveError = () => setArchiveError('The local archive could not save audio.');
  const [error, setError] = useState<string | null>(null);
  const [practice, setPractice] = useState(() => loadJourney().practice);
  const [canReplay, setCanReplay] = useState(false);
  const [replySpeed, setReplySpeedState] = useState(1);
  const [evolution, setEvolution] = useState(() => loadJourney().evolution);
  const [decision, setDecision] = useState<EvolutionDecision | null>(null);
  const [agentState, setAgentState] = useState<{ status: 'off' | 'ready' | 'thinking' | 'unavailable'; ms?: number }>({ status: 'off' });
  const [beat, setBeat] = useState<{ heard: Slot[]; reply: Slot[] }>({ heard: [], reply: [] });

  // Audio callbacks use refs so permission waits and worklet messages never read stale React state.
  const s = useRef({
    replySpeed: 1,
    session: 0,
    reflection: null as Reflection | null,
    reflectionRequest: null as AbortController | null,
    sink: null as GainNode | null,
    practiceTurns: 0,
    lastReply: null as { res: Response; notes: Note[]; rec: Recording | null; recordedFallback?: boolean } | null,
    tuneLastAt: 0,
    ctx: null as AudioContext | null,
    out: null as AudioNode | null,
    dryOut: null as AudioNode | null,
    capture: null as AudioWorkletNode | null,
    worklet: null as Promise<void> | null, // module load, once per AudioContext
    source: null as MediaStreamAudioSourceNode | null,
    stream: null as MediaStream | null,
    wakeLock: null as WakeLockSentinel | null,
    timers: [] as number[], // pending reply timers — cleared on Rest
    stopVoice: null as null | (() => void),
    studyStop: null as null | (() => void),
    phase: 'idle' as Phase,
    floor: 0.005,
    peakDb: -Infinity, // the player's full breath this session — dynamics are relative to it
    frames: [] as Frame[],
    phraseStart: 0,
    silenceStart: null as number | null,
    muteUntil: 0,
    dryReplyEnd: null as number | null,
    interruptOnset: null as Frame | null,
    tuneHz: [] as number[],
    hist: Array(12).fill(0) as number[],
    phrases: 0,
    exchange: 0,
    emerged: null as Raga | null,
    stopDrone: null as null | (() => void),
    heardAt: 0,
    tick: 0,
    hopSec: 1024 / 48000,
    recent: [] as (number | null)[], // last few frames' cents, for a steady live display
    awaitQuiet: false, // after tuning, the held Sa must end before a phrase can begin
    chunks: [] as { t: number; data: Float32Array }[], // the phrase being recorded (plus pre-roll)
    journey: loadJourney(),
    offer: null as Offer | null, // a phrase the companion offered, awaiting your echo
    onsets: createOnsets(),
    hits: [] as Hit[], // the beat being played
    beatExchange: 0,
    tuning: { ...cloneTuning(TUNING_DEFAULTS), phrase: { ...TUNING_DEFAULTS.phrase, silenceToEnd: settings.replyPauseMs / 1000 } },
    settings,
  });
  s.current.settings = settings;

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(settings));
    } catch {
      /* private mode: settings just won't persist */
    }
  }, [settings]);

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      s.current.timers = s.current.timers.filter((timer) => timer !== id);
      fn();
    }, Math.max(0, ms));
    s.current.timers.push(id);
  };

  const go = (p: Phase) => {
    if (s.current.phase !== p) {
      const info = {
        idle: ['capture', 'Session resting', 'Microphone released; playback stopped.'],
        starting: ['capture', 'Opening microphone', 'Waiting for browser permission and capture worklet.'],
        listening: ['capture', 'Listening for your phrase', 'Input analysis resumes after the feedback guard.'],
        playing: ['phrase', 'Collecting your phrase', 'Audio-clock frames and your original sound are held in memory.'],
        responding: ['output', 'Reply scheduled', 'Input analysis is gated until playback and its tail finish.'],
        tuning: ['analysis', 'Calibrating Sa', 'Measuring the median pitch of a steady 1.5-second hold.'],
      } as const;
      const [stage, label, detail] = info[p];
      trace(telemetry.current, stage, label, detail);
    }
    if (p !== 'responding') {
      s.current.dryReplyEnd = null;
      s.current.interruptOnset = null;
    }
    s.current.phase = p;
    setPhase(p);
  };

  const ensureAudio = async () => {
    const st = s.current;
    if (!st.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      st.ctx = new Ctx();
      const monitor = st.ctx.createAnalyser();
      monitor.fftSize = 2048;
      const { input, dry } = createOutput(st.ctx, monitor);
      st.out = input;
      st.dryOut = dry;
      Object.assign(telemetry.current, { context: st.ctx, output: monitor });
    }
    if (st.ctx.state === 'suspended') await st.ctx.resume();
    return st.ctx;
  };

  const connectArchive = async (ctx: AudioContext) => {
    if (!archiveEnabled || archive.current.tap) return;
    await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}archive.worklet.js`);
    if (ctx.state === 'closed') return;
    const tap = new AudioWorkletNode(ctx, 'archive-tap', { channelCount: 2, channelCountMode: 'explicit' });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    telemetry.current.output?.connect(tap);
    tap.connect(sink).connect(ctx.destination);
    tap.port.onmessage = ({ data }: MessageEvent<{ id: string; samples: Float32Array[] }>) => {
      if (data.samples[0]?.length) {
        updateTurn(data.id, { output: encodeWav(data.samples, ctx.sampleRate) }).catch(reportArchiveError);
      }
    };
    Object.assign(archive.current, { tap, sink });
  };

  const stopArchivePlayback = () => {
    const state = archive.current;
    state.preview++;
    state.stopPreview?.();
    state.stopPreview = null;
  };

  const playArchive = async (sound: Blob | Note[], saHz: number, onEnd: () => void, excerpt?: { start: number; duration: number }) => {
    if (s.current.phase !== 'idle' || !archiveEnabled) { onEnd(); return; }
    stopArchivePlayback();
    const token = archive.current.preview;
    const ctx = await ensureAudio();
    const finish = () => {
      if (archive.current.preview !== token) return;
      archive.current.stopPreview = null;
      onEnd();
    };
    if (Array.isArray(sound)) {
      if (archive.current.preview !== token || s.current.phase !== 'idle') return;
      const voice = playPhrase(ctx, s.current.out!, sound, saHz);
      const timer = window.setTimeout(finish, (voice.end - ctx.currentTime + TAIL) * 1000);
      archive.current.stopPreview = () => { voice.stop(); window.clearTimeout(timer); };
      return;
    }
    const buffer = await ctx.decodeAudioData(await sound.arrayBuffer());
    if (archive.current.preview !== token || s.current.phase !== 'idle') return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => { source.disconnect(); finish(); };
    archive.current.stopPreview = () => source.stop();
    if (!excerpt) source.start();
    else {
      const start = Math.min(buffer.duration, Math.max(0, excerpt.start));
      source.start(0, start, Math.min(excerpt.duration, buffer.duration - start));
    }
  };

  const rememberTurn = (notes: Note[], recording: Recording | null, result?: {
    notes: Note[]; move: string; start: number; starts: number[]; end: number; gateEnd: number;
  }) => {
    if (!archiveEnabled) return;
    const st = s.current;
    const id = crypto.randomUUID();
    if (result) archive.current.currentId = id;
    const heardStart = recording?.t0 ?? notes[0]?.at ?? 0;
    const turn: ArchivedTurn = {
      id, session: archive.current.session, timestamp: Date.now(), saHz: st.settings.saHz, style: st.settings.style,
      heard: notes.map((note) => ({ ...note, at: note.at === undefined ? undefined : note.at - heardStart })),
      reply: result?.notes.map((note, i) => ({ ...note, at: result.starts[i] === undefined ? undefined : result.starts[i] - result.start })) ?? [],
      move: result?.move ?? null, reaction: null,
      input: recording ? encodeWav([recording.buffer.getChannelData(0)], recording.buffer.sampleRate) : null,
      output: null,
    };
    if (result && st.ctx && result.end > result.start) {
      const { sampleRate } = st.ctx;
      archive.current.tap?.port.postMessage({
        type: 'start', id, start: Math.round(result.start * sampleRate),
        end: Math.round(result.gateEnd * sampleRate),
      });
    }
    saveTurn(turn).catch(reportArchiveError);
  };

  const cancelReflection = () => {
    s.current.reflectionRequest?.abort();
    s.current.reflectionRequest = null;
    s.current.reflection = null;
    setAgentState({ status: 'off' });
  };

  const reflectInBackground = () => {
    const st = s.current;
    const turn = st.journey.evolution.turns;
    if (!st.settings.agentReflection || st.settings.style !== 'evolve' || st.reflectionRequest || turn % 4 !== 2) return;
    const controller = new AbortController();
    st.reflectionRequest = controller;
    const session = st.session;
    const started = performance.now();
    setAgentState({ status: 'thinking' });
    // No await in the musical response path. A late proposal is optional and expires.
    const context = reflectionContext(st.journey.evolution, st.settings.ragaId);
    void requestReflection(context, controller).then((proposal) => {
      if (session !== st.session || st.reflectionRequest !== controller || !st.settings.agentReflection) return;
      const ms = performance.now() - started;
      if (st.journey.evolution.turns - turn < 3) st.reflection = proposal;
      setAgentState({ status: 'ready', ms });
      trace(telemetry.current, 'response', 'Background reflection received', `${ms.toFixed(0)} ms · proposed ${proposal.action}; checked against current phrase and local preferences before use.`);
    }).catch(() => {
      if (session === st.session && st.reflectionRequest === controller) {
        setAgentState({ status: 'unavailable' });
        trace(telemetry.current, 'response', 'Local dialogue continues', 'Agent reflection unavailable or timed out; audio did not wait.');
      }
    }).finally(() => {
      if (st.reflectionRequest === controller) st.reflectionRequest = null;
    });
  };

  const respond = (notes: Note[], rec: Recording | null) => {
    const responseStarted = performance.now();
    const st = s.current;
    const chosen = ragaById(st.settings.ragaId);

    st.phrases++;
    let story: string | null = null;
    if (!chosen && st.settings.style !== 'learn' && st.settings.style !== 'evolve') {
      st.hist = addToHistogram(st.hist, notes);
      const m = matchRaga(st.hist);
      const returning = m?.raga.id === st.journey.lastRaga; // a raga we shared before comes back sooner
      if (m && m.score >= 0.8 && st.phrases >= (returning ? 1 : 3) && m.raga.id !== st.emerged?.id) {
        st.emerged = m.raga;
        setEmerged(m.raga);
        story = returning ? `We're back in ${m.raga.name}. ${m.raga.story}` : `You've wandered into ${m.raga.name}. ${m.raga.story}`;
      }
    }

    // Remember which techniques you've used, so demonstrations can favour the ones you haven't.
    const j = st.journey;
    if (notes.some((n) => n.glide)) j.heard.glide++;
    if (notes.some((n) => n.shape === 'swell')) j.heard.swell++;
    if (notes.some((n) => n.pulse)) j.heard.pulse++;
    if (notes.some((n) => n.shake)) j.heard.shake++;
    const unheard = (Object.keys(j.heard) as Technique[]).filter((k) => j.heard[k] === 0);

    let raga = chosen ?? st.emerged ?? (st.settings.style === 'raga' ? matchRaga(st.hist)?.raga ?? null : null);
    let res: Response;
    if (st.settings.style === 'evolve') {
      const turn = evolveTurn(notes, j.evolution, chosen, Math.random, st.reflection);
      st.reflection = null;
      j.evolution = turn.memory;
      setEvolution(turn.memory);
      setDecision(turn.decision);
      raga = chosen;
      res = turn.response;
    } else if (st.settings.style === 'learn') {
      const turn = practiceTurn(notes, { memory: j.practice, selected: st.settings.ragaId, offer: st.offer, turns: st.practiceTurns, unheard });
      j.practice = turn.memory;
      st.practiceTurns = turn.turns;
      setPractice(turn.memory);
      raga = turn.raga;
      res = turn.response;
    } else {
      res = composeResponse(notes, { raga, exchange: st.exchange, unheard, preference: st.settings.style });
    }
    telemetry.current.processingMs.response = performance.now() - responseStarted;
    st.exchange++;
    st.offer = res.offer;
    Object.assign(j, { exchanges: j.exchanges + 1, lastRaga: raga?.id ?? j.lastRaga });
    saveJourney(j);
    setPlayed(notes);
    setWhisper(story ?? res.whisper);
    st.lastReply = { res, notes, rec };
    trace(telemetry.current, 'response', `Response selected · ${res.move}`, `${st.settings.style} · ${res.notes.length} notes${raga ? ` · ${raga.name}` : ''}. Local musical rules and practice memory.`);
    setCanReplay(true);
    soundReply(res, notes, rec, st.replySpeed, true);
    reflectInBackground();
  };

  const soundReply = (res: Response, notes: Note[], rec: Recording | null, requestedSpeed: number, archiveTurn = false, recordedFallback = false) => {
    const st = s.current;
    const ctx = st.ctx!;
    // With no labelled notes, a literal capture is the only available rendering.
    const speed = recordedFallback || (rec && !res.notes.length) ? 1 : requestedSpeed;
    setReply(res.notes);
    setReplyIdx(null);
    setLiveSemi(null);
    setLevel(0);
    st.frames = [];
    st.chunks = [];
    st.silenceStart = null;
    st.recent = [];

    // Leading notes that came from the player can be sung back in the player's own sound.
    const renderStarted = performance.now();
    const dryMirror = st.settings.style === 'echo' ||
      (st.settings.style === 'evolve' && st.settings.ownVoice && res.move === 'echo');
    const literal = speed === 1 && rec !== null && (recordedFallback || dryMirror);
    let own = 0;
    if (!literal && speed === 1 && st.settings.ownVoice && rec && OWN_MOVES.has(res.move)) {
      while (own < res.notes.length && res.notes[own].at !== undefined) own++;
    }
    const source = (at: number) => notes.find((n) => n.at === at)!;
    const cents = (n: Note) => n.semi * 100 + (n.bend ?? 0);

    let t = ctx.currentTime + 0.15;
    const recordingStart = t;
    const starts: number[] = [];
    const stops: (() => void)[] = [];
    if (literal) {
      const v = playRecording(ctx, st.dryOut!, rec!, t);
      starts.push(...res.notes.map((n) => t + Math.max(0, (n.at ?? rec!.t0) - rec!.t0)));
      stops.push(v.stop);
      own = res.notes.length;
      t = v.end;
    } else if (own > 0) {
      const segs = res.notes.slice(0, own).map((n, i) => {
        const src = source(n.at!);
        const next = res.notes[i + 1];
        return {
          from: i === 0 ? rec!.t0 : n.at!,
          to: i + 1 < own ? next.at! : src.at! + src.dur + (own === res.notes.length ? 0.25 : 0.05),
          shift: cents(n) - cents(src), // 0 unless the companion corrected or moved this note
        };
      });
      const firstOnset = res.notes[0].at!;
      const preRoll = Math.max(0, firstOnset - rec!.t0);
      // Preserve unlabelled pickups at their original pitch when the first labelled note changes.
      const separateLeadIn = segs[0].shift !== 0 && preRoll >= 0.02;
      if (separateLeadIn) {
        segs[0].from = firstOnset;
        segs.unshift({ from: rec!.t0, to: firstOnset, shift: 0 });
      }
      const v = playOwnVoice(ctx, st.out!, rec!, segs, t);
      if (separateLeadIn) starts.push(...v.starts.slice(1));
      else starts.push(v.starts[0] + preRoll / 2 ** (segs[0].shift / 1200), ...v.starts.slice(1));
      stops.push(v.stop);
      t = v.end + 0.05;
    }
    const synth = (literal ? [] : res.notes.slice(own)).map((n) => ({ ...n, dur: n.dur / speed, restAfter: (n.restAfter ?? 0) / speed }));
    const v = playPhrase(ctx, st.out!, synth, st.settings.saHz, t);
    stops.push(v.stop);
    starts.push(...v.starts);
    const end = synth.length ? v.end : t;
    const replyStart = literal || own > 0 ? recordingStart : starts[0] ?? t;
    const gateEnd = end + (literal ? ECHO_FEEDBACK_GUARD : TAIL);
    telemetry.current.processingMs.voice = performance.now() - renderStarted;
    Object.assign(telemetry.current, {
      move: res.move, voice: literal || own ? (synth.length ? 'hybrid' : 'recording') : 'synthesis',
      ownNotes: own, synthNotes: synth.length, starts, replyStart,
      replyEnd: end, muteUntil: gateEnd, hz: null, clarity: null, cents: null, gate: 'reply',
    });
    trace(telemetry.current, 'voice', literal ? 'Replaying the full captured phrase' : own ? 'Rendering your recorded sound' : 'Rendering the synthesized flute', literal
      ? `${(end - recordingStart).toFixed(2)} s of dry recorded flute ending before the phrase-closing wait.`
      : `${own} recorded + ${synth.length} synthesized notes${speed !== 1 ? ` · ${speed}× speed` : ''}; scheduled on the AudioContext clock.`);
    st.stopVoice = () => stops.forEach((f) => f());

    // Light up each swara of the reply as it sounds.
    starts.forEach((at, i) => later(() => setReplyIdx(i), (at - ctx.currentTime) * 1000));
    st.muteUntil = gateEnd;
    st.dryReplyEnd = literal && archiveTurn ? end : null;
    st.interruptOnset = null;
    go('responding');
    later(() => {
      setReplyIdx(null);
      st.stopVoice = null;
      if (st.phase === 'responding') go('listening');
    }, (st.muteUntil - ctx.currentTime) * 1000);
    if (archiveTurn) rememberTurn(notes, rec, { notes: speed === 1 ? res.notes : synth, move: res.move,
      start: replyStart, starts, end, gateEnd });
  };

  /** Answer a beat in time: the reply comes in on the player's own next sam. */
  const runCommand = (command: HandsFreeCommand) => {
    const st = s.current;
    if (practiceCapture.current || st.phase !== 'listening' || st.settings.mode !== 'flute' ||
        !st.ctx || st.ctx.currentTime < st.muteUntil || st.awaitQuiet) return;
    const previous = st.lastReply;
    if (command === 'again' && previous) {
      setWhisper('Listen once more.');
      soundReply(previous.res, previous.notes, previous.rec, st.replySpeed, false, previous.recordedFallback);
      return;
    }
    let response: Response;
    if (command === 'bhupali') {
      response = { notes: studyNotes(studyById('bhupali')!, 'phrase'), move: 'pakad',
        offer: null, whisper: 'Here’s a phrase inspired by Bhupali.' };
    } else if (command === 'variation' && previous?.notes.length) {
      response = composeResponse(previous.notes, { raga: null, exchange: st.exchange, preference: 'vary' });
    } else {
      setWhisper('Play a phrase first, then ask me to answer it.');
      return;
    }
    setWhisper(response.whisper);
    // Command replies leave the musical turn and its feedback attached to the original exchange.
    soundReply(response, [], null, st.replySpeed);
  };

  const voice = useVoiceCommands(commands.voice && settings.mode === 'flute' && phase === 'listening', (text) => {
    if (!commandSettings.current.voice) return;
    const command = voiceCommand(text);
    if (command) runCommand(command);
  });

  const answerBeat = (hits: Hit[]) => {
    const st = s.current;
    const ctx = st.ctx!;
    const phraseStarted = performance.now();
    const b = toBeat(hits);
    telemetry.current.processingMs.phrase = performance.now() - phraseStarted;
    if (!b) {
      setWhisper('A few more strokes — give me a little pattern to hold.');
      return go('listening');
    }
    const responseStarted = performance.now();
    const res = respondBeat(b, st.beatExchange++);
    telemetry.current.processingMs.response = performance.now() - responseStarted;
    trace(telemetry.current, 'phrase', 'Rhythm grid inferred', `${hits.length} strokes became a ${b.slots.length}-slot cycle.`);
    const renderStarted = performance.now();
    const v = playBeat(ctx, st.out!, res.slots, b.step, st.settings.saHz, nextSam(b, ctx.currentTime + 0.1));
    telemetry.current.processingMs.voice = performance.now() - renderStarted;
    st.stopVoice = v.stop;
    Object.assign(telemetry.current, {
      move: res.whisper, voice: 'percussion', ownNotes: 0, synthNotes: res.slots.filter(Boolean).length,
      starts: v.starts, replyStart: v.starts[0] ?? ctx.currentTime,
      replyEnd: v.end, muteUntil: v.end + TAIL, hz: null, clarity: null, cents: null, gate: 'reply',
      noteCount: hits.length,
    });
    trace(telemetry.current, 'response', 'Beat response scheduled', `${b.slots.length} slots; ${Math.round(b.step * 1000)} ms grid; aligned to your next sam.`);
    setBeat({ heard: b.slots, reply: res.slots });
    setWhisper(res.whisper);
    v.starts.forEach((at, i) => res.slots[i] && later(() => setReplyIdx(i), (at - ctx.currentTime) * 1000));
    st.muteUntil = v.end + TAIL;
    st.onsets = createOnsets(); // it will next hear the room after our tail, not mid-stroke
    go('responding');
    later(() => {
      setReplyIdx(null);
      st.stopVoice = null;
      if (st.phase === 'responding') go('listening');
    }, (st.muteUntil - ctx.currentTime) * 1000);
  };

  const onBeatWindow = (buf: Float32Array, tEnd: number, lvl: number) => {
    const st = s.current;
    if (++st.tick % 2 === 0) setLevel(Math.min(1, lvl * 6));
    const started = performance.now();
    const hits = detectOnsets(st.onsets, buf, tEnd, st.ctx!.sampleRate);
    telemetry.current.processingMs.analysis = performance.now() - started;
    if (hits.length) {
      st.heardAt = tEnd;
      if (st.phase === 'listening') go('playing');
      if (st.phase === 'playing') st.hits.push(...hits);
    }
    const h = st.hits;
    if (st.phase !== 'playing' || !h.length) return;
    const longest = Math.max(0, ...h.slice(1).map((x, i) => x.t - h[i].t));
    const wait = Math.min(BEAT_WAIT[1], Math.max(BEAT_WAIT[0], 2 * longest));
    Object.assign(telemetry.current, { phraseSeconds: tEnd - h[0].t, phraseFrames: h.length, silenceSeconds: tEnd - h[h.length - 1].t, silenceTarget: wait });
    if (tEnd - h[h.length - 1].t < wait && tEnd - h[0].t < MAX_BEAT) return;
    st.hits = [];
    answerBeat(h);
  };

  /** One analysis frame, delivered by the capture worklet on the audio clock. */
  const onWindow = (buf: Float32Array, now: number, renderActiveAt?: number) => {
    const st = s.current;
    const { ctx } = st;
    if (!ctx || st.phase === 'idle' || st.phase === 'starting') return;

    const lvl = rms(buf);
    const T = st.tuning;
    const on = Math.max(T.gate.floorMin, st.floor * T.gate.onTimesFloor);
    const off = on * T.gate.offRatio;

    const replyEnd = st.dryReplyEnd;
    const dryHandoff = st.phase === 'responding' && replyEnd !== null
      && st.settings.mode === 'flute';
    const canInterrupt = dryHandoff && st.settings.style === 'echo' && st.settings.headphoneInterrupt;
    const meter = telemetry.current;
    if (dryHandoff && !canInterrupt && now < st.muteUntil
      && renderActiveAt !== undefined
      && now >= Math.max(replyEnd, renderActiveAt) + SPEAKER_QUIET_WAIT
      && lvl <= off) {
      st.muteUntil = now;
      trace(meter, 'capture', 'Speaker handoff reopened', 'Master output and microphone settled before the fixed feedback guard expired.');
    }
    meter.input = buf;
    meter.windows++;
    meter.db = 20 * Math.log10(Math.max(lvl, 1e-6));
    meter.thresholdDb = 20 * Math.log10(on);
    meter.muteUntil = st.muteUntil;
    meter.gate = now < st.muteUntil ? 'reply' : st.awaitQuiet ? 'settling' : 'open';
    meter.hz = null;
    meter.clarity = null;
    meter.cents = null;

    const gated = now < st.muteUntil;
    if (gated && !canInterrupt) return;
    const onset = canInterrupt ? st.interruptOnset : null;
    if (!gated && st.phase === 'responding') {
      st.timers.forEach((id) => window.clearTimeout(id));
      st.timers = [];
      setReplyIdx(null);
      st.stopVoice = null;
      go('listening');
    }
    if (st.settings.mode === 'beat') {
      onBeatWindow(buf, now + st.hopSec, lvl);
      return;
    }
    if (st.awaitQuiet) {
      if (lvl > off) return;
      st.awaitQuiet = false;
    }
    // Record the newest hop of samples: the phrase itself, or a short pre-roll while waiting.
    st.chunks.push({ t: now, data: buf.slice(buf.length >> 1) });
    if (st.phase !== 'playing' && st.chunks.length > PREROLL) st.chunks.shift();

    const inPhrase = st.phase === 'playing' || st.phase === 'tuning';
    const started = performance.now();
    // Gate → YIN → voicing (airy tone still counts; below mandra Pa is drone/hum). Same code as replay().
    const { p, cents, db, air } = analyseWindow(buf, ctx.sampleRate, st.settings.saHz, st.floor, T);
    // Retain the last actual measurement while silence or the reply gate skips YIN.
    if (lvl > off) meter.processingMs.analysis = performance.now() - started;
    const loud = lvl > on && cents !== null;
    if (gated) {
      // Confirm across consecutive hops and retain the first voiced frame for segmentation.
      st.interruptOnset = loud ? { t: now, cents, db, air } : null;
      if (!onset || !loud) return;
      st.stopVoice?.();
      st.timers.forEach((id) => window.clearTimeout(id));
      st.timers = [];
      st.stopVoice = null;
      st.muteUntil = now;
      setReplyIdx(null);
      Object.assign(meter, { gate: 'open', muteUntil: now });
      trace(meter, 'capture', 'Echo interrupted', 'A new flute onset opened the headphone handoff.');
      go('listening');
    }
    if (!inPhrase && !gated && lvl <= on) st.floor = st.floor * 0.98 + lvl * 0.02;
    Object.assign(meter, { hz: p?.hz ?? null, clarity: p?.clarity ?? null, cents, silenceTarget: T.phrase.silenceToEnd });
    meter.history.push({ at: now, cents, db });
    if (meter.history.length > 280) meter.history.shift();
    if (loud) st.heardAt = now;

    // Show a swara only once 3 frames agree — transitions between notes would flash false swaras.
    st.recent = [...st.recent.slice(-2), cents];
    const steady = st.recent.length === 3 && st.recent.every((c) => c !== null && Math.abs(c - cents!) < 40);
    if (++st.tick % 2 === 0) {
      setLevel(Math.min(1, lvl * 6));
      setLiveSemi((prev) => (steady ? Math.round(cents! / 100) : cents === null ? null : prev)); // hold through transitions
    }

    if (st.phase === 'tuning') {
      // Tune on the raw pitch: the old Sa may be wrong by an octave, so no flute-range filter here.
      if (!(p && p.clarity > T.voicing.clarity && lvl > on)) {
        if (now - st.tuneLastAt > 0.2) { st.tuneHz = []; setTuneProgress(0); }
        return;
      }
      st.tuneLastAt = now;
      const median = () => [...st.tuneHz].sort((a, b) => a - b)[st.tuneHz.length >> 1];
      if (st.tuneHz.length > 4 && Math.abs(1200 * Math.log2(p.hz / median())) > TUNE_STEADY) {
        st.tuneHz = []; // it moved — a Sa has to be held, so start the hold again
        setWhisper('Hold it steady — one long, easy Sa…');
      }
      st.tuneHz.push(p.hz);
      const progress = Math.min(1, (st.tuneHz.length * st.hopSec) / TUNE_TIME);
      setTuneProgress(progress);
      if (progress >= 1) {
        st.settings = { ...st.settings, saHz: median(), tuned: true };
        setSettings(st.settings);
        setWhisper("That's your Sa — everything I play will sit on it. Now play anything.");
        setTuneProgress(0);
        st.awaitQuiet = true; // the Sa is still sounding — it is not a phrase
        st.recent = [];
        setLiveSemi(null); // it was named against the old Sa
        go('listening');
      }
      return;
    }

    if (st.phase === 'listening' && loud) {
      go('playing');
      st.frames = onset ? [onset] : [];
      st.phraseStart = onset?.t ?? now;
      Object.assign(meter, { phraseSeconds: 0, phraseFrames: 0, silenceSeconds: 0 });
    }
    if (st.phase !== 'playing') return;

    const sounding = lvl > off && cents !== null;
    st.frames.push({ t: now, cents: sounding ? cents : null, db, air });
    if (!sounding) st.silenceStart ??= now;
    else st.silenceStart = null;
    Object.assign(meter, {
      phraseSeconds: now - st.phraseStart, phraseFrames: st.frames.length,
      silenceSeconds: st.silenceStart === null ? 0 : now - st.silenceStart,
    });

    const quietLongEnough = st.silenceStart !== null && now - st.silenceStart > T.phrase.silenceToEnd;
    const captureLimit = phraseCaptureLimit(T.phrase);
    if (quietLongEnough || now - st.phraseStart > captureLimit) {
      const quietFrom = st.silenceStart;
      st.silenceStart = null;
      const phraseStarted = performance.now();
      const phrasePeak = Math.max(...st.frames.map((f) => f.db));
      const capture: Capture = { chunks: st.chunks, sampleRate: ctx.sampleRate, saHz: st.settings.saHz, floor: st.floor, peakBefore: st.peakDb, exchange: st.exchange };
      st.peakDb = Math.max(st.peakDb - 1, phrasePeak); // slowly forgets, so a quieter room re-scales
      const notes = segmentNotes(st.frames, st.peakDb, T.segment);
      const command = !practiceCapture.current && quietLongEnough && commandSettings.current.flute ? fluteCommand(notes) : null;
      if (command) {
        Object.assign(st, { frames: [], chunks: [], recent: [] });
        setLiveSemi(null);
        go('listening');
        runCommand(command);
        return;
      }
      const rec = toRecording(ctx, st.chunks);
      if (rec && quietFrom !== null) {
        rec.echoDuration = echoPlaybackDuration(rec.buffer.getChannelData(0), ctx.sampleRate, quietFrom - rec.t0, st.floor);
      }
      meter.processingMs.phrase = performance.now() - phraseStarted;
      meter.noteCount = notes.length;
      trace(meter, 'phrase', `${notes.length} notes segmented`, `${st.frames.length} frames · ${quietLongEnough ? 'breath pause' : `${captureLimit}-second limit`} ended the phrase. Pitch, timing and breath become note objects.`);
      const captured: CapturedPhrase = { frames: st.frames, refDb: st.peakDb, notes, saHz: st.settings.saHz, ragaId: st.settings.ragaId, audibleSeconds: rec?.echoDuration ?? rec?.buffer.duration ?? 0, capture, tuning: cloneTuning(T) };
      if (practiceCapture.current) {
        const onAttempt = practiceCapture.current;
        rest();
        onAttempt(captured);
        return;
      }
      setLastPhrase(captured);
      st.chunks = [];
      const route = routeCapturedPhrase(st.settings.style, notes, st.frames, rec !== null);
      if (route === 'recorded-fallback') {
        const res: Response = { notes: [], move: 'echo', offer: null, whisper: 'I echoed your recording.' };
        st.lastReply = { res, notes: [], rec, recordedFallback: true };
        setPlayed(notes);
        setDecision(null);
        setWhisper(res.whisper);
        setCanReplay(true);
        trace(meter, 'response', 'Recorded fallback selected', 'Voiced capture with too little labelled duration for a symbolic reply.');
        soundReply(res, notes, rec, 1, true, true);
        return;
      }
      if (route === 'skip') {
        rememberTurn(notes, rec);
        return go('listening');
      }
      respond(notes, rec);
    }
  };

  const toRecording = (ctx: AudioContext, chunks: { t: number; data: Float32Array }[]): Recording | null => {
    if (!chunks.length) return null;
    const hop = chunks[0].data.length;
    const buffer = ctx.createBuffer(1, hop * chunks.length, ctx.sampleRate);
    chunks.forEach((c, i) => buffer.copyToChannel(c.data, 0, i * hop));
    return { buffer, t0: chunks[0].t };
  };

  const keepAwake = async () => {
    const session = s.current.session;
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (session !== s.current.session || !s.current.stream) await lock?.release();
      else s.current.wakeLock = lock;
    } catch {
      /* not supported or denied: the screen may sleep, listening continues */
    }
  };

  const begin = useCallback(async () => {
    const st = s.current;
    if (st.phase !== 'idle') return;
    st.studyStop?.();
    stopArchivePlayback();
    const session = ++st.session;
    if (archiveEnabled) archive.current.session = { id: crypto.randomUUID(), startedAt: Date.now() };
    go('starting');
    setError(null);
    let stream: MediaStream | null = null;
    try {
      // Resume the output context in the click gesture, before waiting for permission.
      const ctx = await ensureAudio();
      if (session !== st.session) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (session !== st.session) { stream.getTracks().forEach((t) => t.stop()); return; }
      st.stream = stream; // Rest owns it even while the worklet is loading.
      st.worklet ??= ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}capture.worklet.js`).catch((err) => {
        st.worklet = null;
        throw err;
      });
      await st.worklet;
      if (session === st.session) await connectArchive(ctx).catch(() => setArchiveError('Reply audio capture is unavailable. Input audio and note logs can still be saved.'));
      if (session !== st.session) { stream.getTracks().forEach((t) => t.stop()); return; }
      const source = ctx.createMediaStreamSource(stream);
      const capture = new AudioWorkletNode(ctx, 'capture', { numberOfInputs: 2 });
      const sink = ctx.createGain();
      sink.gain.value = 0; // keeps the worklet pulled by the graph without sounding the mic
      Object.assign(st, { source, capture, sink });
      source.connect(capture).connect(sink).connect(ctx.destination);
      st.dryOut?.connect(capture, 0, 1);
      Object.assign(telemetry.current, { connected: true, windows: 0, history: [], phraseFrames: 0, phraseSeconds: 0, silenceSeconds: 0, noteCount: 0, voice: null, move: null });
      trace(telemetry.current, 'capture', 'AudioWorklet connected', `${ctx.sampleRate} Hz · 2048-sample windows · 1024-sample hop. Browser audio processing requested off.`);
      const recording = archiveEnabled ? archive.current.session : undefined;
      // Archive the full microphone stream before forwarding windows to the gated detector.
      const writer = recording ? createSessionWavWriter(recording, ctx.sampleRate) : null;
      let finishTimer: number | undefined;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(finishTimer);
        capture.port.close();
        void writer?.save().catch(reportArchiveError);
      };
      if (writer) {
        archive.current.stopRecording = () => {
          capture.port.postMessage({ type: 'finish' });
          finishTimer = window.setTimeout(finish, 500);
        };
      }
      capture.port.onmessage = ({ data }) => {
        if (finished) return;
        if (data.tail) {
          writer?.append(data.tail);
          finish();
          return;
        }
        const samples = data.win as Float32Array;
        writer?.append(samples.subarray(samples.length >> 1));
        if (session === st.session) onWindow(samples, data.t - st.hopSec, data.renderActiveAt);
      };
      st.journey = loadJourney();
      setPractice(st.journey.practice);
      setEvolution(st.journey.evolution);
      setDecision(null);
      const back = st.journey.exchanges > 0;
      Object.assign(st, {
        stream, source, capture, sink, practiceTurns: 0, hopSec: 1024 / ctx.sampleRate, offer: null,
        heardAt: ctx.currentTime, exchange: Math.min(st.journey.exchanges, MAX_RESUME), phrases: 0, peakDb: -Infinity, hist: Array(12).fill(0),
      });
      const last = back && st.journey.lastRaga ? ragaById(st.journey.lastRaga) : null;
      const welcome = back ? (last ? `Welcome back. Last time we wandered in ${last.name}. ` : 'Welcome back. ') : '';
      keepAwake();
      if (st.settings.mode === 'beat') {
        setWhisper(`${welcome}Give me a beat — on your tabla, a table, anything — then pause.`);
        go('listening');
      } else if (st.settings.tuned) {
        setWhisper(`${welcome}I'm listening. Play a phrase, then let it rest.`);
        go('listening');
      } else {
        // First time with this flute: the opening exchange is Sa itself.
        st.tuneHz = [];
        if (st.stopDrone) {
          st.stopDrone();
          st.stopDrone = null;
          setDroneOn(false);
          st.muteUntil = ctx.currentTime + 3.3; // drone fade/disconnect plus reverb tail
        }
        setWhisper(st.settings.style === 'evolve' ? 'Start with a comfortable home note. Hold it gently so I can find your flute’s centre.' : 'Before we play — give me your Sa. Play it and hold it, long and easy.');
        go('tuning');
      }
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      if (session !== st.session) return;
      rest();
      const name = (err as DOMException)?.name;
      setError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Your browser blocked the microphone. Allow it from the address bar, then try again.'
          : 'I couldn\'t reach a microphone. Check that one is connected and selected.',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rest = useCallback(() => {
    practiceCapture.current = null;
    const st = s.current;
    clearPhraseTelemetry(telemetry.current);
    stopArchivePlayback();
    archive.current.tap?.port.postMessage({ type: 'stop' });
    archive.current.currentId = null;
    st.reflectionRequest?.abort();
    st.reflectionRequest = null;
    st.reflection = null;
    setAgentState({ status: 'off' });
    st.session++;
    st.timers.forEach((id) => window.clearTimeout(id));
    st.studyStop?.();
    st.stopVoice?.();
    st.stream?.getTracks().forEach((t) => t.stop());
    if (archive.current.stopRecording) {
      archive.current.stopRecording();
      archive.current.stopRecording = null;
    } else {
      st.capture?.port.close();
    }
    if (st.capture) st.dryOut?.disconnect(st.capture, 0, 1);
    st.capture?.disconnect();
    st.sink?.disconnect();
    st.source?.disconnect();
    st.wakeLock?.release().catch(() => {});
    st.stopDrone?.();
    st.stopDrone = null;
    setDroneOn(false);
    Object.assign(st, { stream: null, source: null, capture: null, sink: null, wakeLock: null, chunks: [], recent: [], silenceStart: null, awaitQuiet: false, tuneHz: [], floor: 0.005, onsets: createOnsets(), lastReply: null, timers: [], stopVoice: null, frames: [], hits: [], emerged: null, muteUntil: st.ctx ? st.ctx.currentTime + TAIL + 0.15 : 0, offer: null });
    setReplyIdx(null);
    setEmerged(null);
    setLevel(0);
    setLiveSemi(null);
    setWhisper('');
    setPlayed([]);
    setReply([]);
    setBeat({ heard: [], reply: [] });
    setCanReplay(false);
    setTuneProgress(0);
    Object.assign(telemetry.current, {
      connected: false, input: new Float32Array(2048), hz: null, clarity: null, cents: null,
      db: -120, gate: 'off', phraseFrames: 0, phraseSeconds: 0, silenceSeconds: 0,
      replyStart: 0, replyEnd: 0, muteUntil: 0, starts: [], history: [],
      noteCount: 0, move: null, voice: null, ownNotes: 0, synthNotes: 0,
    });
    go('idle');
  }, []);

  const tuneSa = useCallback(() => {
    if (s.current.phase !== 'listening' || s.current.settings.mode !== 'flute') return;
    cancelReflection();
    setDecision(null);
    clearPhraseTelemetry(telemetry.current);
    if (s.current.stopDrone) {
      s.current.stopDrone();
      s.current.muteUntil = s.current.ctx!.currentTime + 3.3;
      s.current.stopDrone = null;
    }
    setDroneOn(false);
    Object.assign(s.current, { tuneHz: [], chunks: [], frames: [], offer: null, lastReply: null, silenceStart: null, awaitQuiet: false });
    setCanReplay(false);
    setPlayed([]);
    setReply([]);
    setTuneProgress(0);
    setWhisper('Play your Sa and hold it steady…');
    go('tuning');
  }, []);

  const toggleDrone = useCallback(async () => {
    const st = s.current;
    if (st.stopDrone) {
      st.stopDrone();
      st.stopDrone = null;
      setDroneOn(false);
    } else {
      const session = st.session;
      const ctx = await ensureAudio();
      if (session !== st.session || st.stopDrone) return;
      st.stopDrone = startDrone(ctx, st.out!, st.settings.saHz);
      setDroneOn(true);
    }
  }, []);

  // Retune a running drone when Sa changes.
  useEffect(() => {
    const st = s.current;
    if (!st.stopDrone || !st.ctx) return;
    st.stopDrone();
    st.stopDrone = startDrone(st.ctx, st.out!, settings.saHz);
  }, [settings.saHz]);

  // A wake lock is released whenever the page is hidden; take it back on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && s.current.stream) keepAwake();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Gentle nudge if nothing is coming in.
  useEffect(() => {
    if (phase !== 'listening') return;
    const id = window.setInterval(() => {
      const st = s.current;
      if (st.ctx && st.ctx.currentTime - st.heardAt > 8 && st.phrases === 0 && !st.offer) {
        setWhisper("I can't hear you yet — is the right microphone selected?");
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(
    () => () => {
      const st = s.current;
      st.session++;
      stopArchivePlayback();
      archive.current.stopRecording = null;
      archive.current.tap?.port.close();
      archive.current.tap?.disconnect();
      archive.current.sink?.disconnect();
      Object.assign(archive.current, { tap: null, sink: null });
      st.reflectionRequest?.abort();
      st.wakeLock?.release().catch(() => {});
      st.studyStop?.();
      st.stopVoice?.();
      st.sink?.disconnect();
      st.timers.forEach((id) => window.clearTimeout(id));
      st.capture?.port.close();
      st.stopDrone?.();
      st.stream?.getTracks().forEach((t) => t.stop());
      if (st.ctx && st.ctx.state !== 'closed') st.ctx.close();
      Object.assign(st, { ctx: null, out: null, dryOut: null, stopDrone: null, worklet: null });
    },
    [],
  );

  const chooseRaga = (ragaId: string) => {
    if (s.current.phase !== 'idle' && s.current.phase !== 'listening') return;
    clearPhraseTelemetry(telemetry.current);
    cancelReflection();
    setDecision(null);
    Object.assign(s.current, { emerged: null, offer: null, practiceTurns: 2, hist: Array(12).fill(0), phrases: 0, lastReply: null });
    setCanReplay(false);
    setPlayed([]);
    setReply([]);
    setEmerged(null);
    s.current.settings = { ...s.current.settings, ragaId };
    setSettings(s.current.settings);
  };

  const setMode = (mode: Settings['mode']) => {
    const st = s.current;
    if (st.phase === 'starting') return;
    cancelReflection();
    setDecision(null);
    st.timers.forEach((id) => window.clearTimeout(id));
    st.stopVoice?.();
    Object.assign(st, { timers: [], stopVoice: null, hits: [], frames: [], chunks: [], recent: [], offer: null, lastReply: null, silenceStart: null, onsets: createOnsets(), muteUntil: st.ctx ? st.ctx.currentTime + TAIL + 0.15 : 0, awaitQuiet: false });
    st.settings = { ...st.settings, mode }; // onWindow may run before React re-renders
    clearPhraseTelemetry(telemetry.current);
    setSettings((p) => ({ ...p, mode }));
    setReplyIdx(null);
    setLiveSemi(null);
    setPlayed([]);
    setReply([]);
    setCanReplay(false);
    if (st.phase !== 'idle') {
      setWhisper(mode === 'beat' ? 'Give me a beat — on your tabla, a table, anything — then pause.' : "I'm listening. Play a phrase, then let it rest.");
      go('listening');
      if (mode === 'flute' && !st.settings.tuned) tuneSa();
    }
  };

  return {
    telemetry,
    commands, voice,
    setCommandEnabled: (method: 'flute' | 'voice', enabled: boolean) => {
      commandSettings.current = { ...commandSettings.current, [method]: enabled };
      setCommands(commandSettings.current);
    },
    archiveError, playArchive, stopArchivePlayback,
    evolution, decision, agentState,
    canReact: settings.style === 'evolve' && !!decision && canReplay && !!evolution.last && !evolution.last.reaction && phase === 'listening',
    react: (reaction: Reaction) => {
      const st = s.current;
      if (st.phase !== 'listening' || st.settings.style !== 'evolve' || !st.lastReply || st.lastReply.recordedFallback || !st.journey.evolution.last) return;
      const next = reactToEvolution(st.journey.evolution, st.journey.evolution.last.turn, reaction);
      if (next === st.journey.evolution) return;
      st.journey.evolution = next;
      const archivedId = archive.current.currentId;
      if (archivedId) updateTurn(archivedId, { reaction }).catch(reportArchiveError);
      setEvolution(next);
      saveJourney(st.journey);
      // A proposal made before this explicit reaction must not override it.
      cancelReflection();
      setWhisper(reaction === 'more' ? 'I’ll remember this idea and lean toward replies like it.' : 'I’ll give that gesture less room. Let’s find another direction.');
    },
    setAgentReflection: (enabled: boolean) => {
      cancelReflection();
      s.current.settings = { ...s.current.settings, agentReflection: enabled };
      setSettings(s.current.settings);
    },
    setShowNotes: (showNotes: boolean) => setSettings((p) => ({ ...p, showNotes })),
    setHeadphoneInterrupt: (headphoneInterrupt: boolean) => setSettings((prev) => ({ ...prev, headphoneInterrupt })),
    setReplyPauseMs: (ms: number) => {
      const replyPauseMs = normalizeReplyPause(ms);
      s.current.tuning.phrase.silenceToEnd = replyPauseMs / 1000;
      setSettings((prev) => ({ ...prev, replyPauseMs }));
    },
    /** Ultra engineering: the tuning the live engine uses now. */
    tuning: () => s.current.tuning,
    applyTuning: (t: Tuning) => {
      const replyPauseMs = normalizeReplyPause(t.phrase.silenceToEnd * 1000);
      s.current.tuning = cloneTuning(t);
      s.current.tuning.phrase.silenceToEnd = replyPauseMs / 1000;
      setSettings((prev) => ({ ...prev, replyPauseMs }));
    },
    beat, setMode,
    playStudy: async (notes: Note[]) => {
      const st = s.current;
      if (st.phase !== 'idle' || !notes.length) return null;
      const ctx = await ensureAudio();
      if (st.phase !== 'idle') return null;
      st.studyStop?.();
      const voice = playPhrase(ctx, st.out!, notes, st.settings.saHz);
      const stop = () => {
        voice.stop();
        if (st.studyStop === stop) st.studyStop = null;
      };
      st.studyStop = stop;
      return Math.max(0, voice.end - ctx.currentTime);
    },
    stopStudy: () => s.current.studyStop?.(),
    leaveMusicalWorkspace: () => {
      s.current.studyStop?.();
      if (practiceCapture.current) rest();
    },
    playMusicalVersion: async (source: MusicalSource, notes: Note[] | null, speed = 1) => {
      const st = s.current;
      const session = st.session;
      if (st.phase !== 'idle') return null;
      const ctx = await ensureAudio();
      if (st.phase !== 'idle' || st.session !== session) return null;
      st.studyStop?.();
      const voice = renderMusicalVersion(ctx, st.dryOut!, st.out!, source, notes, speed);
      st.studyStop = voice.stop;
      return voice.end - ctx.currentTime;
    },
    recordMusicalAttempt: (onAttempt: (attempt: CapturedPhrase) => void) => {
      const st = s.current;
      if (st.phase !== 'idle' || st.settings.mode !== 'flute' || !st.settings.tuned) return false;
      practiceCapture.current = onAttempt;
      void begin();
      return true;
    },
    phase, level, liveSemi, played, reply, replyIdx, whisper, error, settings, droneOn,
    raga: settings.mode === 'beat' ? null : settings.style === 'learn' ? practiceFocus(practice, settings.ragaId).raga : ragaById(settings.ragaId) ?? emerged,
    focus: practiceFocus(practice, settings.ragaId).focus,
    canReplay,
    canReplaySlower: canReplay && !s.current.lastReply?.recordedFallback,
    replySpeed,
    setReplySpeed: (speed: number) => {
      if (!Number.isFinite(speed) || speed < 0.5 || speed > 1.5) return;
      s.current.replySpeed = speed;
      setReplySpeedState(speed);
    },
    replay: (slower = false) => {
      const st = s.current;
      if (st.phase !== 'listening' || !st.lastReply) return;
      const { res, notes, rec, recordedFallback } = st.lastReply;
      setWhisper(slower && !recordedFallback ? 'On my flute, a little slower. Then it’s your turn.' : 'Listen once more. Then it’s your turn.');
      soundReply(res, notes, rec, slower ? Math.min(st.replySpeed, 0.75) : st.replySpeed, false, recordedFallback);
    },
    lead: () => {
      const st = s.current;
      if (st.phase !== 'listening' || st.settings.mode !== 'flute' || st.settings.style !== 'learn') return;
      const responseStarted = performance.now();
      const turn = practiceTurn([], { memory: st.journey.practice, selected: st.settings.ragaId, offer: st.offer, turns: st.practiceTurns, leadNow: true });
      telemetry.current.processingMs.response = performance.now() - responseStarted;
      if (!turn.response.notes.length) return;
      trace(telemetry.current, 'response', 'Practice phrase selected', `${turn.response.notes.length} notes from the remembered practice path.`);
      st.journey.practice = turn.memory;
      st.practiceTurns = turn.turns;
      st.offer = turn.response.offer;
      st.lastReply = { res: turn.response, notes: [], rec: null };
      setPractice(turn.memory);
      saveJourney(st.journey);
      setCanReplay(true);
      setWhisper(turn.response.whisper);
      soundReply(turn.response, [], null, st.replySpeed, true);
    },
    setStyle: (style: PracticeStyle) => {
      const st = s.current;
      if (st.phase !== 'idle' && st.phase !== 'listening') return;
      clearPhraseTelemetry(telemetry.current);
      cancelReflection();
      setDecision(null);
      Object.assign(st, { offer: null, practiceTurns: 0, lastReply: null });
      st.journey.evolution.last = null;
      if (style === 'evolve') { st.emerged = null; setEmerged(null); }
      setCanReplay(false);
      setReply([]);
      st.settings = { ...st.settings, style };
      setSettings(st.settings);
      setWhisper(style === 'evolve' ? 'Bring an idea. We’ll reflect it, change a little, and find what we enjoy.' : style === 'learn' ? 'We’ll trade your phrases and discover new notes together.' : style === 'echo' ? 'I’ll echo your phrase as you play it.' : style === 'raga' ? 'I’ll explore your phrase through a raga’s note palette.' : 'I’ll keep your phrase and change a little turn.');
    },
    begin, rest, tuneSa, toggleDrone, chooseRaga,
    tuneProgress, lastPhrase,
    setOwnVoice: (ownVoice: boolean) => setSettings((p) => ({ ...p, ownVoice })),
    forget: () => {
      if (s.current.phase !== 'idle' && s.current.phase !== 'listening') return;
      clearPhraseTelemetry(telemetry.current);
      setCanReplay(false);
      setPlayed([]);
      setReply([]);
      setEmerged(null);
      cancelReflection();
      setDecision(null);
      setEvolution(freshEvolution());
      saveJourney(FRESH);
      setPractice(freshPractice());
      Object.assign(s.current, { journey: { ...FRESH, heard: { ...FRESH.heard }, practice: freshPractice(), evolution: freshEvolution() }, exchange: 0, offer: null, practiceTurns: 0, emerged: null, lastReply: null, hist: Array(12).fill(0), phrases: 0 });
      setWhisper("I've let go of our history. We begin again, fresh.");
    },
    // A new key is only a guess at Sa (and its octave) — ask to hear it again.
    setSa: (saHz: number) => {
      if (s.current.phase !== 'idle' && s.current.phase !== 'listening') return;
      cancelReflection();
      setDecision(null);
      s.current.settings = { ...s.current.settings, saHz, tuned: false };
      setSettings(s.current.settings);
      if (s.current.phase === 'listening') tuneSa();
    },
  };
}
