import { describe, expect, it } from "vite-plus/test";
import { gateHooksOf } from "../../../../packages/agent/src/approvals";
import { createWebToolkit } from "../../../../packages/agent/src/toolkits/web";

const stub = {} as never;

describe("one declaration per tool (3.1)", () => {
  it("http_request's gate plan is the vault plan, read by the gate", () => {
    const web = createWebToolkit({ apiKey: "key", vault: stub });
    const hooks = gateHooksOf(web.extension.tools!.find((t) => t.name === "http_request")!);
    expect(typeof hooks?.plan).toBe("function");
    expect(hooks?.settled).toBeTypeOf("function");
  });
});
