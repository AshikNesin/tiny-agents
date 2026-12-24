import type { z } from "zod";
import { parseJson } from "./json";

export interface JsonCall<S extends z.ZodType> {
  fetch: typeof fetch;
  url: string;
  init: Omit<RequestInit, "signal">;
  timeoutMs: number;
  service: string;
  what: string;
  schema: S;
  failure(status: number, text: string): Error;
}

export async function fetchJson<S extends z.ZodType>(call: JsonCall<S>): Promise<z.infer<S>> {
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
