import { describe, expect, it } from "vite-plus/test";
import { vitestArgs } from "../../../scripts/vp-test.mjs";

describe("pnpm test argument passing", () => {
  it("keeps a file filter given after pnpm's --", () => {
    expect(
      vitestArgs(["--config", "vitest.config.server.ts", "--", "tests/server/until.test.ts"]),
    ).toEqual(["--config", "vitest.config.server.ts", "tests/server/until.test.ts"]);
  });

  it("keeps a flag given after pnpm's --", () => {
    expect(vitestArgs(["--", "--since-last-run"])).toEqual(["--since-last-run"]);
  });
});
