import type { MusicalOperation, MusicalSelection } from '@/music/musicCursor';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, AudioLines, Download, FileDown, Music2, Play, Send, Square, Volume2 } from 'lucide-react';
import { clearTurns, groupSessions, loadSessionRecordings, loadTurns, reviewHeardNote, TURN_ARCHIVE_CHANGED, type ArchivedTurn, type NoteReview, type SessionRecording } from '@/audio/agentArchive';
import { LISTENERS, sessionContext, type ListenerId, type SessionContext } from '@/music/sessionReview';
import { swara } from '@/music/swara';
import type { Note } from '@/music/companion';
import type { useCompanion } from '@/hooks/useCompanion';
import './agent-control.css';

type Agent = 'codex' | 'claude' | 'configured';
type Skill = 'music' | 'evolve';
interface Message {
  role: 'player' | 'agent';
  text: string;
  phrase?: Note[];
  saHz?: number;
  skill?: Skill;
  turnId?: string;
  listener?: ListenerId;
  sessionAttached?: boolean;
}
interface AgentRequest {
  agent: Agent;
  skill: Skill;
  message: string;
  history: Pick<Message, 'role' | 'text'>[];
  turn: Omit<ArchivedTurn, 'input' | 'output'> | null;
  listener?: ListenerId;
  session?: SessionContext;
}

declare global {
  interface Window {
    echoDesktop?: {
      integratedTitleBar?: boolean;
      talk: (request: AgentRequest) => Promise<{ reply: { text: string; phrase: Note[] } } | { error: string }>;
      cancel: () => Promise<void>;
      proposeMusicalEdits: (id: string, context: {
        notes: Note[]; selection: MusicalSelection; instruction: string; saHz: number; ragaId: string; history: string[];
      }) => Promise<{ reply: { explanation: string; suggestions: { title: string; operation: MusicalOperation }[] } } | { error: string }>;
      cancelMusicalEdits: (id: string) => Promise<void>;
      reflect: (id: string, context: unknown) => Promise<unknown>;
      cancelReflection: (id: string) => Promise<void>;
      speak: (text: string) => Promise<boolean>;
      stopSpeech: () => Promise<void>;
      saveProposal: (text: string) => Promise<boolean>;
    };
  }
}

const CHAT_KEY = 'echo-flute-flow:agent-chats';
type Chats = Partial<Record<Agent, Message[]>>;
const labels = { codex: 'Codex', claude: 'Claude', configured: 'Configured adapter' };
const styleLabels = { evolve: 'Play together', echo: 'Echo me', vary: 'Small variation', raga: 'Raga palette', learn: 'Guided practice' };
const dateLabel = (timestamp: number) => new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function turnLog(turn: ArchivedTurn) {
  const { input, output, ...log } = turn;
  return {
    version: 1, ...log, observedAt: new Date(turn.timestamp).toISOString(),
    audio: { heard: input ? `${turn.id}-heard.wav` : null, reply: output ? `${turn.id}-reply.wav` : null },
  };
}

function downloadJSON(value: unknown, name: string) {
  download(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), name);
}

function downloadLog(turn: ArchivedTurn) {
  downloadJSON(turnLog(turn), `${turn.id}-notes.json`);
}

export function AgentControl({ c, open, review, onBack }: {
  c: ReturnType<typeof useCompanion>;
  open: boolean;
  review: { listener: ListenerId; sessionId?: string } | null;
  onBack: () => void;
}) {
  const desktop = window.echoDesktop!;
  const [turns, setTurns] = useState<ArchivedTurn[]>([]);
  const [recordings, setRecordings] = useState<SessionRecording[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attach, setAttach] = useState(false);
  const [attachSession, setAttachSession] = useState(false);
  const [listener, setListener] = useState<ListenerId | ''>('');
  const [agent, setAgent] = useState<Agent>('codex');
  const [skill, setSkill] = useState<Skill>('music');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const playbackToken = useRef(0);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [chats, setChats] = useState<Chats>(() => {
    try { return JSON.parse(localStorage.getItem(CHAT_KEY) ?? '{}') ?? {}; } catch { return {}; }
  });
  const messages = chats[agent] ?? [];
  const sessions = groupSessions(turns, recordings);
  const session = sessions.find((entry) => entry.id === sessionId) ?? sessions[0];
  const recording = recordings.find((entry) => entry.id === session?.id);
  const selected = session?.turns.find((turn) => turn.id === selectedId) ?? session?.turns[0];
  const scrollTarget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setListener(review?.listener ?? '');
    setAttachSession(Boolean(review));
    if (review) {
      setSessionId(review.sessionId ?? null);
      setSelectedId(null);
      setAttach(false);
      setSkill(review.listener === 'setu' ? 'evolve' : 'music');
      setMessage(current => current || LISTENERS[review.listener].question);
    }
  }, [open, review]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let revision = 0;
    const refresh = async () => {
      const id = ++revision;
      try {
        const [records, audio] = await Promise.all([loadTurns(), loadSessionRecordings()]);
        if (active && id === revision) {
          setTurns(records);
          setRecordings(audio);
        }
      } catch {
        if (active) setStatus('Could not open the local turn archive.');
      }
    };
    void refresh();
    window.addEventListener(TURN_ARCHIVE_CHANGED, refresh);
    composer.current?.focus();
    return () => {
      active = false;
      window.removeEventListener(TURN_ARCHIVE_CHANGED, refresh);
    };
  }, [open]);

  useEffect(() => {
    try { localStorage.setItem(CHAT_KEY, JSON.stringify(chats)); } catch { /* conversation remains available in memory */ }
  }, [chats]);

  useEffect(() => {
    if (open) scrollTarget.current?.scrollIntoView({ block: 'nearest' });
  }, [open, chats, busy, agent]);

  function stopPlayback() {
    playbackToken.current++;
    c.stopArchivePlayback();
    void desktop.stopSpeech();
    setPlaying(null);
  }

  async function play(key: string, sound: Blob | Note[] | string, saHz: number, excerpt?: { start: number; duration: number }) {
    stopPlayback();
    const token = playbackToken.current;
    const onEnd = () => { if (playbackToken.current === token) setPlaying(null); };
    setPlaying(key);
    try {
      if (typeof sound === 'string') {
        const spoken = await desktop.speak(sound);
        if (playbackToken.current === token && !spoken) setStatus('Spoken playback is available through macOS speech.');
        onEnd();
      } else {
        await c.playArchive(sound, saHz, onEnd, excerpt);
      }
    } catch {
      setStatus('Playback could not start.');
      onEnd();
    }
  }

  async function send() {
    const text = message.trim();
    if (!text || busy) return;
    stopPlayback();
    const turn = attach && selected ? selected : null;
    const summary = turn ? {
      id: turn.id, timestamp: turn.timestamp, saHz: turn.saHz, style: turn.style,
      heard: turn.heard.slice(0, 64), reply: turn.reply.slice(0, 64),
      move: turn.move, reaction: turn.reaction,
    } : null;
    const pickedListener = listener || undefined;
    const sessionSummary = attachSession && session ? sessionContext(session) : undefined;
    setBusy(true);
    setStatus('');
    try {
      const result = await desktop.talk({
        agent, skill, listener: pickedListener, message: text, turn: summary, session: sessionSummary,
        history: messages.slice(-10).map(entry => ({
          role: entry.role,
          text: entry.listener ? `[${LISTENERS[entry.listener].name}] ${entry.text}` : entry.text,
        })),
      });
      if ('error' in result) {
        setStatus(result.error);
        return;
      }
      setChats((current) => ({ ...current, [agent]: [
        ...(current[agent] ?? []),
        { role: 'player', text, turnId: turn?.id, sessionAttached: Boolean(sessionSummary) },
        { role: 'agent', ...result.reply, skill, listener: pickedListener,
          saHz: turn?.saHz ?? sessionSummary?.turns.at(-1)?.saHz ?? c.settings.saHz },
      ].slice(-30) as Message[] }));
      setMessage('');
      setAttach(false);
    } catch {
      setStatus('Could not reach the desktop agent.');
    } finally {
      setBusy(false);
    }
  }

  const notes = (items: Note[]) => items.length ? items.map((note) => swara(note.semi).short).join('  ·  ') : 'No stable note labels';
  const playback = (key: string, label: string, sound: Blob | Note[] | string, saHz: number, speech = false, excerpt?: { start: number; duration: number }) => (
    <button type="button" onClick={() => playing === key ? stopPlayback() : void play(key, sound, saHz, excerpt)}>
      {playing === key ? <Square size={14} /> : speech ? <Volume2 size={14} /> : <Play size={14} />}
      {playing === key ? 'Stop' : label}
    </button>
  );

  return (
    <main className="agent-control" hidden={!open}>
      <header className="agent-control-header">
        <div className="agent-title"><AudioLines size={24} /><h1>Agent Control</h1></div>
        <button onClick={() => { stopPlayback(); onBack(); }}><ArrowLeft size={16} /> Back to flute</button>
      </header>

      <div className="agent-control-grid">
        <section className="agent-card" aria-labelledby="archive-heading">
          <header><h2 id="archive-heading">Session archive</h2><span>{turns.length} saved</span></header>
          <p className="agent-muted">Begin starts a full-session microphone recording. Rest saves it on this device. Open a session to listen or download its WAV.</p>
          {c.archiveError && <p className="agent-status" role="status">{c.archiveError}</p>}
          {session ? (
            <>
              <label className="agent-field"><span id="agent-session-label">Saved session</span>
                <select aria-labelledby="agent-session-label" value={session.id} onChange={(event) => {
                  stopPlayback();
                  setSessionId(event.target.value);
                  setSelectedId(null);
                  setAttach(false);
                }}>
                  {sessions.map((entry) => <option key={entry.id} value={entry.id}>
                    {dateLabel(entry.startedAt)} · {entry.turns.length} {entry.turns.length === 1 ? 'turn' : 'turns'}{entry.approximate ? ' · approximate' : ''}
                  </option>)}
                </select>
              </label>
              <div className="agent-actions">
                <span className="agent-muted">{session.turns.length} saved {session.turns.length === 1 ? 'turn' : 'turns'}{session.approximate ? ' · Grouped by gaps in older logs' : ''}</span>
                <button onClick={() => downloadJSON({
                  version: 1, startedAt: new Date(session.startedAt).toISOString(), approximate: session.approximate,
                  turns: [...session.turns].reverse().map(turnLog),
                }, `session-${session.id}.json`)}><FileDown size={14} /> Session log</button>
              </div>
              {recording && <div className="agent-actions" aria-label="Full-session microphone recording">
                {playback('session-input', 'Play full session', recording.input, 0)}
                <button onClick={() => download(recording.input, `session-${session.id}-microphone.wav`)}><Download size={14} /> Download session WAV</button>
              </div>}
              {selected && <>
              <label className="agent-field"><span id="agent-turn-label">Saved turn</span>
                <select aria-labelledby="agent-turn-label" value={selected.id} onChange={(event) => { stopPlayback(); setSelectedId(event.target.value); setAttach(false); }}>
                  {session.turns.map((turn, index) => <option key={turn.id} value={turn.id}>
                    Turn {session.turns.length - index} · {styleLabels[turn.style]} · {turn.heard.length} heard · {turn.reply.length} reply
                  </option>)}
                </select>
              </label>
              <div className="agent-turn">
                <div><span>Sa {selected.saHz.toFixed(1)} Hz</span><span>{styleLabels[selected.style]}</span><span>{selected.move ?? 'No reply'}{selected.reaction ? ` · ${selected.reaction === 'more' ? 'More like this' : 'Another direction'}` : ''}</span></div>
                <p className="agent-sargam heard" aria-label="Heard notes">{notes(selected.heard)}</p>
                <div className="agent-actions">
                  {selected.input && playback('heard', 'Play heard audio', selected.input, selected.saHz)}
                  {selected.input && <button onClick={() => download(selected.input!, `${selected.id}-heard.wav`)}><Download size={14} /> Heard WAV</button>}
                </div>
                <p className="agent-sargam reply" aria-label="Reply notes">{notes(selected.reply)}</p>
                <div className="agent-actions">
                  {selected.output && playback('reply', 'Play reply audio', selected.output, selected.saHz)}
                  {selected.output && <button onClick={() => download(selected.output!, `${selected.id}-reply.wav`)}><Download size={14} /> Reply WAV</button>}
                  <button onClick={() => downloadLog(selected)}><FileDown size={14} /> Note log</button>
                </div>
              </div>
              <details className="agent-note-review" key={selected.id}>
                <summary>Review detected notes</summary>
                <p className="agent-muted">These are pitch estimates. Listen to each excerpt, then compare it with the reference swara at this turn’s Sa. Mark bends, short notes, or unclear matches as uncertain when needed.</p>
                {selected.heard.length > 0 ? (
                  <ol>
                    {selected.heard.map((note, index) => {
                      const excerpt = note.at === undefined ? undefined : {
                        start: Math.max(0, note.at - 0.03), duration: note.dur + Math.min(0.03, Math.max(0, note.at)) + 0.03,
                      };
                      const label = swara(note.semi);
                      return (
                        <li key={index}>
                          <div className="agent-note-label">
                            <strong>{index + 1}. {label.roman}{label.register !== 'madhya' ? ` · ${label.register}` : ''}</strong>
                            <span>{note.at === undefined ? 'No timestamp' : `${note.at.toFixed(2)} s start`} · {note.dur.toFixed(2)} s long</span>
                          </div>
                          <div className="agent-actions">
                            {selected.input && excerpt && playback(`excerpt-${index}`, 'Hear excerpt', selected.input, selected.saHz, false, excerpt)}
                            {playback(`reference-${index}`, 'Play reference', [{ semi: note.semi, dur: 0.45, dyn: 0.35 }], selected.saHz)}
                            <div className="agent-field">
                              <select aria-label={`Verdict for note ${index + 1}`} value={selected.noteReviews?.[index]?.verdict ?? ''} onChange={(event) => {
                                void reviewHeardNote(selected.id, index, event.target.value as NoteReview | '')
                                  .catch(() => setStatus('Could not save the note review.'));
                              }}>
                                <option value="">Unreviewed</option>
                                <option value="matches">Matches</option>
                                <option value="wrong">Wrong note</option>
                                <option value="uncertain">Uncertain</option>
                              </select>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : <p className="agent-muted">No stable notes were detected. Use the full recording to check for missed notes.</p>}
              </details>
              <label className="agent-attach"><input type="checkbox" checked={attach} disabled={busy} onChange={(e) => { setSessionId(session.id); setSelectedId(selected.id); setAttach(e.target.checked); }} /> Include this turn’s note log with my next message</label>
              </>}
              <button className="agent-quiet" onClick={async () => {
                if (!window.confirm('Delete all saved turns and session recordings from this device?')) return;
                stopPlayback();
                try { await clearTurns(); setSessionId(null); setSelectedId(null); setAttach(false); } catch { setStatus('Could not clear the turn archive.'); }
              }}>Clear session archive</button>
            </>
          ) : <p className="agent-empty"><Music2 size={19} /> Press Begin to record a session and Rest to save it.</p>}
        </section>

        <section className="agent-card agent-conversation" aria-labelledby="conversation-heading">
          <header><h2 id="conversation-heading">Conversation</h2>
            <button className="agent-quiet" disabled={busy || !messages.length} onClick={() => {
              if (!window.confirm(`Clear your saved conversation with ${labels[agent]}?`)) return;
              stopPlayback();
              setChats((current) => ({ ...current, [agent]: [] }));
            }}>Clear chat</button>
          </header>
          <div className="agent-fields">
            <label className="agent-field"><span id="agent-adapter-label">Agent</span>
              <select aria-labelledby="agent-adapter-label" value={agent} disabled={busy} onChange={(e) => { stopPlayback(); setAgent(e.target.value as Agent); setStatus(''); }}>
                {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="agent-field"><span id="agent-listener-label">Listener</span>
              <select aria-labelledby="agent-listener-label" value={listener} disabled={busy} onChange={event => {
                const next = event.target.value as ListenerId | '';
                setListener(next);
                if (next) setSkill(next === 'setu' ? 'evolve' : 'music');
              }}>
                <option value="">General companion</option>
                {Object.entries(LISTENERS).map(([id, item]) => <option key={id} value={id}>{item.name} · {item.role}</option>)}
              </select>
            </label>
            <label className="agent-field"><span id="agent-skill-label">Skill</span>
              <select aria-labelledby="agent-skill-label" value={skill} disabled={busy} onChange={(e) => setSkill(e.target.value as Skill)}>
                <option value="music">Explore a phrase</option>
                <option value="evolve">Evolve the app or a skill</option>
              </select>
            </label>
          </div>
          <div className="agent-messages" aria-label="Agent conversation" aria-live="polite">
            {!messages.length && <p className="agent-muted">Ask about a turn, request a playable variation, or propose a change to an app skill.</p>}
            {messages.map((entry, i) => (
              <article className={`agent-message ${entry.role}`} key={i}>
                <h3>{entry.role === 'player' ? 'You' : entry.listener ? LISTENERS[entry.listener].name : labels[agent]}{entry.turnId ? ' · Note log attached' : ''}{entry.sessionAttached ? ' · Session summary attached' : ''}</h3>
                <p>{entry.text}</p>
                {entry.role === 'agent' && (
                  <div className="agent-actions">
                    {playback(`speak-${i}`, 'Read aloud', entry.text, entry.saHz ?? c.settings.saHz, true)}
                    {!!entry.phrase?.length && playback(`phrase-${i}`, 'Play flute example', entry.phrase, entry.saHz ?? c.settings.saHz)}
                    {entry.listener === 'setu' && <button type="button" disabled={busy || Boolean(message.trim())} onClick={() => {
                      setMessage(`Review this proposal from Setu. Check the evidence, scope, and verification.\n\n${entry.text}`.slice(0, 4000));
                      composer.current?.focus();
                    }}>Use as handoff</button>}
                    {entry.skill === 'evolve' && <button onClick={async () => {
                      try { if (await desktop.saveProposal(entry.text)) setStatus('Proposal saved.'); }
                      catch { setStatus('Could not save the proposal.'); }
                    }}><FileDown size={14} /> Save proposal</button>}
                  </div>
                )}
              </article>
            ))}
            {busy && <p className="agent-muted">{labels[agent]} is working…</p>}
            <div ref={scrollTarget} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <label className="agent-field"><span id="agent-message-label">Message</span>
              <textarea aria-labelledby="agent-message-label" ref={composer} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} disabled={busy} maxLength={4000} placeholder="What would you like to explore?" />
            </label>
            {session && <label className="agent-attach">
              <input type="checkbox" disabled={busy} checked={attachSession} onChange={event => setAttachSession(event.target.checked)} />
              Include the selected session’s note summary
            </label>}
            <footer>
              <span className="agent-muted">Send shares your message and selected note summaries with the chosen agent. Audio stays on this device.</span>
              {busy ? <button type="button" onClick={() => void desktop.cancel()}><Square size={14} /> Cancel</button> :
                <button type="submit" className="agent-send" disabled={!message.trim()}><Send size={15} /> Send</button>}
            </footer>
            {status && <p className="agent-status" role="status">{status}</p>}
          </form>
        </section>
      </div>
    </main>
  );
}
