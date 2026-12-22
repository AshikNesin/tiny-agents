import { reportFailure } from "../failures";

export function readMessage(text: string): Record<string, unknown> | undefined {
  try {
    const message: unknown = JSON.parse(text);
    return typeof message === "object" && message !== null
      ? (message as Record<string, unknown>)
      : undefined;
  } catch (error) {
    reportFailure("dropping an unreadable browser message", error);
    return undefined;
  }
}
