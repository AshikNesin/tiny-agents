# @tiny-agents/plugin

## 0.4.2

### Patch Changes

- Updated dependencies [[`0315744`](https://github.com/AshikNesin/tiny-agents/commit/03157444db010247bce1eb936cdfe606a919292a)]:
  - @tiny-agents/agent@1.8.1

## 0.4.1

### Patch Changes

- Updated dependencies [[`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451), [`f8c96d2`](https://github.com/AshikNesin/tiny-agents/commit/f8c96d253b41b17ea0dc01312f61bccd7932771e), [`f8c96d2`](https://github.com/AshikNesin/tiny-agents/commit/f8c96d253b41b17ea0dc01312f61bccd7932771e), [`d8efcd1`](https://github.com/AshikNesin/tiny-agents/commit/d8efcd1852b3ff6f8745ed2fb04d2aa55db7715a), [`2265ebe`](https://github.com/AshikNesin/tiny-agents/commit/2265ebed584c971239ba3a6e078c90694b1a4e65), [`f56d55a`](https://github.com/AshikNesin/tiny-agents/commit/f56d55a230d9b4ffe0107b03a4913b8a8aed7f79), [`b231350`](https://github.com/AshikNesin/tiny-agents/commit/b23135091d079acf7eae69562bbb1593d914e31e), [`514888d`](https://github.com/AshikNesin/tiny-agents/commit/514888d0462be4d3d2f10d813f7ee8554ded5df6)]:
  - @tiny-agents/agent@1.8.0
  - @groot/ai@1.3.0

## 0.4.0

### Minor Changes

- [#966](https://github.com/AshikNesin/tiny-agents/pull/966) [`d2419a1`](https://github.com/AshikNesin/tiny-agents/commit/d2419a1b6cd922f4a3da6507a172a5ed6e7e8977) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A plugin can bring its own page and library link. Its page half is a `defineWebPlugin` object (`packages/plugin/src/web.ts`) listed in `apps/web/src/client/plugins.ts`, and it gives to the shell's slots in `apps/web/src/client/lib/web-slots.ts`. Skills, memory, connections, artifacts, computer and browser bring their link and page this way, and self-heal its settings section, so `App.tsx`, `nav.ts`, `sections.ts` and `SettingsPage.tsx` no longer name them (ADR 0123).

- [#966](https://github.com/AshikNesin/tiny-agents/pull/966) [`d2419a1`](https://github.com/AshikNesin/tiny-agents/commit/d2419a1b6cd922f4a3da6507a172a5ed6e7e8977) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A plugin can add to a list another plugin owns. `slot()` in `packages/plugin/src/index.ts` declares the list, a plugin's `give` field adds to it, and `readSlot` reads it. Where the sandbox and the browser run are the first slots, so `PluginSurface` in `apps/web/src/server/plugins.ts` no longer names them (ADR 0122).

### Patch Changes

- [#968](https://github.com/AshikNesin/tiny-agents/pull/968) [`fb693c2`](https://github.com/AshikNesin/tiny-agents/commit/fb693c22cdfe5879b042bc4f77f52ffc86b57081) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The model layer is now groot's shared `@groot/ai` (`packages/ai`), synced from groot, and the app's own models package is gone (ADR 0137). Saved accounts, models and roles are read as before. Settings, Models can connect a tiny-ai-gateway as its own kind, with or without a key: "Detect automatically" recognises one, and its Claude models are called on the Messages API. `@tiny-agents/agent` no longer re-exports the model names; import them from `@groot/ai`. This app's roles and provider options are in `packages/agent/src/model-roles.ts`.
- Updated dependencies [[`58859a3`](https://github.com/AshikNesin/tiny-agents/commit/58859a365d49ca3cedf2bdef9f995df0d55f6826), [`5de393c`](https://github.com/AshikNesin/tiny-agents/commit/5de393c0d20f80f396574af62d4f6ce1c1a68779), [`8b66c2d`](https://github.com/AshikNesin/tiny-agents/commit/8b66c2d18b11d9bf4a11cc3f53b476f4993694e0), [`6e5d775`](https://github.com/AshikNesin/tiny-agents/commit/6e5d775d9a5da9828abf9b044c500cfa574ede01), [`fb693c2`](https://github.com/AshikNesin/tiny-agents/commit/fb693c22cdfe5879b042bc4f77f52ffc86b57081), [`8a9f8cc`](https://github.com/AshikNesin/tiny-agents/commit/8a9f8ccebba388b7c9e4280677e359eb34309a37), [`a07f8ab`](https://github.com/AshikNesin/tiny-agents/commit/a07f8ab816871c222b59b8159ef6922ce002b2d2), [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6)]:
  - @tiny-agents/agent@1.7.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`80c3382`](https://github.com/AshikNesin/tiny-agents/commit/80c3382932d9764e9fed8b1787382b134939df61), [`678d66b`](https://github.com/AshikNesin/tiny-agents/commit/678d66b9cf53b799c061d0164a0ece5faf8d57ae)]:
  - @tiny-agents/agent@1.6.1

## 0.3.0

### Minor Changes

- [#836](https://github.com/AshikNesin/tiny-agents/pull/836) [`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Coding work is now only handed to T3 Code; the Code page, projects, pull requests, reviews and the GitHub settings are removed. A bot's `code_start` sends one request to your T3 Code orchestrator thread, which chooses the project, the branch, the pull request and the merge, and the result comes back to the chat, task or routine that asked as "Reply from T3 Code". Set the server, the sign-in and the orchestrator thread in Settings, T3 Code. Bots that were tied to a project become ordinary bots. The request text lives in `packages/t3code/src/index.ts`. Existing code projects, their threads, pull request and review records are deleted by the upgrade; the vault keeps any GitHub credentials. The sign-in to T3 Code now renews itself when T3 Code gives a refresh token, and otherwise asks you to sign in again three days before it ends. The prompt's "Today is" line now uses the same default time zone as routines when no time zone is set, instead of the server's.

- [#835](https://github.com/AshikNesin/tiny-agents/pull/835) [`ae397f5`](https://github.com/AshikNesin/tiny-agents/commit/ae397f53a522e0b95c1b1bfaf724970330b4c901) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Claude subscription support and the Amp worker are gone. Bots no longer answer on a Claude Pro or Max plan: the Claude plan account kind, its card in Settings, Models, and the Claude worker on the sandbox are removed, and bots answer through pi on a provider account. The Code page no longer offers Claude Code or Amp as coding agents; code runs in T3 Code or Native. Existing data is moved by `apps/web/drizzle/0061_remove_claude_and_amp.sql`: a bot on a Claude plan model has no model and answers on the default one, a project whose default agent was Claude Code or Amp gets Native, the saved Amp token and each project's Amp project are deleted, and old Claude Code and Amp threads still list but say their coding agent is not connected. The `PLUGINS` variable is no longer read. ADR 0102 records the decision.

### Patch Changes

- Updated dependencies [[`d7e45a6`](https://github.com/AshikNesin/tiny-agents/commit/d7e45a61de343cd68bba9e4b12f5f627e4bc94af), [`74800d6`](https://github.com/AshikNesin/tiny-agents/commit/74800d6f50c8671606f11b17e66072578eba04ae), [`ee6ccb4`](https://github.com/AshikNesin/tiny-agents/commit/ee6ccb42b8c3e2a3b519ca3c3f5a8e77d2b32194), [`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c), [`f504a06`](https://github.com/AshikNesin/tiny-agents/commit/f504a06165794e303b8e87ca82c60fdf4f1d85f6), [`ae397f5`](https://github.com/AshikNesin/tiny-agents/commit/ae397f53a522e0b95c1b1bfaf724970330b4c901), [`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d), [`963ac58`](https://github.com/AshikNesin/tiny-agents/commit/963ac5891ce2c795a8bb02fba1fe23ffb5b6f3e5)]:
  - @tiny-agents/agent@1.6.0

## 0.2.0

### Minor Changes

- [#790](https://github.com/AshikNesin/tiny-agents/pull/790) [`f667d36`](https://github.com/AshikNesin/tiny-agents/commit/f667d36d256f2be81a0b51a6637d60ef1663f654) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines run on a one-minute tick over `next_run_at` instead of a chain of jobs, and post into the bot's chat (ADR 0086; `apps/web/src/server/api/routines/routines.tick.ts`, `routines.fire.ts`). A routine either says its prompt (no model call) or asks the bot, whose final reply lands in the chat; a reply of `NOTHING_NEW` posts nothing. A routine can watch a URL and runs only when it changed, has its own time zone (existing routines keep Asia/Kolkata), can end after a number of runs or on a date, and pauses after three troubled runs in a row. Created from a chat, an `ask` routine runs once as a test and later runs may use only the tools the test used. The plugin channel gains `post` and `startUnattended` (`packages/plugin/src/index.ts`). Migrations 0051 and 0052 drop the job-chain columns and add the new ones.

### Patch Changes

- Updated dependencies [[`f667d36`](https://github.com/AshikNesin/tiny-agents/commit/f667d36d256f2be81a0b51a6637d60ef1663f654)]:
  - @tiny-agents/agent@1.5.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8), [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8), [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8), [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8), [`353ef5c`](https://github.com/AshikNesin/tiny-agents/commit/353ef5c5339c944b4556a79ea2a4760ab723a543), [`a304067`](https://github.com/AshikNesin/tiny-agents/commit/a3040671f6eb839c8d78359210b1541b8c1e4916), [`58abebd`](https://github.com/AshikNesin/tiny-agents/commit/58abebd761cbea6e0bcba9c9e64d0391d562a5e3), [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8), [`a618f25`](https://github.com/AshikNesin/tiny-agents/commit/a618f25ff9da5892e62352c65c9fde4c0345098c), [`06a2790`](https://github.com/AshikNesin/tiny-agents/commit/06a27904e4a74e64015b7470622fdae769ab65ba), [`86f2814`](https://github.com/AshikNesin/tiny-agents/commit/86f2814e575763ae6dafb1c1048486beb3f8d4e8), [`513a86d`](https://github.com/AshikNesin/tiny-agents/commit/513a86da805ea8fde1e73a0e87ba91feef13f1de), [`780e331`](https://github.com/AshikNesin/tiny-agents/commit/780e33141c4e58c915b345615c6208db77fd0879), [`faefb79`](https://github.com/AshikNesin/tiny-agents/commit/faefb790955bfda4f06e911cfff8be5367edb8ff), [`2e4fb8a`](https://github.com/AshikNesin/tiny-agents/commit/2e4fb8a935977e04851bf2f8910078b6a6c2fc44), [`164f096`](https://github.com/AshikNesin/tiny-agents/commit/164f0965d073e1dd3e0eadcae7b1ad04695afda1), [`2ebee10`](https://github.com/AshikNesin/tiny-agents/commit/2ebee10456d47d38c1d2e19157804989c41a466c), [`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721), [`5acfd96`](https://github.com/AshikNesin/tiny-agents/commit/5acfd963a59cefb2e239a7fddb711a213ef8fafc), [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec)]:
  - @tiny-agents/agent@1.4.0

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - @tiny-agents/agent@1.3.3
