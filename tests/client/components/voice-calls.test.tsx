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
      provider: "openai",
      providerId: "p1",
      voice: "marin",
      speechEagerness: "medium",
      thinkModel: "open_ai/gpt-5.4-mini",
      speechSpeed: 1,
      dailyLimitUsd: 5,
      approveByVoice: true,
    },
    accounts: [{ id: "p1", name: "OpenAI", status: "ok" }],
    deepgramKeyHint: null,
    localVoice: { state: "ready" },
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

class FakeRelaySocket {
  static instances: FakeRelaySocket[] = [];
  readyState = 0;
  readonly url: string;
  readonly sent: ArrayBuffer[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  binaryType = "";

  constructor(url: string) {
    this.url = url;
    FakeRelaySocket.instances.push(this);
  }

  open() {
    this.readyState = 1;
    this.onopen?.();
  }

  send(data: ArrayBuffer) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
  }
}

interface FakeProcessor {
  onaudioprocess: ((event: { inputBuffer: { getChannelData(): Float32Array } }) => void) | null;
}

interface FakeSource {
  buffer: { length: number } | null;
  onended: (() => void) | null;
  stopped: boolean;
}

const chain = (target: unknown) => target;

function installRelayFakes() {
  FakeRelaySocket.instances = [];
  const sockets = FakeRelaySocket.instances;
  const processors: FakeProcessor[] = [];
  const sources: FakeSource[] = [];
  const levels = { mic: 0 };
  const context = {
    sampleRate: 48_000,
    state: "running",
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    createMediaStreamSource: () => ({ connect: chain, disconnect() {} }),
    createAnalyser: () => ({
      fftSize: 256,
      connect: chain,
      disconnect() {},
      getFloatTimeDomainData(out: Float32Array) {
        out.fill(levels.mic);
      },
    }),
    createScriptProcessor: () => {
      const node = { connect: chain, disconnect() {}, onaudioprocess: null };
      processors.push(node);
      return node;
    },
    createGain: () => ({ gain: { value: 1 }, connect: chain, disconnect() {} }),
    createBuffer: (_channels: number, length: number, sampleRate: number) => ({
      length,
      sampleRate,
      duration: length / sampleRate,
      copyToChannel() {},
    }),
    createBufferSource: () => {
      const node = {
        buffer: null,
        onended: null,
        stopped: false,
        connect: chain,
        start() {},
        stop() {
          this.stopped = true;
        },
      };
      sources.push(node);
      return node;
    },
    close: () => Promise.resolve(),
  };
  const contexts: (typeof context)[] = [];
  resetCallSessionForTests({
    createSocket: (url) => new FakeRelaySocket(url) as unknown as WebSocket,
    createContext: () => {
      contexts.push(context);
      return context as unknown as AudioContext;
    },
  });
  return { sockets, processors, sources, levels, contexts, context };
}

const DEEPGRAM_SETTINGS_DATA = (
  patch: Partial<VoiceCallSettingsData> = {},
): VoiceCallSettingsData => ({
  settings: {
    enabled: true,
    provider: "deepgram",
    providerId: null,
    voice: "flux-kit-en",
    speechEagerness: "medium",
    thinkModel: "open_ai/gpt-5.4-mini",
    speechSpeed: 1,
    dailyLimitUsd: 5,
    approveByVoice: true,
  },
  accounts: [],
  deepgramKeyHint: "dg-l…9876",
  localVoice: { state: "ready" },
  spentTodayUsd: 0,
  activeCall: null,
  ...patch,
});

describe("voice calls UI", () => {
  it("keeps the call bar and WebRTC connection alive across page navigation, toggles mute/captions, and hangs up cleanly", async () => {
    const user = userEvent.setup();
    api.post("/calls/start", () => ({
      callId: "call_1",
      botId: "b1",
      botName: "Atlas",
      answer: "v=0\r\nserver-answer",
      transport: "webrtc",
      ticket: null,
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

    await user.click(await screen.findByTestId("voice-call-hangup"));
    expect(currentTrack.stopped).toBe(true);
    answer({
      callId: "call_late",
      botId: "b1",
      botName: "Atlas",
      answer: "v=0",
      transport: "webrtc",
      ticket: null,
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
      "Set up a voice provider in Settings → Features",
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
      transport: "webrtc",
      ticket: null,
      startedAt: Date.now(),
    }));
    const redialBodies: unknown[] = [];
    api.post("/calls/redial", (req) => {
      redialBodies.push(req.body);
      return { callId: "call_r1", answer: "v=0\r\nanswer-2", transport: "webrtc", ticket: null };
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
    finishSecondRedial({
      callId: "call_r1",
      answer: "v=0\r\nlate",
      transport: "webrtc",
      ticket: null,
    });
    await waitFor(() => expect(screen.queryByTestId("voice-call-bar")).not.toBeInTheDocument());
    expect(currentTrack.stopped).toBe(true);
    expect(hungUp).toEqual([{ callId: "call_r1", reason: "owner_hangup" }]);
  });

  it("resumes an active server call after page reload via /calls/redial", async () => {
    api.get("/calls/settings", (): VoiceCallSettingsData => ({
      settings: {
        enabled: true,
        provider: "openai",
        providerId: "p1",
        voice: "marin",
        speechEagerness: "medium",
        thinkModel: "open_ai/gpt-5.4-mini",
        speechSpeed: 1,
        dailyLimitUsd: 5,
        approveByVoice: true,
      },
      accounts: [{ id: "p1", name: "OpenAI", status: "ok" }],
      deepgramKeyHint: null,
      localVoice: { state: "ready" },
      spentTodayUsd: 0,
      activeCall: {
        callId: "call_reload_1",
        botId: "b1",
        botName: "Atlas",
        transport: "webrtc",
      },
    }));
    const redials: unknown[] = [];
    api.post("/calls/redial", (req) => {
      redials.push(req.body);
      return {
        callId: "call_reload_1",
        answer: "v=0\r\nreloaded-answer",
        transport: "webrtc",
        ticket: null,
      };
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
    expect(
      deriveCallDisplayState({
        phase: "live",
        status: "redialing",
        waking: true,
        prompt: null,
        activity: null,
        speaking: false,
      }),
    ).toBe("standing_by");
  });

  it("starts on the Deepgram relay without a WebRTC offer, streams mic audio, plays what comes back, and redials with a fresh ticket", async () => {
    const user = userEvent.setup();
    installFakeMedia("ok");

    const fakes = installRelayFakes();
    const processors = fakes.processors;
    const sources = fakes.sources;

    api.get("/calls/settings", () => DEEPGRAM_SETTINGS_DATA());
    const startBodies: unknown[] = [];
    api.post("/calls/start", (req) => {
      startBodies.push(req.body);
      return {
        callId: "call_d1",
        botId: "b1",
        botName: "Atlas",
        answer: "",
        transport: "ws",
        ticket: "tkt_1",
        startedAt: Date.now(),
      };
    });
    const redialBodies: unknown[] = [];
    api.post("/calls/redial", (req) => {
      redialBodies.push(req.body);
      return { callId: "call_d1", answer: "", transport: "ws", ticket: "tkt_2" };
    });
    const hungUp: unknown[] = [];
    api.post("/calls/hang-up", (req) => {
      hungUp.push(req.body);
      return { ended: true, callId: "call_d1" };
    });

    renderShellWithChat("/chats/b1");
    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    await waitFor(() => expect(fakes.sockets).toHaveLength(1));
    expect(startBodies).toEqual([{ botId: "b1" }]);
    expect(FakePeerConnection.instances).toHaveLength(0);
    const first = fakes.sockets[0]!;
    expect(first.url).toMatch(/^ws:\/\/localhost(:\d+)?\/api\/v1\/calls\/ws\?ticket=tkt_1$/);
    await screen.findByTestId("voice-call-bar");
    expect(useCallSession.getState()).toMatchObject({
      phase: "live",
      callId: "call_d1",
      status: "live",
    });

    first.open();
    const loud = new Float32Array(4096).fill(0.5);
    processors[0]!.onaudioprocess?.({ inputBuffer: { getChannelData: () => loud } });
    expect(first.sent).toHaveLength(1);
    expect(first.sent[0]!.byteLength).toBe(2048 * 2);
    expect(Array.from(new Int16Array(first.sent[0]!).slice(0, 3))).toEqual([16384, 16384, 16384]);

    await user.click(screen.getByTestId("voice-call-mute"));
    processors[0]!.onaudioprocess?.({ inputBuffer: { getChannelData: () => loud } });
    expect(first.sent).toHaveLength(1);
    await user.click(screen.getByTestId("voice-call-mute"));

    first.onmessage?.({ data: new ArrayBuffer(2048) });
    expect(sources).toHaveLength(1);
    expect(sources[0]!.buffer?.length).toBe(1024);
    first.onmessage?.({ data: '{"type":"userStartedSpeaking"}' });
    expect(sources[0]!.stopped).toBe(true);

    first.onclose?.();
    await waitFor(() => expect(redialBodies).toEqual([{ callId: "call_d1" }]));
    await waitFor(() => expect(FakeRelaySocket.instances).toHaveLength(2));
    expect(fakes.sockets[1]!.url).toMatch(/ticket=tkt_2$/);
    expect(useCallSession.getState().status).toBe("live");

    await user.click(screen.getByTestId("voice-call-hangup"));
    await waitFor(() => expect(hungUp).toEqual([{ callId: "call_d1", reason: "owner_hangup" }]));
    expect(fakes.sockets[1]!.readyState).toBe(3);
    expect(currentTrack.stopped).toBe(true);
  });

  it("wakes a sleeping Deepgram line when the owner speaks, feeding it the words said during reconnect", async () => {
    const user = userEvent.setup();
    installFakeMedia("ok");
    const fakes = installRelayFakes();
    api.get("/calls/settings", () => DEEPGRAM_SETTINGS_DATA());
    api.post("/calls/start", () => ({
      callId: "call_w1",
      botId: "b1",
      botName: "Atlas",
      answer: "",
      transport: "ws",
      ticket: "tkt_1",
      startedAt: Date.now(),
    }));
    const redialBodies: unknown[] = [];
    let finishWake!: (value: unknown) => void;
    api.post("/calls/redial", (req) => {
      redialBodies.push(req.body);
      return new Promise((resolve) => (finishWake = resolve));
    });
    api.post("/calls/hang-up", () => ({ ended: true, callId: "call_w1" }));

    renderShellWithChat("/chats/b1");
    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    await waitFor(() => expect(fakes.sockets).toHaveLength(1));
    fakes.sockets[0]!.open();
    const stream = streamAt(callStreams.state);

    stream.send({ type: "status", callId: "call_w1", status: "asleep" });
    await waitFor(() => expect(useCallSession.getState().status).toBe("asleep"));
    expect(await screen.findByTestId("voice-call-activity")).toHaveTextContent("Standing by");

    const loud = new Float32Array(4096).fill(0.5);
    fakes.processors[0]!.onaudioprocess?.({ inputBuffer: { getChannelData: () => loud } });
    expect(fakes.sockets[0]!.sent).toHaveLength(0);

    fakes.levels.mic = 0.3;
    fakes.processors[0]!.onaudioprocess?.({ inputBuffer: { getChannelData: () => loud } });
    await waitFor(() => expect(redialBodies).toEqual([{ callId: "call_w1", reason: "wake" }]));
    expect(useCallSession.getState().status).toBe("redialing");
    expect(useCallSession.getState().displayState).toBe("standing_by");
    expect(await screen.findByTestId("voice-call-activity")).toHaveTextContent("Standing by");
    finishWake({ callId: "call_w1", answer: "", transport: "ws", ticket: "tkt_2" });
    await waitFor(() => expect(fakes.sockets).toHaveLength(2));
    expect(fakes.sockets[1]!.url).toMatch(/ticket=tkt_2$/);
    expect(fakes.sockets[1]!.sent).toHaveLength(0);
    fakes.processors.at(-1)!.onaudioprocess?.({ inputBuffer: { getChannelData: () => loud } });
    expect(fakes.sockets[1]!.sent).toHaveLength(0);
    fakes.sockets[1]!.open();
    expect(fakes.sockets[1]!.sent.length).toBeGreaterThan(0);
    await waitFor(() => expect(useCallSession.getState().status).toBe("live"));

    await user.click(screen.getByTestId("voice-call-hangup"));
  });

  it("connects a relay call while the browser holds audio back, starts it on the next tap, and keeps the screen on", async () => {
    const user = userEvent.setup();
    const { sockets, context } = installRelayFakes();
    context.state = "suspended";
    let resumes = 0;
    context.resume = () => {
      resumes += 1;
      return new Promise(() => {});
    };
    const locks: string[] = [];
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async (kind: string) => {
          locks.push(`hold ${kind}`);
          return { release: async () => void locks.push("release") };
        },
      },
    });
    api.get("/calls/settings", () => DEEPGRAM_SETTINGS_DATA());
    api.post("/calls/start", () => ({
      callId: "call_s1",
      botId: "b1",
      botName: "Atlas",
      answer: "",
      transport: "ws",
      ticket: "tkt_1",
      startedAt: Date.now(),
    }));
    api.post("/calls/hang-up", () => ({ ended: true, callId: "call_s1" }));

    renderShellWithChat("/chats/b1");
    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    await waitFor(() => expect(useCallSession.getState().status).toBe("live"));
    expect(sockets).toHaveLength(1);
    await waitFor(() => expect(locks).toEqual(["hold screen"]));

    const before = resumes;
    await user.click(screen.getByRole("link", { name: "Go to other page" }));
    expect(resumes).toBeGreaterThan(before);

    await user.click(screen.getByTestId("voice-call-hangup"));
    await waitFor(() => expect(locks).toEqual(["hold screen", "release"]));
    const after = resumes;
    await user.click(document.body);
    expect(resumes).toBe(after);
    Reflect.deleteProperty(navigator, "wakeLock");
  });

  it("switches from another call on a relay provider without a WebRTC offer", async () => {
    const user = userEvent.setup();
    const { sockets } = installRelayFakes();
    api.get("/calls/settings", () => DEEPGRAM_SETTINGS_DATA());
    api.post("/calls/start", () => {
      throw new ApiFailure(409, "Already on a call", "ALREADY_ON_CALL");
    });
    renderShellWithChat("/chats/b1");
    await user.click(await screen.findByRole("button", { name: "Call Atlas" }));
    await screen.findByRole("dialog");

    const bodies: unknown[] = [];
    api.post("/calls/start", (req) => {
      bodies.push(req.body);
      return {
        callId: "call_x2",
        botId: "b1",
        botName: "Atlas",
        answer: "",
        transport: "ws",
        ticket: "tkt_x",
        startedAt: Date.now(),
      };
    });
    await user.click(screen.getByRole("button", { name: "Switch call" }));
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(bodies).toEqual([{ botId: "b1", replaceCurrent: true }]);
    expect(FakePeerConnection.instances).toHaveLength(0);
    await waitFor(() => expect(useCallSession.getState().status).toBe("live"));
  });
});
