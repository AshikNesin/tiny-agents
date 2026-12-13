import { createContext, useContext, useState } from "react";
import { Globe } from "lucide-react";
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
import { Message } from "../ui/message";
import { MessageScrollerItem } from "../ui/message-scroller";

export const LiveBrowserContext = createContext<string | null>(null);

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
  const botId = useContext(LiveBrowserContext);
  if (!botId) return null;
  return <LiveBrowserCard botId={botId} />;
}

function LiveBrowserCard({ botId }: { botId: string }) {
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
    <MessageScrollerItem messageId="live-browser">
      <Message>
        <Card size="sm" className="my-2 w-full max-w-lg gap-0 py-0" data-testid="live-browser-card">
          <div className="flex items-center gap-2.5 px-3 py-2">
            <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{siteOf(status.url)}</p>
              <p
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
                aria-live="polite"
              >
                <span className={cn("size-1.5 rounded-full", connection.dot)} aria-hidden />
                {connection.label}
              </p>
            </div>
          </div>
          <div className="relative border-y bg-muted" style={{ aspectRatio: aspect }}>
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
              className="absolute inset-0 cursor-pointer outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5"
            />
          </div>
          <div className="flex justify-end gap-1.5 px-3 py-2">
            <Button size="xs" variant="outline" onClick={() => showLivePanel("browser")}>
              Open browser
            </Button>
            {status.driver !== "human" && (
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void takeControl()}
              >
                Take control
              </Button>
            )}
          </div>
        </Card>
      </Message>
    </MessageScrollerItem>
  );
}
