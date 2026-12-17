import { afterEach } from "vite-plus/test";
import { dropHeldDeletes } from "@/lib/held-delete";
import { vaultApi } from "@/lib/vault-api";

type Store = { getInitialState(): unknown; setState(state: unknown, replace: true): void };

const isStore = (value: unknown): value is Store =>
  typeof value === "function" && "getInitialState" in value && "setState" in value;

const stores = Object.values(
  import.meta.glob<Record<string, unknown>>(
    ["../../apps/web/src/client/store/*.ts", "../../packages/shell/src/store/*.ts"],
    { eager: true },
  ),
).flatMap((exports) => Object.values(exports).filter(isStore));

afterEach(() => {
  vaultApi.forgetStepUp();
  dropHeldDeletes();
  for (const store of stores) store.setState(store.getInitialState(), true);
});
