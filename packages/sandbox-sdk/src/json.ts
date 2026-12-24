import { z } from "zod";

export function parseJson<S extends z.ZodType>(what: string, text: string, schema: S): z.infer<S> {
  const parsed = schema.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`${what} does not fit its shape: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
