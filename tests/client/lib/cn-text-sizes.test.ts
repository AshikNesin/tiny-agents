import { describe, expect, it } from "vite-plus/test";
import { cn } from "@groot/ui/lib/utils";

describe("cn with the named text sizes", () => {
  it("keeps a named size next to a text colour", () => {
    expect(cn("text-ui text-muted-foreground")).toBe("text-ui text-muted-foreground");
    expect(cn("text-md text-foreground")).toBe("text-md text-foreground");
    expect(cn("text-2xs text-destructive")).toBe("text-2xs text-destructive");
  });

  it("lets a later size replace text-ui", () => {
    expect(cn("text-ui", "text-sm")).toBe("text-sm");
  });
});
