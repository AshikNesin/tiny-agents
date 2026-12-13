import { PaneTabs } from "../PaneTabs";
import { useCallback, useEffect, useState } from "react";
import { Globe, Monitor } from "lucide-react";
import type { Bot } from "../../../shared/api/bots";
import type { ChatMessage } from "../../lib/chat-types";
import { browserInUse, computerInUse, useLiveLayout } from "../../lib/browser-panel";
import { showLiveEvent } from "../../lib/owner-actions";
import { useComputerStatus } from "../../queries/bots";
import { useFeatureOn } from "../../queries/options";

function usePanel(onOpen: () => void) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => {
    setOpen(true);
    onOpen();
  }, [onOpen]);
  const close = useCallback(() => setOpen(false), []);
  return { open, show, close };
}

export function useLiveViews(bot: Bot, messages: ChatMessage[]) {
  const browserActive = browserInUse(messages);
  const computerActive = computerInUse(messages);
  const [front, setFront] = useState<"browser" | "computer">("browser");
  const browser = usePanel(useCallback(() => setFront("browser"), []));
  const computer = usePanel(useCallback(() => setFront("computer"), []));
  const [layout, setLayout] = useLiveLayout();
  const computerStatus = useComputerStatus(bot.id);
  const computerConfigured = computerStatus.latest?.configured === true;
  const showBrowser = browser.open && (!computer.open || front === "browser");
  const showComputer = computer.open && (!browser.open || front === "computer");
  const hasComputer = computerConfigured || computer.open || computerActive;
  const hasBrowser = useFeatureOn("browser") || browser.open || browserActive;
  const liveAvailable = hasBrowser || hasComputer;
  const liveShown = showBrowser || showComputer;
  const liveBusy = (browserActive && !showBrowser) || (computerActive && !showComputer);
  const closeLive = () => {
    if (browser.open) browser.close();
    if (computer.open) computer.close();
  };
  const toggleLive = () => {
    if (liveShown) closeLive();
    else if (
      hasComputer &&
      (!hasBrowser || (!browserActive && (computerActive || front === "computer")))
    )
      computer.show();
    else browser.show();
  };
  const liveLabel = liveShown
    ? "Close live view"
    : browserActive
      ? `Open live view, ${bot.name} is using the browser`
      : computerActive
        ? `Open live view, ${bot.name} is using the computer`
        : "Open live view";
  const liveTabs =
    hasComputer && hasBrowser ? (
      <LiveViewTabs
        front={showComputer ? "computer" : "browser"}
        browserBusy={browserActive && !showBrowser}
        computerBusy={computerActive && !showComputer}
        onBrowser={browser.show}
        onComputer={computer.show}
      />
    ) : undefined;
  const showBrowserPanel = browser.show;
  const showComputerPanel = computer.show;
  useEffect(() => {
    const onBrowser = () => {
      setLayout("docked");
      showBrowserPanel();
    };
    const onComputer = () => {
      setLayout("docked");
      showComputerPanel();
    };
    window.addEventListener(showLiveEvent("browser"), onBrowser);
    window.addEventListener(showLiveEvent("computer"), onComputer);
    return () => {
      window.removeEventListener(showLiveEvent("browser"), onBrowser);
      window.removeEventListener(showLiveEvent("computer"), onComputer);
    };
  }, [showBrowserPanel, showComputerPanel, setLayout]);

  return {
    showBrowser,
    showComputer,
    hasComputer,
    liveAvailable,
    liveShown,
    liveBusy,
    liveLabel,
    liveTabs,
    layout,
    setLayout,
    closeLive,
    toggleLive,
  };
}

export type LiveViews = ReturnType<typeof useLiveViews>;

function LiveViewTabs({
  front,
  browserBusy,
  computerBusy,
  onBrowser,
  onComputer,
}: {
  front: "browser" | "computer";
  browserBusy: boolean;
  computerBusy: boolean;
  onBrowser: () => void;
  onComputer: () => void;
}) {
  const busyDot = (busy: boolean) =>
    busy ? (
      <>
        <span className="size-1.5 animate-pulse rounded-full bg-success" aria-hidden />
        <span className="sr-only">, in use</span>
      </>
    ) : undefined;
  return (
    <PaneTabs
      label="Live view"
      value={front}
      onChange={(key) => (key === "browser" ? onBrowser() : onComputer())}
      className="flex-none"
      tabs={[
        {
          key: "browser",
          label: <span className="@max-lg:sr-only">Browser</span>,
          lead: <Globe className="size-3.5" aria-hidden />,
          trail: busyDot(browserBusy),
          testId: "live-view-tab-browser",
        },
        {
          key: "computer",
          label: <span className="@max-lg:sr-only">Computer</span>,
          lead: <Monitor className="size-3.5" aria-hidden />,
          trail: busyDot(computerBusy),
          testId: "live-view-tab-computer",
        },
      ]}
    />
  );
}
