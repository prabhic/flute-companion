// Tap the master bus in a parallel branch. Audio remains on the original output path.
class ArchiveTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.clip = null;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'start') {
        this.finish(this.clip?.written ?? 0);
        const { id, start, end } = data;
        const frames = end - start;
        if (frames > 0 && frames <= 32 * sampleRate) {
          this.clip = { id, start, end, written: 0, channels: [new Float32Array(frames), new Float32Array(frames)] };
        }
      } else if (data.type === 'stop') {
        this.finish(this.clip?.written ?? 0);
      }
    };
  }

  finish(length) {
    if (!this.clip) return;
    const { id, channels } = this.clip;
    const samples = channels.map((channel) => channel.subarray(0, length));
    this.port.postMessage({ id, samples }, channels.map((channel) => channel.buffer));
    this.clip = null;
  }

  process(inputs) {
    const clip = this.clip;
    if (!clip) return true;
    const input = inputs[0];
    const size = input?.[0]?.length ?? 128;
    const from = Math.max(clip.start, currentFrame);
    const to = Math.min(clip.end, currentFrame + size);
    if (to > from) {
      for (let channel = 0; channel < clip.channels.length; channel++) {
        const source = input?.[channel] ?? input?.[0];
        if (source) clip.channels[channel].set(source.subarray(from - currentFrame, to - currentFrame), from - clip.start);
      }
      clip.written = to - clip.start;
    }
    if (currentFrame + size >= clip.end) this.finish(clip.written);
    return true;
  }
}

registerProcessor('archive-tap', ArchiveTap);
