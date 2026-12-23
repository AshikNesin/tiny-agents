import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import vaultRoutes from "./server/vault.routes";

export const vaultPlugin: AppPlugin = definePlugin({
  id: "vault",
  surface: { routes: vaultRoutes },
});
