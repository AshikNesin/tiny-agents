import { createContext, useContext, useState } from "react";
import { Globe, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card } from "@groot/ui";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import type { BrowserStatus } from "../../../shared/api/live";
import { browserBotApi } from "../../lib/live-api";
import { errorMessage } from "../../lib/errors";
import { connectionOf, displayAspect, keepSize, POLL_MS } from "../../lib/live-view";
import { showLivePanel } from "../../lib/owner-actions";
import { useResource } from "../../queries/resource";
import { VncView, type VncState } from "../browser/VncView";
import { ConnectingOverlay } from "../live/live-parts";

export interface LiveBrowserFloatingState {
  botId: string;
  onDismiss: () => void;
}

export const LiveBrowserContext = createContext<LiveBrowserFloatingState | null>(null);

function siteOf(url: string | null): string {
  if (!url) return "Browser";
  try {
    return new URL(url).hostname || url;
  } catch (error) {
    if (error instanceof TypeError) return url;
    throw error;
  }
}

export function LiveBrowserSlot() {
  const live = useContext(LiveBrowserContext);
  if (!live) return null;
  return <LiveBrowserCard botId={live.botId} onDismiss={live.onDismiss} />;
}

function LiveBrowserCard({ botId, onDismiss }: { botId: string; onDismiss: () => void }) {
  const client = useQueryClient();
  const key = ["live-view", "browser", botId];
  const resource = useResource<BrowserStatus>(
    key,
    () => browserBotApi.status({ params: { id: botId } }),
    "Failed to load the browser",
    { refetchInterval: POLL_MS },
  );
  const [vncState, setVncState] = useState<VncState>("connecting");
  const [aspect, setAspect] = useState(16 / 10);
  const [busy, setBusy] = useState(false);
  const status = resource.status === "ready" ? resource.data : null;
  if (!status?.active || status.mode !== "vnc") return null;

  const connection = connectionOf(status, vncState);
  const takeControl = async () => {
    setBusy(true);
    try {
      await browserBotApi.driver({ params: { id: botId }, body: { driver: "human" } });
      client.setQueryData<BrowserStatus>(key, (s) => s && { ...s, driver: "human" });
      showLivePanel("browser");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to take control"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-sm:mx-3 max-sm:mt-2 max-sm:shrink-0 sm:pointer-events-auto sm:absolute sm:top-3 sm:right-4 sm:z-20 sm:w-64 xl:w-72">
      <Card
        size="sm"
        className="w-full gap-0 rounded-2xl py-0 shadow-md backdrop-blur-sm"
        data-testid="live-browser-card"
      >
        <div className="flex items-center gap-2 py-1.5 pr-2 pl-3">
          <Globe className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <p className="truncate text-xs font-medium">{siteOf(status.url)}</p>
            <span
              className="text-muted-foreground flex shrink-0 items-center gap-1 text-[11px]"
              aria-live="polite"
            >
              <span className={cn("size-1.5 rounded-full", connection.dot)} aria-hidden />
              {connection.label}
            </span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide browser preview"
            className="text-muted-foreground hover:bg-muted hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded-md"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <div className="bg-muted relative overflow-hidden border-y" style={{ aspectRatio: aspect }}>
          <VncView
            botId={botId}
            interactive={false}
            resize={keepSize}
            remoteResize={false}
            onDisplaySize={(size) => setAspect(displayAspect(size))}
            onState={setVncState}
          />
          {vncState !== "live" && (
            <ConnectingOverlay vncState={vncState} connecting="Connecting to the browser…" />
          )}
          <button
            type="button"
            onClick={() => showLivePanel("browser")}
            aria-label="Open browser"
            className="hover:bg-foreground/5 focus-visible:bg-foreground/5 absolute inset-0 cursor-pointer outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1.5">
          <Button size="xs" variant="outline" onClick={() => showLivePanel("browser")}>
            Open browser
          </Button>
          {status.driver !== "human" && (
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => void takeControl()}>
              Take control
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
