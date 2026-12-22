import { describe, expect, it } from "vite-plus/test";
import {
  checkPlugins,
  definePlugin,
  hooksOf,
  readSlot,
  slot,
  type Plugin,
} from "../../../../packages/plugin/src/index";

describe("the plugin contract", () => {
  it("accepts a list of plugins with distinct ids", () => {
    const plugins = [definePlugin({ id: "memory" }), definePlugin({ id: "house-rules" })];
    expect(checkPlugins(plugins)).toBe(plugins);
  });

  it("refuses two plugins with the same id", () => {
    expect(() =>
      checkPlugins([definePlugin({ id: "memory" }), definePlugin({ id: "memory" })]),
    ).toThrow('Two plugins share the id "memory".');
  });

  it("refuses an id that is not lowercase letters, digits and dashes", () => {
    expect(() => checkPlugins([definePlugin({ id: "Memory Plugin" })])).toThrow(
      'Plugin id "Memory Plugin" must be lowercase letters, digits and dashes.',
    );
  });

  it("refuses a plugin built for another contract", () => {
    const old: Plugin<unknown, unknown> = { id: "telegram", contract: 0 };
    expect(() => checkPlugins([old])).toThrow(
      "The telegram plugin was built for plugin contract 0, and this core runs contract 1. Update the plugin or the core.",
    );
  });

  it("names each plugin's hooks after the plugin, and skips plugins with none", () => {
    const before = () => ({ decision: "ask" as const });
    const hooks = hooksOf([
      definePlugin({ id: "memory" }),
      definePlugin({ id: "careful", tools: { before } }),
    ]);
    expect(hooks).toEqual([{ id: "careful", before }]);
  });

  it("reads what each plugin gives to a slot, in plugin order, and nothing given to another", () => {
    const Greetings = slot<string>("hello.greetings");
    const Farewells = slot<string>("hello.farewells");
    const plugins = [
      definePlugin({ id: "english", give: [Greetings.give("hello"), Farewells.give("bye")] }),
      definePlugin({ id: "quiet" }),
      definePlugin({ id: "tamil", give: [Greetings.give("vanakkam")] }),
    ];
    expect(readSlot(plugins, Greetings)).toEqual([
      { plugin: "english", value: "hello" },
      { plugin: "tamil", value: "vanakkam" },
    ]);
  });

  it("refuses a slot id that is not dotted lowercase words", () => {
    expect(() => slot("Sandbox Places")).toThrow(
      'Slot id "Sandbox Places" must be lowercase words of letters, digits and dashes, joined by dots.',
    );
  });
});
