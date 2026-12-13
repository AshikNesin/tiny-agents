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
} from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingState, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { useConfirm } from "@groot/ui/primitives";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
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
import { LiveTab, LiveTabDot, LiveTabList } from "../../components/live/LivePageTabs";
import { readStored, writeStored } from "../../lib/browser-storage";

const MOD = isMac() ? "⌘" : "Ctrl";

type TabStatus = Record<string, TerminalConnectionState>;

const CONNECTING: ReadonlySet<TerminalConnectionState> = new Set(["connecting", "reconnecting"]);

function tabLabel(name: string): string {
  return name.replace(/^ta-term-/, "");
}

const KEYS_KEY = "tiny-agents:terminal-keys";

function readKeysOpen(): boolean {
  const stored = readStored(KEYS_KEY);
  if (stored !== null) return stored === "1";
  return !window.matchMedia?.("(max-width: 767px)").matches;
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

  const body = (() => {
    if (loadError && sessions === null) {
      return (
        <ErrorState
          title="Couldn't load the terminal"
          description={loadError}
          action={
            <Button size="sm" onClick={() => void refresh()} data-testid="terminal-retry">
              Retry
            </Button>
          }
        />
      );
    }
    if (status?.kind === "unconfigured") {
      return (
        <EmptyState
          icon={MonitorOff}
          title="Sandbox not configured"
          description={
            <span>
              The terminal runs on the sandbox. Set up the sandbox in Settings → Features.
            </span>
          }
          action={<FeaturesSettingsLink />}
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
        />
      );
    }
    if (status?.kind === "unreachable") {
      return (
        <ErrorState
          title="Sandbox unreachable"
          description={status.message ?? "The sandbox VM did not answer."}
          action={
            <Button size="sm" onClick={() => void refresh()} data-testid="terminal-retry">
              Retry
            </Button>
          }
        />
      );
    }
    if (sessions === null) return <LoadingState text="Connecting to sandbox…" />;
    if (sessions.length === 0) {
      return (
        <EmptyState
          icon={SquareTerminal}
          title="No tabs open"
          description="A tab is a shell on the sandbox VM. It keeps running when you close the app."
          action={
            <Button size="sm" onClick={() => void create()}>
              Open your first tab
            </Button>
          }
        />
      );
    }
    return (
      <div
        ref={regionRef}
        className={cn(
          "flex flex-col overflow-hidden rounded-xl bg-background ring-1 ring-border",
          fullscreen ? "fixed inset-0 z-40 rounded-none p-2 ring-0" : "md:h-[calc(100dvh-15rem)]",
        )}
        data-testid="terminal-region"
      >
        <div className="flex min-h-11 shrink-0 items-center gap-x-2 border-b px-1.5 py-1">
          <LiveTabList label="Terminal tabs" className="flex-initial">
            {sessions.map((session) => {
              const state = tabStatus[session.name] ?? "connecting";
              const connecting = CONNECTING.has(state);
              return (
                <LiveTab
                  key={session.name}
                  selected={session.name === active}
                  onSelect={() => setActive(session.name)}
                  testId={`terminal-tab-${session.name}`}
                  dot={
                    <LiveTabDot
                      className={
                        connecting
                          ? "animate-pulse bg-warning"
                          : state === "live"
                            ? "bg-success"
                            : "bg-muted-foreground/40"
                      }
                      title={connecting ? "Connecting" : state === "live" ? "Connected" : "Ended"}
                      data-testid={`terminal-tab-status-${session.name}`}
                      data-state={state}
                    />
                  }
                  label={tabLabel(session.name)}
                  meta={session.process || undefined}
                  close={{
                    label: `Close tab ${tabLabel(session.name)}`,
                    onClose: () => void removeTab(session.name),
                    testId: `terminal-close-${session.name}`,
                  }}
                />
              );
            })}
          </LiveTabList>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void create()}
            aria-label="New tab"
            title="New tab"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            data-testid="terminal-new-tab"
          >
            <Plus className="size-4" />
          </Button>
          {fullscreen && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={toggleFullscreen}
              aria-label="Exit full screen"
              title="Exit full screen"
              className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
              data-testid="terminal-exit-fullscreen"
            >
              <Minimize2 className="size-4" />
            </Button>
          )}
        </div>
        <div className="relative flex min-h-0 flex-1">
          <div className="h-[60vh] min-h-[320px] min-w-0 flex-1 overflow-hidden md:h-full md:min-h-0">
            {sessions.map((session) => (
              <TerminalView
                key={session.name}
                name={session.name}
                active={session.name === active}
                fontSize={fontSize}
                onFontSizeKey={stepFont}
                onState={(state) => onState(session.name, state)}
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
          {active && keysOpen && (
            <TerminalKeysPanel
              getControls={() => controlsRef.current.get(active ?? "")}
              onCollapse={() => {
                setKeysOpen(false);
                storeKeysOpen(false);
              }}
            />
          )}
        </div>
      </div>
    );
  })();

  const sandboxDown =
    status?.kind === "unconfigured" ||
    status?.kind === "unreachable" ||
    status?.kind === "tmux-missing";

  return (
    <PageLayout
      title="Terminal"
      description="Shells on the sandbox VM. Tabs keep running when you leave."
      maxWidth="full"
      actions={
        sandboxDown ? undefined : (
          <>
            {active && (
              <>
                <div
                  className="flex items-center rounded-lg ring-1 ring-border"
                  role="group"
                  aria-label="Font size"
                >
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => stepFont(-1)}
                    disabled={fontSize <= MIN_FONT_SIZE}
                    aria-label="Smaller text"
                    title={`Smaller text (${MOD} −)`}
                    className="text-muted-foreground hover:text-foreground"
                    data-testid="terminal-font-down"
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <button
                    type="button"
                    onClick={() => stepFont(0)}
                    title={`Reset text size (${MOD} 0)`}
                    className="min-w-7 text-center font-mono text-xs text-muted-foreground tabular-nums hover:text-foreground"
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
                    className="text-muted-foreground hover:text-foreground"
                    data-testid="terminal-font-up"
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-pressed={keysOpen}
                  aria-label={keysOpen ? "Hide keys panel" : "Show keys panel"}
                  title={keysOpen ? "Hide keys panel" : "Show keys panel"}
                  onClick={toggleKeys}
                  className="text-muted-foreground hover:text-foreground"
                  data-testid="terminal-keys-toggle"
                >
                  <Keyboard className="size-4" />
                </Button>
                {!fullscreen && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={toggleFullscreen}
                    aria-label="Full screen"
                    title="Full screen"
                    className="text-muted-foreground hover:text-foreground"
                    data-testid="terminal-fullscreen"
                  >
                    <Maximize2 className="size-4" />
                  </Button>
                )}
              </>
            )}
            <Button onClick={() => void create()} disabled={creating} data-testid="terminal-create">
              <Plus />
              New tab
            </Button>
          </>
        )
      }
    >
      {body}
    </PageLayout>
  );
}
