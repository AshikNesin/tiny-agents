import { describe, expect, it } from "vite-plus/test";
import { vitestArgs, vitestEnv } from "../../../scripts/vp-test.mjs";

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

describe("pnpm test's time zone", () => {
  it("runs the client in UTC whatever the machine's zone", () => {
    expect(vitestEnv([], { TZ: "Asia/Kolkata", HOME: "/home/a" })).toEqual({
      TZ: "UTC",
      HOME: "/home/a",
    });
  });

  it("gives the server no TZ, which it would read as the owner's time zone", () => {
    expect(
      vitestEnv(["--config", "vitest.config.server.ts"], { TZ: "Asia/Kolkata", HOME: "/home/a" }),
    ).toEqual({ HOME: "/home/a" });
    expect(process.env.TZ).toBeUndefined();
  });
});
