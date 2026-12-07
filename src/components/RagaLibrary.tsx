import { useEffect, useMemo, useRef, useState } from 'react';
import type { Note } from '@/music/companion';
import { sargam, sargamDeva, STUDY_RAGAS, studyNotes, type StudyLine, type StudyRaga } from '@/music/ragaLibrary';
import './raga-library.css';

const EAR_KEY = 'echo-flute-flow:raga-ear';
type Ear = 'holds' | 'aside';
type Filter = 'all' | StudyRaga['tradition'];

const LINES: { id: StudyLine; name: string; carnatic: string; hint: string }[] = [
  { id: 'aroha', name: 'Aroha', carnatic: 'Arohana', hint: 'climbing' },
  { id: 'avaroha', name: 'Avaroha', carnatic: 'Avarohana', hint: 'returning' },
  { id: 'pakad', name: 'Pakad', carnatic: 'Turn', hint: 'a short signature' },
  { id: 'phrase', name: 'Phrase', carnatic: 'Phrase', hint: 'one generated line' },
];

function loadEar(): Record<string, Ear> {
  try {
    const raw = JSON.parse(localStorage.getItem(EAR_KEY) ?? '{}') as Record<string, Ear>;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export function RagaLibrary({ play, stop, droneOn, toggleDrone, saLabel }: {
  play: (notes: Note[]) => Promise<number | null>;
  stop: () => void;
  droneOn: boolean;
  toggleDrone: () => void;
  saLabel: string;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(STUDY_RAGAS[0].id);
  const [sounding, setSounding] = useState<StudyLine | null>(null);
  const [ear, setEar] = useState<Record<string, Ear>>(loadEar);
  const token = useRef(0);
  const stopRef = useRef(stop);
  stopRef.current = stop;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STUDY_RAGAS.filter((raga) =>
      (filter === 'all' || raga.tradition === filter) &&
      (!q || `${raga.name} ${raga.cousin ?? ''} ${raga.time}`.toLowerCase().includes(q)));
  }, [filter, query]);

  const selected = visible.find((raga) => raga.id === selectedId) ?? visible[0] ?? null;

  useEffect(() => () => {
    token.current += 1;
    stopRef.current();
  }, []);

  const halt = () => {
    token.current += 1;
    stop();
    setSounding(null);
  };

  const hear = async (raga: StudyRaga, which: StudyLine | 'all') => {
    const mine = ++token.current;
    const lines = which === 'all' ? LINES.map((line) => line.id) : [which];
    for (const line of lines) {
      if (token.current !== mine) return;
      setSounding(line);
      const seconds = await play(studyNotes(raga, line));
      if (seconds == null || token.current !== mine) {
        if (token.current === mine) setSounding(null);
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, seconds * 1000 + 280));
    }
    if (token.current === mine) setSounding(null);
  };

  const mark = (raga: StudyRaga, line: StudyLine, value: Ear) => {
    const key = `${raga.id}:${line}`;
    setEar((current) => {
      const next = { ...current };
      if (next[key] === value) delete next[key];
      else next[key] = value;
      localStorage.setItem(EAR_KEY, JSON.stringify(next));
      return next;
    });
  };

  const holds = Object.values(ear).filter((value) => value === 'holds').length;
  const aside = Object.values(ear).filter((value) => value === 'aside').length;

  return (
    <section className="raga-library" aria-label="Raga library">
      <header className="raga-library-header">
        <div>
          <p className="raga-kicker">Study library</p>
          <h1 className="font-display">Ragas to hear</h1>
          <p>
            Generated from textbook outlines, on your {saLabel}. Lower case is komal, Ma' is tivra, a dot before is mandra, a dot after is taar.
            These are not bandishes. Mark a line when your ear keeps it, or set it aside.
          </p>
          {(holds > 0 || aside > 0) && <p className="raga-tally">Your ear has kept {holds} and set aside {aside}.</p>}
        </div>
      </header>
      <div className="raga-library-grid">
        <div className="raga-side">
          <label className="raga-search">
            <span className="sr-only">Find a raga</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a raga" />
          </label>
          <div className="raga-filters" role="group" aria-label="Tradition">
            {(['all', 'hindustani', 'carnatic'] as const).map((id) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {id === 'all' ? 'All' : id === 'hindustani' ? 'Hindustani' : 'Carnatic'}
              </button>
            ))}
          </div>
          <ul className="raga-list">
            {visible.map((raga) => (
              <li key={raga.id}>
                <button type="button" aria-pressed={selected?.id === raga.id} onClick={() => { halt(); setSelectedId(raga.id); }}>
                  <span>{raga.name}</span>
                  <small>{raga.time}</small>
                </button>
              </li>
            ))}
          </ul>
          {visible.length === 0 && <p className="raga-limit">Nothing by that name in this library.</p>}
        </div>
        {selected && (
          <article className="raga-detail">
            <p className="raga-kicker">{selected.tradition === 'hindustani' ? 'Hindustani' : 'Carnatic'}</p>
            <h2 className="font-display">{selected.name}</h2>
            <p className="raga-meta">{selected.time} · {selected.feel}{selected.cousin ? ` · same swaras as ${selected.cousin}` : ''}</p>
            <p className="raga-home">{selected.home}</p>
            <p className="raga-limit">{selected.limit}</p>
            <div className="raga-tools">
              <button type="button" className="raga-hear" onClick={() => hear(selected, 'all')}>Hear the outline</button>
              <button type="button" className="raga-hear" aria-pressed={droneOn} onClick={toggleDrone}>
                {droneOn ? 'Stop tanpura' : 'Tanpura'}
              </button>
              {sounding && <button type="button" className="raga-hear" onClick={halt}>Stop</button>}
            </div>
            <div className="raga-lines">
              {LINES.map((line) => {
                const key = `${selected.id}:${line.id}`;
                const semis = selected.moves[line.id];
                return (
                  <section className="raga-line" key={line.id} aria-current={sounding === line.id ? 'true' : undefined}>
                    <header>
                      <strong>{selected.tradition === 'carnatic' ? line.carnatic : line.name}</strong>
                      <span className="raga-limit">{line.hint}</span>
                    </header>
                    <p className="raga-deva" lang="hi">{sargamDeva(semis)}</p>
                    <p className="raga-roman">{sargam(semis)}</p>
                    <div className="raga-line-actions">
                      <button type="button" className="raga-hear" aria-pressed={sounding === line.id} onClick={() => hear(selected, line.id)}>
                        {sounding === line.id ? 'Sounding' : 'Hear'}
                      </button>
                      <div className="raga-ear" role="group" aria-label={`Your ear on ${line.name}`}>
                        <button type="button" aria-pressed={ear[key] === 'holds'} onClick={() => mark(selected, line.id, 'holds')}>This holds</button>
                        <button type="button" aria-pressed={ear[key] === 'aside'} onClick={() => mark(selected, line.id, 'aside')}>Set aside</button>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
            <p className="sr-only" aria-live="polite">{sounding ? `${selected.name} ${sounding} is sounding` : 'Quiet'}</p>
          </article>
        )}
      </div>
    </section>
  );
}
