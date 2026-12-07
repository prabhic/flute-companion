# Optional background agent reflection

The app works entirely locally without this bridge. When enabled, it sends compact note-level
motifs and explicit reaction counts to an ACP agent, which proposes one gesture for a future
reply. It does not send microphone audio, raw recordings, arbitrary browser prompts or commands.
The agent may call its cloud provider; local process execution does not mean offline inference.

The Electron app runs reflection directly when enabled. See [Desktop Agent Control](DESKTOP_AGENT_CONTROL.md) for its setup and archive. The standalone bridge below serves browser development.

## Run locally

Use Node 22.6+ (tested here with Node 25). Install project dependencies, authenticate the chosen
adapter using its own instructions, then run the two processes:

```sh
npm run dev
npm run agent:bridge
```

Open `http://localhost:5180`. In Settings, enable **Agent reflection**. The bridge defaults to
the project’s pinned Codex ACP adapter and existing Codex sign-in. The adapter has answered a
synthetic prompt. Musical advice still needs a playing review.

For another installed adapter, set its executable, for example:

```sh
ECHO_ACP_COMMAND=claude-agent-acp npm run agent:bridge
```

Executable names depend on the installed adapter version. Configure arguments through
`ECHO_ACP_ARGS`, a JSON array of strings. No shell expansion is used. These are operator-side
settings, never browser inputs.

For an explicitly selected model, set `ECHO_ACP_MODEL` to a model ID supported by the adapter.
The bridge uses the session's advertised model configuration option; if the adapter cannot
select it, reflection fails back to local play. No particular model is assumed to be fast.
Measure the displayed round-trip time on your machine and account.

The bridge binds to `127.0.0.1:5181`. Vite proxies `/api/companion` to it. Only requests with
Origin `http://localhost:5180` are accepted by default. If you use `http://127.0.0.1:5180`, set
`ECHO_APP_ORIGIN` accordingly. `ECHO_AGENT_PORT` changes the bridge port; change Vite's proxy
target too. This is a local development integration, not a hosted deployment endpoint.

## Contract and lifecycle

- Every fourth evolution turn, beginning with turn two, may request reflection. One request
  per tab and one bridge job can be in flight. The local reply is scheduled first.
- The adapter receives an empty temporary working directory, no client filesystem or terminal
  capability, and no MCP servers supplied by this app. Permission requests are cancelled.
  This is not a sandbox for an untrusted installed executable; use a trusted adapter and its
  normal restrictions. The app provides no code-edit tool or checkout to the session.
- An ACP initialization/session/prompt cycle returns JSON with `basedOnTurn`, `action` and
  `reason`. Supported actions are `mirror`, `turn`, `tail` and `recall`.
- The browser validates the response again. The local engine checks that the gesture is
  available, that the proposal is at most three turns old, and that it does not contradict
  negative explicit preference evidence. A proposal is consumed at most once.
- Rest, style/raga/mode/tuning changes, Forget, disabling reflection and unmount invalidate
  outstanding requests. Disconnection aborts the bridge job; timeout also terminates it.
- Provider failures, authentication requirements, unsupported model selection, invalid output
  and late results leave local musical play intact. No arbitrary agent prose enters the
  ordinary companion's whisper; the proposed rationale is labeled in Engineering.
- Each request uses a fresh agent process/session. This prioritizes bounded state in this
  initial implementation. A warmed persistent session is a future latency experiment.

## Validation

`npm run check:agent` uses the real ACP SDK against a local protocol fixture. It checks
initialization, model selection, permission denial, JSON validation, cancellation, timeout,
missing executable, origin restrictions and request bounds. This does not establish Codex or
Claude musical quality, authentication success or provider latency.

## Primary references checked on 18 November 2026

- [Official ACP TypeScript SDK](https://github.com/agentclientprotocol/typescript-sdk)
- [SDK client example](https://github.com/agentclientprotocol/typescript-sdk/blob/main/src/examples/client.ts)
- [Codex ACP adapter](https://github.com/agentclientprotocol/codex-acp)
- [Claude Agent ACP adapter](https://github.com/agentclientprotocol/claude-agent-acp)

The project pins the resolved SDK in `package-lock.json`. It uses the default stable ACP v1
entrypoint, not the experimental v2 protocol.
