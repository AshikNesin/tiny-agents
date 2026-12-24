import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { schemaFor } from "../../../packages/std/src/index";

interface Page {
  format: "text" | "pdf";
  title?: string;
}

const text = z.string();
const title = text.optional();
const format = z.enum(["text", "pdf"]);

describe("schemaFor", () => {
  it("gives back a schema equal to its type, which still parses", () => {
    const page = schemaFor<Page>()(z.object({ format, title }));
    expect(page.parse({ format: "pdf", title: "Invoice", extra: 1 })).toEqual({
      format: "pdf",
      title: "Invoice",
    });
    expect(page.safeParse({ format: "audio" }).success).toBe(false);
  });

  it("does not compile when the schema would refuse or drop what its type allows", () => {
    const invoice: Page = { format: "pdf", title: "Invoice" };
    // @ts-expect-error
    const noPdf = schemaFor<Page>()(z.object({ format: z.enum(["text"]), title }));
    expect(noPdf.safeParse(invoice).success).toBe(false);
    // @ts-expect-error
    const noTitle = schemaFor<Page>()(z.object({ format }));
    expect(noTitle.parse(invoice)).toEqual({ format: "pdf" });
    // @ts-expect-error
    const nested = schemaFor<Page[]>()(z.array(z.object({ format })));
    expect(nested.parse([invoice])).toEqual([{ format: "pdf" }]);
    // @ts-expect-error
    const noNull = schemaFor<Page | null>()(z.object({ format, title }));
    expect(noNull.safeParse(null).success).toBe(false);
  });

  it("does not compile when the schema would let through what its type forbids", () => {
    // @ts-expect-error
    const audio = schemaFor<Page>()(z.object({ format: z.enum(["text", "pdf", "audio"]), title }));
    expect(audio.safeParse({ format: "audio" }).success).toBe(true);
    // @ts-expect-error
    const author = schemaFor<Page>()(z.object({ format, title, author: title }));
    expect(author.parse({ format: "pdf", author: "Mina" })).toHaveProperty("author", "Mina");
    // @ts-expect-error
    const loose = schemaFor<Page>()(z.looseObject({ format, title }));
    expect(loose.parse({ format: "pdf", extra: 1 })).toHaveProperty("extra", 1);
    // @ts-expect-error
    const anyTitle = schemaFor<Page>()(z.object({ format, title: z.any() }));
    expect(anyTitle.safeParse({ format: "pdf", title: 1 }).success).toBe(true);
    // @ts-expect-error
    const anything = schemaFor<Page>()(z.any());
    expect(anything.safeParse(1).success).toBe(true);
    // @ts-expect-error
    const untyped = schemaFor()(z.object({ format }));
    expect(untyped.safeParse({ format: "pdf" }).success).toBe(true);
  });
});
