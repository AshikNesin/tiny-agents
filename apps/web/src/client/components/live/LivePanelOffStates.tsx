import { MonitorOff } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import type { Bot } from "../../../shared/api/bots";
import type { LiveViewKind } from "../../lib/live-view";
import type { LivePanelSurface, PanelStatus } from "./surface";

import { SURFACE_STATE } from "./LivePageOffState";

type OffProps<S extends PanelStatus> = {
  kind: LiveViewKind;
  panel: LivePanelSurface<S>;
  bot: Bot;
  status: S | null;
  mode: "vnc" | "headless" | null;
  configured: boolean;
  starting: boolean;
  guest: boolean;
  onOpen: () => void;
};

export function LivePanelOffStates<S extends PanelStatus>(props: OffProps<S>) {
  return (
    <>
      <NothingToStream {...props} />

      <NotOpen {...props} />
    </>
  );
}

function NothingToStream<S extends PanelStatus>({
  kind,
  panel,
  bot,
  status,
  mode,
  configured,
}: OffProps<S>) {
  return (
    <>
      {status && mode === "headless" && panel.headless && (
        <div className={SURFACE_STATE} data-testid={`${kind}-headless`}>
          <EmptyState
            icon={MonitorOff}
            title={panel.headless.title}
            description={panel.headless.note(bot.name, status)}
            className="h-full"
          />
        </div>
      )}
      {status && panel.setup && !configured && (
        <EmptyState
          icon={MonitorOff}
          title={panel.setup.title}
          description={<span data-testid={`${kind}-setup-hint`}>{panel.setup.hint(status)}</span>}
          className={SURFACE_STATE}
        />
      )}
    </>
  );
}

function NotOpen<S extends PanelStatus>({
  kind,
  panel,
  bot,
  status,
  mode,
  configured,
  starting,
  guest,
  onOpen,
}: OffProps<S>) {
  return (
    <>
      {configured && !mode && starting && (
        <EmptyState
          icon={panel.off.icon}
          title={status?.phase === "installing" ? panel.off.installing.title : panel.off.starting}
          description={
            status?.phase === "installing"
              ? panel.off.installing.description
              : "This takes a few seconds."
          }
          className={SURFACE_STATE}
        />
      )}
      {configured && !mode && !starting && status?.error && (
        <ErrorState
          title={panel.off.failed}
          description={
            <span className="block break-words" data-testid={`${kind}-error`}>
              {status.error}
            </span>
          }
          action={
            guest ? undefined : (
              <Button size="sm" variant="outline" onClick={onOpen} data-testid={`${kind}-open`}>
                Try again
              </Button>
            )
          }
          className={SURFACE_STATE}
        />
      )}
      {configured && !mode && !starting && !status?.error && (
        <EmptyState
          icon={panel.off.icon}
          title={panel.off.closed.title}
          description={panel.off.closed.description(bot.name)}
          action={
            guest ? undefined : (
              <Button size="sm" onClick={onOpen} data-testid={`${kind}-open`}>
                {panel.off.closed.open}
              </Button>
            )
          }
          className={SURFACE_STATE}
        />
      )}
    </>
  );
}
