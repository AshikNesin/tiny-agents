import { expect, it } from "vite-plus/test";

it("runs in UTC whatever the machine's zone, as on CI", () => {
  expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("UTC");
});
