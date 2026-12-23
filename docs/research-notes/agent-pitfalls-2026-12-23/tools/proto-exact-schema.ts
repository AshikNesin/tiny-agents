import { z } from "zod";
type Format = "text" | "pdf" | "archive" | "audio";
interface Content {
  format: Format;
  pages?: number;
}
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export function schemaFor<T>() {
  return <S extends z.ZodType<T>>(schema: Same<z.infer<S>, T> extends true ? S : never): S =>
    schema;
}
export const today: z.ZodType<Content> = z.object({
  format: z.enum(["text", "pdf", "archive"]),
  pages: z.number().optional(),
});
export const narrow = schemaFor<Content>()(
  z.object({ format: z.enum(["text", "pdf", "archive"]), pages: z.number().optional() }),
);
export const exact = schemaFor<Content>()(
  z.object({ format: z.enum(["text", "pdf", "archive", "audio"]), pages: z.number().optional() }),
);
