import { Type } from "typebox";
import { tool } from "../toolkit";
import type { ChatToolCall } from "../types";
import { ok, fail } from "./result";

const MESSAGE_OWNER = "message_owner";
const MAX_MESSAGE = 2_000;

export function sentTextsOf(calls: readonly ChatToolCall[] | undefined): string[] {
  const sent: string[] = [];
  for (const call of calls ?? []) {
    if (call.name !== MESSAGE_OWNER || call.status !== "done") continue;
    const text = call.args.text;
    if (typeof text === "string" && text.trim()) sent.push(text.trim());
  }
  return sent;
}

export const messageOwnerTool = tool({
  name: MESSAGE_OWNER,
  label: "Messaged you",
  askLabel: "message you",
  summary: "Send you a message when you didn't start the turn",
  policy: { readOnly: true },
  description:
    "Send the owner a message. When the owner didn't start this turn (a routine run, a hand-off " +
    "result, another bot's reply), only this reaches them; your plain reply stays private. Send " +
    "only what is worth their attention, and nothing when there is nothing new.",
  parameters: Type.Object({
    text: Type.String({ minLength: 1, maxLength: MAX_MESSAGE }),
  }),
  replay: "safe",
  execute: async (args) =>
    args.text.trim() ? ok("Sent.") : fail("Not sent: the message is empty."),
});
