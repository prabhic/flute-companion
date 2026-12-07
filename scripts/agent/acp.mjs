import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import * as acp from '@agentclientprotocol/sdk';

export function bundledCodexAdapter() {
  return {
    command: process.versions.electron ? 'node' : process.execPath,
    args: [fileURLToPath(import.meta.resolve('@agentclientprotocol/codex-acp'))],
  };
}

/** Run a bounded ACP prompt in an empty working directory. */
export async function promptViaACP(prompt, options = {}) {
  const { command, args = [], model, signal, timeoutMs = 18000 } = {
    ...(options.command ? {} : bundledCodexAdapter()),
    ...options,
  };
  const cwd = await mkdtemp(join(tmpdir(), 'echo-acp-'));
  let child, timer, abort;
  let text = '';
  try {
    child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], shell: false, detached: process.platform !== 'win32' });
    child.stderr.resume(); // never echo credentials or the agent's private diagnostics to the web page
    const failure = new Promise((_, reject) => {
      child.once('error', () => reject(new Error('ACP adapter could not start')));
      timer = setTimeout(() => reject(new Error('Agent timed out')), timeoutMs);
      abort = () => reject(new Error('Agent cancelled'));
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
          prompt: [{ type: 'text', text: prompt }] });
        if (done.stopReason !== 'end_turn') throw new Error('Incomplete agent reply');
        if (text.length > 8192) throw new Error('Agent reply too large');
        return text;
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
