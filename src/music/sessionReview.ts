import type { ArchivedTurn, groupSessions } from '../audio/agentArchive.ts';

export const LISTENERS = {
  rasa: {
    name: 'Rasa',
    role: 'Musical philosopher',
    question: 'What musical idea seems worth exploring in this session? Give me one small thing to try by ear.',
  },
  laya: {
    name: 'Laya',
    role: 'Timing and phrasing',
    question: 'What do the detected note lengths and rests suggest? Offer one timing experiment I can try.',
  },
  setu: {
    name: 'Setu',
    role: 'App behavior',
    question: 'What app behavior should we investigate from this session? Draft a small, testable proposal I can hand to another agent.',
  },
} as const;

export type ListenerId = keyof typeof LISTENERS;
export type SavedSession = ReturnType<typeof groupSessions>[number];
const SESSION_TURNS = 12;
const TURN_NOTES = 16;

export function sessionContext(session: SavedSession) {
  return {
    totalTurns: session.turns.length,
    approximate: session.approximate,
    turns: session.turns.slice(0, SESSION_TURNS).reverse().map(turn => ({
      seconds: Math.max(0, (turn.timestamp - session.startedAt) / 1000),
      saHz: turn.saHz, style: turn.style, move: turn.move, reaction: turn.reaction,
      heard: turn.heard.slice(0, TURN_NOTES),
      reply: turn.reply.slice(0, TURN_NOTES),
      heardCount: turn.heard.length,
      replyCount: turn.reply.length,
      noteReviews: Object.entries(turn.noteReviews ?? {}).slice(0, TURN_NOTES)
        .map(([index, review]) => ({ index: Number(index), verdict: review.verdict })),
    })),
  };
}

export type SessionContext = ReturnType<typeof sessionContext>;

export function sessionObservations(session?: SavedSession): Record<ListenerId, string> {
  if (!session) return {
    rasa: 'Play a session to give me a phrase to reflect on.',
    laya: 'I look for short touches, held notes, and rests in the note log.',
    setu: 'I look at the turns and replies saved on this device.',
  };
  const turns: ArchivedTurn[] = session.turns;
  const notes = turns.flatMap(turn => turn.heard);
  const reacted = turns.filter(turn => turn.reaction === 'more').length;
  const short = notes.filter(note => note.dur < 0.25).length;
  const held = notes.filter(note => note.dur >= 0.75).length;
  const missing = turns.filter(turn => turn.move === null).length;
  return {
    rasa: reacted
      ? `You marked ${reacted} ${reacted === 1 ? 'reply' : 'replies'} “More like this”. We can revisit that direction.`
      : notes.length
        ? `I see ${new Set(notes.map(note => note.semi)).size} detected pitches. We can pick a phrase to explore by ear.`
        : 'This session has no stable note labels to reflect on yet.',
    laya: notes.length
      ? `The detector logged ${short} notes under 250 ms and ${held} held for at least 750 ms.`
      : 'There are no detected note lengths to compare in this session.',
    setu: turns.length
      ? `${turns.length} saved ${turns.length === 1 ? 'turn' : 'turns'}, ${missing} with no saved reply. I can help plan a comparison against the recording.`
      : 'The session was saved without a detected turn. The continuous recording can help diagnose why.',
  };
}
