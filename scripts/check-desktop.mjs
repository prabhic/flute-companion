import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'echo-desktop-check-'));
const fixture = fileURLToPath(new URL('./agent/mock-acp.mjs', import.meta.url));
// Use a temporary port and profile so the user's running desktop can stay open.
const listener = createServer();
const port = await new Promise((resolve, reject) => {
  listener.once('error', reject);
  listener.listen(0, '127.0.0.1', () => {
    const { port } = listener.address();
    listener.close((error) => error ? reject(error) : resolve(port));
  });
});
let app;
try {
  app = await electron.launch({
    args: [root, `--user-data-dir=${profile}`],
    env: { ...process.env, ECHO_DESKTOP_PORT: String(port), ECHO_ACP_COMMAND: process.execPath, ECHO_ACP_ARGS: JSON.stringify([fixture, 'desktop']), ECHO_ACP_MODEL: '' },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Begin', exact: true }).waitFor();
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.evaluate(() => localStorage.setItem('echo-flute-flow:settings',
    JSON.stringify({ playVersion: 2, style: 'echo', tuned: true, saHz: 330 })));
  await page.context().addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const out = context.createMediaStreamDestination();
      const voice = context.createOscillator();
      const level = context.createGain();
      level.gain.value = 0;
      voice.connect(level).connect(out);
      voice.start();
      window.playTestFlute = (duration = 1.15) => {
        const start = context.currentTime + 0.1;
        voice.frequency.setValueAtTime(330, start);
        voice.frequency.setValueAtTime(370.4, start + 0.55);
        level.gain.setTargetAtTime(0.2, start, 0.012);
        level.gain.setTargetAtTime(0, start + duration, 0.012);
      };
      return out.stream;
    };
  });
  await page.reload();
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Begin');
  await page.getByText('Your turn', { exact: true }).last().waitFor();
  await page.evaluate(() => window.playTestFlute());
  await page.getByText('Listen…', { exact: true }).last().waitFor();
  // This short tone fits wholly inside playback while the detector is gated.
  await page.evaluate(() => window.playTestFlute(0.35));
  await page.getByText('Your turn', { exact: true }).last().waitFor();
  await click('Agent Control');
  await page.getByText('1 saved', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Play reply audio' }).waitFor();
  await page.getByRole('button', { name: 'Play full session' }).waitFor();
  const sessionAudio = await page.evaluate(async () => {
    const request = indexedDB.open('echo-flute-flow:archive', 2);
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = db.transaction('recordings').objectStore('recordings').getAll();
    const [recording] = await new Promise((resolve, reject) => {
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    const samples = new DataView(await recording.input.arrayBuffer());
    const sampleRate = samples.getUint32(24, true);
    let laterPeak = 0;
    for (let i = Math.round(2.9 * sampleRate); 56 + 4 * i < samples.byteLength; i++) {
      laterPeak = Math.max(laterPeak, Math.abs(samples.getFloat32(56 + 4 * i, true)));
    }
    return { channels: samples.getUint16(22, true), laterPeak };
  });
  assert.equal(sessionAudio.channels, 1);
  assert.ok(sessionAudio.laterPeak > 0.05, 'full-session PCM preserves mic samples from the gated reply window');

  const samples = await page.evaluate(async () => {
    const request = indexedDB.open('echo-flute-flow:archive', 2);
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = db.transaction('turns').objectStore('turns').getAll();
    const [turn] = await new Promise((resolve, reject) => {
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    const inspect = async (wav) => {
      const header = new DataView(await wav.arrayBuffer());
      let peak = 0;
      for (let i = 56; i < header.byteLength; i += 4) peak = Math.max(peak, Math.abs(header.getFloat32(i, true)));
      return { format: header.getUint16(20, true), channels: header.getUint16(22, true), peak };
    };
    return { input: await inspect(turn.input), output: await inspect(turn.output), notes: turn.heard.length };
  });
  assert.ok(samples.notes >= 2);
  assert.equal(samples.input.format, 3);
  assert.equal(samples.input.channels, 1);
  assert.equal(samples.output.format, 3);
  assert.equal(samples.output.channels, 2);
  assert.ok(samples.input.peak > 0.05 && samples.output.peak > 0.05, 'both WAVs carry actual audio samples');
  await page.getByText('Review detected notes', { exact: true }).click();
  await page.getByRole('button', { name: 'Hear excerpt', exact: true }).first().click();
  await page.getByRole('button', { name: 'Hear excerpt', exact: true }).first().waitFor();
  assert.equal(await page.getByText('Playback could not start.').count(), 0);
  await page.getByLabel('Verdict for note 1', { exact: true }).selectOption('uncertain');
  await page.waitForFunction(() => document.querySelector('.agent-note-review select')?.value === 'uncertain');
  await click('Play heard audio');
  await page.getByRole('button', { name: 'Play heard audio' }).waitFor();
  await click('Play reply audio');
  await page.getByRole('button', { name: 'Play reply audio' }).waitFor();
  assert.equal(await page.getByText('Playback could not start.').count(), 0);

  await page.getByLabel('Agent', { exact: true }).selectOption('configured');
  await page.getByLabel('Skill', { exact: true }).selectOption('evolve');
  await page.getByLabel('Include this turn’s note log with my next message').check();
  await page.getByLabel('Message', { exact: true }).fill('How should the app evolve from this turn?');
  await click('Send');
  await page.getByText('Try a slightly longer pause before the reply.', { exact: true }).waitFor();
  await click('Play flute example');
  await page.getByRole('button', { name: 'Play flute example' }).waitFor();
  await click('Back to flute');
  await page.reload();
  await click('Agent Control');
  await page.getByText('1 saved', { exact: true }).waitFor();
  await page.getByLabel('Agent', { exact: true }).selectOption('configured');
  await page.getByText('Try a slightly longer pause before the reply.', { exact: true }).waitFor();
  await click('Back to flute');

  // The desktop hosts optional reflection itself. The second local reply should
  // schedule immediately, and then a validated ACP proposal should arrive.
  await page.evaluate(() => {
    const key = 'echo-flute-flow:settings';
    localStorage.setItem(key, JSON.stringify({
      ...JSON.parse(localStorage.getItem(key)), style: 'evolve', agentReflection: true,
    }));
  });
  await page.reload();
  await click('Engineering');
  await click('Begin');
  const listening = page.locator('.engineering[data-phase="listening"]');
  const responding = page.locator('.engineering[data-phase="responding"]');
  for (let i = 0; i < 2; i++) {
    await listening.waitFor();
    await page.evaluate(() => window.playTestFlute());
    await responding.waitFor();
    await listening.waitFor();
  }
  await page.getByText(/Agent reflection: ready/).waitFor();
  await click('More like this');
  await click('Agent Control');
  await page.getByText('3 saved', { exact: true }).waitFor();
  await page.getByText(/· More like this/, { exact: false }).waitFor();
  const sessions = page.getByLabel('Saved session', { exact: true });
  assert.equal(await sessions.locator('option').count(), 2, 'new sessions retain their own turn groups');
  await sessions.selectOption({ index: 1 });
  assert.equal(await page.getByLabel('Saved turn', { exact: true }).locator('option').count(), 1);
  await page.getByText('Review detected notes', { exact: true }).click();
  assert.equal(await page.getByLabel('Verdict for note 1', { exact: true }).inputValue(), 'uncertain');
  await click('Back to flute');
  await click('Companion');
  await click('Looper');
  await page.getByRole('heading', { name: 'Live Looper' }).waitFor();
  await click('Back to flute');
  await click('Engineering');
  await click('Stage view');
  await click('Looper');
  await click('Record first loop');
  await page.getByRole('button', { name: 'Close loop', exact: true }).waitFor();
  await page.evaluate(() => window.playTestFlute(0.6));
  await page.waitForTimeout(750);
  await click('Close loop');
  await page.getByText('1 layer', { exact: true }).waitFor();
  await click('Add layer');
  await page.getByText('2 layers', { exact: true }).waitFor();
  page.once('dialog', dialog => dialog.accept());
  await click('Back to flute');
  await page.getByRole('button', { name: 'Exit stage view' }).waitFor();
  await page.getByRole('button', { name: 'Ask Setu', exact: true }).hover();
  await page.getByText('Latest saved session · Local note log', { exact: true }).filter({ visible: true }).waitFor();
  await click('Ask Setu');
  await page.waitForFunction(() => document.querySelector('select[aria-labelledby="agent-listener-label"]')?.value === 'setu');
  assert.equal(await page.getByLabel('Skill', { exact: true }).inputValue(), 'evolve');
  assert.ok(await page.getByLabel('Include the selected session’s note summary').isChecked());
  await page.getByLabel('Agent', { exact: true }).selectOption('configured');
  await click('Send');
  await page.getByText('Compare the next pickup against the full-session recording.', { exact: true }).waitFor();
  await click('Use as handoff');
  assert.match(await page.getByLabel('Message', { exact: true }).inputValue(), /Review this proposal from Setu/);
  await click('Back to flute');
  await page.getByRole('button', { name: 'Exit stage view' }).click();
  await click('Explore');
  await click('Use latest phrase');
  await click('Ending');
  await page.getByRole('textbox', { name: 'Musical instruction' }).fill('Try a quieter ending');
  await click('Ask agent');
  await page.getByText('Try letting the final note settle.', { exact: true }).waitFor();
  await click('Agent ending');
  await click('Accept variation');
  await page.getByRole('heading', { name: 'Agent ending', exact: true }).waitFor();
  assert.deepEqual(failures, []);
  console.log('✓ Electron IPC, continuous gated-window microphone capture, two-channel master capture, input and output WAV playback, persisted turn and chat, attached note log, ACP reply and local flute audition, background reflection, archived reactions, session selection, saved note review, and Live Looper in normal and Stage views, session listener handoff, and a scoped Music Cursor agent edit');
} finally {
  await app?.close();
  await rm(profile, { recursive: true, force: true });
}
