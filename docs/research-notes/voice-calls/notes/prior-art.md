# Prior art for voice calls, as of 2026-12-26

How to read this: **(code)** means I read the source or the shipped client code. **(docs)** means the vendor's own documentation. **(reported)** means a third party said it and I did not confirm it. No live call was made with any of these.

## Grok Bot

### The client X serves (code)

Read from the JavaScript that x.com loads on a bot's chat page, in the chunks `grok-bot-dictation` and `grok-bot-session-provider`. I did not press Call, because that would open the microphone and write to the chat. What runs on xAI's server is not visible from here.

- **Transport.** A WebSocket to `wss://grok.com/ws/app_chat/stream_audio` with `bot_id`, the app language and time zone, and later `conversation_id`. The user's token goes in the subprotocol. It is not WebRTC.
- **Audio.** 24 kHz mono PCM in both directions, base64 in JSON. The mic uses the browser's echo cancelling, noise suppression and gain control.
- **Session.** `turn_detection: server_vad`, `keep_context: true`, a voice, a playback speed and a language hint. Voice, speed and language change mid-call.
- **Hand-off.** The voice model calls a function named `send_task`. The client only uses it to show a "delegating" state.
- **Interrupting.** On `input_audio_buffer.speech_started` the client stops all queued audio, works out how many milliseconds of each reply were heard, and sends `conversation.item.truncate`. Audio that arrives afterwards is dropped until the next reply starts. It also reports each chunk that finished playing.
- **Reconnecting.** Up to 20 retries, 250 ms to 2 s apart, reusing the conversation id. If the first connection never opened, it fails at once.
- **After the call.** The client records duration, how it ended, and the turns. The chat shows "Voice chat · duration".
- **One call at a time.** Calling another bot asks "Switch call?".
- **Settings.** 28 voices, 0.5x to 2x speed, 10 languages plus auto-detect, saved per bot.

### Documentation and changelog (docs)

[Chat and collaboration](https://docs.x.ai/grok-bot/chat-and-collaboration), [changelog feed](https://grok.com/product/bot/changelog/rss.xml):

- You can open other chats while the call runs. The desktop app shows "Return to the voice chat".
- "If you hang up a voice chat while a Bot is still working on your request, it finishes and posts the result in the chat."
- "During a voice call your Bot posts helpful cards, links, and maps in the chat beside its short spoken reply."
- "What the Bot says on a call stays on the call, not in the text chat", and after the call the bot can read what was said.
- "On a voice call, a pause of up to five seconds keeps what you say in one bubble."
- "When someone interrupts a phone call, the live transcript shows only the part of the Bot's line they heard."
- Fixes over time that show what goes wrong: a reconnecting call repeating itself, a mic that stopped, the wrong date, short pauses splitting one sentence into many messages.

## GPT-Live (docs)

[Getting started](https://developers.openai.com/api/docs/guides/live), [delegation](https://developers.openai.com/api/docs/guides/live-delegation), [sessions](https://developers.openai.com/api/docs/guides/live-conversations), [server controls](https://developers.openai.com/api/docs/guides/voice-server-controls), [pricing](https://developers.openai.com/api/docs/pricing):

- It listens while it speaks. The app does not detect turns or cut audio.
- With **client delegation**, "connect any model, agent harness, or service your application runs". The `session.delegation.created` event has an id and a time, and **not the user's words**.
- Three ways to send text: `instructions` (behaviour), `thinking` (known, not said), `commentary` (said, may be paraphrased). Each takes up to 500 tokens.
- A **sideband** WebSocket lets the server follow and steer a WebRTC call. Attaching replays the last 3 seconds of events; `event_id` removes duplicates.
- "Stopping speech leaves backend work running." Cancelling is the app's job.
- **Standby.** `wake_policy: speech` with `idle_timeout_s` of 5 to 60. WebRTC only. The documentation names microphone speech as what wakes it. It does not say what an append does to a sleeping session.
- Startup history: up to 128 messages and 8,192 tokens. Instructions: up to 16,384 tokens. Model, voice and `speech_eagerness` are fixed for the session.
- A session has a duration limit (`expired`). I did not find the number. OpenClaw caps its own at 30 minutes.
- `gpt-live-1.2`: $0.05 a minute active, $0.02 standby, $0.07 with video. Creating a WebRTC session bills 15 seconds, which counts towards the call.

## OpenMausBot (code)

[milind-soni/OpenMausBot](https://github.com/milind-soni/OpenMausBot) at `afa85dd7`, Apache 2.0 except `enterprise/`. Start with `server/live-call-controller.ts`, `server/live-call.ts` and `docs/superpowers/specs/2026-09-25-live-call-bar-design.md`.

- The client owns only media. The server owns every rule, over the sideband. The client's data channel may only send `session.close`.
- It first rejected speech-to-speech because "they replace the brain", and adopted GPT-Live once client delegation kept the bot as the brain.
- Timings it settled on: 700 ms wait after a delegation, 1.2 s of quiet before judging a spoken yes, progress at most every 4 s, a status note every 30 s, idle hang-up after 5 minutes.
- The 30-second status note exists because the voice said "I see it is stuck" during a 5-minute turn it knew nothing about.
- Typed messages are not mirrored to the voice, because it then answered at once and again when the bot did.
- Spoken approval is strict: "okay" and "sure" are hedges, not consent. Speech overlapping the voice's own output is ignored.
- Answers are cut to three appends, ending with "The full answer is in the chat."
- It creates the 201 response first and attaches the sideband in the background. A session it can't attach to is closed so it doesn't keep billing.
- Its standby is opt-in. Its tests run against a fake server, so they do not settle whether text wakes a sleeping session.

## OpenBot (code and docs)

[openbot-hub/openbot](https://github.com/openbot-hub/openbot), read at its 2026-12-26 default branch, `docs/architecture/servers.md`. PolyForm Noncommercial license: read it for ideas, do not copy from it.

- Two live voices: Codex realtime with a ChatGPT sign-in, and Gemini 4 Live with a tool called `ask_agent`.
- Each request goes into the chat as the member's message, with recent call lines as context for the agent.
- Short answers are read in full. Long ones get a two-sentence summary from a separate model session.
- Words the agent never received go into the message box when the call ends, because the voice "can promise work without one" ([#39102](https://github.com/openbot-hub/openbot/issues/39102)).

## OpenClaw (docs)

[Talk mode](https://docs.openclaw.ai/nodes/talk), [realtime sessions](https://docs.openclaw.ai/nodes/talk/realtime-sessions):

- Realtime voices use a consult tool for the full agent, or GPT-Live's own delegation.
- Spoken input during a run is classified as `status`, `steer`, `cancel` or `followup`.
- "Saying 'yes' does not grant permission": approvals stay in the normal flow.
- New calls start with the newest 16 entries, up to 800 characters each.
- Ending the call does not cancel accepted work. A lost GPT-Live call does not reconnect.

## Hermes Agent

[PR #168543](https://github.com/NousResearch/hermes-agent/pull/168543) on its Grok Voice mode fixed three bugs worth remembering for a second engine: an interrupted request still ran, two replies started at once, and the model remembered saying things the user never heard.

## Other engines

- **Grok Voice 3.0** ([speech to speech](https://docs.x.ai/developers/model-capabilities/audio/speech-to-speech), docs). `server_vad` with automatic interrupting, function calls, resumable sessions with 30 minutes of history. xAI's WebRTC example puts your own server between the browser and its WebSocket. $0.08 a minute (reported).
- **Gemini Live Duplex 1** ([guide](https://ai.google.dev/gemini-api/docs/live-api/duplex), docs). Listens while speaking. "Keep client tools fast (<15-20 s)", or it repeats filler and may claim results early. No typed turns mid-session, tuned for English, 60-second idle timeout, not for always-on use. $0.09 a minute (reported).

## What tiny-agents has today (code, `9ee081fe6`)

- `core-plugins/dictation`: a mic button that turns speech into text in the message box, with a local English model. It has no speech output. It captures audio with `ScriptProcessorNode` and cannot run outside the composer.
- `AgentRuntime` already has what a call needs: `submit` with `whenBusy: "steer"`, `watchChat` with text deltas, `abort`, `decideApproval`, `answerQuestions`, and `post` with context only the model sees.
- `PluginHost` gives a plugin the runtime, a small-model caller and the channel. Plugins can attach WebSockets.
- `userMessagesOf` in `packages/agent/src/transcript.ts` feeds the model-facing text of a message to the permission gate. Call context added to that text would reach the gate, so it must be left out there.
- `ComposerControls` does not say which bot it is in, and no slot sits in the shell above the pages.
- tiny-ai-gateway has no WebSocket or `/v1/live` route.
