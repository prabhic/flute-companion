import { parseReflection, type Reflection, type reflectionContext } from '../music/evolution.ts';

export async function requestReflection(
  context: ReturnType<typeof reflectionContext>, controller: AbortController,
): Promise<Reflection> {
  const desktop = window.echoDesktop;
  const id = desktop ? crypto.randomUUID() : '';
  const cancelDesktop = () => { void desktop?.cancelReflection(id).catch(() => {}); };
  const { signal } = controller;
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  if (desktop) signal.addEventListener('abort', cancelDesktop, { once: true });
  try {
    signal.throwIfAborted();
    let result: unknown;
    if (desktop) {
      result = await desktop.reflect(id, context);
    } else {
      const response = await fetch('/api/companion/reflect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify(context),
      });
      if (!response.ok) throw new Error('Agent unavailable');
      result = await response.json();
    }
    signal.throwIfAborted();
    const proposal = parseReflection(result);
    if (!proposal || proposal.basedOnTurn !== context.basedOnTurn) throw new Error('Invalid reflection');
    return proposal;
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', cancelDesktop);
  }
}
