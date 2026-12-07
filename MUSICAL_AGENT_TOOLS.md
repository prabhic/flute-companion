# Musical agent tools

Explore supports deterministic commands and opt-in Ask agent on Electron.
Ask agent sends the selected span, detected notes, home-note frequency,
explicit raga if present, recent version names and the instruction to the
configured ACP adapter. Original PCM, continuous microphone audio and
practice-attempt recordings stay local.

The Electron process validates the input shape, bounds the context, and runs
the existing ACP transport. The response can contain an explanation and up to
three records with a title and a validated musical operation. The renderer
applies the same local pitch and selection constraints used by offline
commands. The agent supplies no executable transformations. The ACP host
denies tool permission requests. Cancellation and selection changes discard
stale responses. Proposals require the player to audition and accept them.

Future tools can expose reviewed motifs, contour summaries, breath intervals,
and explicitly accepted or declined variations. Add them as bounded data
queries when the musician can understand what is shared. Rich multi-turn chat,
custom constraints beyond the typed operations, and inference from long-term
practice evidence are later work.
