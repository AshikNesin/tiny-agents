# Default bot

The owner marks one bot as the default. Home's bot picker starts on it, ⌘K lists it first, and a hand-over on `Auto` that matches no bot's area goes to it (else to the bot handed the most work). The app never creates a bot; with no bot at all, Home asks for a first one.

## Sub-features

- `default-bot-mark` "Make default" / "Remove as default" in a bot's sidebar menu (`<name> actions`) and its settings (`Hand-overs`). A star (`img` "Default bot") marks it in the sidebar and in the pickers.
- `default-bot-pick` Home's `Who takes it` picker starts on the default bot.
- `default-bot-none` with no bots, Home shows "You have no bots yet" and `Create your first bot`; `Hand over` is disabled.

## How to get to it (user POV)

- Sidebar `Bots` → a bot's `…` menu → `Make default`. Home (`/tasks`) for the picker.

## Driving it with ta-verify

Preconditions: baseline run, signed in. The no-bots step runs only on a run with no bots (a fresh `up`).

- **No bots.** `/tasks` shows "You have no bots yet"; `Hand over` is disabled; `Create your first bot` opens dialog `New bot`.
- **Auto.** Make two bots by API. Hand over on `Auto`: the task goes to one of them, the toast starts `Handed to <bot>`, and `GET /bots` has no new bot.
- **Default.** `<Chief> actions` → `Make default`: the row shows the star; `GET /bots/:id` has `isDefault: true`. Reload Home: the picker reads Chief; a hand-over goes to Chief (`routed: "chosen"`).
- **Proof.** `ta-verify drive $S/journeys/default-bot.mjs` → `default-bot/no-bots`, `default-bot/auto-routed`, `default-bot/default-picked`.
