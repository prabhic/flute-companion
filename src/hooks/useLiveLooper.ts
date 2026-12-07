import { useEffect, useRef, useState } from 'react';
import { loopSoundBounds } from '@/audio/loopTrim';

const MAX_SECONDS = 60;
const MIN_SECONDS = 0.25;
export const MAX_LOOP_LAYERS = 8;
const START_LEAD = 0.05;

type Phase = 'empty' | 'opening' | 'recording' | 'closing' | 'playing' | 'paused' | 'armed' | 'overdubbing';

interface Take {
  start: number;
  end: number;
  chunks: { offset: number; audio: Float32Array }[];
}

interface Layer {
  buffer: AudioBuffer;
  playback?: { source: AudioBufferSourceNode; gain: GainNode };
}

interface Engine {
  context: AudioContext;
  stream?: MediaStream;
  capture?: AudioWorkletNode;
  master: GainNode;
  layers: Layer[];
  take?: Take;
  origin: number;
  closing: boolean;
}

function stopLayer(layer: Layer) {
  const playback = layer.playback;
  if (!playback) return;
  const now = playback.source.context.currentTime;
  playback.gain.gain.cancelScheduledValues(now);
  playback.gain.gain.setTargetAtTime(0, now, 0.003);
  playback.source.stop(now + 0.015);
  layer.playback = undefined;
}

function startLayer(engine: Engine, layer: Layer, when: number) {
  const source = engine.context.createBufferSource();
  source.buffer = layer.buffer;
  source.loop = true;
  const gain = engine.context.createGain();
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(1, when + 0.006);
  source.connect(gain).connect(engine.master);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  const length = layer.buffer.length;
  const offset = Math.max(0, Math.round(when * layer.buffer.sampleRate) - engine.origin) % length;
  source.start(when, offset / layer.buffer.sampleRate);
  layer.playback = { source, gain };
}

function closeEngine(engine: Engine) {
  engine.layers.forEach(stopLayer);
  engine.stream?.getTracks().forEach(track => track.stop());
  engine.capture?.port.close();
  void engine.context.close();
}

export function useLiveLooper(speakerCapture: boolean) {
  const engine = useRef<Engine | null>(null);
  const [phase, setPhase] = useState<Phase>('empty');
  const [count, setCount] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => () => {
    if (engine.current) closeEngine(engine.current);
    engine.current = null;
  }, []);

  const receive = (audio: Engine, { win, t }: { win: Float32Array; t: number }) => {
    const take = audio.take;
    if (!take) return;
    const { context } = audio;
    const end = Math.round(t * context.sampleRate);
    const hop = win.length / 2;
    const from = Math.max(take.start, end - hop);
    const to = Math.min(end, take.end);
    if (to > from) {
      take.chunks.push({ offset: from - take.start, audio: win.slice(win.length - (end - from), win.length - (end - to)) });
      if (audio.layers.length && take.chunks.length === 1) setPhase('overdubbing');
    }
    if (end < take.end) return;

    audio.take = undefined;
    audio.closing = false;
    let captured: Float32Array = new Float32Array(take.end - take.start);
    for (const chunk of take.chunks) captured.set(chunk.audio, chunk.offset);
    if (!audio.layers.length) {
      const bounds = loopSoundBounds(captured, context.sampleRate);
      if (!bounds) {
        closeEngine(audio);
        engine.current = null;
        setPhase('empty');
        setError('No sustained sound was detected. Record again and play a little closer to the microphone.');
        return;
      }
      captured = captured.subarray(bounds.from, bounds.to);
    }
    const buffer = context.createBuffer(1, captured.length, context.sampleRate);
    buffer.getChannelData(0).set(captured);
    // Soften the wrap in each layer without shifting the loop boundary.
    const samples = buffer.getChannelData(0);
    const fade = Math.min(Math.floor(samples.length / 2), Math.round(context.sampleRate * 0.004));
    for (let i = 0; i < fade; i++) {
      samples[i] *= i / fade;
      samples[samples.length - 1 - i] *= i / fade;
    }
    const layer = { buffer };
    const when = Math.ceil((context.currentTime + 0.015) * context.sampleRate);
    if (!audio.layers.length) {
      audio.origin = when;
      setDuration(buffer.duration);
    }
    audio.layers.push(layer);
    const at = when / context.sampleRate;
    audio.master.gain.setTargetAtTime(0.85 / audio.layers.length, at, 0.006);
    startLayer(audio, layer, at);
    setCount(audio.layers.length);
    setPhase('playing');
  };

  const record = async () => {
    if (engine.current) return;
    setError('');
    setPhase('opening');
    let audio: Engine | null = null;
    try {
      const context = new AudioContext();
      const master = context.createGain();
      master.connect(context.destination);
      audio = { context, master, layers: [], origin: 0, closing: false };
      engine.current = audio;
      await context.resume();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: speakerCapture, autoGainControl: false, noiseSuppression: false },
      });
      if (engine.current !== audio) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      audio.stream = stream;
      await context.audioWorklet.addModule(`${import.meta.env.BASE_URL}capture.worklet.js`);
      if (engine.current !== audio) return;
      const capture = new AudioWorkletNode(context, 'capture', { numberOfInputs: 2 });
      audio.capture = capture;
      const sink = context.createGain();
      sink.gain.value = 0;
      context.createMediaStreamSource(stream).connect(capture).connect(sink).connect(context.destination);
      const started = Math.round(context.currentTime * context.sampleRate);
      audio.take = { start: started, end: started + MAX_SECONDS * context.sampleRate, chunks: [] };
      const active = audio;
      capture.port.onmessage = ({ data }) => {
        if (engine.current === active) receive(active, data);
      };
      setPhase('recording');
    } catch {
      if (engine.current !== audio) return;
      if (audio) closeEngine(audio);
      engine.current = null;
      setPhase('empty');
      setError('Could not open the microphone. Check microphone permission and try again.');
    }
  };

  const finish = () => {
    const audio = engine.current;
    if (!audio?.take || audio.closing || audio.layers.length) return;
    const { context, take } = audio;
    const end = Math.round(context.currentTime * context.sampleRate);
    if (end - take.start < MIN_SECONDS * context.sampleRate) {
      setError('Play a short phrase before closing the loop.');
      return;
    }
    setError('');
    audio.closing = true;
    take.end = Math.min(take.end, end);
    setPhase('closing');
  };

  const overdub = () => {
    const audio = engine.current;
    if (!audio || audio.take || !audio.layers[0]?.playback || audio.layers.length >= MAX_LOOP_LAYERS) return;
    const { context, origin } = audio;
    const length = audio.layers[0].buffer.length;
    const soon = Math.ceil((context.currentTime + START_LEAD) * context.sampleRate);
    const start = origin + Math.max(0, Math.ceil((soon - origin) / length)) * length;
    audio.take = { start, end: start + length, chunks: [] };
    setPhase('armed');
  };

  const cancelOverdub = () => {
    const audio = engine.current;
    if (!audio?.layers.length || !audio.take) return;
    audio.take = undefined;
    setPhase('playing');
  };

  const pause = () => {
    const audio = engine.current;
    if (!audio?.layers.length) return;
    audio.take = undefined;
    audio.layers.forEach(stopLayer);
    setPhase('paused');
  };

  const play = () => {
    const audio = engine.current;
    if (!audio?.layers.length || audio.layers[0].playback) return;
    const { context } = audio;
    audio.origin = Math.ceil((context.currentTime + START_LEAD) * context.sampleRate);
    audio.master.gain.cancelScheduledValues(context.currentTime);
    audio.master.gain.setValueAtTime(0.85 / audio.layers.length, context.currentTime);
    audio.layers.forEach(layer => startLayer(audio, layer, audio.origin / context.sampleRate));
    setPhase('playing');
  };

  const undo = () => {
    const audio = engine.current;
    if (!audio || audio.take || audio.layers.length < 2) return;
    const layer = audio.layers.pop()!;
    stopLayer(layer);
    const { context } = audio;
    audio.master.gain.cancelScheduledValues(context.currentTime);
    audio.master.gain.setTargetAtTime(0.85 / audio.layers.length, context.currentTime, 0.02);
    setCount(audio.layers.length);
  };

  const reset = () => {
    if (engine.current) closeEngine(engine.current);
    engine.current = null;
    setCount(0);
    setDuration(0);
    setError('');
    setPhase('empty');
  };

  const position = () => {
    const audio = engine.current;
    const loop = audio?.layers[0];
    if (!audio || !loop?.playback) return 0;
    const elapsed = Math.max(0, audio.context.currentTime * audio.context.sampleRate - audio.origin);
    return (elapsed % loop.buffer.length) / loop.buffer.length;
  };

  return { phase, count, duration, error, record, finish, overdub, cancelOverdub, pause, play, undo, reset, position };
}
