import { expect, it } from "vite-plus/test";
import { secretRedactor } from "../../../../packages/agent/src/redact";

it("starts with no secret another file registered, then registers its own", () => {
  expect(secretRedactor.scrub("isolation-probe-a-secret")).toBe("isolation-probe-a-secret");
  secretRedactor.register("isolation-probe-b-secret");
  expect(secretRedactor.scrub("isolation-probe-b-secret")).toBe("[vault]");
});
