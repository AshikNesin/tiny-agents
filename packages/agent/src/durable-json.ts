import type { Context } from "@earendil-works/chord/context";
import { copyJson, type JsonValue } from "@earendil-works/chord/json";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import { z } from "zod";

export const toJson = (value: unknown): JsonValue =>
  copyJson(value, { omitUndefinedProperties: true });

export function parseStored<S extends z.ZodType>(
  key: string,
  value: unknown,
  schema: S,
): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Stored "${key}" does not fit its shape: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export function durableMemo<S extends z.ZodType>(key: string, schema: S) {
  return {
    async read(
      api: Pick<ToolExecutionApi, "memo">,
      context: Context,
    ): Promise<z.infer<S> | undefined> {
      const stored = await api.memo(key, context);
      return stored === undefined ? undefined : parseStored(key, stored, schema);
    },
    async keep(
      api: Pick<ToolExecutionApi, "memo">,
      value: z.infer<S>,
      context: Context,
    ): Promise<z.infer<S>> {
      return parseStored(key, await api.memo(key, toJson(value), context), schema);
    },
  };
}
