import { lazy } from "react";
import { KeyRound } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const VaultPage = lazy(() =>
  import("./web/Vault").then((module) => ({ default: module.VaultPage })),
);

export const vaultWeb = defineWebPlugin({
  id: "vault",
  give: [
    Nav.give({
      group: "library",
      label: "Vault",
      icon: KeyRound,
      to: "/vault",
      keywords: ["api key", "secret", "password", "login", "credential", "token"],
    }),
    Pages.give({
      paths: ["/vault", "/vault/new/:kind", "/vault/items/:handle", "/vault/requests/:taskId"],
      page: VaultPage,
    }),
  ],
});
