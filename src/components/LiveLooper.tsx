import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Circle, Repeat2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_LOOP_LAYERS, useLiveLooper } from '@/hooks/useLiveLooper';

export function LiveLooper({ onBack }: { onBack: () => void }) {
  const [speakerCapture, setSpeakerCapture] = useState(true);
  const loop = useLiveLooper(speakerCapture);
  const progress = useRef<SVGCircleElement>(null);
  const position = loop.position;
  const active = loop.phase === 'playing' || loop.phase === 'armed' || loop.phase === 'overdubbing';
  const capturing = loop.phase === 'recording' || loop.phase === 'overdubbing';

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const draw = () => {
      progress.current?.setAttribute('stroke-dasharray', `${position()} 1`);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [active, position]);

  const primary = {
    empty: { label: 'Record first loop', action: loop.record },
    opening: { label: 'Opening microphone…', action: undefined },
    recording: { label: 'Close loop', action: loop.finish },
    closing: { label: 'Closing loop…', action: undefined },
    playing: { label: 'Add layer', action: loop.count < MAX_LOOP_LAYERS ? loop.overdub : undefined },
    paused: { label: 'Play loop', action: loop.play },
    armed: { label: 'Cancel layer', action: loop.cancelOverdub },
    overdubbing: { label: 'Cancel layer', action: loop.cancelOverdub },
  }[loop.phase];

  const status = {
    empty: 'Record a flute phrase to set the loop length.',
    opening: 'Waiting for microphone access.',
    recording: 'Play your phrase, then choose Close loop. Quiet at the start and end is trimmed.',
    closing: 'Preparing playback.',
    playing: loop.count < MAX_LOOP_LAYERS ? 'Add a layer to record one pass over the loop you’re hearing.' : 'Layer limit reached. Undo a layer to record another.',
    paused: 'Playback paused.',
    armed: 'Get ready. The new layer starts when the ring comes around.',
    overdubbing: 'Recording this pass. Your other layers keep playing.',
  }[loop.phase];

  return (
    <main className="min-h-[var(--app-height)] px-4 py-6 sm:py-10 flex flex-col items-center">
      <header className="w-full max-w-3xl flex items-center justify-between gap-4">
        <Button variant="ghost" onClick={() => {
          if (loop.count && !window.confirm('Leave the Looper and discard these layers?')) return;
          onBack();
        }} className="gap-2"><ArrowLeft size={17} /> Back to flute</Button>
        <span className="font-display text-foreground/80">Flute Companion</span>
      </header>
      <section className="w-full max-w-xl flex-1 flex flex-col justify-center items-center gap-6 text-center py-8">
        <h1 className="font-display text-4xl">Live Looper</h1>
        <div className="relative flex h-52 w-52 items-center justify-center rounded-full bg-moon/5 sm:h-64 sm:w-64">
          <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 h-full w-full -rotate-90">
            <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeWidth="1" className="text-moon/20" />
            <circle ref={progress} cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeWidth="2"
              pathLength="1" strokeDasharray="0 1" className={capturing ? 'text-saffron' : 'text-moon'} />
          </svg>
          {loop.count ? (
            <div>
              <div className="font-display text-4xl">{loop.count} {loop.count === 1 ? 'layer' : 'layers'}</div>
              <div className="mt-1 text-sm text-muted-foreground">{loop.duration.toFixed(2)} s per loop</div>
            </div>
          ) : capturing ? <Circle className="h-8 w-8 fill-current text-saffron" aria-label="Recording" /> : <Repeat2 className="h-9 w-9 text-moon" aria-hidden="true" />}
        </div>
        <p role="status" className="min-h-12 max-w-sm text-foreground/80">{status}</p>
        {loop.error && <p role="alert" className="text-saffron">{loop.error}</p>}
        <Button size="lg" onClick={primary.action} disabled={!primary.action}
          className="h-14 w-full max-w-xs rounded-full bg-saffron px-8 text-lg text-ink hover:bg-saffron/90">
          {primary.label}
        </Button>
        {loop.count > 0 && <div className="flex flex-wrap justify-center gap-2">
          {active && <Button variant="outline" onClick={loop.pause}>Pause playback</Button>}
          <Button variant="outline" disabled={loop.count < 2 || loop.phase === 'armed' || loop.phase === 'overdubbing'} onClick={loop.undo}>Undo layer</Button>
          <Button variant="ghost" onClick={() => {
            if (window.confirm('Clear the whole loop and all its layers?')) loop.reset();
          }}>Clear all layers…</Button>
        </div>}
        {loop.phase === 'empty' && (
          <div className="text-sm text-muted-foreground">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={speakerCapture} onChange={event => setSpeakerCapture(event.target.checked)} />
              Reduce speaker bleed
            </label>
            <p className="mt-1">Room sound can still enter overdubs. Keep speaker volume comfortable.</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Layers stay in memory until you clear them or leave the Looper.</p>
      </section>
    </main>
  );
}
