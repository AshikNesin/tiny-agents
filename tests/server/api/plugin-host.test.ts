import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  builtInHostImports,
  PLUGIN_HOSTS,
} from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.host";
import { hostKey } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.compile";
import { PAGE_HOST_KEYS } from "../../../apps/web/src/shared/plugin-host-keys.gen";

describe("what the app offers to plugins", () => {
  it("is everything the built-in page halves import; run `pnpm gen:plugin-host` after changing one", async () => {
    const needed = await builtInHostImports(path.resolve("apps/web/src"), PLUGIN_HOSTS[0]!);
    expect([...PAGE_HOST_KEYS]).toEqual(needed);
  });

  it("names an import by where a built-in plugin stands, and refuses one that leaves the app", () => {
    const home = { root: "/tmp/copy", standsAt: "core-plugins/memory" };
    expect(hostKey(home, "/tmp/copy/web", "./queries")).toBeNull();
    expect(hostKey(home, "/tmp/copy/web", "../../../client/lib/web-slots.ts")).toBe(
      "~/client/lib/web-slots",
    );
    expect(hostKey(home, "/tmp/copy", "../tasks/web/index.ts")).toBe("~/core-plugins/tasks/web");
    expect(hostKey(home, "/tmp/copy", "lucide-react")).toBe("lucide-react");
    expect(hostKey(home, "/tmp/copy", "../../../../../etc/passwd")).toBe(
      "outside:../../../../../etc/passwd",
    );
    expect(hostKey({ root: "/tmp/copy", standsAt: null }, "/tmp/copy", "../other/secret")).toBe(
      "outside:../other/secret",
    );
  });
});
