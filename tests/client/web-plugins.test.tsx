import { Star } from "lucide-react";
import { describe, expect, it } from "vite-plus/test";
import { checkWebPlugins, defineWebPlugin } from "@tiny-agents/plugin/web";
import { pluginRoutes } from "@/App";
import { appNav, libraryNav, primaryNav, toolNav } from "@/components/shell/nav";
import { Nav, Pages, SettingsSections } from "@/lib/web-slots";
import { ownerSections, settingsSectionsFor } from "@/pages/settings/sections";
import { terminalWeb } from "../../apps/web/src/core-plugins/terminal/web";
import { vaultWeb } from "../../apps/web/src/core-plugins/vault/web";

function ReadingList() {
  return <p>Reading list</p>;
}

const readingList = defineWebPlugin({
  id: "reading-list",
  give: [
    Nav.give({ group: "library", label: "Reading list", icon: Star, to: "/reading" }),
    Pages.give({ paths: ["/reading", "/reading/:id"], page: ReadingList }),
  ],
});

describe("a plugin's page half", () => {
  it("puts its link in the library after the links of the plugins before it", () => {
    expect(libraryNav([vaultWeb, readingList]).map((item) => [item.label, item.to])).toEqual([
      ["Vault", "/vault"],
      ["Reading list", "/reading"],
    ]);
  });

  it("gets a route for each path of its page", () => {
    const routes = pluginRoutes([readingList]);
    expect(routes.map((route) => route.path)).toEqual(["/reading", "/reading/:id"]);
    expect(routes[0]!.element).toMatchObject({ type: ReadingList });
  });

  it("offers nothing from a plugin that gives nothing", () => {
    const quiet = defineWebPlugin({ id: "quiet" });
    expect(libraryNav([quiet])).toEqual([]);
    expect(pluginRoutes([quiet])).toEqual([]);
  });

  it("puts a link in the group it names, after the links of the plugins before it", () => {
    const sketch = defineWebPlugin({
      id: "sketch",
      give: [
        Nav.give({
          group: "tools",
          label: "Sketch",
          icon: Star,
          to: "/sketch",
          feature: "computer",
        }),
        Nav.give({ group: "primary", label: "Board", icon: Star, to: "/board" }),
      ],
    });
    expect(toolNav([terminalWeb, sketch])).toEqual([
      expect.objectContaining({ label: "Terminal", to: "/terminal", feature: "sandbox" }),
      { label: "Sketch", icon: Star, to: "/sketch", feature: "computer" },
    ]);
    expect(primaryNav([sketch]).map((item) => item.label)).toEqual(["Home", "Board"]);
    expect(libraryNav([sketch])).toEqual([]);
  });

  it("keeps the links in the order the app ships", () => {
    expect(appNav().map((item) => item.label)).toEqual([
      "Home",
      "Artifacts",
      "Terminal",
      "Computer",
      "Browser",
      "Skills",
      "Memory",
      "Connections",
      "Vault",
    ]);
  });

  it("adds a settings section last, or before the core section it names", () => {
    const section = (id: string, before?: "server") =>
      SettingsSections.give({
        id,
        label: id,
        group: "System",
        icon: Star,
        description: "What to read next.",
        card: ReadingList,
        ...(before ? { before } : {}),
      });
    const added = defineWebPlugin({
      id: "reading-list",
      give: [section("reading"), section("shelves", "server")],
    });
    const sections = ownerSections([added]);
    expect(sections.slice(-3).map((placed) => placed.id)).toEqual(["shelves", "server", "reading"]);
    expect(sections.at(-1)).toEqual({
      id: "reading",
      label: "reading",
      group: "System",
      icon: Star,
      description: "What to read next.",
      card: ReadingList,
    });
  });

  it("shows the owner every section in the order the app ships, and a guest only the account", () => {
    expect(settingsSectionsFor(false).map((section) => section.id)).toEqual([
      "account",
      "notifications",
      "models",
      "people",
      "browser",
      "sandbox",
      "features",
      "mcp",
      "plugins",
      "self-heal",
      "server",
    ]);
    expect(settingsSectionsFor(true).map((section) => section.id)).toEqual(["account"]);
  });

  it("refuses two page halves with one id", () => {
    expect(() => checkWebPlugins([readingList, defineWebPlugin({ id: "reading-list" })])).toThrow(
      'Two web plugins share the id "reading-list".',
    );
  });

  it("refuses an id that is not lowercase letters, digits and dashes", () => {
    expect(() => checkWebPlugins([defineWebPlugin({ id: "Reading List" })])).toThrow(
      'Web plugin id "Reading List" must be lowercase letters, digits and dashes.',
    );
  });
});
