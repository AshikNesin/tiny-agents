# 0064 — One notification pipeline; channels are delivery adapters

- Status: accepted (amends [0026](0026-web-push-transport.md))
- Date: 2026-12-06

## Context

ADR 0026 gave every channel its own pipeline under a `NotificationHub`, and
let only the channel the owner picked (`deliverTo`) deliver. In code that
meant two complete `NotificationService`s, one for Pushover and one built by
`attachWebPush` for the phone app. Every `notify()` ran through both. Each
kept its own in-memory dedupe, cancel list, coalescing buckets, quiet-hours
hold, delivery queue, throttle window and settings cache; each pruned the
log on start; and each dropped the notification late, after loading
settings, if it was not the chosen one. The hub only looped over the
services, and its status, validate, test and log calls answered for
Pushover alone.

Two kinds of state were mixed in each service:

- **The owner's attention**: dedupe, quiet hours, coalescing, the throttle,
  the settings. These are about the person, and one channel delivers at a
  time, so a second copy only ever did work to throw it away. Two copies
  also disagreed: the log-backed dedupe filtered by channel, so after a
  restart a notification already sent through Pushover went out again on
  the phone if the owner had switched in between.
- **What a provider said about itself**: connected or invalid credentials,
  Pushover's monthly quota and over-quota pause, its devices, the last
  error, the test rate limit. A bad Pushover token says nothing about the
  phone app, so this is genuinely per channel.

## Decision

- **One `NotificationService` runs the pipeline**: accept, then dedupe,
  per-event switch, quiet hours, coalesce, throttle, the queue and the log.
  `notificationService` is that service; `NotificationHub` is gone.
- **A channel is an adapter plus its provider state.** The service holds a
  list of them. Pushover is the first, built in core; `attachWebPush` adds
  the phone app with `addChannel`, which returns a detach.
- **The channel is chosen once, when a notification is accepted**, by the
  same `deliverTo` rule as before ("auto" prefers an added channel that can
  deliver, else Pushover). The choice travels with the notification through
  coalescing and quiet hours, and the log row records it. A sent
  notification is taken back through the channel that sent it.
- **Dedupe is per notification, not per channel**: the log check no longer
  filters by channel.
- **Status, validate and test name a channel** and default to Pushover, so
  `/notifications/status`, `/test` and `/validate` answer as before. The
  phone app already reports and tests per device (`push.routes.ts`), so no
  per-channel list was added to the status response.

## Consequences

- One settings cache, one prune, one throttle window; switching `deliverTo`
  takes effect on the next notification with nothing to keep in step.
- A notification already held for quiet hours, or coalescing, when the
  owner switches channel still goes out on the channel it was accepted for,
  as it did before. Re-choosing at send time would need a second decision
  point and a rule for a switch to "off" mid-hold; not worth it for a
  window that rare.
- A notification seen under one channel is not sent again under the other
  within its dedupe window.

## Alternatives considered

- **Keep a hub, share one state object between services.** Removes the
  duplicate state but keeps two pipelines and a pass-through layer.
- **Choose the channel at dispatch.** Follows a switch made during quiet
  hours, but the accept step still needs the channel for the log row, the
  over-quota or bad-credentials check and "off sends and logs nothing", so
  it would choose twice.
- **Make provider state shared too.** Wrong: Pushover's quota or a bad
  token would block the phone app.
- **Add a per-channel list to `/status`.** No caller needs it yet; the phone
  app's devices carry their own status.
