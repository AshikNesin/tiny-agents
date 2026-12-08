import type { z } from "zod";
import { parseJson } from "./json";

export interface JsonCall<T> {
  fetch: typeof fetch;
  url: string;
  init: Omit<RequestInit, "signal">;
  timeoutMs: number;
  service: string;
  what: string;
  schema: z.ZodType<T>;
  failure(status: number, text: string): Error;
}

export async function fetchJson<T>(call: JsonCall<T>): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await call.fetch(call.url, {
      ...call.init,
      signal: AbortSignal.timeout(call.timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(
        `${call.service} did not answer ${call.what} within ${call.timeoutMs / 1000} seconds.`,
        { cause: error },
      );
    }
    throw error;
  }
  if (!response.ok) throw call.failure(response.status, text);
  return parseJson(`${call.service}'s answer to ${call.what}`, text, call.schema);
}
