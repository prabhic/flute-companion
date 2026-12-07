import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Bookmark, ChevronRight, Play, RotateCcw, RotateCw, Square } from 'lucide-react';
import type { useCompanion } from '@/hooks/useCompanion';
import { loadMusicalProjects, saveMusicalProject } from '@/audio/musicCursorStore';
import { ragaById } from '@/music/ragas';
import { swara } from '@/music/swara';
import {
  compareAttempt, noteSelection, noteTimes, originalProject, proposeMusic, transformPhrase,
  type MusicalProject, type MusicalProposal, type MusicalSelection, type MusicalSource,
} from '@/music/musicCursor';
import type { Note } from '@/music/companion';
import './music-cursor.css';

type Companion = ReturnType<typeof useCompanion>;
type LatestPhrase = NonNullable<Companion['lastPhrase']>;
const label = (note: Note) => swara(note.semi).short;
const sameNotes = (a: Note, b: Note | undefined) => b && a.semi === b.semi && a.dur === b.dur &&
  (a.restAfter ?? 0) === (b.restAfter ?? 0) && a.glide === b.glide && a.kan === b.kan &&
  a.shake === b.shake && a.tremolo === b.tremolo;

function sourceFrom(phrase: LatestPhrase): MusicalSource {
  const { chunks, sampleRate } = phrase.capture;
  const start = chunks[0].t;
  const pcm = new Float32Array(chunks.reduce((size, chunk) => size + chunk.data.length, 0));
  let offset = 0;
  for (const { data } of chunks) {
    pcm.set(data, offset);
    offset += data.length;
  }
  return {
    id: crypto.randomUUID(), createdAt: Date.now(), saHz: phrase.saHz, ragaId: phrase.ragaId,
    sampleRate, pcm, audibleSeconds: phrase.audibleSeconds,
    notes: phrase.notes.map((note) => ({ ...note, at: note.at === undefined ? undefined : note.at - start })),
    frames: phrase.frames.map((frame) => ({ ...frame, t: frame.t - start })),
  };
}

function Timeline({ source, bounds, select }: {
  source: MusicalSource; bounds: [number, number] | null; select: (from: number, to: number) => void;
}) {
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const width = 900;
  const duration = source.audibleSeconds;
  const x = (time: number) => time / duration * width;
  const waveform = useMemo(() => {
    const visible = Math.min(source.pcm.length, Math.ceil(source.audibleSeconds * source.sampleRate));
    return Array.from({ length: 450 }, (_, i) => {
      let peak = 0;
      for (let j = Math.floor(i * visible / 450); j < Math.floor((i + 1) * visible / 450); j++)
        peak = Math.max(peak, Math.abs(source.pcm[j]));
      return peak;
    });
  }, [source]);
  const peak = Math.max(0.02, ...waveform);
  const pitched = source.frames.filter((frame) => frame.cents !== null && frame.t <= duration);
  const min = Math.min(0, ...pitched.map((frame) => frame.cents!)) - 60;
  const max = Math.max(100, ...pitched.map((frame) => frame.cents!)) + 60;
  let penDown = false;
  const contour = source.frames.map((frame) => {
    if (frame.cents === null || frame.t > duration) { penDown = false; return ''; }
    const point = `${penDown ? 'L' : 'M'}${x(frame.t)},${164 - 75 * (frame.cents - min) / (max - min)}`;
    penDown = true;
    return point;
  }).join(' ');
  const cursorTime = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(duration, (event.clientX - rect.left) / rect.width * duration));
  };
  const range = drag ?? bounds;
  return <svg className="mc-timeline" role="img" aria-label="Original waveform and detected pitch contour"
    viewBox="0 0 900 178" preserveAspectRatio="none"
    onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); const time = cursorTime(event); setDrag([time, time]); }}
    onPointerMove={(event) => { if (drag) setDrag([drag[0], cursorTime(event)]); }}
    onPointerCancel={() => setDrag(null)}
    onPointerUp={(event) => {
      if (!drag) return;
      const finish = cursorTime(event);
      select(Math.min(drag[0], finish), Math.max(drag[0], finish) + 0.001);
      setDrag(null);
    }}>
    {range && <rect className="mc-selection" x={x(Math.min(...range))} width={x(Math.abs(range[1] - range[0]))} height="178" />}
    <path d="M0 39H900 M0 79H900 M0 168H900" className="mc-grid" />
    <path className="mc-wave" d={waveform.map((p, i) => `M${i * 2},${39 - 32 * p / peak}v${64 * p / peak}`).join(' ')} />
    <path className="mc-contour" d={contour} />
  </svg>;
}

export function MusicCursor({ c, visible }: { c: Companion; visible: boolean }) {
  const [project, setProject] = useState<MusicalProject | null>(null);
  const [saved, setSaved] = useState<MusicalProject[]>([]);
  const [selection, setSelection] = useState<MusicalSelection | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [instruction, setInstruction] = useState('');
  const [proposals, setProposals] = useState<MusicalProposal[]>([]);
  const [chosen, setChosen] = useState(0);
  const [redo, setRedo] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState(false);
  const [agentPending, setAgentPending] = useState(false);
  const agentRequest = useRef<string | null>(null);
  const cancelAgent = () => {
    if (agentRequest.current) void window.echoDesktop?.cancelMusicalEdits(agentRequest.current).catch(() => {});
    agentRequest.current = null;
    setAgentPending(false);
  };
  const [practice, setPractice] = useState<{ notes: Note[]; title: string; versionId: string } | null>(null);
  const [attempt, setAttempt] = useState<MusicalSource | null>(null);
  const [recording, setRecording] = useState(false);
  const [speed, setSpeed] = useState(1);
  const command = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const playbackId = useRef(0);
  const stopStudy = useRef(c.stopStudy);
  stopStudy.current = c.stopStudy;
  const stop = () => {
    playbackId.current++;
    window.clearTimeout(timer.current);
    stopStudy.current();
    setPlaying(false);
  };
  useEffect(() => {
    let current = true;
    void loadMusicalProjects().then((rows) => { if (current) setSaved(rows); })
      .catch(() => { if (current) setStatus('Saved phrases could not be opened.'); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    if (!visible) {
      playbackId.current++;
      window.clearTimeout(timer.current);
      setPlaying(false);
      setRecording(false);
      cancelAgent();
    }
  }, [visible]);
  useEffect(() => {
    if (recording && c.error && c.phase === 'idle') setRecording(false);
  }, [c.error, c.phase, recording]);
  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && command.current) {
        event.preventDefault();
        command.current.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible]);

  const source = project?.source;
  const active = project?.versions.find((version) => version.id === project.activeId);
  const notes = active?.notes ?? [];
  const proposal = proposals[chosen];
  const times = noteTimes(notes, active?.id === 'original');
  const bounds: [number, number] | null = active?.id === 'original' && selection
    ? [times[selection.start].start, times[selection.end - 1].next] : null;
  const applySelection = (value: MusicalSelection | null) => {
    cancelAgent();
    setSelection(value);
    setProposals([]);
  };
  const open = (value: MusicalProject) => {
    stop();
    setProject(value);
    const count = value.versions.find((v) => v.id === value.activeId)?.notes.length ?? 0;
    applySelection(count ? { start: 0, end: count } : null);
    setAnchor(null);
    setRedo([]);
    setPractice(null);
    setAttempt(null);
    setStatus('');
  };
  const useLatest = () => { if (c.lastPhrase?.audibleSeconds) open(originalProject(sourceFrom(c.lastPhrase))); };
  const play = async (target: Note[] | null, rate = 1, material = source) => {
    if (!material || c.phase !== 'idle') return;
    stop();
    const id = playbackId.current;
    setPlaying(true);
    const launch = async () => {
      try {
        const length = await c.playMusicalVersion(material, target, rate);
        if (id !== playbackId.current) return;
        if (length === null) { setPlaying(false); return; }
        timer.current = window.setTimeout(() => {
          if (id !== playbackId.current) return;
          setPlaying(false);
        }, (length + 0.8) * 1000);
      } catch {
        if (id === playbackId.current) { setPlaying(false); setStatus('Audio could not be played.'); }
      }
    };
    await launch();
  };
  const ask = (text: string) => {
    if (!selection || !source) return;
    cancelAgent();
    setStatus('');
    setProposals([]);
    try {
      const result = proposeMusic(notes, selection, text, ragaById(source.ragaId)?.notes ?? []);
      setProposals(result);
      setChosen(0);
      if (!result.length) setStatus('Try a different section or a wider pitch palette.');
    } catch (error) { setStatus((error as Error).message); }
  };
  const askAgent = async () => {
    if (!selection || !source || !project || !instruction.trim() || !window.echoDesktop?.proposeMusicalEdits) return;
    const id = crypto.randomUUID();
    agentRequest.current = id;
    setAgentPending(true);
    setStatus('');
    try {
      const response = await window.echoDesktop.proposeMusicalEdits(id, {
        selection, notes, instruction, saHz: source.saHz, ragaId: source.ragaId,
        history: project.versions.slice(-6).map((version) => version.title),
      });
      if (agentRequest.current !== id) return;
      if ('error' in response) { setStatus(response.error); return; }
      const validated = response.reply.suggestions.flatMap(({ title, operation }) => {
        try {
          return [{ title, operation, notes: transformPhrase(notes, selection, operation, ragaById(source.ragaId)?.notes ?? []) }];
        } catch { return []; }
      });
      setChosen(0);
      setProposals(validated);
      setStatus(response.reply.explanation || (validated.length ? 'Agent variations ready to preview.' : 'No playable edit fit the selection.'));
    } catch {
      if (agentRequest.current === id) setStatus('The agent is unavailable. Local suggestions still work.');
    } finally {
      if (agentRequest.current === id) { agentRequest.current = null; setAgentPending(false); }
    }
  };
  const accept = () => {
    if (!project || !active || !proposal || !selection) return;
    stop();
    const id = crypto.randomUUID();
    setProject({ ...project, activeId: id, versions: [...project.versions, {
      id, parentId: active.id, title: proposal.title, notes: proposal.notes,
      edit: { selection, operation: proposal.operation },
    }] });
    setRedo([]);
    applySelection({ start: 0, end: proposal.notes.length });
    setAnchor(null);
    setStatus('Variation accepted.');
  };
  const restore = (id: string) => {
    if (!project) return;
    const version = project.versions.find((v) => v.id === id);
    if (!version) return;
    stop();
    setProject({ ...project, activeId: id });
    applySelection(version.notes.length ? { start: 0, end: version.notes.length } : null);
    setAnchor(null);
    setPractice(null);
    setAttempt(null);
  };
  const save = async () => {
    if (!project) return;
    const snapshot = { ...project, updatedAt: Date.now() };
    try {
      await saveMusicalProject(snapshot);
      setSaved((current) => [snapshot, ...current.filter((entry) => entry.source.id !== snapshot.source.id)]);
      setStatus('Saved on this device.');
    } catch { setStatus('This phrase could not be saved.'); }
  };
  const captureAttempt = () => {
    if (!project || !practice) return;
    const armed = c.recordMusicalAttempt((captured) => {
      const recording = sourceFrom(captured);
      setAttempt(recording);
      setProject((current) => current?.source.id === project.source.id ? {
        ...current, attempts: [...(current.attempts ?? []), { versionId: practice.versionId, source: recording }].slice(-8),
      } : current);
      setRecording(false);
      setStatus(recording.notes.length ? 'Attempt captured. Listen again or compare the detected notes.' : 'The attempt was captured with uncertain pitch labels. Try another take.');
    });
    if (armed) { setAttempt(null); setRecording(true); setStatus(''); }
    else setStatus('Tune a flute home note in Companion before recording an attempt.');
  };
  if (!visible) return null;

  const idle = c.phase === 'idle';
  const previewDisabled = !idle || playing;
  const comparison = practice && attempt && Math.abs(12 * Math.log2(attempt.saHz / source!.saHz)) < 0.5
    ? compareAttempt(practice.notes, attempt.notes) : null;
  return <section className="mc-workspace" aria-labelledby="mc-title">
    <header className="mc-top">
      <div><h2 id="mc-title">Music Cursor</h2><p>Explore an idea from your own playing.</p></div>
      <div className="mc-actions">
        <button onClick={() => { if (idle) void c.begin(); else { c.rest(); setRecording(false); } }}>{idle ? 'Begin companion' : 'Rest microphone'}</button>
        <button className="mc-primary" onClick={useLatest} disabled={!c.lastPhrase?.audibleSeconds || recording}>Use latest phrase</button>
        {saved.length > 0 && <select aria-label="Saved phrases" disabled={recording} value="" onChange={(event) => {
          const value = saved.find((entry) => entry.source.id === event.target.value);
          if (value && !recording) open(value);
        }}><option value="">Open saved phrase</option>{saved.map((entry) =>
          <option key={entry.source.id} value={entry.source.id}>{new Date(entry.source.createdAt).toLocaleString()}</option>)}</select>}
      </div>
    </header>
    {c.error && <p role="alert">{c.error}</p>}
    {!idle && <p className="mc-muted" role="status">{recording
      ? (c.phase === 'starting' ? 'Opening microphone…' : 'Play your attempt, then pause.')
      : c.whisper || 'The companion is listening.'} {!recording && 'Rest the microphone to preview an edit.'}</p>}
    {!source || !active ? <div className="mc-empty"><AudioLines size={27} /><p>Play a phrase and let it rest. Then bring it here to listen and explore.</p></div> : <>
      <div className="mc-panel">
        <div className="mc-section-heading"><div><h3>Original performance</h3><p>Waveform and detected pitch · {source.audibleSeconds.toFixed(1)} s</p></div>
          <button disabled={previewDisabled} onClick={() => void play(null)}><Play size={14} /> Play original</button></div>
        <Timeline source={source} bounds={bounds} select={(from, to) => {
          const picked = noteSelection(source.notes, from, to);
          if (recording) return;
          if (active.id !== 'original') restore('original');
          applySelection(picked);
          setAnchor(null);
          if (!picked) setStatus('No detected notes in this time range.');
        }} />
        <p className="mc-hint">Drag on the original recording, or select swaras below. Shift-click extends the selection.</p>
      </div>
      <div className="mc-panel">
        <div className="mc-section-heading">
          <div><h3>{active.title}</h3><p>{selection ? `Swaras ${selection.start + 1}–${selection.end} selected` : 'No detected swaras selected'}</p></div>
          <div className="mc-actions">
            <button disabled={!notes.length || recording} onClick={() => applySelection({ start: 0, end: notes.length })}>All</button>
            <button disabled={!notes.length || recording} onClick={() => applySelection({ start: Math.max(0, notes.length - 3), end: notes.length })}>Ending</button>
            <button title="Undo" aria-label="Undo" disabled={recording || !active.parentId} onClick={() => {
              setRedo([...redo, active.id]); restore(active.parentId!);
            }}><RotateCcw size={14} /></button>
            <button title="Redo" aria-label="Redo" disabled={recording || !redo.length} onClick={() => {
              restore(redo[redo.length - 1]); setRedo(redo.slice(0, -1));
            }}><RotateCw size={14} /></button>
            <button disabled={!notes.length || previewDisabled} onClick={() => void play(active.id === 'original' ? null : notes)}><Play size={14} /> Play version</button>
            <button onClick={() => void save()}><Bookmark size={14} /> Save phrase</button>
          </div>
        </div>
        <div className="mc-notes" aria-label="Detected swaras">{notes.map((note, i) => <button key={i}
          aria-label={`Swara ${i + 1} ${label(note)}`} aria-pressed={!!selection && i >= selection.start && i < selection.end}
          onClick={(event) => {
            const origin = event.shiftKey ? anchor ?? i : i;
            if (!event.shiftKey) setAnchor(i);
            applySelection({ start: Math.min(origin, i), end: Math.max(origin, i) + 1 });
          }}>{label(note)}</button>)}</div>
        <form className="mc-command" onSubmit={(event) => { event.preventDefault(); ask(instruction); }}>
          <input ref={command} aria-label="Musical instruction" value={instruction} onChange={(event) => { cancelAgent(); setInstruction(event.target.value); }}
            placeholder="Try “three different endings”" maxLength={300} />
          <button className="mc-primary" disabled={!selection || !instruction.trim()}>Suggest</button>
        </form>
        <div className="mc-actions mc-command-options">
          <button disabled={!selection} onClick={() => { setInstruction('three different endings'); ask('three different endings'); }}>Three endings</button>
          <button disabled={!selection} onClick={() => { setInstruction('add a breath'); ask('add a breath'); }}>More breathing room</button>
          {window.echoDesktop?.proposeMusicalEdits && (agentPending
            ? <button onClick={cancelAgent}>Cancel agent request</button>
            : <button title="Send detected notes and your instruction to the configured agent" disabled={!selection || !instruction.trim()} onClick={() => void askAgent()}>Ask agent</button>)}
          <kbd>⌘ / Ctrl + K</kbd>
        </div>
      </div>
      {proposal && <div className="mc-panel">
        <div className="mc-section-heading"><div><h3>Try a variation</h3><p>Original tone where the opening is unchanged · synthesized edits</p></div>
          <button disabled={previewDisabled} onClick={() => {
            stop();
            const id = playbackId.current;
            setPlaying(true);
            void c.playMusicalVersion(source, null).then((length) => {
              if (id !== playbackId.current) return;
              if (length === null) { setPlaying(false); return; }
              timer.current = window.setTimeout(() => { if (id === playbackId.current) void play(proposal.notes); }, (length + 0.45) * 1000);
            }).catch(() => { if (id === playbackId.current) { setPlaying(false); setStatus('Audio could not be played.'); } });
          }}>Play original then variation</button></div>
        <div className="mc-actions">{proposals.map((item, i) =>
          <button key={item.title} aria-pressed={i === chosen} onClick={() => { stop(); setChosen(i); }}>{item.title}</button>)}</div>
        <div className="mc-notes mc-diff" aria-label="Original versus proposed changes">
          {proposal.notes.map((note, i) => <span className={sameNotes(note, notes[i]) ? 'mc-same' : 'mc-change'} key={i}>
            {sameNotes(note, notes[i]) ? label(note) : <>{notes[i] ? label(notes[i]) : 'Added'} <ChevronRight size={12} /> {label(note)}
              {notes[i] && Math.abs(note.dur - notes[i].dur) > 0.005 && ` · ${note.dur.toFixed(2)} s`}
              {notes[i] && (note.restAfter ?? 0) !== (notes[i].restAfter ?? 0) && ` · pause ${(note.restAfter ?? 0).toFixed(2)} s`}</>}
          </span>)}
        </div>
        <div className="mc-actions">
          <button disabled={previewDisabled} onClick={() => void play(proposal.notes)}><Play size={14} /> Play variation</button>
          <button className="mc-primary" onClick={accept}>Accept variation</button>
          <button onClick={() => { stop(); setProposals([]); }}>Reject suggestions</button>
        </div>
      </div>}
      {project.versions.length > 1 && <div className="mc-panel">
        <div className="mc-section-heading"><h3>Version history</h3>
          <button disabled={!notes.length || previewDisabled} onClick={() => {
            setPractice({ notes, title: active.title, versionId: active.id });
            setAttempt(project.attempts?.filter((entry) => entry.versionId === active.id).at(-1)?.source ?? null); setSpeed(1);
            void play(notes);
          }}>Learn This Variation</button></div>
        <div className="mc-actions">{project.versions.map((version) => <button key={version.id}
          disabled={recording} title={version.parentId ? `From ${project.versions.find((item) => item.id === version.parentId)?.title}` : undefined}
          aria-pressed={version.id === active.id} onClick={() => { restore(version.id); setRedo([]); }}>{version.title}</button>)}</div>
      </div>}
      {practice && <div className="mc-panel" aria-label="Variation practice">
        <div className="mc-section-heading"><div><h3>Practice by ear</h3><p>{practice.title} · Listen, then try it in your own way.</p></div>
          <div className="mc-actions">
            <select aria-label="Practice playback speed" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              <option value={1}>Original speed</option><option value={0.85}>A little slower</option><option value={0.7}>Slower</option>
            </select>
            <button disabled={previewDisabled} onClick={() => void play(practice.notes, speed)}>Play target</button>
            <button className="mc-primary" disabled={previewDisabled} onClick={captureAttempt}>Record attempt</button>
            {attempt && <button disabled={previewDisabled} onClick={() => void play(null, 1, attempt)}>Play attempt</button>}
          </div>
        </div>
        {comparison && attempt?.notes.length > 0 && <div className="mc-notes" aria-label="Detected attempt comparison">
          {comparison.rows.map((row, i) => <span className={row.samePitch ? 'mc-same' : 'mc-change'} key={i}>
            {label(row.target)} <ChevronRight size={12} /> {row.heard ? label(row.heard) : 'Unlabelled'}
            {row.heard && ` · ${row.target.dur.toFixed(2)} / ${row.heard.dur.toFixed(2)} s`}
          </span>)}
          {comparison.extra > 0 && <span>{comparison.extra} additional detected {comparison.extra === 1 ? 'note' : 'notes'}</span>}
        </div>}
        {attempt && !comparison && <p className="mc-muted">The detected home note differs from the target recording.</p>}
      </div>}
    </>}
    <div className="mc-footer">
      {playing && <button onClick={stop}><Square size={13} /> Stop preview</button>}
      {status && <p role="status">{status}</p>}
    </div>
  </section>;
}
