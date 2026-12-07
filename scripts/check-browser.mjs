// Integration checks use a real AudioContext/worklet with a synthetic microphone.
// Run against npm run dev. No real microphone is requested or recorded.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
await context.addInitScript(() => {
  window.testMic = { delay: 0, reject: false, streams: [], contexts: [] };
  navigator.mediaDevices.getUserMedia = async () => {
    const mic = window.testMic;
    if (mic.delay) await new Promise((r) => setTimeout(r, mic.delay));
    if (mic.reject) throw new DOMException('Test permission denied', 'NotAllowedError');
    const ctx = new AudioContext();
    await ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    mic.contexts.push(ctx);
    mic.streams.push(dest.stream);
    mic.play = (phrase) => {
      let t = ctx.currentTime + 0.05;
      for (const note of phrase) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 330 * 2 ** (note.semi / 12);
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.25, t + 0.02);
        gain.gain.setValueAtTime(0.25, t + note.dur - 0.03);
        gain.gain.linearRampToValueAtTime(0, t + note.dur);
        osc.connect(gain).connect(dest);
        osc.start(t);
        osc.stop(t + note.dur);
        t += note.dur + (note.gap ?? 0.15);
      }
    };
    return dest.stream;
  };
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const url = process.env.APP_URL ?? 'http://127.0.0.1:5180';
const click = (name) => page.getByRole('button', { name, exact: true }).click();
const status = (name) => page.getByText(name, { exact: true }).last().waitFor({ timeout: 15000 });
const listening = () => status('Your turn');
try {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.getByRole('button', { name: 'Play together', exact: true }).getAttribute('aria-pressed'), 'true', 'exploration is the new default');
  await click('Settings');
  const replyPause = page.getByLabel('Pause before reply (ms)', { exact: true });
  assert.equal(await replyPause.inputValue(), '2000');
  await replyPause.fill('2345');
  await replyPause.press('Enter');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('echo-flute-flow:settings')).replyPauseMs === 2345);
  await page.reload();
  await click('Settings');
  assert.equal(await replyPause.inputValue(), '2345', 'millisecond precision survives reload');
  await replyPause.fill('60001');
  await replyPause.press('Enter');
  assert.equal(await replyPause.inputValue(), '60000');
  await replyPause.fill('299');
  await replyPause.press('Enter');
  assert.equal(await replyPause.inputValue(), '300');
  await replyPause.fill('2000');
  await replyPause.press('Enter');
  await page.keyboard.press('Escape');
  await click('Play tanpura drone');
  await click('Begin');
  await status('Hold a home note');
  assert.equal(await page.getByRole('button', { name: 'Play tanpura drone', exact: true }).getAttribute('aria-pressed'), 'false', 'tuning silences the drone');
  await page.waitForTimeout(3400);
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.55 }]));
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.55 }]));
  await page.waitForTimeout(1000);
  await status('Hold a home note'); // two disconnected short tones must not calibrate
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 1.9 }]));
  await listening();
  await page.waitForTimeout(600);
  // Exploration learns from explicit reactions, with no guided offers or note labels.
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.4, gap: 1 }, { semi: 2, dur: 0.5 }, { semi: 4, dur: 0.6 }]));
  await status('Listen…');
  await listening();
  await page.getByRole('img', { name: 'Your phrase shape', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'You lead', exact: true }).count(), 0);
  await click('More like this');
  assert.equal(await page.getByRole('button', { name: 'More like this', exact: true }).isEnabled(), false, 'one reaction per reply');
  const evolved = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')).evolution);
  assert.equal(evolved.turns, 1);
  assert.deepEqual(evolved.last.notes.map((note) => note.semi), [0, 2, 4], 'a one-second rest stays in the same phrase');
  assert.equal(evolved.preferences.mirror.more, 1);
  assert.ok(evolved.motifs.some((m) => m.liked === 1));
  await page.evaluate(() => window.testMic.play([{ semi: 2, dur: 0.12 }]));
  await page.getByText('I echoed your recording.', { exact: true }).waitFor();
  await status('Listen…');
  await listening();
  assert.equal(await page.getByRole('button', { name: 'More like this', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Again, slower', exact: true }).isEnabled(), false);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')).evolution),
    evolved, 'a recorded fallback leaves motif memory and preferences untouched');
  await click('Play it again');
  await status('Listen…');
  await listening();
  await click('Rest');
  await page.reload();
  await click('Begin');
  await listening();
  await page.getByText('Ideas you like become part of our shared sound.', { exact: true }).waitFor();
  let reflectionCalls = 0;
  await page.route('**/api/companion/reflect', async (route) => {
    reflectionCalls++;
    const input = route.request().postDataJSON();
    assert.equal(input.basedOnTurn, 2);
    assert.equal(input.motifs[0].notes[0].at, undefined, 'no capture timestamps sent to the agent');
    await route.fulfill({ json: { basedOnTurn: input.basedOnTurn, action: 'turn', reason: 'A nearby turn may be interesting.' } });
  });
  await click('Settings');
  await page.getByRole('switch', { name: /Agent reflection/ }).click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.4 }, { semi: 2, dur: 0.5 }, { semi: 4, dur: 0.6 }]));
  await status('Listen…');
  await listening();
  assert.equal(reflectionCalls, 1, 'optional reflection requested after a batch');
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.4 }, { semi: 2, dur: 0.5 }, { semi: 4, dur: 0.6 }]));
  await status('Listen…');
  await listening();
  await click('Engineering');
  await page.getByLabel('Evolution evidence').getByText(/turn · agent/).waitFor();
  await click('Companion');
  await click('Another direction');
  const afterFeedback = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')).evolution);
  assert.equal(afterFeedback.preferences.turn.different, 1);
  await click('Settings');
  await page.getByRole('switch', { name: /Agent reflection/ }).click();
  await page.keyboard.press('Escape');
  await page.unroute('**/api/companion/reflect');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: '/tmp/flute-evolve-mobile.png', fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'evolution mobile has no horizontal overflow');
  await page.setViewportSize({ width: 1100, height: 1000 });
  await page.screenshot({ path: '/tmp/flute-evolve-desktop.png', fullPage: true });
  await click('Echo me');
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.4 }, { semi: 2, dur: 0.5 }, { semi: 4, dur: 0.6 }]));
  await status('Listen…');
  await listening();
  assert.equal(await page.getByRole('button', { name: 'Play it again', exact: true }).isEnabled(), true);
  await click('Play it again');
  await status('Listen…');
  await listening();
  await click('Again, slower');
  await status('Listen…');
  await listening();

  // Ultra replays the captured hops through the same pipeline code and must reproduce what live heard.
  await click('Ultra');
  await page.getByText('✓ baseline matches live').waitFor();
  assert.equal(await page.locator('svg[aria-label^="YIN difference curve"]').count(), 1, 'YIN curve for a phrase window');
  await page.getByLabel('yin.minHz').focus();
  await page.keyboard.press('End'); // 400 Hz: Sa (330 Hz) is now outside YIN's search
  await page.getByText('FIRST CHANGE', { exact: true }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({ path: '/tmp/flute-ultra.png', fullPage: true });
  await click('Reset all');
  await page.waitForFunction(() => !document.body.innerText.includes('FIRST CHANGE'));
  await page.setViewportSize({ width: 1100, height: 1000 });

  // Engineering is an observer of the same running session, including real output samples.
  const streamsBefore = await page.evaluate(() => window.testMic.streams.length);
  await click('Engineering');
  await page.locator('.engineering[data-phase="listening"]').waitFor();
  assert.equal(await page.evaluate(() => window.testMic.streams.length), streamsBefore, 'view switch retains microphone');
  await click('Inspect Play back');
  await page.getByText('A reply with room to breathe.', { exact: true }).waitFor();
  await click('Inspect Understand');
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 1.1 }, { semi: 2, dur: 1.1 }, { semi: 4, dur: 1.1 }]));
  await page.locator('.engineering[data-phase="playing"]').waitFor();
  await page.waitForFunction(() => /[3-5]\d{2}\.\d Hz/.test(document.querySelector('.eng-node:nth-child(2)').textContent));
  assert.ok(await page.locator('.eng-pitch-trace path').count(), 'pitch trail contains measured frames');
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({ path: '/tmp/flute-engineering-listening.png', fullPage: true });
  await status('Listen…');
  await page.waitForFunction(() => document.querySelector('.eng-node:nth-child(5)').textContent.includes('Your recording'));
  await page.waitForFunction(() => !document.querySelector('.eng-output .eng-instrument-heading').textContent.includes('−∞'));
  assert.ok((await page.locator('.eng-feedback').innerText()).includes('INPUT ANALYSIS GATED'), 'feedback guard is visible during reply');
  assert.ok(await page.locator('.eng-note-chip').count() >= 6, 'heard and reply notes are rendered');
  await page.screenshot({ path: '/tmp/flute-engineering-reply.png', fullPage: true });
  await listening();
  await click('Again, slower');
  await page.waitForFunction(() => document.querySelector('.eng-node:nth-child(5)').textContent.includes('Flute synthesis'));
  await click('Stage view');
  assert.equal(await page.locator('.eng-inspector').isVisible(), false, 'stage view removes explanatory panels');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => document.querySelector('.eng-node:nth-child(5)').classList.contains('is-active'));
  await page.waitForTimeout(150);
  await page.screenshot({ path: '/tmp/flute-engineering-stage.png', fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'desktop stage fits the screen for recording');
  assert.equal(await page.locator('.eng-app-header').isVisible(), false, 'stage hides the app header');
  assert.equal(await page.locator('.eng-session').count(), 0, 'stage removes the session footer');
  const modeSelector = page.getByRole('group', { name: 'How we play' });
  assert.equal(await modeSelector.getByRole('button').count(), 5, 'stage keeps all play modes including the raga experiment');
  const modeBox = await modeSelector.boundingBox();
  assert.ok(modeBox && Math.abs(modeBox.x + modeBox.width / 2 - 720) < 2, 'stage centers the selector');
  const scheduled = page.locator('.eng-node').last().getByText(/s scheduled/);
  const slowerDuration = parseFloat(await scheduled.innerText());
  const speed = page.getByLabel('Speed', { exact: true });
  assert.equal(await speed.inputValue(), '1', 'stage starts at normal reply speed');
  await speed.selectOption('1.5');
  await page.locator('.eng-stage-view[data-phase="listening"]').waitFor();
  await click('Replay');
  const fasterDuration = parseFloat(await scheduled.innerText());
  assert.ok(fasterDuration < slowerDuration * 0.75, 'stage replays the same reply faster at 1.5×');
  await speed.selectOption('1');
  await page.locator('.eng-stage-view[data-phase="listening"]').waitFor();
  await modeSelector.getByRole('button', { name: 'Raga palette' }).click();
  await page.locator('.eng-stage-view[data-phase="listening"]').waitFor();
  assert.equal(await modeSelector.getByRole('button', { name: 'Raga palette' }).getAttribute('aria-pressed'), 'true', 'raga palette is independently selectable in stage view');
  await modeSelector.getByRole('button', { name: 'Small variation' }).click();
  await page.keyboard.press('Escape');
  assert.equal(await modeSelector.getByRole('button', { name: 'Small variation' }).getAttribute('aria-pressed'), 'true');
  await click('Echo me');
  await click('Companion');
  await listening();
  assert.equal(await page.evaluate(() => window.testMic.streams.length), streamsBefore, 'switching views keeps the same session');
  await click('Engineering');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: '/tmp/flute-engineering-mobile.png', fullPage: true, animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'engineering mobile has no horizontal overflow');
  await click('Rest');
  await page.locator('.engineering[data-phase="idle"]').waitFor();
  assert.equal(await page.locator('.eng-node.is-active').count(), 0, 'Rest clears active pipeline stages');
  await page.getByText('DISCONNECTED', { exact: true }).waitFor();
  await click('Stage view');
  await click('Begin');
  await page.locator('.eng-stage-view[data-phase="listening"]').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Begin', exact: true }).count(), 0, 'the live orbit does not restart capture');
  await click('Stop');
  await page.locator('.eng-stage-view[data-phase="idle"]').waitFor();
  await page.getByRole('button', { name: 'Begin', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await click('Small variation');
  await page.getByText('Local musical rules', { exact: true }).waitFor();
  await click('Echo me');
  await page.reload();
  await page.locator('.engineering').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Engineering', exact: true }).getAttribute('aria-pressed'), 'true', 'view choice persists');
  await click('Companion');
  await page.setViewportSize({ width: 1100, height: 1000 });
  await click('Begin');
  await listening();

  await click('Guided practice');
  await click('You lead');
  await status('Listen…');
  await listening();
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.6 }, { semi: 0, dur: 0.9 }]));
  await status('Listen…');
  await listening();
  let journey = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')));
  assert.equal(journey.practice.progress.bhupali.caught, 1, 'first imitation heard through the worklet');
  assert.equal(journey.practice.progress.bhupali.step, 0);
  await click('You lead');
  await listening();
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.6 }, { semi: 0, dur: 0.9 }]));
  await status('Listen…');
  await listening();
  journey = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')));
  assert.equal(journey.practice.progress.bhupali.step, 1, 'revisiting advances the practice');

  await click('You lead');
  await status('Listen…');
  await click('Rest');
  await status('Resting');
  await page.waitForTimeout(3500);
  await status('Resting');
  assert.ok(await page.evaluate(() => window.testMic.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))), 'Rest releases every mic track');
  await page.reload();
  await page.getByText('Making room for Re', { exact: true }).waitFor();
  await click('Begin');
  await listening(); // remembered tonic skips tuning
  await click('Rest');

  // A permission request resolving after Cancel must not reopen the mic or session.
  await page.evaluate(() => { window.testMic.delay = 600; });
  await click('Begin');
  await click('Cancel');
  await page.waitForTimeout(1000);
  await status('Resting');
  assert.ok(await page.evaluate(() => window.testMic.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
  await page.evaluate(() => { window.testMic.delay = 0; window.testMic.reject = true; });
  await click('Begin');
  await page.getByText(/Your browser blocked the microphone/).waitFor();
  await status('Resting');
  await page.evaluate(() => { window.testMic.reject = false; });
  await click('Begin');
  await listening();
  await click('Rest');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/tmp/flute-friend-mobile.png', fullPage: true, animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile has no horizontal overflow');
  await page.setViewportSize({ width: 1100, height: 1000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/tmp/flute-friend-desktop.png', fullPage: true, animations: 'disabled' });
  await click('Settings');
  await click('Forget our history');
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')).practice.progress), {});
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('echo-flute-flow:journey')).evolution.motifs), []);
  await page.evaluate(() => {
    localStorage.setItem('echo-flute-flow:settings', JSON.stringify({ tuned: false, mode: 'beat' }));
    localStorage.setItem('echo-flute-flow:journey', '{broken json');
  });
  await page.reload();
  await click('Begin');
  await listening();
  await click('Back to flute');
  await status('Hold a home note');
  await click('Rest');
  // Force one load failure, then use the real worklet on retry.
  await page.reload();
  await page.evaluate(() => {
    const ctx = new AudioContext();
    const proto = Object.getPrototypeOf(ctx.audioWorklet);
    const original = proto.addModule;
    void ctx.close();
    proto.addModule = function () {
      proto.addModule = original;
      return Promise.reject(new Error('Simulated worklet load failure'));
    };
  });
  await click('Begin');
  await page.getByText(/couldn't reach a microphone/).waitFor();
  await status('Resting');
  assert.ok(await page.evaluate(() => window.testMic.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))), 'worklet failure releases input');
  await click('Begin');
  await status('Hold a home note');
  await click('Rest');
  await click('Engineering');
  await click('Play beats with me');
  await click('Inspect Understand');
  await page.getByText('Finding the attack in every stroke.', { exact: true }).waitFor();
  await page.getByText('Stroke onsets', { exact: true }).waitFor();
  await click('Begin');
  await listening();
  await click('Rest');
  // A late model result after Rest must not restore a pending decision or change memory.
  await page.evaluate(() => {
    localStorage.setItem('echo-flute-flow:settings', JSON.stringify({ playVersion: 2, style: 'evolve', tuned: true, saHz: 330, agentReflection: true }));
    localStorage.setItem('echo-flute-flow:journey', JSON.stringify({ evolution: { version: 1, turns: 1 } }));
  });
  await page.reload();
  let releaseReflection;
  let gotRequest = false;
  await page.route('**/api/companion/reflect', async (route) => {
    gotRequest = true;
    await new Promise((resolve) => { releaseReflection = resolve; });
    try { await route.fulfill({ json: { basedOnTurn: 2, action: 'turn', reason: 'This result arrived after Rest.' } }); } catch { /* aborted browser request */ }
  });
  await click('Begin');
  await listening();
  await page.evaluate(() => window.testMic.play([{ semi: 0, dur: 0.4 }, { semi: 2, dur: 0.5 }]));
  await status('Listen…');
  assert.equal(gotRequest, true);
  await click('Rest');
  const memoryAtRest = await page.evaluate(() => localStorage.getItem('echo-flute-flow:journey'));
  releaseReflection();
  await page.waitForTimeout(200);
  await status('Resting');
  await page.getByLabel('Evolution evidence').getByText('Agent reflection: enabled · waiting for a phrase batch', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('echo-flute-flow:journey')), memoryAtRest);
  await page.unroute('**/api/companion/reflect');
  await click('Companion');
  await page.setViewportSize({ width: 1100, height: 1000 });
  await page.screenshot({ path: '/tmp/flute-evolve-ready.png', fullPage: true });
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { window.testSpeech = this; }
      abort() { if (window.testSpeech === this) window.testSpeech = null; }
    };
  });
  await page.evaluate(() => {
    localStorage.setItem('echo-flute-flow:settings', JSON.stringify({
      playVersion: 2, style: 'evolve', tuned: true, saHz: 330, replyPauseMs: 300,
    }));
  });
  await page.reload();
  await click('Settings');
  const fluteCommands = page.getByRole('switch', { name: /Flute commands/ });
  const voiceCommands = page.getByRole('switch', { name: /Voice commands/ });
  assert.equal(await fluteCommands.getAttribute('aria-checked'), 'false');
  assert.equal(await voiceCommands.getAttribute('aria-checked'), 'false');
  await fluteCommands.click();
  await voiceCommands.click();
  await page.keyboard.press('Escape');
  await click('Begin');
  await listening();
  const journeyBeforeCue = await page.evaluate(() => localStorage.getItem('echo-flute-flow:journey'));
  const bhupaliReply = page.getByText('Here’s a phrase inspired by Bhupali.', { exact: true });
  await page.evaluate(() => window.testMic.play([
    { semi: 0, dur: 0.26 }, { semi: 7, dur: 0.26 },
    { semi: 4, dur: 0.26 }, { semi: -3, dur: 0.9 },
  ]));
  await bhupaliReply.waitFor();
  await status('Listen…');
  await listening();
  assert.equal(await page.evaluate(() => localStorage.getItem('echo-flute-flow:journey')), journeyBeforeCue);
  await page.waitForFunction(() => Boolean(window.testSpeech));
  await page.evaluate(() => window.testSpeech.onresult({
    resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Echo, play Bhupali.' } }],
  }));
  await status('Listen…');
  await click('Rest');
  await page.waitForFunction(() => !window.testSpeech);
  assert.deepEqual(errors, [], 'no browser exceptions');
  console.log('✓ reciprocal evolution, preference persistence, optional agent proposals and late-result cancellation; engineering telemetry, live input/output, view switching, stage mode, persistence, mobile layout; tuning, microphone → worklet → echo, replay, slower playback, learning, memory, Rest, permission cancellation/recovery, and mobile layout');
} catch (error) {
  console.error(await page.locator('body').innerText());
  console.error('Browser errors:', errors);
  throw error;
} finally {
  await browser.close();
}
