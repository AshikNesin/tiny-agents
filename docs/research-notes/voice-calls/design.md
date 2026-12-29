# Voice calls: talk to a bot like a person on the phone

**The design in one line:** a voice model holds the conversation, and your bot does the work. The two run at the same time, so you can keep talking, interrupt, or change your mind while the bot is busy.

- Status: approved by the owner on 2026-12-26. Steps 1 and 2 are implemented (`apps/web/src/core-plugins/calls/`); Step 3 is next. Deepgram was added as a second provider on 2026-12-27 ([ADR 0156](../../adr/0156-deepgram-voice-agent-as-a-second-call-provider.md)); its live test is still to run. A self-hosted voice, pi-speech, was added on 2026-12-29 ([ADR 0159](../../adr/0159-pi-speech-is-a-self-hosted-call-provider.md)); a scripted call on its real models passed that day, and a call from a real browser and microphone is still to run.
- Evidence: [notes/prior-art.md](notes/prior-art.md) and the live test in [notes/step-0-results.md](notes/step-0-results.md). Anything still marked **(test first)** is a guess.

## Decisions the owner made

| #   | Decision                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Call audio, recent chat, the bot's memory and spoken answers may go to OpenAI, on the owner's own OpenAI Platform key. It costs $0.05 a minute while active and $0.02 on standby. tiny-ai-gateway can't carry this API today, so the key goes straight to OpenAI. |
| 2   | The owner may approve actions by saying "yes": sending, posting and running commands. Never deletes, vault items, passwords or "Always allow".                                                                                                                    |
| 3   | Web first. Android comes later, because it needs a WebRTC library, a foreground service and a size-budget exception. Until then, the web app in a phone browser should work with the screen on **(test first)**.                                                  |
| 4   | Deepgram may be the voice instead of OpenAI. Its key stays in the vault on the server, so call audio for Deepgram calls passes through the tiny-agents server. It costs $0.075 a minute for as long as the line is open, with no standby rate.                    |

## What "feels like a real call" means

| You do                                     | What happens                                                                  | Who makes it happen                      |
| ------------------------------------------ | ----------------------------------------------------------------------------- | ---------------------------------------- |
| Start talking while it talks               | It stops and listens, then carries on from what you said                      | Voice model (it hears while it speaks)   |
| Pause mid-sentence to think                | It waits                                                                      | Voice model, tuned by `speech_eagerness` |
| Say "mm-hm" or cough                       | It keeps going                                                                | Voice model                              |
| Ask for something that needs real work     | "Let me check." The bot starts. You can talk about something else meanwhile   | Voice model hands off, bot works         |
| "Actually, make it Friday"                 | The running work is corrected, not started again                              | Server sends it as a steer               |
| "Stop" or "hold on"                        | Only the talking stops. The work goes on                                      | Voice model                              |
| "Cancel that"                              | The bot's run is stopped, and it says so once it really has stopped           | Server                                   |
| "How's it going?"                          | A real answer: "Two minutes in, reading your calendar"                        | Server feeds quiet progress notes        |
| Go quiet and work in another tab or app    | The line stays open and cheap. It speaks when something finishes or needs you | Standby, plus the server                 |
| Walk through a tunnel, reload, or swap mic | It reconnects and continues the same conversation                             | Redial                                   |
| Hang up while it is working                | The work finishes and lands in the chat, as it does today                     | The bot's run never depended on the call |
| Call again tomorrow                        | It remembers what you both said                                               | The call is saved to the bot's chat      |

**Targets** (to measure, not claims): it starts answering small talk within 1 second at the median, goes quiet within 0.5 seconds of you cutting in, and says something within 1.5 seconds of a request that needs work. Step 0 measured about 1.4 seconds to start answering and 0.4 to 1.5 seconds to go quiet, so the first two are not met yet.

## How others do it

Everyone who does this well has landed on the same split: a realtime voice in front, the real agent behind.

- **Grok Bot.** I read the client code X serves to your browser. It streams your mic to a realtime voice model over a WebSocket with your bot's id. When there is work to do, that model calls a `send_task` function, and the screen changes to "delegating". When you interrupt, it cuts playback and tells the server exactly how many milliseconds you had heard. A dropped line redials the same conversation up to 20 times.
- **OpenMausBot** (Apache 2.0, already our product reference). GPT-Live is the voice and the bot is the brain. Its server attaches a second connection to the call and owns every rule: hand-offs, answers, approvals and hang-ups. This is the closest match to tiny-agents.
- **OpenBot** (`openbot-hub/openbot`) has live voice too, through Codex or Gemini. Its license is noncommercial, so we can learn from it but must not copy code.
- **OpenClaw** has the same split. It adds rules for spoken input during work: status, steer, cancel or follow-up.

Their bug reports are the most useful part, and three shaped this design:

- The voice promised to do things and never passed them on ([openbot #39102](https://github.com/openbot-hub/openbot/issues/39102)).
- A request you had cut off still ran ([Hermes #168543](https://github.com/NousResearch/hermes-agent/pull/168543)).
- The voice guessed that the bot was stuck, because nobody told it otherwise (OpenMausBot's call design).

## Which voice

**Use GPT-Live 1.2 with client delegation.** "Client delegation" means the voice model says "I need the backend now" and our server runs whatever it likes. Here that is your existing bot, with its own model, memory, tools and permissions.

| Option                                          | Interrupting                                                | Can your bot stay the brain?                                                                                                       | Price per minute                                 | Verdict                                                                     |
| ----------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------- |
| **GPT-Live 1.2**                                | Hears while speaking                                        | Yes, by design. The server steers the call over its own connection while audio goes straight from browser to OpenAI                | $0.05 active, $0.02 standby                      | **Use this**                                                                |
| Grok Voice 3.0                                  | Voice detection; the client cuts playback and reports it    | Yes, through a function call. No WebRTC to xAI: audio runs over a WebSocket, so we would write playback, cut-off and echo handling | $0.08 (reported; I couldn't open the price page) | Good second engine                                                          |
| Gemini Live Duplex 1                            | Hears while speaking                                        | Poor fit. Google says to keep tools under 15–20 seconds, and bot runs take minutes. It also ends after 60 idle seconds             | $0.09 (reported)                                 | Not now                                                                     |
| Our own chain: local speech-to-text → bot → TTS | We would build it: turn-taking, echo, cut-off, backchannels | Yes, but every "mm-hm" waits for a full agent turn                                                                                 | Bot tokens only                                  | Later, as a private mode. This is the "just transcribe" feel you don't want |

The engine sits behind one small interface, `VoiceLine` (below), so a second one can be added without touching the rest. That second one is **Deepgram's Voice Agent API**: Flux speech-to-text waits for a confirmed end of turn before the agent's audio plays, so you can interrupt and backchannel as with GPT-Live. What it lacks: a silent channel for progress notes (they become prompt updates), a pause (it bills by the second the socket is open, so standing by means closing the line after a minute of quiet (never while the bot is working or waiting on you) and reopening it when you speak), and a browser-safe key (its audio is relayed through the server). Details in [ADR 0156](../../adr/0156-deepgram-voice-agent-as-a-second-call-provider.md).

## Architecture

```
 Browser                                          OpenAI
 ┌───────────────────────────┐   audio (WebRTC)   ┌──────────────┐
 │ Call bar, lives in the    │◀──────────────────▶│  GPT-Live    │
 │ app shell, not the chat   │   captions         │  the voice   │
 └─────────┬─────────────────┘                    └──────┬───────┘
           │ start, hang up, redial                      │ control connection
           │ call state (SSE)                            │ ("sideband" WebSocket)
 ┌─────────▼─────────────────────────────────────────────▼───────┐
 │ tiny-agents server: `calls` plugin                            │
 │   CallController: one owner for every rule below              │
 └─────────┬─────────────────────────────────────────────────────┘
           │ submit (steer) · watch · approve · abort
 ┌─────────▼──────────────┐
 │ AgentRuntime: your bot │  same chat, tools, memory, permission gate
 └────────────────────────┘
```

- **Audio never touches our server.** The browser talks to OpenAI directly, which gives the lowest delay and uses the browser's own echo cancelling.
- **The OpenAI key never leaves our server.** The browser sends a connection offer, the server creates the session and returns the answer. The browser's event channel is limited to captions and hanging up.
- **All logic is on the server.** Web and Android then behave the same, and closing the laptop can't lose work.

### Where it lives

It is a self-contained core plugin, `apps/web/src/core-plugins/calls/`, with its own **Voice calls** switch (off by default) and **Approve by saying yes** switch (on by default) in its own settings (`calls.settings.ts`). The existing `dictation` plugin stays as it is, because dictating a message is a different job.

The core needs only generic plugin facilities:

| Addition                                            | Why                                                                                                        |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Slot `ShellBars`, drawn by `AppShell`               | The call must survive moving between pages. Anything inside `ChatPane` ends when you leave the chat        |
| Slot `ChatHeaderActions`, given the bot             | The Call button. `ComposerControls` doesn't tell a plugin which bot it is in                               |
| `plugin.model.before` hook (existing)               | Appends transient call context at the tail of model requests without storing it or exposing it to the gate |
| `listOwnerWaitingTasks` in `tasks/server/public.ts` | Read-only door for the opening briefing (`handOver` comes in build step 3)                                 |

The seam for the voice engine is a port, so tests pass a fake and never mock our own code:

```ts
interface VoiceLine {
  open(input: { offer: string; persona: string; history: SpokenLine[] }): Promise<OpenLine>;
}

interface OpenLine {
  answer: string;
  onEvent(listener: (event: LineEvent) => void): void; // heard, said, needsWork, asleep, awake, closed
  say(text: string, about?: string): void; // speak this, in your own words
  note(text: string, about?: string): void; // know this, don't say it
  direct(text: string): void; // instruction from the app
  close(): Promise<void>;
}
```

`say`, `note` and `direct` map onto GPT-Live's `commentary`, `thinking` and `instructions` appends.

## How a call runs

### 1. Picking up

You press **Call**, or a shortcut for your default bot. The server seeds the session with:

- Who it is: the bot's name and description, speaking as "I", never mentioning a backend.
- Recent chat (the newest messages, within OpenAI's 8,192-token limit), your time zone and today's date.
- The bot's memory snapshot, so it can chat without running the bot for every sentence.
- What is waiting for you: open approvals, questions and finished tasks from Home.

It answers like an assistant would: "Hey Ashik. Your deploy finished, and there's one thing to approve. What's up?" With nothing waiting, it just says hello.

### 2. You ask for something

GPT-Live signals that it needs the backend, but **the signal does not contain your words**. The server has to rebuild the request from the transcript. It waits about 700 ms for trailing words (OpenMausBot's figure) and takes everything you said since the last hand-off.

The request goes into the bot's normal chat as your message, with a small phone mark. If the bot is already busy it goes in as a steer, which [ADR 0107](../../adr/0107-a-steer-gets-its-own-answer.md) already answers on its own.

`spoken` adds context that only the bot's model sees:

- The call lines since the last hand-off, so "yes, the second one" makes sense.
- "This was transcribed from speech. Names and numbers may be wrong; check before acting on them."
- "Begin with what you would say aloud: one or two plain sentences. Then a blank line, then anything worth reading."

That last instruction removes a second model call. The first paragraph is spoken; the rest stays on screen, with "the details are in the chat".

The permission gate and auto-review must see only your own words, not this added context. Otherwise a line the _voice_ said could count as you asking for something. This needs its own test.

### 3. While it works

- Tool steps become quiet notes, at most one every 4 seconds, using each tool's label and never its arguments.
- Every 30 seconds it gets a status note: time spent, step count, last step. That is what makes "how's it going?" honest.
- The bot's first paragraph is spoken as soon as it is complete, without waiting for the rest of the reply.
- If the bot fails or stops, the voice is told so. It must never say something is done before the result says it is.

### 4. You interrupt

Two separate things can be interrupted, and mixing them up is what makes voice agents feel broken:

- **The talking.** The voice model stops by itself, and the bot keeps working. It took up to 1.5 seconds in step 0, so from build step 2 the browser also turns the voice down as soon as the microphone hears you.
- **The work.** Only clear words change it. A small model call sorts each request that arrives while the bot is busy into `steer`, `cancel`, `status` or, from build step 3, `separate`. If it is unsure, it chooses `steer`, which never throws work away.

### 5. It needs a yes

The question is the tool's own label plus the one-line intent every tool call already carries ("send the invoice to Sam"). The usual card shows on screen at the same moment, with the exact details. The server reads your answer from the transcript. **The voice model never decides.**

| Action                                              | By voice                                                |
| --------------------------------------------------- | ------------------------------------------------------- |
| Prepare (`prepare`): files, drafts                  | A clear "yes"                                           |
| Commit (`commit`): send, post, run a command        | It reads back what it will do, then a clear "yes"       |
| `always` class: deletes, vault use, new credentials | Screen only. "I need you to approve that one on screen" |
| "Always allow", passwords, sign-ins, codes          | Screen only. It never asks for a secret aloud           |

A "clear yes" is strict. "Yes", "go ahead" and "do it" count. "Okay", "sure", and "yes, but change the date" do not; the last becomes a correction. Words heard while the voice itself was speaking are ignored, so an echo can't approve anything. Your autonomy dial ([ADR 0144](../../adr/0144-the-autonomy-dial-also-sets-the-chats-trust.md)) still decides which actions ask at all.

### 6. You go and do something else

This is the part you asked for most directly.

- **The call bar stays** at the top of the app on every page: bot, timer, what it is doing, mute, captions, hang up. **Pop out** makes it a small window that floats over other apps in Chrome and Edge. Other browsers keep the bar in the page.
- **After 20 quiet seconds the line goes to standby** and drops to $0.02 a minute. Talking wakes it.
- **It speaks when it has something**: an answer, a finished task or routine, or a question.
- **A second job runs beside the first** (build step 3). "Also, find me flights" becomes a [task](../../adr/0088-a-task-is-handed-work-with-its-own-thread.md) with its own thread. Its report already posts into the bot's chat, and the call reads it out.

**A sleeping line cannot speak up by itself.** Step 0 showed that text sent during standby is held until the owner next talks. So when there is something to say and the line is asleep, the server redials: it opens a new session whose first instruction is to tell you the result. In the test that took 3.7 seconds. Each redial bills at least 15 seconds, about $0.0125.

### 7. The line drops, or you hang up

**Redial** is one mechanism with four uses: network drop, page reload, OpenAI's session limit, and waking from standby. The server keeps the call's transcript, opens a new session with it as history, says "don't greet again", and repeats any answer that was never delivered. The bot's work is not touched.

**Hanging up** stops the voice, not the work. A **Call · 12 min** row goes into the chat with the transcript behind it. The bot also gets the lines that were never handed off as context, so nothing you said is lost to it. If the voice accepted a request and never passed it on, the row shows it as "Not done", with a button to send it.

The call also ends after 5 silent minutes with nothing running, when you sign out, or when the page is gone for 30 seconds.

## Data and routes

- Open call state (for boot cleanup and crash-safe cost) and pruned per-day spend live in the existing `kv` table under the plugin's own `CALLS:` keys (`calls.store.ts`). The transcript lives in the posted chat call row.
- The status machine lives inside the plugin (`apps/web/src/core-plugins/calls/machine.ts`) using `defineMachine`, and every status change is checked by it:

```
connecting → live ⇄ asleep
     │         │      │
     │         └──┬───┘
     │        redialing → live
     └────────────┴──────→ ended
```

- Endpoints: start (offer in, answer out), redial, hang up, settings, and one call-state stream on the tab's shared connection. All are owner-only.
- Deepgram calls add one WebSocket, `GET /api/v1/calls/ws?ticket=…`. The ticket is single use and issued with the call's start or redial result. The browser streams 24 kHz 16-bit PCM up it and plays what comes back; the server holds the Deepgram socket and its key.
- One call at a time. Starting a second asks "End the current call?", as Grok does.
- While you are on a call with a bot, that chat counts as watched, so your phone doesn't buzz with the same news.

## Safety and privacy

| Risk                                                        | Control                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Someone else in the room, or a video, says "yes"            | Strict wording, only while a question is open, echo ignored, dangerous actions on screen only, and a switch to turn spoken approvals off                                                                                                                                            |
| A web page tells the bot to trick you into approving        | The intent line is written by the bot, so a bot that was fooled could word it wrongly. That is why anything hard to undo is screen only, where the card shows the real arguments                                                                                                    |
| A secret is read aloud or sent to OpenAI                    | Everything sent to the voice goes through the existing `secretRedactor`. The voice gets step names, the intent line and the bot's spoken paragraph. It never gets vault values, raw arguments or tool output                                                                        |
| A forgotten open mic                                        | The browser's mic indicator, a visible bar, idle hang-up, and a spending limit per day                                                                                                                                                                                              |
| The server restarts mid-call and the voice carries on alone | The page hangs up if it loses the call stream for 30 seconds. On boot the server closes any session it had left open                                                                                                                                                                |
| Guests on a shared bot                                      | No calls on shared bots in this design. Guests would read your spoken words in the chat                                                                                                                                                                                             |
| The Deepgram key, or call audio, leaks through the relay    | The key lives in the vault and never reaches the browser. The relay is owner-only, needs a single-use ticket bound to the call, checks the origin like every other WebSocket, and carries audio only ([ADR 0156](../../adr/0156-deepgram-voice-agent-as-a-second-call-provider.md)) |

This adds a new outside party that hears you, so building it needs an ADR and a row in the threat model. Sessions are created with `store: false`, OpenAI's default, so no recording is kept for replay. I did not check OpenAI's wider retention terms.

## What it costs

| Use                                                  | Voice cost |
| ---------------------------------------------------- | ---------- |
| A 5-minute chat                                      | $0.25      |
| An hour with the line open, 10 minutes of it talking | $1.50      |
| The same hour with no standby                        | $3.00      |

The bot's own tokens are extra, and the same as typing. A daily limit in settings, suggested at $5, ends the call with a spoken warning first.

On Deepgram every connected minute costs $0.075. It has no pause, so standing by closes the line after a minute of quiet and reopens it on your first words; that standby is free, and only the minute before it closes bills. A 5-minute chat is $0.375. `VOICE_PROVIDER_RATES` in `calls.settings.ts` owns the numbers. A call on your own pi-speech server costs nothing, so the daily limit does not apply to it.

## Build order

**Step 0: a throwaway test with a real key.** Done on 2026-12-26: [results](notes/step-0-results.md). Hand-offs were reliable and it stayed natural while the bot was slow. Replies and interruptions are slower than the targets, but good enough to go on with GPT-Live.

**Step 1: a call that works.** The plugin, the Call button, the bar that survives navigation, hand-off with steering, spoken answers, progress notes, captions, the call row, idle hang-up and the daily limit. You can already interrupt and correct it. Approvals are announced and answered on screen.

**Step 2: a call that feels human.** Lowering the voice's volume in the browser the moment you start talking, redial, standby, speaking up when work finishes, spoken approvals and questions, "cancel that", the opening briefing, and "Not done" rows.

**Step 3: a call you can forget about.** The floating window, media-key mute, second jobs as tasks, a voice per bot, and handing a live call from one device to another.

**Step 4: Android.** A native call screen with a microphone foreground service, so it runs with the screen locked.

**Later, if you want them:** the bot rings you when something is urgent, and camera or screen sharing ("what's this error?"). A fully local voice came with [ADR 0159](../../adr/0159-pi-speech-is-a-self-hosted-call-provider.md).

## How we will know it works

- **Server tests** drive the real controller, the real runtime with its scripted model, and in-memory SQLite. Only `VoiceLine` is a fake. Each row of the first table becomes a test on what a caller sees: the saved message, the approval's state, or the text sent to be spoken.
- **Browser tests** use Chromium's fake microphone, and check that the bar and the connection survive a page change.
- **A call script** you run by hand before each release: interrupt mid-answer, correct a running job, stay quiet for a minute, switch to another tab, drop the Wi-Fi, reject an approval with "okay", hang up mid-job.
- **Numbers kept per call**, never the words: time to first sound, hand-offs, requests not handed off, redials and end reason.

## Rejected

- **Give the voice model the bot's tools directly.** Fewer moving parts, but it would be a second brain with its own permissions, outside the gate that protects you.
- **Relay audio through our server.** It would allow recording and custom audio, but adds delay and load to a small server for no gain with GPT-Live. Reversed for Deepgram only, whose key cannot go to the browser ([ADR 0156](../../adr/0156-deepgram-voice-agent-as-a-second-call-provider.md)).
- **Give each call its own conversation.** Cleaner history, but the bot would not know what you just discussed. One bot, one ongoing chat is how the rest of the app works.
- **Extend the dictation plugin.** It shares only the microphone.
- **Pipecat or LiveKit.** Good for phone lines and many callers. Here they would add a second service to run beside a single Node process.
