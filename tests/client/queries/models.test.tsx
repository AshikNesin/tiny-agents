import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { useModelMutations, useModelSettings } from "@/queries/models";
import { useBotsStore } from "@/store/bots";
import { vaultApi } from "@/lib/vault-api";
import type {
  AccountList,
  ModelsResponse,
  RolesResponse,
} from "../../../apps/web/src/shared/api/models";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const unset = { modelId: null, fallback: true };
const roles = (botDefault: string | null): RolesResponse => ({
  roles: {
    bot_default: { modelId: botDefault, fallback: botDefault === null },
    code_default: unset,
    memory_capture: unset,
    chat_title: unset,
    vision: unset,
    classifier: unset,
  },
});

let api: ReturnType<typeof fakeApi>;
let botDefault: string | null = null;
let canAnswer = false;

beforeEach(async () => {
  botDefault = null;
  canAnswer = false;
  useBotsStore.setState({ canAnswer: false, models: [], providers: [] });
  api = fakeApi();
  api.get("/models/providers", (): AccountList => ({ accounts: [], templates: [] }));
  api.get("/models/roles", () => roles(botDefault));
  api.get("/models", (): ModelsResponse => ({
    models: [],
    defaultModelId: null,
    canAnswer,
    providers: [],
  }));
  api.post("/vault/step-up", () => ({
    token: "step-up-token",
    expiresAt: Date.parse(FIXED_NOW) + 10 * 60_000,
  }));
  await vaultApi.confirmWithPassword("correct horse");
});

const settingsAndWrites = () =>
  renderHook(() => ({ settings: useModelSettings(), writes: useModelMutations() }), {
    wrapper: AppQueryProvider,
  });

describe("model settings writes", () => {
  it("setting a default model re-reads the settings and the bots' model list", async () => {
    api.put("/models/roles", () => {
      botDefault = "m1";
      canAnswer = true;
      return roles("m1");
    });
    const { result } = settingsAndWrites();
    await waitFor(() => expect(result.current.settings.status).toBe("ready"));
    expect(result.current.settings.latest?.roles.bot_default.modelId).toBeNull();

    await act(() => result.current.writes.setRoles.mutateAsync({ bot_default: "m1" }));

    await waitFor(() =>
      expect(result.current.settings.latest?.roles.bot_default.modelId).toBe("m1"),
    );
    await waitFor(() => expect(useBotsStore.getState().canAnswer).toBe(true));
  });

  it("adding a provider with its key re-reads the settings and the bots' model list", async () => {
    api.post("/models/providers", () => {
      canAnswer = true;
      return { id: "a1" };
    });
    const { result } = settingsAndWrites();
    await waitFor(() => expect(result.current.settings.status).toBe("ready"));
    expect(api.sent("GET", "/models/providers")).toHaveLength(1);

    await act(() =>
      result.current.writes.create.mutateAsync({
        kind: "anthropic",
        baseUrl: "https://api.anthropic.com",
        apiKey: "sk-ant-api-test",
      }),
    );

    await waitFor(() => expect(api.sent("GET", "/models/providers")).toHaveLength(2));
    await waitFor(() => expect(useBotsStore.getState().canAnswer).toBe(true));
  });
});
