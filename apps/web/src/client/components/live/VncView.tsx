import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { remapMetaChord, type KeyStroke } from "@tiny-agents/live-view";
import { LiveView, type LiveViewHandle } from "@tiny-agents/live-view/react";
import { browserBotApi, computerBotApi } from "../../lib/live-api";
import { isMac } from "../../lib/platform";
import { ignoreClipboardRefusal, sayClipboardReadRefused } from "../../lib/clipboard";
import type { ResizeBody, VncTicket } from "../../../shared/api/live";
import { socketUrl } from "../../lib/socket-url";
import { useFitToHost } from "../../lib/use-fit-to-host";

export type VncState = "connecting" | "live" | "reconnecting";

export interface VncHandle {
  paste(): Promise<void>;
  sendKeys(strokes: KeyStroke[]): void;
  focus(): void;
}

interface VncViewProps {
  botId: string;
  ticket?: () => Promise<VncTicket>;
  kind?: "browser" | "computer";
  resize?: (size: { width: number; height: number }) => Promise<unknown>;
  remoteResize?: boolean;
  onDisplaySize?: (size: { width: number; height: number }) => void;
  interactive: boolean;
  onState: (state: VncState) => void;
}

const botVncTicket = (kind: "browser" | "computer", botId: string) =>
  (kind === "computer" ? computerBotApi : browserBotApi).vncTicket({ params: { id: botId } });

const resizeBotBrowser = (botId: string, size: ResizeBody) =>
  browserBotApi.resize({ params: { id: botId }, body: size });

const FIT_AFTER_CONNECT_MS = 300;
const PASTE_SETTLE_MS = 80;

const PASTE_CHORD = {
  key: "v",
  code: "KeyV",
  shiftKey: false,
  altKey: false,
} as const;

function copyToClipboard(text: string): void {
  void navigator.clipboard?.writeText(text).catch(ignoreClipboardRefusal);
}

export const VncView = forwardRef<VncHandle, VncViewProps>(function VncView(
  {
    botId,
    kind = "browser",
    ticket,
    resize,
    remoteResize = true,
    interactive,
    onState,
    onDisplaySize,
  },
  ref,
) {
  const ticketRef = useRef(ticket);
  useEffect(() => {
    ticketRef.current = ticket;
  }, [ticket]);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<LiveViewHandle>(null);
  const interactiveRef = useRef(interactive);
  useEffect(() => {
    interactiveRef.current = interactive;
  }, [interactive]);
  const onStateRef = useRef(onState);
  useEffect(() => {
    onStateRef.current = onState;
  }, [onState]);
  const fit = useFitToHost(hostRef, kind === "browser" ? botId : null, (size) =>
    resize ? resize(size) : resizeBotBrowser(botId, size),
  );

  const onDisplaySizeRef = useRef(onDisplaySize);
  useEffect(() => {
    onDisplaySizeRef.current = onDisplaySize;
  }, [onDisplaySize]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof MutationObserver === "undefined") return;
    const report = () => {
      const canvas = host.querySelector("canvas");
      if (canvas && canvas.width > 0 && canvas.height > 0)
        onDisplaySizeRef.current?.({ width: canvas.width, height: canvas.height });
    };
    const observer = new MutationObserver(report);
    observer.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["width", "height"],
    });
    return () => observer.disconnect();
  }, []);

  const target = useCallback(async () => {
    const found = await (ticketRef.current ? ticketRef.current() : botVncTicket(kind, botId));
    return { url: socketUrl(found.path), scale: found.scale };
  }, [botId, kind]);

  const paste = useCallback(async () => {
    const view = viewRef.current;
    if (!view) return;
    const text = await navigator.clipboard.readText();
    if (text) view.paste(text);
    await new Promise((resolve) => setTimeout(resolve, PASTE_SETTLE_MS));
    const strokes = remapMetaChord(PASTE_CHORD);
    if (strokes) view.sendKeys(strokes);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      paste,
      sendKeys: (strokes) => viewRef.current?.sendKeys(strokes),
      focus: () => viewRef.current?.focus(),
    }),
    [paste],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !isMac()) return;
    const onKey = (event: KeyboardEvent) => {
      const view = viewRef.current;
      if (!view || !interactiveRef.current) return;
      if (event.key !== "Meta" && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "keydown" || event.key === "Meta") return;
      if (event.key.toLowerCase() === "v" && !event.shiftKey) {
        void paste().catch(sayClipboardReadRefused);
        return;
      }
      const strokes = remapMetaChord(event);
      if (strokes) view.sendKeys(strokes);
    };
    host.addEventListener("keydown", onKey, true);
    host.addEventListener("keyup", onKey, true);
    return () => {
      host.removeEventListener("keydown", onKey, true);
      host.removeEventListener("keyup", onKey, true);
    };
  }, [paste]);

  return (
    <div
      ref={hostRef}
      className="bg-muted absolute inset-0"
      data-testid={kind === "computer" ? "computer-vnc" : "browser-vnc"}
    >
      <LiveView
        key={`${kind}:${botId}`}
        ref={viewRef}
        className="size-full"
        url={target}
        interactive={interactive}
        remoteResize={kind === "browser" && remoteResize}
        onClipboard={copyToClipboard}
        onState={(state) => {
          if (state === "closed") return;
          onStateRef.current(state);
          if (state === "live") setTimeout(fit, FIT_AFTER_CONNECT_MS);
        }}
      />
    </div>
  );
});
