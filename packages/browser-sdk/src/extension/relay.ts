import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import type { TabEvent } from "./chrome";
import { readMessage } from "./message";

type Params = Record<string, unknown>;
type Request = (op: string, params?: Params) => Promise<unknown>;

interface Command {
  id: number;
  method: string;
  params?: Params;
  sessionId?: string;
}

interface TargetInfo extends Params {
  targetId: string;
}

interface Tab {
  tabId: number;
  sessionId: string;
  targetInfo: TargetInfo;
}

interface Session {
  tabId: number;
  child?: string;
  casting?: boolean;
}

export interface Relay {
  url: string;
  headers: Record<string, string>;
  receive(event: TabEvent): void;
  onClose(listener: () => void): void;
  close(): void;
}

const TOKEN_HEADER = "x-relay-token";
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const CONTEXT_ID = "default";

function presents(token: string, req: IncomingMessage): boolean {
  const given = Buffer.from(String(req.headers[TOKEN_HEADER] ?? ""));
  const wanted = Buffer.from(token);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

function readCommand(text: string): Command | undefined {
  const { id, method, params, sessionId } = readMessage(text) ?? {};
  if (typeof id !== "number" || typeof method !== "string") return undefined;
  return {
    id,
    method,
    ...(typeof params === "object" && params !== null ? { params: params as Params } : {}),
    ...(typeof sessionId === "string" ? { sessionId } : {}),
  };
}

const pausedId = (tabId: number, requestId: unknown) => `${tabId}|${String(requestId)}`;

function readPausedId(id: unknown): { tabId: number; requestId: string } {
  const text = String(id);
  const cut = text.indexOf("|");
  return { tabId: Number(text.slice(0, cut)), requestId: text.slice(cut + 1) };
}

export async function startRelay(driver: string, request: Request): Promise<Relay> {
  const token = randomBytes(32).toString("base64url");
  const http = createServer((_req, res) => res.writeHead(404).end());
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const tabs = new Map<number, Tab>();
  const sessions = new Map<string, Session>();
  const roots = new Set<string>();
  const closeListeners: (() => void)[] = [];
  let guardRoot: string | undefined;
  let client: WebSocket | undefined;
  let lastSession = 0;
  let closed = false;

  const emit = (message: Params) => {
    if (client?.readyState === WebSocket.OPEN) client.send(JSON.stringify(message));
  };

  const newSession = (kind: string) => {
    lastSession += 1;
    return `${kind}-${lastSession}`;
  };

  const tabByTarget = (targetId: unknown): Tab => {
    const tab = [...tabs.values()].find((one) => one.targetInfo.targetId === targetId);
    if (!tab) throw new Error("That tab is closed.");
    return tab;
  };

  const announce = ({ tabId, targetInfo }: Pick<Tab, "tabId" | "targetInfo">): Tab => {
    const sessionId = newSession("tab");
    const tab = {
      tabId,
      sessionId,
      targetInfo: { ...targetInfo, attached: true, browserContextId: CONTEXT_ID },
    };
    tabs.set(tabId, tab);
    sessions.set(sessionId, { tabId });
    emit({
      method: "Target.attachedToTarget",
      params: { sessionId, targetInfo: tab.targetInfo, waitingForDebugger: false },
    });
    for (const root of roots) {
      emit({
        sessionId: root,
        method: "Target.targetCreated",
        params: { targetInfo: tab.targetInfo },
      });
    }
    return tab;
  };

  const forget = (tabId: number) => {
    const tab = tabs.get(tabId);
    if (!tab) return;
    tabs.delete(tabId);
    for (const [id, session] of sessions) if (session.tabId === tabId) sessions.delete(id);
    const { targetId } = tab.targetInfo;
    emit({
      method: "Target.detachedFromTarget",
      params: { sessionId: tab.sessionId, targetId },
    });
    for (const root of roots) {
      emit({ sessionId: root, method: "Target.targetDestroyed", params: { targetId } });
    }
  };

  const refusedPopup = (tabId: number, openerId: string) => {
    const targetId = `refused-${tabId}`;
    const targetInfo = { targetId, type: "page", title: "", url: "", attached: false, openerId };
    for (const root of roots) {
      emit({ sessionId: root, method: "Target.targetCreated", params: { targetInfo } });
      emit({ sessionId: root, method: "Target.targetDestroyed", params: { targetId } });
    }
  };

  const onTabCommand = async (session: Session, { method, params = {} }: Command) => {
    if (method === "Target.getTargetInfo" && !session.child) {
      return { targetInfo: tabs.get(session.tabId)?.targetInfo };
    }
    if (method === "Page.bringToFront") return {};
    const result = await request("cdp", {
      driver,
      tabId: session.tabId,
      ...(session.child ? { sessionId: session.child } : {}),
      method,
      params,
    });
    if (method === "Page.startScreencast") session.casting = true;
    if (method === "Page.stopScreencast") session.casting = false;
    return result;
  };

  const detach = async (sessionId: string) => {
    roots.delete(sessionId);
    const session = sessions.get(sessionId);
    sessions.delete(sessionId);
    if (session?.casting) {
      await request("cdp", { driver, tabId: session.tabId, method: "Page.stopScreencast" });
    }
    return {};
  };

  const onBrowserCommand = async ({ method, params = {}, sessionId }: Command) => {
    switch (method) {
      case "Browser.getVersion":
        return request("version");
      case "Browser.setDownloadBehavior":
        return {};
      case "Target.setAutoAttach":
        return {};
      case "Target.setDiscoverTargets":
        for (const { targetInfo } of tabs.values()) {
          emit({ sessionId, method: "Target.targetCreated", params: { targetInfo } });
        }
        return {};
      case "Target.attachToBrowserTarget": {
        const root = newSession("root");
        roots.add(root);
        return { sessionId: root };
      }
      case "Target.attachToTarget": {
        const { tabId } = tabByTarget(params.targetId);
        const alias = newSession("alias");
        sessions.set(alias, { tabId });
        return { sessionId: alias };
      }
      case "Target.detachFromTarget":
        return detach(String(params.sessionId));
      case "Target.createTarget": {
        const opened = (await request("openTab", { driver, url: params.url })) as Tab;
        return { targetId: announce(opened).targetInfo.targetId };
      }
      case "Target.closeTarget":
        await request("closeTab", { driver, tabId: tabByTarget(params.targetId).tabId });
        return { success: true };
      case "Target.getTargetInfo":
        return {
          targetInfo: params.targetId
            ? tabByTarget(params.targetId).targetInfo
            : { targetId: "browser", type: "browser", title: "", url: "", attached: true },
        };
      case "Fetch.enable":
        guardRoot = sessionId;
        return request("guard", { driver, params });
      case "Fetch.continueRequest":
      case "Fetch.failRequest": {
        const { tabId, requestId } = readPausedId(params.requestId);
        return request("cdp", { driver, tabId, method, params: { ...params, requestId } });
      }
      default:
        throw new Error(`The owner's Chrome does not take ${method}.`);
    }
  };

  const onCommand = async (command: Command) => {
    const reply = {
      id: command.id,
      ...(command.sessionId ? { sessionId: command.sessionId } : {}),
    };
    try {
      const session = command.sessionId ? sessions.get(command.sessionId) : undefined;
      if (command.sessionId && !session && !roots.has(command.sessionId)) {
        throw new Error("Session closed.");
      }
      const result = await (session ? onTabCommand(session, command) : onBrowserCommand(command));
      emit({ ...reply, result: result ?? {} });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ ...reply, error: { code: -32000, message } });
    }
  };

  const onCdpEvent = (tabId: number, { method, params, sessionId }: TabEvent) => {
    if (method === "Fetch.requestPaused") {
      const paused = params as Params;
      emit({
        sessionId: guardRoot,
        method,
        params: { ...paused, requestId: pausedId(tabId, paused.requestId) },
      });
      return;
    }
    if (method === "Target.attachedToTarget") {
      const child = String((params as Params).sessionId);
      sessions.set(child, { tabId, child });
    }
    if (method === "Target.detachedFromTarget") {
      sessions.delete(String((params as Params).sessionId));
    }
    if (typeof sessionId === "string") {
      emit({ sessionId, method, params });
      return;
    }
    for (const [id, session] of sessions) {
      if (session.tabId === tabId && !session.child) emit({ sessionId: id, method, params });
    }
  };

  const relay: Omit<Relay, "url"> = {
    headers: { [TOKEN_HEADER]: token },
    receive(event) {
      if (event.event === "stopped") {
        relay.close();
        return;
      }
      if (typeof event.tabId !== "number") return;
      if (event.event === "cdp") onCdpEvent(event.tabId, event);
      if (event.event === "detached") forget(event.tabId);
      const opener = tabs.get(Number(event.opener))?.targetInfo.targetId;
      if (event.event === "popupRefused" && opener) refusedPopup(event.tabId, opener);
      if (event.event === "popup") {
        const targetInfo = event.targetInfo as TargetInfo;
        announce({
          tabId: event.tabId,
          targetInfo: { ...targetInfo, ...(opener ? { openerId: opener } : {}) },
        });
      }
    },
    onClose: (listener) => closeListeners.push(listener),
    close() {
      if (closed) return;
      closed = true;
      client?.terminate();
      sockets.close();
      http.close();
      for (const listener of closeListeners) listener();
    },
  };

  http.on("upgrade", (req, socket, head) => {
    if (client || !presents(token, req)) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      client = ws;
      ws.on("message", (data) => {
        const command = readCommand(String(data));
        if (command) void onCommand(command);
      });
      ws.on("close", relay.close);
    });
  });
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(0, "127.0.0.1", resolve);
  });
  const { port } = http.address() as AddressInfo;
  return { ...relay, url: `ws://127.0.0.1:${port}/` };
}
