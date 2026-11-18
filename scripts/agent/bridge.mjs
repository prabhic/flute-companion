import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';
import { ACTIONS, isExploration, rememberedNotes, restoreEvolution, reflectionContext, parseReflection } from '../../src/music/evolution.ts';
import { ragaById } from '../../src/music/ragas.ts';

// Only structured observations reach the agent. The browser cannot supply prompts or commands.
export function parseContext(value) {
  if (!value || !Number.isInteger(value.basedOnTurn) || value.basedOnTurn < 1 || value.basedOnTurn > 1e6) throw new Error('Invalid turn');
  const memory = restoreEvolution({ ...value, version: 1, turns: value.basedOnTurn, returns: value.returnedResponses });
  if (value.last && isExploration(value.last.action)) {
    memory.last = { turn: memory.turns, action: value.last.action, notes: rememberedNotes(value.last.notes),
      reaction: ['more', 'different'].includes(value.last.reaction) ? value.last.reaction : null };
  }
  return reflectionContext(memory, ragaById(value.selectedRaga)?.id ?? 'follow');
}

const backbone = `You are a reflective musical partner for a bansuri player exploring by ear.
Anchor: preserve the player's identity, propose coherent small musical possibilities, and adapt to explicit enjoyment.
Music theory, repetition/variation, contour, breath, rhythm, instrumental range, and Indian musical traditions are priors, not a syllabus or a universal beauty score.
You receive approximate symbolic observations, NOT audio. You cannot claim to hear tone, diagnose technique, judge performance, or infer enjoyment from repetition alone.
Suggest ONE action for a future phrase: mirror (reflect), turn (change one nearby note), tail (repeat the ending), recall (return to a familiar motif).
Respect explicit 'different' reactions. Prefer one small experiment. A selected raga is an optional palette, not a diagnosis from a histogram.
Return ONLY a JSON object: {"basedOnTurn": <input turn>, "action": "mirror|turn|tail|recall", "reason": "brief hypothesis, at most 240 characters"}.
Do not use tools, read files, edit code, browse, run commands or request permissions. The app, not you, renders audio and validates proposals.
Observations follow as JSON:\n`;

/** One bounded ACP reflection in an empty working directory. No project checkout is exposed. */
export async function reflectViaACP(context, { command = 'codex-acp', args = [], model, signal, timeoutMs = 18000 } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'echo-reflection-'));
  let child, timer, abort;
  let text = '';
  try {
    child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], shell: false, detached: process.platform !== 'win32' });
    child.stderr.resume(); // never echo credentials or the agent's private diagnostics to the web page
    const failure = new Promise((_, reject) => {
      child.once('error', () => reject(new Error('ACP adapter could not start')));
      timer = setTimeout(() => reject(new Error('Reflection timed out')), timeoutMs);
      abort = () => reject(new Error('Reflection cancelled'));
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
    const stream = acp.ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));
    const job = acp.client({ name: 'echo-flute-flow' })
      .onRequest(acp.methods.client.session.requestPermission, () => ({ outcome: { outcome: 'cancelled' } }))
      .onNotification(acp.methods.client.session.update, ({ params }) => {
        if (params.update.sessionUpdate === 'agent_message_chunk' && params.update.content.type === 'text') {
          text = (text + params.update.content.text).slice(0, 8193);
        }
      })
      .connectWith(stream, async (ctx) => {
        await ctx.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
          clientInfo: { name: 'echo-flute-flow', version: '1' } });
        const session = await ctx.request(acp.methods.agent.session.new, { cwd, mcpServers: [] });
        // Never select bypass/auto-approve modes. Model IDs come from the operator, not the browser.
        const readonly = session.modes?.availableModes?.find((m) => m.id === 'read-only' || m.id === 'plan');
        if (readonly) await ctx.request(acp.methods.agent.session.setMode, { sessionId: session.sessionId, modeId: readonly.id });
        if (model) {
          const config = session.configOptions?.find((c) => c.category === 'model' || c.id === 'model');
          if (!config) throw new Error('Adapter does not advertise model selection');
          await ctx.request(acp.methods.agent.session.setConfigOption, { sessionId: session.sessionId, configId: config.id, value: model });
        }
        const done = await ctx.request(acp.methods.agent.session.prompt, { sessionId: session.sessionId,
          prompt: [{ type: 'text', text: backbone + JSON.stringify(context) }] });
        if (done.stopReason !== 'end_turn') throw new Error('Incomplete reflection');
        if (text.length > 8192) throw new Error('Reflection too large');
        const proposal = parseReflection(JSON.parse(text.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '')));
        if (!proposal || proposal.basedOnTurn !== context.basedOnTurn || !ACTIONS.includes(proposal.action)) throw new Error('Invalid proposal');
        return proposal;
      });
    return await Promise.race([job, failure]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    if (child?.pid) {
      const kill = (signal) => { try { process.platform === 'win32' ? child.kill(signal) : process.kill(-child.pid, signal); } catch { /* already exited */ } };
      const closed = new Promise((resolve) => child.once('close', resolve));
      kill('SIGTERM');
      const force = setTimeout(() => kill('SIGKILL'), 500);
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 750))]);
      clearTimeout(force);
    }
    await rm(cwd, { recursive: true, force: true });
  }
}

export function createBridge({ reflect = reflectViaACP, origin = 'http://localhost:5180', adapter = {} } = {}) {
  let busy = false;
  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, data) => { if (!res.destroyed) { res.writeHead(status); res.end(JSON.stringify(data)); } };
    // The bridge is a localhost development companion, not a public agent execution endpoint.
    if (req.headers.origin !== origin) return send(403, { error: 'Origin not allowed' });
    if (req.method !== 'POST' || req.url !== '/api/companion/reflect') return send(404, { error: 'Not found' });
    if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'Expected JSON' });
    if (busy) return send(429, { error: 'Reflection already in progress' });
    busy = true;
    const controller = new AbortController();
    const bodyTimer = setTimeout(() => { controller.abort(); req.destroy(); }, 5000);
    res.once('close', () => { if (!res.writableEnded) controller.abort(); });
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 32768) { send(413, { error: 'Context too large' }); return; }
      }
      clearTimeout(bodyTimer);
      let context;
      try { context = parseContext(JSON.parse(body)); } catch { return send(400, { error: 'Invalid musical context' }); }
      const proposal = await reflect(context, { ...adapter, signal: controller.signal });
      send(200, proposal);
    } catch {
      send(503, { error: 'Reflection unavailable; local dialogue continues' });
    } finally {
      clearTimeout(bodyTimer);
      busy = false;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.env.ECHO_ACP_COMMAND || 'codex-acp';
  const args = JSON.parse(process.env.ECHO_ACP_ARGS || '[]');
  if (!Array.isArray(args) || args.some((v) => typeof v !== 'string')) throw new Error('ECHO_ACP_ARGS must be a JSON array of strings');
  const port = Number(process.env.ECHO_AGENT_PORT || 5181);
  createBridge({ origin: process.env.ECHO_APP_ORIGIN || 'http://localhost:5180', adapter: { command, args, model: process.env.ECHO_ACP_MODEL } })
    .listen(port, '127.0.0.1', () => console.log(`Musical reflection bridge on 127.0.0.1:${port}; adapter ${command}. Enable Agent reflection in app settings to send observations.`));
}
