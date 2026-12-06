# Telegram

One bot answers your Telegram chats. It is the first channel plugin: it lives
in `apps/web/src/server/api/telegram/` and reaches the core only through the
plugin host's `channel` (`bots.channel.ts`) and the `turn.ended` listener
(ADR 0059).

## Set it up

1. Make a Telegram bot with @BotFather and copy its token.
2. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (16 to 256 letters,
   digits, `_` or `-`), `TELEGRAM_BOT_ID` (the tiny-agents bot that answers)
   and `TELEGRAM_CHAT_IDS` (the chats allowed in, comma-separated), then
   restart.
3. Point Telegram at the server, passing the same secret:

   ```bash
   curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d url="$ORIGIN/api/v1/telegram/webhook" \
     -d secret_token="$TELEGRAM_WEBHOOK_SECRET"
   ```

## What happens

- A delivery without the secret token gets 401. A chat not on
  `TELEGRAM_CHAT_IDS` is ignored. Both checks are required: with a token but
  no secret or no chat list, the server refuses to boot (`telegramConfig` in
  `telegram.bridge.ts`).
- An allowed message goes into the bot's main chat as if you typed it, so it
  shows in the web app too.
- When that turn ends, the bot's reply goes back to the Telegram chat it came
  from, split at Telegram's 4,096-character limit.

## Not yet

- Only text. Photos, voice and files are ignored.
- Approvals and questions are answered in the web app, not in Telegram.
- The replies it owes are held in memory, so a restart mid-turn drops them.
