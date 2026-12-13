# @tiny-agents/plugin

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
