# Step 0: what GPT-Live did in a real call, 2026-12-26

Seven sessions of `gpt-live-1.2` over WebRTC from headless Chromium on the owner's Mac, with a server sideband. 552 billed seconds, about $0.46.

**Read these as a first look, not a benchmark.** The "caller" was macOS text-to-speech in a silent room. There was no speaker echo, no AirPods and no background noise, and each figure rests on 2 to 16 tries. Times include the network from this Mac. Sound onset was measured from the received audio, to about 0.1 s.

## Does text from the server wake a sleeping session?

**No.** With `idle_timeout_s: 5` the session paused as documented. Neither `session.commentary.append` nor `session.instructions.append` produced a sound, a `session.resumed` or an acknowledgement in 12 to 15 seconds. The commentary was not lost: it was spoken when the caller next said something ("Anything new?" → "Your deploy finished, and all the checks passed.").

**Redialing works.** A new session seeded with the earlier lines and a `developer` message to begin at once spoke the result 3.7 s after the redial began, without greeting. This was tried once.

An append that is still pending when the session closes comes back as the error `context_injection_incomplete`. That is how to tell a result was never delivered.

## How fast is it?

|                                           | Default settings           | `speech_eagerness: high` and a strict interruption prompt | Target |
| ----------------------------------------- | -------------------------- | --------------------------------------------------------- | ------ |
| End of your sentence to its first sound   | 1.5, 0.7, 1.7, 1.4 s       | 1.4, 1.6, 1.5, 2.0 s                                      | 1 s    |
| You start to interrupt, until it is quiet | 1.5, 1.5 s                 | 0.4, 1.4, 1.3 s                                           | 0.5 s  |
| End of your sentence to the hand-off      | 0.9 to 1.8 s, middle 1.4 s | not measured                                              |        |
| Result sent to result spoken              | 1.8 s                      | not measured                                              |        |

- Both targets were missed. `high` did not make replies start sooner.
- The strict prompt may help it go quiet, but not reliably. Lowering its volume in the browser as soon as the microphone hears the owner is the fix we control.
- Creating a session took 0.2 to 2.7 s.

## Does it hand work over?

12 requests that needed work and 4 that did not, in one call:

- 11 of 12 were handed off. The twelfth, "Let's log that as a bug", got a fair question back: "Which issue should I log as the bug?"
- None of the 4 small-talk lines was handed off.
- It never promised work without handing it off. OpenBot's bug report says this happens in longer calls, so keep counting it.
- "Actually make that four thirty" was handed off as its own request, which the bot receives as a steer.

## Does it hold up while the bot is slow?

One hand-off was left open for about 2.5 minutes with a quiet status note every 28 seconds:

- It did not fill the silence or invent a result.
- "How's it going?" got "I'm comparing fares and checking airline details now, but I don't have a solid comparison to share yet."
- It answered an unrelated question in the middle, then gave the real result when it came.

## Not tested

The session's duration limit, laptop speakers, AirPods, a real voice and accent, a noisy room, and long calls.
