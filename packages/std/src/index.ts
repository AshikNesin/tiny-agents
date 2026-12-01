import { isIP, type LookupFunction } from "node:net";
import { z } from "zod";

export function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());
}

export function parseJson<T>(what: string, text: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`${what} does not fit its shape: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export function parseEach<T>(
  values: readonly unknown[],
  schema: z.ZodType<T>,
  onInvalid: (value: unknown, problem: string) => void,
): T[] {
  const kept: T[] = [];
  for (const value of values) {
    const parsed = schema.safeParse(value);
    if (parsed.success) kept.push(parsed.data);
    else onInvalid(value, z.prettifyError(parsed.error));
  }
  return kept;
}

export function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) }));
  return (hostname, options, callback) => {
    const family = options.family;
    const wanted = entries.filter(
      (entry) => !family || family === entry.family || family === `IPv${entry.family}`,
    );
    if (wanted.length === 0) {
      const error = Object.assign(new Error(`No checked address for ${hostname}.`), {
        code: "ENOTFOUND",
      });
      callback(error, "", 0);
    } else if (options.all) {
      callback(null, wanted);
    } else {
      callback(null, wanted[0]!.address, wanted[0]!.family);
    }
  };
}
