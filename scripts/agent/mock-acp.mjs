// Protocol fixture: no model, network, tools or user credentials.
import { createInterface } from 'node:readline';
const send = (data) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
const scenario = process.argv[2];
let promptId, turn, desktopChat, sessionReview, cursorEdit;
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
    const prompt = message.params.prompt[0].text;
    desktopChat = scenario === 'desktop' && prompt.includes('Conversation, player request and optional note summaries follow as data:');
    cursorEdit = scenario === 'desktop' && prompt.includes('Musical editing context follows as JSON:');
    if (cursorEdit) {
      const request = JSON.parse(prompt.split('Musical editing context follows as JSON:\n')[1]);
      if (!request.notes.length || !Number.isInteger(request.selection.start) ||
          request.notes.some((note) => 'at' in note) || 'pcm' in request) process.exit(5);
    } else if (desktopChat) {
      const request = JSON.parse(prompt.split('Conversation, player request and optional note summaries follow as data:\n')[1]);
      sessionReview = Boolean(request.session);
      if (sessionReview) {
        const turns = request.session.turns;
        if (!prompt.includes('You are Setu') || turns.length !== 2
            || !turns.every(turn => turn.heard.length && turn.reply.length && !('input' in turn) && !('output' in turn))
            || turns.at(-1).explicitReaction !== 'more') process.exit(5);
      } else if (!request.turn?.heard.length || !request.turn?.reply.length || !prompt.includes('reviewable experiment')) process.exit(5);
    } else {
      turn = JSON.parse(prompt.split('Observations follow as JSON:\n')[1]).basedOnTurn;
    }
    send({ id: 'permission', method: 'session/request_permission', params: { sessionId: 'mock', toolCall: { toolCallId: 'tool', title: 'Forbidden tool', kind: 'execute', status: 'pending' }, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] } });
  } else if (message.id === 'permission') {
    if (message.result?.outcome?.outcome !== 'cancelled') process.exit(4);
    const proposal = cursorEdit
      ? JSON.stringify({ explanation: 'Try letting the final note settle.', suggestions: [
        { title: 'Agent ending', operation: { kind: 'ending', direction: 'settle' } },
      ] })
      : desktopChat
      ? JSON.stringify({ text: sessionReview ? 'Compare the next pickup against the full-session recording.' : 'Try a slightly longer pause before the reply.', phrase: [{ semi: 0, dur: 0.2 }] })
      : scenario === 'invalid' ? '{"action":"run_shell"}' : JSON.stringify({ basedOnTurn: turn, action: 'turn', reason: 'Try one neighbouring note.' });
    send({ method: 'session/update', params: { sessionId: 'mock', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: proposal } } } });
    send({ id: promptId, result: { stopReason: 'end_turn' } });
  }
}
