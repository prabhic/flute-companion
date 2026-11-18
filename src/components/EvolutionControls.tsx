import type { useCompanion } from '@/hooks/useCompanion';
import { Button } from '@/components/ui/button';

export function EvolutionControls({ c, engineering = false }: { c: ReturnType<typeof useCompanion>; engineering?: boolean }) {
  if (c.settings.style !== 'evolve' || c.settings.mode !== 'flute') return null;
  const saved = c.evolution.motifs.some((m) => m.liked > 0);
  return (
    <div className="w-full max-w-xl mx-auto space-y-2 text-center" aria-label="Our evolving dialogue">
      <p className="text-sm text-muted-foreground">
        {saved ? 'Ideas you like become part of our shared sound.' : c.evolution.motifs.length ? 'I’m remembering the shapes we return to.' : 'Your sound is our starting point. No sequence to follow.'}
      </p>
      {c.canReplay && c.decision && (
        <div role="group" aria-label="Shape our next replies" className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" className="rounded-full" disabled={!c.canReact} aria-pressed={c.evolution.last?.reaction === 'more'} onClick={() => c.react('more')}>More like this</Button>
          <Button size="sm" variant="ghost" className="rounded-full" disabled={!c.canReact} aria-pressed={c.evolution.last?.reaction === 'different'} onClick={() => c.react('different')}>Another direction</Button>
        </div>
      )}
      {engineering && (
        <div className="rounded-xl border border-border bg-background/30 p-3 text-left text-xs text-muted-foreground space-y-1" aria-label="Evolution evidence">
          <p>{c.evolution.motifs.length} motif families · {c.evolution.returns} response returns · stored on this device</p>
          <p>{c.decision ? `${c.decision.action} · ${c.decision.source} · ${c.decision.reason}` : 'Waiting for a shared phrase.'}</p>
          {c.decision && <p>Recurring input: {c.decision.recurring ? 'yes' : 'no'} · resembles previous reply: {c.decision.returned ? 'yes' : 'no'} · these are similarity hypotheses, not enjoyment scores.</p>}
          <p>Agent reflection: {c.settings.agentReflection ? c.agentState.status === 'off' ? 'enabled · waiting for a phrase batch' : c.agentState.status : 'off'}{c.agentState.ms !== undefined ? ` · ${c.agentState.ms.toFixed(0)} ms round trip` : ''}</p>
        </div>
      )}
    </div>
  );
}
