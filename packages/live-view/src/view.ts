import type { KeyStroke } from "./keys";
import { reconnectingSocket, type SocketState } from "./reconnecting-socket";
import { createRfb, type RfbClient } from "./rfb";

export type LiveViewState = SocketState;

export interface LiveViewOptions {
  url: string | (() => Promise<string>);
  interactive?: boolean;
  scale?: number;
  remoteResize?: boolean;
  onState?: (state: LiveViewState) => void;
  onClipboard?: (text: string) => void;
  gone?: (error: unknown) => boolean;
}

export interface LiveView {
  setInteractive(interactive: boolean): void;
  sendKeys(strokes: KeyStroke[]): void;
  paste(text: string): void;
  focus(): void;
  close(): void;
}

export function createLiveView(host: HTMLElement, options: LiveViewOptions): LiveView {
  let interactive = options.interactive ?? false;
  let rfb: RfbClient | undefined;
  const resolveUrl =
    typeof options.url === "string" ? async () => options.url as string : options.url;
  const socket = reconnectingSocket<string, RfbClient>(
    {
      ticket: resolveUrl,
      open: async (url, events) => {
        const client = await createRfb(host, url, options.scale ?? 1, {
          remoteResize: options.remoteResize ?? false,
        });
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
