import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: ['--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 820 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.looperTest = { loops: [], streams: [] };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset) {
      if (this.loop && this.buffer) {
        window.looperTest.loops.push({
          length: this.buffer.length, rate: this.buffer.sampleRate, when, offset,
          peak: this.buffer.getChannelData(0).reduce((max, sample) => Math.max(max, Math.abs(sample)), 0),
          activeSamples: this.buffer.getChannelData(0).filter(sample => Math.abs(sample) > 0.03).length,
        });
      }
      return start.apply(this, arguments);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const destination = context.createMediaStreamDestination();
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.frequency.value = 330;
      gain.gain.value = 0;
      window.looperTest.playFirst = () => {
        const now = context.currentTime;
        for (const at of [0.25, 0.54]) {
          gain.gain.setValueAtTime(0.2, now + at);
          gain.gain.setValueAtTime(0, now + at + 0.14);
        }
      };
      window.looperTest.playOverdubs = () => { gain.gain.value = 0.2; };
      tone.connect(gain).connect(destination);
      tone.start();
      window.looperTest.streams.push(destination.stream);
      return destination.stream;
    };
  });

  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5180');
  const click = name => page.getByRole('button', { name, exact: true }).click();
  await click('Looper');
  await click('Record first loop');
  await page.getByRole('button', { name: 'Close loop', exact: true }).waitFor();
  await page.evaluate(() => window.looperTest.playFirst());
  await page.waitForTimeout(1010);
  await click('Close loop');
  await page.getByText('1 layer', { exact: true }).waitFor();
  await page.evaluate(() => window.looperTest.playOverdubs());
  for (const count of [2, 3]) {
    await click('Add layer');
    await page.getByText(`${count} layers`, { exact: true }).waitFor();
  }
  const loops = await page.evaluate(() => window.looperTest.loops);
  assert.equal(loops.length, 3);
  const [base] = loops;
  assert.ok(base.length / base.rate > 0.45 && base.length / base.rate < 0.53,
    'trim the leading and trailing waits, while keeping the rest between notes');
  assert.ok(base.activeSamples / base.rate > 0.23 && base.activeSamples / base.rate < 0.29,
    'retain both sounded notes at the loop edges');
  assert.ok(loops.every(layer => layer.length === base.length && layer.peak > 0.12));
  for (const layer of loops) {
    const phase = (Math.round((layer.when - base.when) * layer.rate) + layer.length) % layer.length;
    assert.equal(Math.round(layer.offset * layer.rate), phase, 'each source follows the same clock phase');
  }
  page.once('dialog', dialog => dialog.dismiss());
  await click('Clear all layers…');
  await page.getByText('3 layers', { exact: true }).waitFor();
  await click('Undo layer');
  await page.getByText('2 layers', { exact: true }).waitFor();
  await click('Pause playback');
  await click('Play loop');
  await page.waitForFunction(() => window.looperTest.loops.length === 5);
  page.once('dialog', dialog => dialog.accept());
  await click('Back to flute');
  assert.ok(await page.evaluate(() => window.looperTest.streams.every(stream =>
    stream.getTracks().every(track => track.readyState === 'ended'))));

  await click('Engineering');
  await click('Stage view');
  await click('Looper');
  await page.getByRole('heading', { name: 'Live Looper' }).waitFor();
  await page.setViewportSize({ width: 375, height: 740 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await click('Back to flute');
  await page.getByRole('button', { name: 'Exit stage view' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('✓ Live Looper from normal and Stage views, edge trim, synchronized overdubs, protected clear, undo, pause, cleanup, and mobile fit');
} finally {
  await browser.close();
}
