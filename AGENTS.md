# Working on Echo Flute Flow

Read `VISION.md`, `docs/COMPANION_ANCHOR.md`, and the current `CLAUDE.md` architecture before changing musical behavior. The user's 18 November 2026 direction is **reciprocal discovery through play**. Teacher-led exercises are optional; do not make them the default roadmap.

Use the relevant project skills in `.claude/skills/`, but the accepted anchor and user direction supersede stale teacher/progression assumptions in those skills.

Keep the audio clock local. Record observations, explicit preferences and model hypotheses separately. Do not claim a symbolic similarity heuristic measures enjoyment or musical correctness. Document important decisions and remaining gaps for future sessions.

Run appropriate checks: `npm run typecheck`, `npm run check`, `npm run lint`, `npm run build`. For agent bridge changes run `npm run check:agent`; for interaction changes run `npm run check:browser` against the development server. Synthetic checks are not real-flute listening validation.

Preserve existing uncommitted work. Pure music/audio modules use relative `.ts` imports for Node checks. Audio callbacks run through refs rather than stale React state. The local agent bridge is opt-in and does not rewrite application code.
