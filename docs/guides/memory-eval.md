# Scoring what a bot remembers

`pnpm memory:eval` (`scripts/memory-eval.mjs`) measures a bot's memory across
chats against a real model. Run it before and after a change to memory and
compare the two scores.

## What it does

1. Signs in to a running tiny-agents and creates a bot of its own.
2. Has a few short chats that plant known facts, starting a new chat after each
   (`CHATS` in the script).
3. Waits for fact capture to run.
4. Asks one question per fresh chat (`questions` in the script) and checks each
   answer for the exact words it must contain. It also records whether the bot
   called `search_past_chats`.
5. Prints a line per question and a score, then deletes the bot.

The questions cover a stable preference, an exact detail said once, a fact that
changed, a decision that only the bot's reply states, a count across chats, and
a question that needs no memory and should not trigger a search.

## Running it

```sh
EVAL_PASSWORD='your password' pnpm memory:eval --base https://your.instance --email you@example.com
```

- `--model <id>` picks the bot's model. The default is the instance's default
  model.
- `--settle <seconds>` is how long to wait for fact capture. The default covers
  `MEMORY_QUIET_MS` in `apps/web/src/core-plugins/memory/server/memories.capture.ts`.
- `--keep` leaves the bot in place so you can read its chats.

Every chat and question is a real model call on that instance, so a run costs a
little and takes a few minutes. A faux-model instance answers with echoes and
scores zero; that only proves the script can talk to the server.

## Reading the result

A run is one sample: models vary between runs, so repeat it before trusting a
difference of one question. The count question is expected to fail; search
finds messages but does not count events (ADR 0074).
