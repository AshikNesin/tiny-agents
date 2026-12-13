import { describe, expect, it } from "vite-plus/test";
import { appEnv } from "../../../../apps/web/src/server/env";
import { pluginHarnesses, plugins } from "../../../../apps/web/src/server/plugins";
import { EMPTY_MODEL_CONFIG } from "../../../../packages/models/src/index";

const ids = (env: Record<string, string>) => plugins(appEnv(env)).map((plugin) => plugin.id);

describe("opt-in plugins", () => {
  it("leave Claude Code out until PLUGINS names it", () => {
    expect(ids({})).not.toContain("claude-code");
    expect(ids({ PLUGINS: "claude-code" })).toContain("claude-code");
  });

  it("install the Claude Code harness only when it is opted in", () => {
    const kinds = (env: Record<string, string>) =>
      pluginHarnesses({ env: appEnv(env), config: EMPTY_MODEL_CONFIG }, plugins(appEnv(env))).map(
        (harness) => harness.kind,
      );

    expect(kinds({})).toEqual([]);
    expect(kinds({ PLUGINS: " claude-code " })).toEqual(["claude-code"]);
  });

  it("name the choices when PLUGINS lists an unknown plugin", () => {
    expect(() => ids({ PLUGINS: "claude-code,codex" })).toThrow(
      'PLUGINS names "codex", which is not an opt-in plugin. Choose from: claude-code.',
    );
  });
});
