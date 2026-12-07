import { proposeCursorEdits } from './music-cursor.mjs';
import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { adapterFor, describeAgentError, talkToAgent } from './agent.mjs';
import { parseContext, reflectViaACP } from '../scripts/agent/bridge.mjs';

// Keep the original profile when the product name changes. Test launches can supply their own.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = join(app.getPath('appData'), 'Echo Flute Flow');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

const port = Number(process.env.ECHO_DESKTOP_PORT || 5182);
const origin = `http://127.0.0.1:${port}`;
const root = fileURLToPath(new URL('../', import.meta.url));
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const homeDirectory = app.getPath('home');
process.env.PATH = [process.env.PATH, `${homeDirectory}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(delimiter);

let window, pending, reflection, cursorEdit, speech, server;
function ownsFrame(event) {
  return window && event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame &&
    new URL(event.senderFrame.url).origin === origin;
}

function handle(name, callback) {
  ipcMain.handle(`echo:${name}`, (event, ...args) => {
    if (!ownsFrame(event)) throw new Error('Unrecognized app window');
    return callback(...args);
  });
}

function stopSpeech() {
  speech?.kill();
  speech = null;
}

async function start() {
  const icon = nativeImage.createFromPath(fileURLToPath(new URL('./icon.png', import.meta.url)));
  if (!icon.isEmpty()) app.dock?.setIcon(icon);
  server = await preview({ root, preview: { host: '127.0.0.1', port, strictPort: true, open: false, proxy: {} } });
  window = new BrowserWindow({
    width: 1440, height: 940, minWidth: 720, minHeight: 570, title: 'Flute Companion',
    backgroundColor: '#101121', icon,
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {}),
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
    callback(sender === contents && permission === 'media' && details.isMainFrame &&
      new URL(details.requestingUrl).origin === origin && details.mediaTypes?.every((type) => type === 'audio'));
  });
  contents.session.setPermissionCheckHandler((sender, permission, requestingOrigin, details) =>
    sender === contents && requestingOrigin === origin && permission === 'media' && details.mediaType === 'audio');

  handle('talk', async (request) => {
    if (pending) return { error: 'The agent is finishing another request.' };
    const controller = new AbortController();
    pending = controller;
    try {
      return { reply: await talkToAgent(request, controller.signal) };
    } catch (error) {
      return { error: controller.signal.aborted ? 'Request cancelled.' : describeAgentError(error) };
    } finally {
      if (pending === controller) pending = null;
    }
  });
  handle('cancel', () => pending?.abort());
  handle('proposeMusicalEdits', async (id, request) => {
    if (typeof id !== 'string' || id.length > 40 || cursorEdit) return { error: 'The music agent is finishing another request.' };
    const controller = new AbortController();
    cursorEdit = { id, controller };
    try {
      return { reply: await proposeCursorEdits(request, controller.signal) };
    } catch (error) {
      return { error: controller.signal.aborted ? 'Request cancelled.' : describeAgentError(error) };
    } finally {
      cursorEdit = null;
    }
  });
  handle('cancelMusicalEdits', (id) => {
    if (cursorEdit?.id === id) cursorEdit.controller.abort();
  });
  handle('reflect', async (id, value) => {
    if (typeof id !== 'string' || id.length > 40 || reflection) throw new Error('Reflection unavailable');
    const controller = new AbortController();
    reflection = { id, controller };
    try {
      const adapter = adapterFor(process.env.ECHO_ACP_COMMAND ? 'configured' : 'codex');
      return await reflectViaACP(parseContext(value), { ...adapter, signal: controller.signal });
    } finally {
      reflection = null;
    }
  });
  handle('cancelReflection', (id) => {
    if (reflection?.id === id) reflection.controller.abort();
  });
  handle('speak', (text) => {
    if (process.platform !== 'darwin' || typeof text !== 'string' || text.length > 6000) return false;
    stopSpeech();
    const child = spawn('/usr/bin/say', [], { stdio: ['pipe', 'ignore', 'ignore'] });
    speech = child;
    return new Promise((resolve) => {
      child.stdin.on('error', () => {});
      child.once('error', () => resolve(false));
      child.once('close', (code, signal) => {
        if (speech === child) speech = null;
        resolve(code === 0 || signal === 'SIGTERM');
      });
      child.stdin.end(text);
    });
  });
  handle('stopSpeech', stopSpeech);
  handle('saveProposal', async (text) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 6000) throw new Error('Invalid proposal');
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      title: 'Save agent proposal', defaultPath: 'Flute Companion proposal.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (canceled) return false;
    await writeFile(filePath, `# Flute Companion agent proposal\n\n${text}\n`);
    return true;
  });

  await window.loadURL(origin);
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    pending?.abort();
    reflection?.controller.abort();
    cursorEdit?.controller.abort();
    stopSpeech();
    server?.httpServer.close();
  });
  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox('Flute Companion could not start', error.message);
    app.quit();
  });
} else {
  app.quit();
}
