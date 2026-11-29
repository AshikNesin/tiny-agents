import type { ResizeBody } from "../../shared/api/live";
import { browserBotApi, computerBotApi } from "./live-api";

export type VncKind = "browser" | "computer";

export const botVncTicket = (kind: VncKind, botId: string) =>
  (kind === "computer" ? computerBotApi : browserBotApi).vncTicket({ params: { id: botId } });

export const resizeBotBrowser = (botId: string, size: ResizeBody) =>
  browserBotApi.resize({ params: { id: botId }, body: size });
