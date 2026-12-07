// Fast fidelity regression through the microphone → worklet → recorded reply path.
// Synthetic input only; observes the actual recorded buffers scheduled by the live hook.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const interrupt = process.env.ECHO_CASE === 'interrupt';
const speaker = process.env.ECHO_CASE === 'speaker';
const five = process.env.ECHO_CASE === 'five';
const ownVoice = process.env.ECHO_OWN !== 'off';
const style = process.env.ECHO_CASE === 'vary' ? 'vary' : 'echo';
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(({ five, ownVoice, style, interrupt, speaker }) => {
  localStorage.setItem('echo-flute-flow:settings', JSON.stringify({ playVersion: 2, style, tuned: true, saHz: 330, ownVoice, headphoneInterrupt: interrupt, ...(interrupt || speaker ? { replyPauseMs: 300 } : {}) }));
  window.echoProbe = { sources: [], buffers: new WeakSet() };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset = 0, duration) {
    if (this.buffer && !this.loop && !window.echoProbe.buffers.has(this.buffer)) {
      window.echoProbe.sources.push({ buffer: this.buffer, offset, duration: duration ?? this.buffer.duration - offset, rate: this.playbackRate.value, node: this, when, context: this.context });
    }
    return duration === undefined ? start.call(this, when, offset) : start.call(this, when, offset, duration);
  };
  const stop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function (when) {
    const scheduled = window.echoProbe.sources.find((source) => source.node === this);
    if (scheduled) scheduled.stoppedAt = when;
    return stop.call(this, when);
  };
  if (speaker) {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination, output, input) {
      // Loop the actual speaker mix back into the mic with acoustic delay and attenuation.
      if (destination instanceof AudioWorkletNode && input === 1) {
        const delay = this.context.createDelay();
        delay.delayTime.value = 0.045;
        const gain = this.context.createGain();
        gain.gain.value = 0.35;
        connect.call(this, delay);
        delay.connect(gain).connect(destination, 0, 0);
      }
      return connect.apply(this, arguments);
    };
  }
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext();
    await ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    window.echoProbe.play = (delay = 0.05, pickup = false) => {
      const data = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.4), ctx.sampleRate);
      const samples = data.getChannelData(0);
      // A 45 ms opening touch, a breath gap, then a sustained tone.
      // The short tone is audible in the capture even if segmentation cannot name it.
      for (const [at, duration, hz] of (pickup ? [[0.1, 0.09, 440]] : five ? [[0.1, 0.3, 330], [0.45, 0.045, 440], [0.55, 0.045, 495], [0.65, 0.3, 660], [1.0, 0.045, 550]] : [[0.1, 0.045, 330], [0.235, 0.45, style === 'vary' ? 370 : 660]])) {
        for (let i = Math.floor(at * ctx.sampleRate); i < (at + duration) * ctx.sampleRate; i++) {
          const t = i / ctx.sampleRate - at;
          const envelope = Math.min(1, t / 0.004, (duration - t) / 0.004);
          samples[i] = 0.25 * envelope * Math.sin(2 * Math.PI * hz * t);
        }
      }
      window.echoProbe.buffers.add(data);
      const src = ctx.createBufferSource();
      src.buffer = data;
      src.connect(dest);
      src.start(ctx.currentTime + delay);
    };
    return dest.stream;
  };
}, { five, ownVoice, style, interrupt, speaker });
try {
  await page.goto(process.env.APP_URL ?? 'http://localhost:5180');
  await page.getByRole('button', { name: 'Begin', exact: true }).click();
  await page.getByText('Your turn', { exact: true }).last().waitFor();
  await page.evaluate(() => window.echoProbe.play());
  await page.getByText('Listen…', { exact: true }).last().waitFor({ timeout: 5000 });
  const audibleNotes = await page.locator('body').innerText();
  assert.ok(await page.evaluate(() => window.echoProbe.sources.length > 0), `Echo did not schedule the captured recording (ownVoice=${ownVoice}). UI: ${audibleNotes}`);
  const result = await page.evaluate(() => {
    const sources = window.echoProbe.sources;
    const buffer = sources[0].buffer;
    const data = buffer.getChannelData(0);
    const ranges = sources.filter((s) => s.buffer === buffer).map((s) => [s.offset, s.offset + s.duration]);
    let captured = 0, missing = 0;
    let first = null;
    for (let i = 0; i < data.length; i++) {
      if (Math.abs(data[i]) < 0.03) continue;
      const time = i / buffer.sampleRate;
      first ??= time;
      captured++;
      if (!ranges.some(([from, to]) => time >= from && time < to)) missing++;
    }
    return { captured, missing, first, ranges, captureDuration: buffer.duration, rates: sources.map((source) => source.rate), sampleRate: buffer.sampleRate };
  });
  console.log(JSON.stringify(result));
  assert.ok(result.captured > result.sampleRate * 0.3, 'fixture reached the actual recording');
  assert.equal(result.ranges[0][0], 0, 'the recorded reply starts with the original lead-in');
  if (interrupt) {
    await page.evaluate(() => window.echoProbe.play(0.15, true));
    await page.waitForFunction(() => window.echoProbe.sources.length >= 2, { timeout: 5000 });
    const pickup = await page.evaluate(() => {
      const [first, second] = window.echoProbe.sources;
      return {
        stoppedEarly: first.stoppedAt < first.when + first.duration,
        audibleSeconds: second.buffer.getChannelData(0).filter((x) => Math.abs(x) >= 0.03).length / second.buffer.sampleRate,
      };
    });
    assert.ok(pickup.stoppedEarly, 'the new note stops the active Echo');
    assert.ok(pickup.audibleSeconds > 0.075, 'the short pickup is captured from its attack');
  } else if (speaker) {
    await page.getByText('Your turn', { exact: true }).last().waitFor();
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => window.echoProbe.sources.length), 1,
      'speaker leakage alone does not start a new turn');
    await page.evaluate(() => window.echoProbe.play());
    await page.waitForFunction(() => window.echoProbe.sources.length === 2);
    await page.evaluate(() => {
      const reply = window.echoProbe.sources[1];
      const end = reply.when + reply.duration;
      // The fixture's first sample is 100 ms after its scheduled input start.
      window.echoProbe.play(end - reply.context.currentTime + 0.055, true);
    });
    await page.waitForFunction(() => window.echoProbe.sources.length >= 3);
    const pickupSeconds = await page.evaluate(() => {
      const { buffer } = window.echoProbe.sources[2];
      return buffer.getChannelData(0).filter((x) => Math.abs(x) >= 0.03).length / buffer.sampleRate;
    });
    assert.ok(pickupSeconds > 0.075,
      `the short pickup keeps its attack before the fixed guard would expire (${pickupSeconds}s captured)`);
  } else if (style === 'echo') {
    assert.ok(result.captureDuration - result.ranges[0][1] > 1.5,
      'literal Echo removes the endpoint wait from playback while keeping the full input capture');
    if (!five) {
      await page.evaluate(() => {
        const first = window.echoProbe.sources[0];
        const tail = first.when + first.duration - first.context.currentTime;
        window.echoProbe.play(Math.max(0.05, tail + 0.23));
      });
      await page.waitForFunction(() => window.echoProbe.sources.length >= 2);
      const capturedAgain = await page.evaluate(() => {
        const { buffer } = window.echoProbe.sources[1];
        return buffer.getChannelData(0).filter((sample) => Math.abs(sample) >= 0.03).length / buffer.sampleRate;
      });
      assert.ok(capturedAgain > 0.4, 'an immediate next phrase reaches capture with its early notes');
    }
  }
  if (style === 'vary') {
    assert.equal(result.rates[0], 1, 'the captured pickup keeps its original pitch');
    assert.ok(result.rates.slice(1).some((rate) => rate !== 1), 'the selected note still changes pitch');
    await page.getByText('Your turn', { exact: true }).last().waitFor();
    await page.evaluate(() => { window.echoProbe.sources.length = 0; });
    await page.getByRole('button', { name: 'Play it again', exact: true }).click();
    await page.waitForFunction(() => window.echoProbe.sources.length > 0);
    assert.deepEqual(await page.evaluate(() => {
      const [first] = window.echoProbe.sources;
      return [first.offset, first.rate];
    }), [0, 1], 'manual replay preserves the same pickup');
  }
  assert.equal(result.missing, 0, `Recorded reply omitted ${(result.missing / result.sampleRate * 1000).toFixed(1)} ms of audible captured samples`);
  assert.deepEqual(errors, []);
  console.log(`✓ ${style} retains the captured opening touch even when note segmentation misses it`);
} finally { await browser.close(); }
