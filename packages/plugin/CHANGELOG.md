# @tiny-agents/plugin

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
