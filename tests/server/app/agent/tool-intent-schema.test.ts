import { describe, expect, it } from "vite-plus/test";
import type { Capability } from "../../../../packages/agent/src/capabilities";
import { createSandboxToolkit } from "../../../../packages/agent/src/toolkits/sandbox";
import { createToolsCapability } from "../../../../packages/agent/src/tools-primitive";

type Schema = {
  properties?: Record<string, { type?: string; description?: string }>;
  required?: string[];
};

function parameters(capability: Capability, name: string): Schema {
  const tool = capability.extension.tools?.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`${name} is not in ${capability.id}`);
  return tool.parameters as Schema;
}

describe("tools that run code ask the model for a plain intent", () => {
  it.each([
    [createSandboxToolkit(), "exec"],
    [createToolsCapability(), "codemode"],
  ])("%#: %s has an optional intent string, first, described for the owner", (capability, name) => {
    const schema = parameters(capability, name);
    expect(Object.keys(schema.properties ?? {})[0]).toBe("intent");
    expect(schema.properties?.intent).toMatchObject({ type: "string" });
    expect(schema.properties?.intent?.description).toMatch(/plain words/);
    expect(schema.required ?? []).not.toContain("intent");
  });

  it("keeps the tool's own required arguments", () => {
    expect(parameters(createSandboxToolkit(), "exec").required).toContain("command");
    expect(parameters(createToolsCapability(), "codemode").required).toContain("code");
  });

  it("leaves tools that do not run code alone", () => {
    expect(parameters(createSandboxToolkit(), "write_file").properties?.intent).toBeUndefined();
  });
});
