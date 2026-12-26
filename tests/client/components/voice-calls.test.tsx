/**
 * @vitest-environment jsdom
 */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { useAuthStore } from "@groot/shell/store/auth";
import { AppShell } from "@/components/shell/AppShell";
import { ChatPaneHeader } from "@/components/chat-pane/ChatPaneHeader";
import type { Bot } from "../../../apps/web/src/shared/api/bots";
import type { FeaturesData } from "../../../apps/web/src/shared/api/options";
import {
  callStreams,
  type VoiceCallSettingsData,
} from "../../../apps/web/src/core-plugins/calls/contract";
import {
  deriveCallDisplayState,
  readCallAudioLevels,
  resetCallSessionForTests,
  useCallSession,
  type CallDisplayState,
} from "../../../apps/web/src/core-plugins/calls/web/call-session";
import { ApiFailure, fakeApi } from "../fakes/api";
import { streamAt } from "../fakes/sse";
import { signedInAs } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

interface FakeTrack {
  enabled: boolean;
  stopped: boolean;
  stop(): void;
}

class FakePeerConnection {
  static instances: FakePeerConnection[] = [];
  iceGatheringState = "complete";
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  closed = false;
  sentData: string[] = [];
  tracks: FakeTrack[] = [];
  ontrack: ((event: { streams: MediaStream[] }) => void) | null = null;

  constructor() {
    FakePeerConnection.instances.push(this);
  }

  addTrack(track: FakeTrack): void {
    this.tracks.push(track);
  }

  createDataChannel(_label: string) {
    return {
      readyState: "open",
      send: (data: string) => this.sentData.push(data),
      close: () => {},
    };
  }

  async createOffer() {
    return { type: "offer", sdp: "v=0\r\nclient-offer" };
  }

  async setLocalDescription(desc: { type: string; sdp: string }) {
    this.localDescription = desc;
  }

  async setRemoteDescription(desc: { type: string; sdp: string }) {
    this.remoteDescription = desc;
  }

  addEventListener() {}
  removeEventListener() {}

  close() {
    this.closed = true;
  }
}

const BOT_A: Bot = {
  id: "b1",
  name: "Atlas",
  description: "Helps with projects",
  systemPrompt: "",
  modelId: "m1",
  conversationId: "10",
  chatStartedAt: "2026-12-26T00:00:00.000Z",
  lastReadAt: null,
  lastActivityAt: "2026-12-26T00:00:00.000Z",
  lastMessagePreview: null,
  toolPermissions: {},
  skillIds: [],
  connectionIds: [],
  connectionCapabilities: [],
  memoryEnabled: true,
  autoReview: false,
  autonomy: "prepare",
  yoloByDefault: false,
  memoryCapturedThrough: null,
  pinnedAt: null,
  isDefault: true,
  browserProfile: "shared",
  browserPlace: null,
  guestIds: [],
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
};

const LIVE_STUB = {
  hasComputer: false,
  liveAvailable: false,
  liveShown: false,
  liveBusy: false,
  liveLabel: "",
  toggleLive: () => {},
};

let api: ReturnType<typeof fakeApi>;
let currentTrack: FakeTrack;

function installFakeMedia(mode: "ok" | "denied" = "ok") {
  currentTrack = {
    enabled: true,
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };
  const fakeStream = {
    getAudioTracks: () => [currentTrack],
    getTracks: () => [currentTrack],
  } as unknown as MediaStream;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => {
        if (mode === "denied") {
          throw new DOMException("Permission denied", "NotAllowedError");
        }
        return fakeStream;
      }),
    },
  });
  vi.stubGlobal("RTCPeerConnection", FakePeerConnection);
  vi.stubGlobal(
    "Audio",
    class {
      autoplay = false;
      srcObject: MediaStream | null = null;
      pause() {}
      play() {
        return Promise.resolve();
      }
    },
  );
}

function setupShellApi() {
  api = fakeApi();
  signedInAs(api, "owner");
  useAuthStore.setState({
    user: { id: 1, email: "owner@example.com", name: "Owner", isAdmin: true },
  } as never);
  api.get("/bots", () => ({ bots: [BOT_A] }));
  api.get("/models", () => ({ models: [], defaultModel: null }));
  api.get("/tasks", () => ({ tasks: [] }));
  api.get("/features", (): FeaturesData => ({
    features: {
      sandbox: false,
      browser: false,
      computer: false,
      webSearch: false,
      voice: false,
    },
    switches: [],
    plugins: [],
    sandboxPlaces: [],
    browserPlaces: [],
    botBrowserPlaces: [],
  }));
  api.get("/calls/settings", (): VoiceCallSettingsData => ({
    settings: {
      enabled: true,
      providerId: "p1",
      voice: "marin",
      speechEagerness: "medium",
      dailyLimitUsd: 5,
      approveByVoice: true,
    },
    accounts: [{ id: "p1", name: "OpenAI", status: "ok" }],
    spentTodayUsd: 0,
    activeCall: null,
  }));
}

function renderShellWithChat(initialPath = "/chats/b1") {
  return render(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route
                path="/chats/:botId"
                element={
                  <div>
                    <ChatPaneHeader
                      bot={BOT_A}
                      guest={false}
                      onEditBot={() => {}}
                      live={LIVE_STUB}
                      canReset={false}
                    />
                    <Link to="/other">Go to other page</Link>
                  </div>
                }
              />
              <Route path="/other" element={<p data-testid="other-page">Other page</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </GrootUIProvider>,
    { wrapper: AppQueryProvider },
  );
}

beforeEach(() => {
  FakePeerConnection.instances = [];
  resetCallSessionForTests();
  installFakeMedia("ok");
  setupShellApi();
});

afterEach(() => {
  resetCallSessionForTests();
  cleanup();
  vi.unstubAllGlobals();
});

describe("voice calls UI", () => {
  it("keeps the call bar and WebRTC connection alive across page navigation, toggles mute/captions, and hangs up cleanly", async () => {
    const user = userEvent.setup();
    api.post("/calls/start", () => ({
      callId: "call_1",
      botId: "b1",
      botName: "Atlas",
      answer: "v=0\r\nserver-answer",
      startedAt: Date.now(),
    }));
    const hungUp: unknown[] = [];
    api.post("/calls/hang-up", (req) => {
      hungUp.push(req.body);
      return { ended: true, callId: "call_1" };
    });

    renderShellWithChat("/chats/b1");

    const callBtn = await screen.findByRole("button", { name: "Call Atlas" });
    await user.click(callBtn);

    const bar = await screen.findByTestId("voice-call-bar");
    expect(bar).toHaveTextContent("Atlas");
    expect(FakePeerConnection.instances).toHaveLength(1);
    const pc = FakePeerConnection.instances[0]!;
    expect(pc.remoteDescription).toEqual({ type: "answer", sdp: "v=0\r\nserver-answer" });

    const stream = streamAt(callStreams.state);
    stream.send({ type: "activity", callId: "call_1", activity: "Checked calendar" });
    expect(await screen.findByTestId("voice-call-activity")).toHaveTextContent("Checked calendar");

    await user.click(screen.getByRole("link", { name: "Go to other page" }));
    expect(await screen.findByTestId("other-page")).toBeInTheDocument();
    expect(screen.getByTestId("voice-call-bar")).toBeInTheDocument();
    expect(pc.closed).toBe(false);
    expect(FakePeerConnection.instances).toHaveLength(1);

    await user.click(screen.getByTestId("voice-call-mute"));
    expect(currentTrack.enabled).toBe(false);
    await user.click(screen.getByTestId("voice-call-mute"));
    expect(currentTrack.enabled).toBe(true);

    await user.click(screen.getByTestId("voice-call-captions-toggle"));
    stream.send({
      type: "caption",
      callId: "call_1",
      line: { id: "c1", speaker: "owner", text: "What is next on my schedule?", at: Date.now() },
    });
    expect(await screen.findByTestId("voice-call-captions")).toHaveTextContent(
      "What is next on my schedule?",
    );

    await user.click(screen.getByTestId("voice-call-hangup"));
    await waitFor(() => expect(screen.queryByTestId("voice-call-bar")).not.toBeInTheDocument());
    expect(pc.closed).toBe(true);
    expect(currentTrack.stopped).toBe(true);
    expect(hungUp).toEqual([{ callId: "call_1", reason: "owner_hangup" }]);
  });

  it("turns the microphone off and ends the server's call when hung up while connecting", async () => {
    const user = userEvent.setup();
    let answer!: (value: unknown) => void;
    api.post("/calls/start", () => new Promise((resolve) => (answer = resolve)));
    const hungUp: unknown[] = [];
    api.post("/calls/hang-up", (req) => {
      hungUp.push(req.body);
      return { ended: true, callId: "call_late" };
    });
    renderShellWithChat("/chats/b1");
    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    await waitFor(() => expect(answer).toBeTypeOf("function"));

    await user.click(screen.getByTestId("voice-call-hangup"));
    expect(currentTrack.stopped).toBe(true);
    answer({
      callId: "call_late",
      botId: "b1",
      botName: "Atlas",
      answer: "v=0",
      startedAt: Date.now(),
    });

    await waitFor(() => expect(hungUp).toEqual([{ callId: "call_late", reason: "owner_hangup" }]));
    expect(screen.queryByTestId("voice-call-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("voice-call-error")).not.toBeInTheDocument();
  });

  it("shows clear errors for denied mic permission, no OpenAI account, no credit, rate limit, and already on a call", async () => {
    const user = userEvent.setup();
    installFakeMedia("denied");
    renderShellWithChat("/chats/b1");

    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    expect(await screen.findByTestId("voice-call-error")).toHaveTextContent(
      "Microphone permission was denied",
    );

    installFakeMedia("ok");
    api.post("/calls/start", () => {
      throw new ApiFailure(409, "No account", "NO_ACCOUNT");
    });
    await user.click(screen.getByRole("button", { name: "Call Atlas" }));
    expect(await screen.findByTestId("voice-call-error")).toHaveTextContent(
      "Choose an OpenAI account in Settings → Features",
    );

    api.post("/calls/start", () => {
      throw new ApiFailure(402, "Out of credit", "NO_CREDIT");
    });
    await user.click(screen.getByRole("button", { name: "Call Atlas" }));
    expect(await screen.findByTestId("voice-call-error")).toHaveTextContent(
      "Your OpenAI account is out of credit",
    );

    api.post("/calls/start", () => {
      throw new ApiFailure(429, "Too many requests", "RATE_LIMITED");
    });
    await user.click(screen.getByRole("button", { name: "Call Atlas" }));
    expect(await screen.findByTestId("voice-call-error")).toHaveTextContent(
      "OpenAI rate limited voice calls",
    );

    api.post("/calls/start", () => {
      throw new ApiFailure(409, "Already on a call", "ALREADY_ON_CALL");
    });
    await user.click(screen.getByRole("button", { name: "Call Atlas" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("End the current call?");
  });

  it("shows Standing by in standby, redials with the same mic stream keeping mute, and lets hang-up win a redial race", async () => {
    const user = userEvent.setup();
    resetCallSessionForTests({ redialBackoffMs: [10, 10] });
    api.post("/calls/start", () => ({
      callId: "call_r1",
      botId: "b1",
      botName: "Atlas",
      answer: "v=0\r\nanswer-1",
      startedAt: Date.now(),
    }));
    const redialBodies: unknown[] = [];
    api.post("/calls/redial", (req) => {
      redialBodies.push(req.body);
      return { callId: "call_r1", answer: "v=0\r\nanswer-2" };
    });
    const hungUp: unknown[] = [];
    api.post("/calls/hang-up", (req) => {
      hungUp.push(req.body);
      return { ended: true, callId: "call_r1" };
    });

    renderShellWithChat("/chats/b1");
    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    await screen.findByTestId("voice-call-bar");
    expect(readCallAudioLevels()).toEqual({ mic: 0, bot: 0 });

    await user.click(screen.getByTestId("voice-call-mute"));
    expect(currentTrack.enabled).toBe(false);

    const stream = streamAt(callStreams.state);
    stream.send({ type: "status", callId: "call_r1", status: "asleep" });
    expect(await screen.findByTestId("voice-call-activity")).toHaveTextContent("Standing by");
    expect(useCallSession.getState().displayState).toBe("standing_by");

    const getUserMediaMock = navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>;
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    stream.send({ type: "redial", callId: "call_r1", attempt: 1, reason: "wake" });
    await waitFor(() => expect(redialBodies).toHaveLength(1));
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(currentTrack.enabled).toBe(false);
    expect(currentTrack.stopped).toBe(false);
    expect(FakePeerConnection.instances).toHaveLength(2);
    expect(FakePeerConnection.instances[1]?.remoteDescription).toEqual({
      type: "answer",
      sdp: "v=0\r\nanswer-2",
    });

    const approvalCalls: unknown[] = [];
    api.post("/bots/b1/approvals/42", (req) => {
      approvalCalls.push(req.body);
      return { decided: "approved" };
    });
    stream.send({
      type: "prompt",
      callId: "call_r1",
      prompt: {
        kind: "approval",
        taskId: 42,
        title: "send mail",
        detail: "Send invoice to Sam",
        voiceAllowed: true,
      },
    });
    expect(useCallSession.getState().displayState).toBe("needs_you");
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(approvalCalls).toEqual([{ decision: "approved" }]));

    let finishSecondRedial!: (value: unknown) => void;
    api.post("/calls/redial", () => new Promise((resolve) => (finishSecondRedial = resolve)));
    stream.send({ type: "redial", callId: "call_r1", attempt: 1, reason: "dropped" });
    await waitFor(() => expect(finishSecondRedial).toBeTypeOf("function"));

    await user.click(screen.getByTestId("voice-call-hangup"));
    finishSecondRedial({ callId: "call_r1", answer: "v=0\r\nlate" });
    await waitFor(() => expect(screen.queryByTestId("voice-call-bar")).not.toBeInTheDocument());
    expect(currentTrack.stopped).toBe(true);
    expect(hungUp).toEqual([{ callId: "call_r1", reason: "owner_hangup" }]);
  });

  it("resumes an active server call after page reload via /calls/redial", async () => {
    api.get("/calls/settings", (): VoiceCallSettingsData => ({
      settings: {
        enabled: true,
        providerId: "p1",
        voice: "marin",
        speechEagerness: "medium",
        dailyLimitUsd: 5,
        approveByVoice: true,
      },
      accounts: [{ id: "p1", name: "OpenAI", status: "ok" }],
      spentTodayUsd: 0,
      activeCall: { callId: "call_reload_1", botId: "b1", botName: "Atlas" },
    }));
    const redials: unknown[] = [];
    api.post("/calls/redial", (req) => {
      redials.push(req.body);
      return { callId: "call_reload_1", answer: "v=0\r\nreloaded-answer" };
    });

    renderShellWithChat("/other");
    await waitFor(() => expect(redials).toHaveLength(1));
    expect(await screen.findByTestId("voice-call-bar")).toHaveTextContent("Atlas");
    expect(useCallSession.getState().status).toBe("live");
    const states: CallDisplayState[] = [
      deriveCallDisplayState({
        phase: "live",
        status: "live",
        prompt: null,
        activity: null,
        speaking: false,
      }),
      deriveCallDisplayState({
        phase: "live",
        status: "live",
        prompt: null,
        activity: null,
        speaking: true,
      }),
      deriveCallDisplayState({
        phase: "live",
        status: "live",
        prompt: null,
        activity: "Working…",
        speaking: false,
      }),
    ];
    expect(states).toEqual(["listening", "speaking", "working"]);
  });
});
