import React from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ModelWarning } from "@/components/chat-pane/ChatPaneNotices";
import { useBotsStore } from "@/store/bots";
import type { ModelsResponse } from "../../../apps/web/src/shared/api/models";
import { ApiFailure, fakeApi } from "../fakes/api";

let api: ReturnType<typeof fakeApi>;

const NO_MODEL: ModelsResponse = {
  models: [],
  defaultModelId: null,
  canAnswer: false,
  providers: [],
};

function mount() {
  render(
    <MemoryRouter>
      <ModelWarning />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  api = fakeApi();
  useBotsStore.setState({
    canAnswer: false,
    modelsLoaded: false,
    modelsFailed: false,
    providers: [],
  });
});

describe("the chat's model banner", () => {
  it("says it couldn't check the models when the request fails, not that none is set up", async () => {
    let fail = true;
    api.get("/models", (): ModelsResponse => {
      if (fail) throw new ApiFailure(500, "Internal server error");
      return { ...NO_MODEL, canAnswer: true };
    });
    mount();
    await act(() => useBotsStore.getState().loadModels());

    expect(screen.getByText(/Couldn't check the models/)).toBeTruthy();
    expect(screen.queryByText(/No model is set up/)).toBeNull();

    fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByText(/Couldn't check the models/)).toBeNull();
  });

  it("says no model is set up when the check finds none", async () => {
    api.get("/models", () => NO_MODEL);
    mount();
    await act(() => useBotsStore.getState().loadModels());

    expect(screen.getByText(/No model is set up/)).toBeTruthy();
  });

  it("stays quiet while the models are still being checked", () => {
    mount();
    expect(screen.queryByText(/No model/)).toBeNull();
  });
});
