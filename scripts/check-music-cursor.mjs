import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  headless: true, args: ['--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    if (!localStorage.getItem('echo-flute-flow:settings')) {
      localStorage.setItem('echo-flute-flow:settings', JSON.stringify({
        playVersion: 2, style: 'evolve', tuned: true, saHz: 330, replyPauseMs: 350,
      }));
    }
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const output = ctx.createMediaStreamDestination();
      await ctx.resume();
      window.playCursorTest = (phrase, delay = 0.15) => {
        let time = ctx.currentTime + delay;
        for (const semi of phrase) {
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.frequency.value = 330 * 2 ** (semi / 12);
          gain.gain.setValueAtTime(0, time);
          gain.gain.linearRampToValueAtTime(0.22, time + 0.02);
          gain.gain.setValueAtTime(0.22, time + 0.98);
          gain.gain.linearRampToValueAtTime(0, time + 1.02);
          osc.connect(gain).connect(output);
          osc.start(time);
          osc.stop(time + 1.02);
          time += 1.15;
        }
      };
      return output.stream;
    };
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const waitText = (value) => page.getByText(value, { exact: true }).last().waitFor();
  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5180');
  await button('Begin').click();
  await waitText('Your turn');
  await page.evaluate(() => window.playCursorTest([0, 2, 4, 7, 4]));
  await page.getByRole('img', { name: 'Your phrase shape' }).waitFor();
  await button('Rest').click();
  await button('Explore').click();
  await button('Use latest phrase').click();
  const timeline = page.getByRole('img', { name: 'Original waveform and detected pitch contour' });
  const rect = await timeline.boundingBox();
  await page.mouse.move(rect.x + rect.width * 0.57, rect.y + 35);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.98, rect.y + 35, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Control+k');
  const command = page.getByRole('textbox', { name: 'Musical instruction' });
  assert.equal(await command.evaluate((element) => element === document.activeElement), true);
  await command.fill('give me three different endings');
  await command.press('Enter');
  await button('Settle toward Sa').waitFor();
  await button('Lift the ending').waitFor();
  await button('Let the ending descend').waitFor();
  await button('Play original').click();
  await button('Stop preview').click();
  await button('Lift the ending').click();
  await button('Play variation').click();
  await button('Stop preview').click();
  await button('Accept variation').click();
  await button('Undo').click();
  assert.equal(await button('Original').getAttribute('aria-pressed'), 'true');
  await button('Redo').click();
  assert.equal(await button('Lift the ending').getAttribute('aria-pressed'), 'true');
  await button('Save phrase').click();
  await waitText('Saved on this device.');
  await page.reload();
  await page.getByLabel('Saved phrases').selectOption({ index: 1 });
  assert.equal(await button('Lift the ending').getAttribute('aria-pressed'), 'true');
  await button('Learn This Variation').click();
  await button('Stop preview').click();
  await button('Record attempt').click();
  await waitText('Play your attempt, then pause.');
  await page.evaluate(() => window.playCursorTest([0, 2, 4, 7, 9], 1.1));
  await button('Play attempt').waitFor({ timeout: 15000 });
  await page.getByLabel('Detected attempt comparison').waitFor();
  await button('Save phrase').click();
  await waitText('Saved on this device.');
  if (process.env.MUSIC_CURSOR_SCREENSHOT) await page.screenshot({ path: process.env.MUSIC_CURSOR_SCREENSHOT, fullPage: true });
  assert.deepEqual(errors, []);
  console.log('✓ Music Cursor: five-second capture, scoped edits, audition, undo/redo, saved project restore and practice capture');
} finally {
  await browser.close();
}
