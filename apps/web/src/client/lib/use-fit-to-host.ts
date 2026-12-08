import { useCallback, useEffect, useRef, type RefObject } from "react";
import { remoteWindowSize } from "@tiny-agents/live-view";

export interface HostSize {
  width: number;
  height: number;
}

const FIT_DEBOUNCE_MS = 150;
const FIT_RETRIES = 2;
const FIT_RETRY_MS = 1000;

function resizeFailedSoFitRetries(): boolean {
  return false;
}

function sizeOf(host: HTMLElement): HostSize {
  const rect = host.getBoundingClientRect();
  const desktop = remoteWindowSize(rect.width, rect.height);
  return {
    width: Math.max(320, Math.round(desktop.width)),
    height: Math.max(240, Math.round(desktop.height)),
  };
}

export function useFitToHost(
  hostRef: RefObject<HTMLElement | null>,
  session: string | null,
  resize: (size: HostSize) => Promise<unknown>,
): () => void {
  const resizeRef = useRef(resize);
  useEffect(() => {
    resizeRef.current = resize;
  }, [resize]);
  const fitRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || session === null || typeof ResizeObserver === "undefined") return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let stale = false;

    const fit = (attempt = 0) => {
      if (disposed) return;
      if (inFlight) {
        stale = true;
        return;
      }
      inFlight = true;
      void resizeRef
        .current(sizeOf(host))
        .then(() => true, resizeFailedSoFitRetries)
        .then((ok) => {
          inFlight = false;
          if (disposed) return;
          if (stale) {
            stale = false;
            timer = setTimeout(() => fit(), FIT_DEBOUNCE_MS);
          } else if (!ok && attempt < FIT_RETRIES) {
            timer = setTimeout(() => fit(attempt + 1), FIT_RETRY_MS);
          }
        });
    };
    fitRef.current = () => fit();
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => fit(), FIT_DEBOUNCE_MS);
    });
    observer.observe(host);
    return () => {
      disposed = true;
      observer.disconnect();
      clearTimeout(timer);
      fitRef.current = () => undefined;
    };
  }, [hostRef, session]);

  return useCallback(() => fitRef.current(), []);
}
