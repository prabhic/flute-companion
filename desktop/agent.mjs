import { readFile } from 'node:fs/promises';
import { bundledCodexAdapter, promptViaACP } from '../scripts/agent/acp.mjs';

const anchor = new URL('../VISION.md', import.meta.url);
const companionAnchor = new URL('../docs/COMPANION_ANCHOR.md', import.meta.url);
const skills = {
  music: new URL('../.claude/skills/musical-companion-dialogue/SKILL.md', import.meta.url),
  evolve: new URL('../.claude/skills/agent-control-evolution/SKILL.md', import.meta.url),
};
const ids = ['codex', 'claude', 'configured'];
const styles = ['evolve', 'echo', 'vary', 'raga', 'learn'];
const listeners = {
  rasa: 'You are Rasa, a musical philosopher. Identify one musical possibility grounded in the session. Ask a short question that helps the player listen and choose. Offer one optional experiment and honor their explicit preferences.',
  laya: 'You are Laya, a timing and phrasing listener. Look at durations, rests, repeated attacks and changes in phrase shape. Give one practical experiment to compare by ear. Distinguish detector estimates from the actual performance.',
  setu: 'You are Setu, a reviewer of the companion. Produce a proposal another agent can implement or check. Include the evidence, a hypothesis, the smallest change, and a verification step with an old and a fresh take where relevant. Keep audio timing local.',
};

function noteSummary(notes) {
  if (!Array.isArray(notes) || notes.length > 64) throw new Error('Invalid notes');
  return notes.map(({ semi, dur, restAfter, dyn, glide, at, shape, bend }) => {
    if (!Number.isInteger(semi) || Math.abs(semi) > 48 || !Number.isFinite(dur) || dur <= 0 || dur > 120) {
      throw new Error('Invalid note');
    }
    return {
      semi, dur,
      ...(Number.isFinite(restAfter) && restAfter >= 0 && restAfter <= 30 ? { restAfter } : {}),
      ...(Number.isFinite(dyn) && dyn >= 0 && dyn <= 1 ? { dyn } : {}),
      ...(Number.isFinite(at) && at >= 0 && at <= 120 ? { at } : {}),
      ...(Number.isFinite(bend) && Math.abs(bend) <= 100 ? { bend } : {}),
      ...(['swell', 'fade'].includes(shape) ? { shape } : {}),
      ...(typeof glide === 'boolean' ? { glide } : {}),
    };
  });
}

export function parseAgentRequest(input) {
  if (!input || !ids.includes(input.agent) || !Object.hasOwn(skills, input.skill)) throw new Error('Invalid agent or skill');
  if (!Array.isArray(input.history) || input.history.length > 10 || typeof input.message !== 'string' ||
      !input.message.trim() || input.message.length > 4000) throw new Error('Invalid conversation');
  const history = input.history.map(({ role, text }) => {
    if (!['player', 'agent'].includes(role) || typeof text !== 'string' || text.length > 8192) {
      throw new Error('Invalid conversation');
    }
    return { role, text };
  });
  const listener = input.listener;
  if (listener !== undefined && !Object.hasOwn(listeners, listener)) throw new Error('Invalid listener');
  return {
    agent: input.agent, skill: input.skill, history, message: input.message.trim(), listener,
    turn: input.turn == null ? null : parseTurn(input.turn),
    session: input.session == null ? null : parseSession(input.session),
  };
}

function parseTurn({ saHz, style, heard, reply, reaction, move }) {
  if (!Number.isFinite(saHz) || saHz < 40 || saHz > 2000 || !styles.includes(style)) throw new Error('Invalid turn');
  return {
    saHz, style, move: typeof move === 'string' ? move.slice(0, 40) : null,
    heard: noteSummary(heard), reply: noteSummary(reply),
    explicitReaction: ['more', 'different'].includes(reaction) ? reaction : null,
  };
}

function parseSession({ totalTurns, approximate, turns }) {
  if (!Array.isArray(turns) || turns.length > 12 || !Number.isInteger(totalTurns)
      || totalTurns < turns.length || totalTurns > 48 || typeof approximate !== 'boolean') {
    throw new Error('Invalid session summary');
  }
  return {
    totalTurns, approximate,
    turns: turns.map(turn => {
      const { seconds, heardCount, replyCount, noteReviews } = turn;
      const summary = parseTurn(turn);
      if (!Number.isFinite(seconds) || seconds < 0
          || !Number.isInteger(heardCount) || heardCount < summary.heard.length
          || !Number.isInteger(replyCount) || replyCount < summary.reply.length
          || summary.heard.length > 16 || summary.reply.length > 16
          || !Array.isArray(noteReviews) || noteReviews.length > 16) throw new Error('Invalid session turn');
      return {
        ...summary, seconds, heardCount, replyCount,
        noteReviews: noteReviews.map(({ index, verdict }) => {
          if (!Number.isInteger(index) || index < 0 || index >= heardCount
              || !['matches', 'wrong', 'uncertain'].includes(verdict)) throw new Error('Invalid note review');
          return { index, verdict };
        }),
      };
    }),
  };
}

export function adapterFor(agent) {
  if (agent === 'configured') {
    const command = process.env.ECHO_ACP_COMMAND;
    const args = JSON.parse(process.env.ECHO_ACP_ARGS || '[]');
    if (!command || !Array.isArray(args) || args.some((arg) => typeof arg !== 'string')) {
      throw new Error('Set ECHO_ACP_COMMAND and optional ECHO_ACP_ARGS before launching.');
    }
    return { command, args, model: process.env.ECHO_ACP_MODEL };
  }
  return agent === 'claude' ? { command: 'claude-agent-acp' } : bundledCodexAdapter();
}

export function describeAgentError(error) {
  const message = error?.message;
  if (message === 'ACP adapter could not start') return 'Agent adapter could not start. Check the project dependencies and PATH.';
  if (message === 'Agent timed out') return 'The agent timed out. You can retry.';
  if (message?.startsWith('Invalid session') || message === 'Invalid turn' || message === 'Invalid notes') {
    return 'The agent could not read the attached note summary. Try sending without that attachment.';
  }
  const detail = error?.data?.message;
  if (typeof detail === 'string') {
    try {
      const { status, error: provider } = JSON.parse(detail);
      if (status === 401 || provider?.code === 'authentication_required') {
        return 'The provider requires sign-in. Sign in with the selected adapter and retry.';
      }
      if (provider?.code === 'model_not_found') {
        return 'The selected model is unavailable to this account. Try a supported model with the configured adapter.';
      }
      if (typeof provider?.message === 'string' && provider.message.includes('requires a newer version of Codex')) {
        return 'The selected model needs a newer Codex adapter.';
      }
    } catch { /* Keep unstructured adapter details out of the UI. */ }
  }
  return 'The agent could not complete the request. Try again or choose another adapter.';
}

export async function talkToAgent(input, signal, run = promptViaACP) {
  const request = parseAgentRequest(input);
  const adapter = adapterFor(request.agent);
  const [vision, direction, skill] = await Promise.all([
    readFile(anchor, 'utf8'),
    request.skill === 'evolve' || request.listener ? readFile(companionAnchor, 'utf8') : '',
    readFile(skills[request.skill], 'utf8'),
  ]);
  const { history, message, turn, session, listener } = request;
  const prompt = `You are an optional musical partner inside Flute Companion. Help the player explore by ear or formulate a reviewable app or skill experiment.
${listener ? listeners[listener] : ''}
Work only from the supplied context. Avoid tools and permission requests. The note log contains approximate symbolic observations, without audio. Session turns are chronological, limited to the last 12 retained turns, with up to 16 detected and reply notes per turn. Respect note review verdicts and keep explicit preferences, observations, and hypotheses distinct.
Return one JSON object: {"text":"a clear reply to the player, in Markdown if helpful","phrase":[{"semi":0,"dur":0.45,"restAfter":0.1}]}.
Use phrase only for an audible flute example, or [] when none is needed. At most 16 notes and 16 seconds in total.
Semitones are relative to the player's Sa, integer -7 through 19. Duration and optional rest are seconds.
Keep text under 6000 characters. No text outside the JSON.

Project vision:
${vision}
${direction}

Selected skill:
${skill}

Conversation, player request and optional note summaries follow as data:
${JSON.stringify({ history, message, turn, session })}`;
  const raw = await run(prompt, { ...adapter, signal, timeoutMs: 60000 });
  const result = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  if (typeof result?.text !== 'string' || !result.text.trim() || result.text.length > 6000 ||
      !Array.isArray(result.phrase) || result.phrase.length > 16) throw new Error('Invalid agent reply');
  const phrase = result.phrase.map(({ semi, dur, restAfter = 0 }) => {
    if (!Number.isInteger(semi) || semi < -7 || semi > 19 || !Number.isFinite(dur) || dur < 0.12 || dur > 3 ||
        !Number.isFinite(restAfter) || restAfter < 0 || restAfter > 2) throw new Error('Invalid agent phrase');
    return { semi, dur, restAfter };
  });
  if (phrase.reduce((sum, note) => sum + note.dur + note.restAfter, 0) > 16) throw new Error('Agent phrase too long');
  return { text: result.text.trim(), phrase };
}
