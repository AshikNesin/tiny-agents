import type { KeyStroke } from "./keys";
import { reconnectingSocket, type SocketState } from "./reconnecting-socket";
import { createRfb, type RfbClient } from "./rfb";

export type LiveViewState = SocketState;

export interface LiveViewTarget {
  url: string;
  scale?: number;
}

export interface LiveViewOptions {
  url: string | (() => Promise<string | LiveViewTarget>);
  interactive?: boolean;
  scale?: number;
  remoteResize?: boolean;
  onState?: (state: LiveViewState) => void;
  onClipboard?: (text: string) => void;
  gone?: (error: unknown) => boolean;
}

export interface LiveView {
  setInteractive(interactive: boolean): void;
  setRemoteResize(remoteResize: boolean): void;
  sendKeys(strokes: KeyStroke[]): void;
  paste(text: string): void;
  focus(): void;
  close(): void;
}

export function createLiveView(host: HTMLElement, options: LiveViewOptions): LiveView {
  let interactive = options.interactive ?? false;
  let remoteResize = options.remoteResize ?? false;
  let rfb: RfbClient | undefined;
  const target = async (): Promise<LiveViewTarget> => {
    const found = typeof options.url === "string" ? options.url : await options.url();
    return typeof found === "string" ? { url: found } : found;
  };
  const socket = reconnectingSocket<LiveViewTarget, RfbClient>(
    {
      ticket: target,
      open: async ({ url, scale }, events) => {
        const client = await createRfb(host, url, scale ?? options.scale ?? 1, { remoteResize });
        rfb = client;
        client.viewOnly = !interactive;
        client.addEventListener("connect", () => {
          events.live();
          if (interactive) client.focus({ preventScroll: true });
        });
        client.addEventListener("disconnect", () => {
          if (rfb === client) rfb = undefined;
          events.dropped();
        });
        client.addEventListener("clipboard", (event) => {
          options.onClipboard?.((event as CustomEvent<{ text: string }>).detail.text);
        });
        return client;
      },
      close: (client) => {
        if (rfb === client) rfb = undefined;
        client.disconnect();
      },
      ...(options.gone ? { gone: options.gone } : {}),
    },
    (state) => options.onState?.(state),
  );
  return {
    setInteractive(next) {
      interactive = next;
      if (!rfb) return;
      rfb.viewOnly = !next;
      if (next) rfb.focus({ preventScroll: true });
    },
    setRemoteResize(next) {
      remoteResize = next;
      if (rfb && rfb.resizeSession !== next) rfb.resizeSession = next;
    },
    sendKeys(strokes) {
      if (!rfb || !interactive) return;
      for (const stroke of strokes) rfb.sendKey(stroke.keysym, stroke.code, stroke.down);
    },
    paste(text) {
      if (rfb && interactive) rfb.clipboardPasteFrom(text);
    },
    focus: () => rfb?.focus({ preventScroll: true }),
    close: () => socket.close(),
  };
}
