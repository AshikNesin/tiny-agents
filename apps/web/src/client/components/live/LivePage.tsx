import { useCallback, useMemo } from "react";
import { MonitorOff } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import type { ResizeBody } from "../../../shared/api/live";
import { errorMessage } from "../../lib/errors";
import { connectionOf, useLiveView } from "../../lib/live-view";
import { VncView } from "./VncView";
import { SettingsLinkedText } from "../SettingsLinkedText";
import { SettingsSectionLink } from "../SettingsSectionLink";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";
import {
  ConnectingOverlay,
  DrivingFrame,
  StatusChip,
  TakeControlLayer,
  TakeoverBanner,
} from "./live-parts";
import { LivePageActions } from "./LivePageActions";
import { OffState, SURFACE_STATE, SurfaceLoading } from "./LivePageOffState";
import { driverOf, LivePageTabs } from "./LivePageTabs";
import type { LiveSurface, PageItem, PanelStatus } from "./surface";
import { useSelectedProfile } from "./use-selected-profile";

export function LivePage<S extends PanelStatus, L, I extends PageItem>({
  surface,
}: {
  surface: LiveSurface<S, L, I>;
}) {
  const { kind, page } = surface;
  const { ticket: fetchTicket, resize: fitWindow } = page.api;
  const { selected, select } = useSelectedProfile(page.selectedKey, page.deepLink);

  const view = useLiveView<L, I>({
    kind,
    source: kind,
    load: () => page.api.list(),
    select: (list) => page.items(list).find((i) => i.profile === selected) ?? page.items(list)[0],
    replace: (list, next) =>
      page.withItems(
        list,
        page.items(list).map((i) => (i.profile === next.profile ? next : i)),
      ),
    starting: (list) => page.items(list).some((i) => i.starting),
    driver: (driver, i) => page.api.driver(i?.profile ?? "shared", driver),
    start: (i) => page.api.start(i?.profile ?? "shared"),
    reset: (i) => page.api.reset(i?.profile ?? "shared"),
    startFailed: page.startFailed,
    resetCopy: (i) => page.resetCopy(i),
  });
  const {
    status: list,
    item,
    streaming,
    humanDrives: driving,
    vncRef,
    vncState,
    setVncState,
    regionRef,
    fullscreen,
    toggleFullscreen,
    setDriver,
    start,
    reset,
    paste,
    refresh,
  } = view;
  const loadError = view.error ? errorMessage(view.error, page.loadFailed.message) : null;
  const items = list ? page.items(list) : [];
  const profile = item?.profile;
  const active = Boolean(item?.active);
  const connection = connectionOf({ mode: streaming ? "vnc" : "headless" }, vncState);
  const live = streaming && vncState === "live";

  const sendShortcut = (index: number) => {
    const shortcut = page.keys?.[index];
    if (!shortcut) return;
    vncRef.current?.sendKeys(shortcut.strokes);
    vncRef.current?.focus();
  };

  const ticket = useCallback(() => fetchTicket(profile ?? "shared"), [fetchTicket, profile]);
  const resize = useMemo(
    () => fitWindow && ((size: ResizeBody) => fitWindow(profile ?? "shared", size)),
    [fitWindow, profile],
  );

  const ready = Boolean(list && page.available(list));

  const body = (() => {
    if (loadError && !list) {
      return (
        <ErrorState
          title={page.loadFailed.title}
          description={loadError}
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          }
          className={SURFACE_STATE}
        />
      );
    }
    if (!list) return <SurfaceLoading text={page.loading} />;
    if (!page.available(list)) {
      return (
        <EmptyState
          icon={MonitorOff}
          title={page.unavailable.title}
          description={
            <span data-testid={`${kind}-page-setup`}>
              <SettingsLinkedText text={page.setupHint(list) ?? page.unavailable.hint} />
            </span>
          }
          action={<SettingsSectionLink section={page.settings} />}
          className={SURFACE_STATE}
        />
      );
    }
    return (
      <>
        {streaming && profile && (
          <VncView
            key={profile}
            ref={vncRef}
            botId={profile}
            kind={kind}
            ticket={ticket}
            resize={resize}
            interactive={driving}
            onState={setVncState}
          />
        )}
        {streaming && vncState !== "live" && (
          <ConnectingOverlay vncState={vncState} connecting={page.connecting} />
        )}
        {live && !driving && (
          <TakeControlLayer
            testId={`${kind}-page-take`}
            title={page.takeTitle}
            onTake={() => void setDriver("human")}
          />
        )}
        {live && driving && <DrivingFrame testId={`${kind}-page-driving-frame`} />}
        {page.headless && active && !streaming && (
          <EmptyState
            icon={MonitorOff}
            title={page.headless.title}
            description={page.headless.description}
            className={SURFACE_STATE}
          />
        )}
        {!active && item && (
          <OffState off={page.off} kind={kind} item={item} onOpen={() => void start()} />
        )}
      </>
    );
  })();

  return (
    <div
      ref={regionRef}
      className="flex h-dvh flex-col overflow-hidden bg-background"
      data-testid={`${kind}-region`}
    >
      <PageHeader title={page.title}>
        {ready && active && item && (
          <StatusChip
            connection={connection}
            live={live}
            yours={driving}
            driver={driverOf(item)}
            testId={`${kind}-page-status`}
            driverTestId={`${kind}-page-driver`}
          />
        )}
        {ready && item && (
          <LivePageActions
            kind={kind}
            page={page}
            profile={profile}
            streaming={streaming}
            driving={driving}
            fullscreen={fullscreen}
            onSendShortcut={sendShortcut}
            onPaste={paste}
            onToggleFullscreen={toggleFullscreen}
            onReset={() => void reset()}
            onDriver={(driver) => void setDriver(driver)}
          />
        )}
      </PageHeader>

      {ready && items.length > 0 && (
        <LivePageTabs kind={kind} page={page} items={items} profile={profile} onSelect={select} />
      )}

      {ready && page.takeover && streaming && driving && item?.takeover && (
        <TakeoverBanner
          testId={`${kind}-page-takeover`}
          asked={page.takeover.asked}
          reason={item.takeover}
          note={page.takeover.note}
        />
      )}

      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        data-testid={`${kind}-page-viewport`}
      >
        {body}
      </div>
    </div>
  );
}
