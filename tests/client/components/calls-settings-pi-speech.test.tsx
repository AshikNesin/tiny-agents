/**
 * @vitest-environment jsdom
 */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { GrootUIProvider } from "@groot/ui/provider";
import type {
  SaveVoiceCallSettingsBody,
  VoiceCallSettingsData,
} from "../../../apps/web/src/core-plugins/calls/contract";
import { CallsSettings } from "../../../apps/web/src/core-plugins/calls/web/CallsSettings";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the pi-speech voice call settings", () => {
  it("connects a server, plays a sample in the unsaved voice and speed, and saves without a spending limit", async () => {
    const user = userEvent.setup();
    const played: string[] = [];
    vi.stubGlobal(
      "Audio",
      class {
        constructor(readonly src: string) {}
        async play() {
          played.push(this.src);
        }
      },
    );
    let data: VoiceCallSettingsData = {
      settings: {
        enabled: true,
        provider: "openai",
        providerId: null,
        voice: "marin",
        speechEagerness: "medium",
        thinkModel: "open_ai/gpt-5.4-mini",
        speechSpeed: 1,
        dailyLimitUsd: 5,
        approveByVoice: true,
      },
      accounts: [],
      deepgramKeyHint: null,
      piSpeechUrl: null,
      spentTodayUsd: 0,
      activeCall: null,
    };
    const api = fakeApi();
    api.get("/calls/settings", () => data);
    const servers: unknown[] = [];
    api.put("/calls/pi-speech-server", (req) => {
      servers.push(req.body);
      data = { ...data, piSpeechUrl: "http://127.0.0.1:8790" };
      return data;
    });
    const samples: unknown[] = [];
    api.post("/calls/pi-speech-sample", (req) => {
      samples.push(req.body);
      return { wavBase64: "UklGRg==" };
    });
    const saved: SaveVoiceCallSettingsBody[] = [];
    api.put("/calls/settings", (req) => {
      const settings = req.body as SaveVoiceCallSettingsBody;
      saved.push(settings);
      data = { ...data, settings };
      return data;
    });

    render(
      <GrootUIProvider>
        <MemoryRouter>
          <CallsSettings />
        </MemoryRouter>
      </GrootUIProvider>,
      { wrapper: AppQueryProvider },
    );
    const choose = async (field: string, option: string) => {
      await user.click(await screen.findByRole("combobox", { name: field }));
      await user.click(await screen.findByRole("option", { name: option }));
    };

    expect(await screen.findByLabelText("Daily spending limit (USD)")).toBeInTheDocument();
    await choose("Voice provider", "pi-speech (your own server)");
    expect(screen.queryByLabelText("Daily spending limit (USD)")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play sample" })).toBeDisabled();

    await user.type(screen.getByLabelText("pi-speech server"), "http://127.0.0.1:8790");
    await user.type(screen.getByLabelText("pi-speech token"), "voice-token");
    await user.click(screen.getByRole("button", { name: "Save server" }));
    await waitFor(() =>
      expect(screen.getByTestId("calls-pi-speech-status")).toHaveTextContent(
        "Connected to http://127.0.0.1:8790",
      ),
    );
    expect(servers).toEqual([{ url: "http://127.0.0.1:8790", token: "voice-token" }]);
    expect(screen.getByLabelText("pi-speech token")).toHaveValue("");

    await choose("Voice", "Masculine 2");
    await choose("Speaking speed", "1.2×");
    await user.click(screen.getByRole("button", { name: "Play sample" }));
    await waitFor(() => expect(played).toEqual(["data:audio/wav;base64,UklGRg=="]));
    expect(samples).toEqual([{ voice: "supertonic-M2", speechSpeed: 1.2 }]);

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({
      provider: "pi-speech",
      voice: "supertonic-M2",
      speechSpeed: 1.2,
    });
  });
});
