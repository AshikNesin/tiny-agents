import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Keyboard,
  Maximize2,
  Minimize2,
  MonitorOff,
  PackageOpen,
  Minus,
  Plus,
  SquareTerminal,
  X,
} from "lucide-react";
import { Button, EmptyState, ErrorState, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { useConfirm } from "@groot/ui/primitives";
import { closeBlockedReason } from "../../lib/terminal-api";
import {
  useDropTerminalTab,
  useTerminalTabMutations,
  useTerminalTabs,
} from "../../queries/terminal";
import type { TerminalConnectionState } from "../../lib/terminal-ws";
import { TerminalView, type TerminalControls } from "./TerminalView";
import { TerminalKeysPanel } from "./TerminalKeysPanel";
import { errorMessage } from "../../lib/errors";
import { FeaturesSettingsLink } from "../../components/FeaturesSettingsLink";
import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from "../../lib/xterm";
import { isMac } from "../../lib/platform";
import { useFullScreen } from "../../lib/live-view";
import { TAB_STRIP, TabDot } from "../../components/live/LivePageTabs";
import { SURFACE_STATE, SurfaceLoading } from "../../components/live/LivePageOffState";
import { PaneTabs } from "../../components/PaneTabs";
import { NavButton } from "../../components/shell/NavButton";
import { readStored, writeStored } from "../../lib/browser-storage";

const MOD = isMac() ? "⌘" : "Ctrl";

type TabStatus = Record<string, TerminalConnectionState>;

const tool = "text-muted-foreground hover:text-foreground";

const STATE_DOT: Record<TerminalConnectionState, string> = {
  connecting: "animate-pulse bg-info",
  reconnecting: "animate-pulse bg-warning",
  live: "bg-success",
  closed: "bg-muted-foreground/40",
};

const STATE_WORD: Record<TerminalConnectionState, string> = {
  connecting: "Connecting",
  reconnecting: "Reconnecting",
  live: "Connected",
  closed: "Ended",
};

function tabLabel(name: string): string {
  return name.replace(/^ta-term-/, "");
}

const KEYS_KEY = "tiny-agents:terminal-keys";

function readKeysOpen(): boolean {
  const stored = readStored(KEYS_KEY);
  if (stored !== null) return stored === "1";
  return Boolean(window.matchMedia?.("(max-width: 767px)").matches);
}

function storeKeysOpen(open: boolean): void {
  writeStored(KEYS_KEY, open ? "1" : "0");
}

const FONT_KEY = "tiny-agents:terminal-font-size";

function readFontSize(): number {
  const stored = Number(readStored(FONT_KEY));
  if (stored >= MIN_FONT_SIZE && stored <= MAX_FONT_SIZE) return stored;
  return DEFAULT_FONT_SIZE;
}

function storeFontSize(px: number): void {
  writeStored(FONT_KEY, String(px));
}

const LOCKED_KEYS = ["Escape"];

export function TerminalPage() {
  const tabs = useTerminalTabs();
  const { refresh } = tabs;
  const list = tabs.latest;
  const sessions = list?.sessions ?? null;
  const status = list?.status ?? null;
  const loadError = tabs.loadError;
  const dropTab = useDropTerminalTab();
  const { create: createTab, remove: closeTab } = useTerminalTabMutations();
  const [searchParams] = useSearchParams();
  const [picked, setActive] = useState<string | null>(() => searchParams.get("tab"));
  const [tabStatus, setTabStatus] = useState<TabStatus>({});
  const [creating, setCreating] = useState(false);
  const [keysOpen, setKeysOpen] = useState(readKeysOpen);
  const [fontSize, setFontSize] = useState(readFontSize);
  const confirm = useConfirm();
  const regionRef = useRef<HTMLDivElement>(null);
  const { fullscreen, toggleFullscreen } = useFullScreen(regionRef, LOCKED_KEYS, {
    fallback: "css",
  });

  const controlsRef = useRef(new Map<string, TerminalControls>());

  const sizeRef = useRef<{ cols: number; rows: number } | null>(null);

  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const names = useMemo(() => (sessions ?? []).map((s) => s.name), [sessions]);

  const active = picked !== null && names.includes(picked) ? picked : (names[0] ?? null);

  useEffect(() => {
    const listed = new Set(names);
    setTabStatus((prev) => {
      const next = Object.fromEntries(Object.entries(prev).filter(([name]) => listed.has(name)));
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [names]);

  const create = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await createTab.mutateAsync(sizeRef.current ?? undefined);
      await refresh();
      setActive(created.name);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to open a new tab"));
    } finally {
      setCreating(false);
    }
  }, [creating, refresh, createTab]);

  const removeTab = useCallback(
    async (name: string, force = false) => {
      try {
        await closeTab.mutateAsync({ name, force });
        dropTab(name);
      } catch (error) {
        const blocked = closeBlockedReason(error);
        if (blocked) {
          const running = blocked.process ?? "a process";
          const confirmed = await confirm({
            title: `${running} is running in this tab`,
            description: `Force-closing tab ${tabLabel(name)} kills it. Its history is lost with it.`,
            confirmLabel: "Force close",
            destructive: true,
          });
          if (confirmed) void removeTab(name, true);
          return;
        }
        toast.error(errorMessage(error, "Failed to close the tab"));
      }
    },
    [confirm, closeTab, dropTab],
  );

  const onState = useCallback((name: string, state: TerminalConnectionState) => {
    setTabStatus((prev) => (prev[name] === state ? prev : { ...prev, [name]: state }));
  }, []);

  const stepFont = useCallback((step: 1 | -1 | 0) => {
    setFontSize((current) => {
      const next =
        step === 0
          ? DEFAULT_FONT_SIZE
          : Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, current + step));
      storeFontSize(next);
      return next;
    });
  }, []);

  const toggleKeys = () => {
    setKeysOpen((open) => {
      storeKeysOpen(!open);
      return !open;
    });
  };

  const retry = (
    <Button size="sm" variant="outline" onClick={() => void refresh()} data-testid="terminal-retry">
      Retry
    </Button>
  );

  const off = (() => {
    if (loadError && sessions === null) {
      return (
        <ErrorState
          title="Couldn't load the terminal"
          description={loadError}
          action={retry}
          className={SURFACE_STATE}
        />
      );
    }
    if (status?.kind === "unconfigured") {
      return (
        <EmptyState
          icon={MonitorOff}
          title="Sandbox not configured"
          description="The terminal runs on the sandbox. Set it up in Features settings."
          action={<FeaturesSettingsLink />}
          className={SURFACE_STATE}
        />
      );
    }
    if (status?.kind === "tmux-missing") {
      return (
        <EmptyState
          icon={PackageOpen}
          title="tmux is not installed on the sandbox"
          description={
            <span>
              Install it on the VM:{" "}
              <code className={monoClass}>
                {status.installCommand ?? "sudo apt-get install -y tmux"}
              </code>
            </span>
          }
          className={SURFACE_STATE}
        />
      );
    }
    if (status?.kind === "unreachable") {
      return (
        <ErrorState
          title="Sandbox unreachable"
          description={status.message ?? "The sandbox VM did not answer."}
          action={retry}
          className={SURFACE_STATE}
        />
      );
    }
    if (sessions === null) return <SurfaceLoading text="Connecting to sandbox…" />;
    if (sessions.length === 0) {
      return (
        <EmptyState
          icon={SquareTerminal}
          title="No tabs open"
          description="A tab is a shell on the sandbox VM. It keeps running when you close the app."
          action={
            <Button size="sm" onClick={() => void create()} disabled={creating}>
              Open your first tab
            </Button>
          }
          className={SURFACE_STATE}
        />
      );
    }
    return null;
  })();

  const current = off === null ? active : null;
  const state = current ? (tabStatus[current] ?? "connecting") : "closed";

  return (
    <div
      ref={regionRef}
      className={cn(
        "flex flex-col overflow-hidden bg-background pb-[env(safe-area-inset-bottom)]",
        fullscreen
          ? "fixed inset-0 z-40 h-dvh pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]"
          : "h-[calc(100dvh-env(safe-area-inset-top))]",
      )}
      data-testid="terminal-region"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
        <NavButton />
        <h1 className="shrink-0 text-sm font-medium">Terminal</h1>
        {current && (
          <span
            className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
            aria-live="polite"
            data-testid="terminal-status"
          >
            <TabDot className={STATE_DOT[state]} />
            <span className="truncate max-sm:sr-only">{STATE_WORD[state]}</span>
          </span>
        )}
        {current && (
          <div className="-mr-1 ml-auto flex shrink-0 items-center gap-1">
            <div className="flex items-center" role="group" aria-label="Font size">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => stepFont(-1)}
                disabled={fontSize <= MIN_FONT_SIZE}
                aria-label="Smaller text"
                title={`Smaller text (${MOD} −)`}
                className={tool}
                data-testid="terminal-font-down"
              >
                <Minus className="size-4" />
              </Button>
              <button
                type="button"
                onClick={() => stepFont(0)}
                title={`Reset text size (${MOD} 0)`}
                className="min-w-6 text-center font-mono text-xs text-muted-foreground tabular-nums hover:text-foreground"
                data-testid="terminal-font-size"
              >
                {fontSize}
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => stepFont(1)}
                disabled={fontSize >= MAX_FONT_SIZE}
                aria-label="Larger text"
                title={`Larger text (${MOD} +)`}
                className={tool}
                data-testid="terminal-font-up"
              >
                <Plus className="size-4" />
              </Button>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-pressed={keysOpen}
              aria-label={keysOpen ? "Hide keys panel" : "Show keys panel"}
              title={keysOpen ? "Hide keys panel" : "Show keys panel"}
              onClick={toggleKeys}
              className={cn(tool, "aria-pressed:bg-muted aria-pressed:text-foreground")}
              data-testid="terminal-keys-toggle"
            >
              <Keyboard className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              title={fullscreen ? "Exit full screen" : "Full screen"}
              className={tool}
              data-testid={fullscreen ? "terminal-exit-fullscreen" : "terminal-fullscreen"}
            >
              {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
          </div>
        )}
      </header>

      {current && sessions && (
        <div className={TAB_STRIP}>
          <PaneTabs
            label="Terminal tabs"
            className="flex-initial"
            value={current}
            onChange={setActive}
            tabs={sessions.map((session) => {
              const tabState = tabStatus[session.name] ?? "connecting";
              return {
                key: session.name,
                testId: `terminal-tab-${session.name}`,
                lead: (
                  <TabDot
                    className={STATE_DOT[tabState]}
                    title={STATE_WORD[tabState]}
                    data-testid={`terminal-tab-status-${session.name}`}
                    data-state={tabState}
                  />
                ),
                label: (
                  <>
                    {tabLabel(session.name)}
                    {session.process && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        {session.process}
                      </span>
                    )}
                  </>
                ),
              };
            })}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void create()}
            disabled={creating}
            aria-label="New tab"
            title="New tab"
            className={cn(tool, "shrink-0")}
            data-testid="terminal-new-tab"
          >
            <Plus className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void removeTab(current)}
            aria-label={`Close tab ${tabLabel(current)}`}
            title={`Close tab ${tabLabel(current)}`}
            className={cn(tool, "ml-auto shrink-0")}
            data-testid={`terminal-close-${current}`}
          >
            <X className="size-4" />
          </Button>
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {off}
        {current &&
          sessions?.map((session) => (
            <TerminalView
              key={session.name}
              name={session.name}
              active={session.name === current}
              fontSize={fontSize}
              onFontSizeKey={stepFont}
              onState={(next) => onState(session.name, next)}
              onResize={(size) => {
                sizeRef.current = size;
              }}
              initialSize={sizeRef.current ?? undefined}
              onControls={(controls) => {
                const registry = controlsRef.current;
                if (controls) registry.set(session.name, controls);
                else registry.delete(session.name);
              }}
            />
          ))}
      </div>

      {current && keysOpen && (
        <TerminalKeysPanel getControls={() => controlsRef.current.get(current)} />
      )}
    </div>
  );
}
