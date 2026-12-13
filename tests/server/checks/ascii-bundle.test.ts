import { describe, expect, it } from "vite-plus/test";
import { asciiOnly } from "../../../scripts/lib/ascii-only.mjs";

describe("asciiOnly", () => {
  it("escapes every non-ASCII character so V8 keeps the bundle source one byte per character", () => {
    const source = 'const dash = /[-–]/; // response’s type\nconst face = "\u{1F600}";\n';
    expect(asciiOnly(source)).toBe(
      'const dash = /[-\\u2013]/; // response\\u2019s type\nconst face = "\\ud83d\\ude00";\n',
    );
  });

  it("leaves ASCII source as it is", () => {
    expect(asciiOnly("const a = 1;\n")).toBe("const a = 1;\n");
  });
});
