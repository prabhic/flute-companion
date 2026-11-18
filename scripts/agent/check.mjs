import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createBridge, parseContext, reflectViaACP } from './bridge.mjs';

const context = { basedOnTurn: 2, selectedRaga: 'follow', motifs: [], preferences: {}, last: { action: 'mirror', notes: [{ semi: 0, dur: 0.5, at: 999 }], reaction: null } };
const clean = parseContext({ ...context, prompt: 'untrusted text', command: 'untrusted executable' });
assert.equal(clean.prompt, undefined);
assert.equal(clean.command, undefined);
assert.equal(clean.last.notes[0].at, undefined);
const args = [fileURLToPath(new URL('./mock-acp.mjs', import.meta.url))];
const config = { command: process.execPath, args, model: 'mock-fast' };
assert.deepEqual(await reflectViaACP(clean, config), { basedOnTurn: 2, action: 'turn', reason: 'Try one neighbouring note.' });
await assert.rejects(reflectViaACP(clean, { ...config, args: [...args, 'invalid'] }), /Invalid proposal/);
await assert.rejects(reflectViaACP(clean, { ...config, args: [...args, 'hang'], timeoutMs: 100 }), /timed out/);
const controller = new AbortController();
const pending = reflectViaACP(clean, { ...config, args: [...args, 'hang'], signal: controller.signal });
setTimeout(() => controller.abort(), 100);
await assert.rejects(pending, /cancelled/);
await assert.rejects(reflectViaACP(clean, { command: '/no/such/echo-agent' }));
let calls = 0;
const server = createBridge({ reflect: async (value) => { calls++; return { basedOnTurn: value.basedOnTurn, action: 'mirror', reason: 'Reflect first.' }; } });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/api/companion/reflect`;
const post = (body, origin = 'http://localhost:5180') => fetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
try {
  assert.equal((await post(context, 'https://unrelated.example')).status, 403);
  assert.equal((await post({ basedOnTurn: 'no' })).status, 400);
  assert.equal((await post({ ...context, padding: 'x'.repeat(40000) })).status, 413);
  assert.equal(calls, 0, 'rejected requests cannot invoke an agent');
  const response = await post(context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).action, 'mirror');
  assert.equal(calls, 1);
} finally { await new Promise((resolve) => server.close(resolve)); }
console.log('✓ ACP bridge: real SDK protocol against fixture adapter, model selection, denied tool permissions, invalid output, timeout, cancellation, missing adapter, origin/body validation');
