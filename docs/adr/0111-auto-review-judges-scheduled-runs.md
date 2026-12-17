# ADR 0111: Auto-review judges scheduled runs too

- Status: **accepted** (amends [0086](0086-routines-run-on-a-one-minute-tick-and-post-into-the-chat.md) and [0110](0110-a-routine-carries-its-own-allowed-tools.md))
- Date: 2026-12-17

## Context

A scheduled routine run is unattended. The gate refused every tool on Ask
in such a run before auto-review could look at it, and the policy left
auto-review off there (`compilePolicy` in `packages/agent/src/policy.ts`).
So the classifier never judged a scheduled run, and the owner got asked
afterwards for work that the classifier would have passed in a chat. The
owner wants one rule everywhere: the classifier decides, and only a call
it flags waits for the owner.

## Decision

- **Auto-review is on in routine runs** (`agentConfig` in
  `bots.conversation.ts`). Conversations that answer another bot stay
  without it: their request is not the owner's.
- **The gate asks the reviewer before it refuses an unattended call**
  (`ToolGate` in `gate.ts`). An approved call runs, marked `auto`. A call
  the reviewer flags, or cannot judge, is refused as before, since nobody
  is there to approve it.
- The reviewer reads the run's prompt as the owner's request, as it reads
  the owner's chat messages. Its thresholds are unchanged: only calls it
  judges requested and harmless or easily undone run.
- YOLO still never applies to unattended runs. Vault use, ask-only tools
  and the personal approval of 0110 still never go to the reviewer.

## Consequences

- A routine needs an allow list (0110) only for calls the classifier
  flags.
- With no classifier model set (Settings → Models), nothing changes: Ask
  tools in a run are refused.
