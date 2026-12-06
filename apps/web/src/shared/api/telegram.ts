import { endpoint } from "./endpoint";

export const telegramWebhook = endpoint<{ accepted: boolean }>()("post", "/telegram/webhook");
