import { afterEach } from "vite-plus/test";
import { dropHeldDeletes } from "@/lib/held-delete";
import { dropOpenStreams } from "@/lib/sse";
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

afterEach(({ task }) => {
  const streams = dropOpenStreams();
  if (streams.length > 0 && task.result?.state !== "fail") {
    throw new Error(
      `This test left ${streams.length === 1 ? "a stream" : "streams"} subscribed for the next test in its worker: ${streams.join(", ")}. Close what subscribeSse returns, or unmount what subscribed.`,
    );
  }
  vaultApi.forgetStepUp();
  dropHeldDeletes();
  for (const store of stores) store.setState(store.getInitialState(), true);
});
