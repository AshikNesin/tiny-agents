import { describe, expect, it } from "vite-plus/test";
import { hostRelease } from "../../../apps/web/src/server/env";

describe("the release named by the host", () => {
  it("uses the running container's commit", () => {
    expect(hostRelease({ SOURCE_COMMIT: "f7d2332b4f5db0eb2e0b76f7dbcd311a589dec10" })).toBe(
      "tiny-agents@f7d2332",
    );
    expect(hostRelease({ SOURCE_COMMIT: "", SOURCE_VERSION: "0123456789" })).toBe(
      "tiny-agents@0123456",
    );
  });

  it("stays unknown when the host names no commit", () => {
    expect(hostRelease({})).toBeUndefined();
  });
});
