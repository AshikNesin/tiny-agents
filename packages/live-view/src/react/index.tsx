import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { KeyStroke } from "../keys";
import {
  createLiveView,
  type LiveView as View,
  type LiveViewState,
  type LiveViewTarget,
} from "../view";

export interface LiveViewProps {
  url: string | (() => Promise<string | LiveViewTarget>);
  interactive?: boolean;
  scale?: number;
  remoteResize?: boolean;
  onState?: (state: LiveViewState) => void;
  onClipboard?: (text: string) => void;
  className?: string;
}

export interface LiveViewHandle {
  sendKeys(strokes: KeyStroke[]): void;
  paste(text: string): void;
  focus(): void;
}

export const LiveView = forwardRef<LiveViewHandle, LiveViewProps>(function LiveView(
  { url, interactive = false, scale, remoteResize = false, onState, onClipboard, className },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View | null>(null);
  const latest = useRef({ url, interactive, remoteResize, onState, onClipboard });
  useEffect(() => {
    latest.current = { url, interactive, remoteResize, onState, onClipboard };
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = createLiveView(host, {
      url: () => {
        const current = latest.current.url;
        return typeof current === "string" ? Promise.resolve(current) : current();
      },
      interactive: latest.current.interactive,
      remoteResize: latest.current.remoteResize,
      ...(scale !== undefined ? { scale } : {}),
      onState: (state) => latest.current.onState?.(state),
      onClipboard: (text) => latest.current.onClipboard?.(text),
    });
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.close();
    };
  }, [typeof url === "string" ? url : undefined, scale]);

  useEffect(() => {
    viewRef.current?.setInteractive(interactive);
  }, [interactive]);

  useEffect(() => {
    viewRef.current?.setRemoteResize(remoteResize);
  }, [remoteResize]);

  useImperativeHandle(
    ref,
    () => ({
      sendKeys: (strokes) => viewRef.current?.sendKeys(strokes),
      paste: (text) => viewRef.current?.paste(text),
      focus: () => viewRef.current?.focus(),
    }),
    [],
  );

  return <div ref={hostRef} className={className} data-testid="live-view" />;
});
