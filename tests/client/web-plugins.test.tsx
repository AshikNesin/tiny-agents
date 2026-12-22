import { Star } from "lucide-react";
import { describe, expect, it } from "vite-plus/test";
import { checkWebPlugins, defineWebPlugin } from "@tiny-agents/plugin/web";
import { pluginRoutes } from "@/App";
import { LIBRARY_NAV, libraryNav } from "@/components/shell/nav";
import { LibraryNav, Pages } from "@/lib/web-slots";

function ReadingList() {
  return <p>Reading list</p>;
}

const readingList = defineWebPlugin({
  id: "reading-list",
  give: [
    LibraryNav.give({ label: "Reading list", icon: Star, to: "/reading" }),
    Pages.give({ paths: ["/reading", "/reading/:id"], page: ReadingList }),
  ],
});

describe("a plugin's page half", () => {
  it("puts its link in the library ahead of the core's own", () => {
    expect(libraryNav([readingList]).map((item) => [item.label, item.to])).toEqual([
      ["Reading list", "/reading"],
      ["Vault", "/vault"],
    ]);
  });

  it("gets a route for each path of its page", () => {
    const routes = pluginRoutes([readingList]);
    expect(routes.map((route) => route.path)).toEqual(["/reading", "/reading/:id"]);
    expect(routes[0]!.element).toMatchObject({ type: ReadingList });
  });

  it("offers nothing from a plugin that gives nothing", () => {
    const quiet = defineWebPlugin({ id: "quiet" });
    expect(libraryNav([quiet]).map((item) => item.label)).toEqual(["Vault"]);
    expect(pluginRoutes([quiet])).toEqual([]);
  });

  it("keeps the library in the order the app ships", () => {
    expect(LIBRARY_NAV.map((item) => item.label)).toEqual([
      "Skills",
      "Memory",
      "Connections",
      "Vault",
    ]);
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
