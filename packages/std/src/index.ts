import { z } from "zod";

export function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());
}

type Same<A, B> =
  (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;

type Checked<Output, T> =
  Same<Output, T> extends true
    ? unknown
    : { "This schema accepts less or more than its type": { schema: Output; type: T } };

export function schemaFor<T>() {
  return <S extends z.ZodType>(schema: S & Checked<z.infer<S>, T>): S => schema;
}

export function parseJson<S extends z.ZodType>(what: string, text: string, schema: S): z.infer<S> {
  const parsed = schema.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`${what} does not fit its shape: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export function parseEach<S extends z.ZodType>(
  values: readonly unknown[],
  schema: S,
  onInvalid: (value: unknown, problem: string) => void,
): z.infer<S>[] {
  const kept: z.infer<S>[] = [];
  for (const value of values) {
    const parsed = schema.safeParse(value);
    if (parsed.success) kept.push(parsed.data);
    else onInvalid(value, z.prettifyError(parsed.error));
  }
  return kept;
}

export function notifyEach<A extends unknown[]>(
  listeners: Iterable<(...args: A) => void>,
  onThrow: (error: unknown) => void,
  ...args: A
): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(...args);
    } catch (error) {
      onThrow(error);
    }
  }
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
