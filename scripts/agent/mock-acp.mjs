// Protocol fixture: no model, network, tools or user credentials.
import { createInterface } from 'node:readline';
const send = (data) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
const scenario = process.argv[2];
let promptId, turn;
for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    if (message.params.clientCapabilities.fs.writeTextFile || message.params.clientCapabilities.terminal) process.exit(2);
    send({ id: message.id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
  } else if (message.method === 'session/new') {
    send({ id: message.id, result: { sessionId: 'mock', configOptions: [{ id: 'model', category: 'model', name: 'Model', type: 'select', currentValue: 'mock-fast', options: [{ value: 'mock-fast', name: 'Fast fixture' }] }] } });
  } else if (message.method === 'session/set_config_option') {
    if (message.params.value !== 'mock-fast') process.exit(3);
    send({ id: message.id, result: { configOptions: [] } });
  } else if (message.method === 'session/prompt') {
    if (scenario === 'hang') continue;
    promptId = message.id;
    turn = JSON.parse(message.params.prompt[0].text.split('Observations follow as JSON:\n')[1]).basedOnTurn;
    send({ id: 'permission', method: 'session/request_permission', params: { sessionId: 'mock', toolCall: { toolCallId: 'tool', title: 'Forbidden tool', kind: 'execute', status: 'pending' }, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] } });
  } else if (message.id === 'permission') {
    if (message.result?.outcome?.outcome !== 'cancelled') process.exit(4);
    const proposal = scenario === 'invalid' ? '{"action":"run_shell"}' : JSON.stringify({ basedOnTurn: turn, action: 'turn', reason: 'Try one neighbouring note.' });
    send({ method: 'session/update', params: { sessionId: 'mock', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: proposal } } } });
    send({ id: promptId, result: { stopReason: 'end_turn' } });
  }
}
