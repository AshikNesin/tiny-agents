import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "@groot/ui/lib/utils";
import { readStored, writeStored } from "../../lib/browser-storage";

const STEP = 16;
const BIG_STEP = 64;

interface PanelLimits {
  key: string;
  side: "left" | "right";
  min: number;
  max?: number;
  keep: number;
}

const PROJECT_PANEL: PanelLimits = {
  key: "code:project-panel-width",
  side: "right",
  min: 340,
  keep: 420,
};

function readWidth(key: string): number | null {
  const stored = Number(readStored(key));
  return stored > 0 ? stored : null;
}

function saveWidth(key: string, width: number | null) {
  writeStored(key, width === null ? null : String(Math.round(width)));
}

function useStoredWidth(key: string) {
  const [width, setWidth] = useState(() => readWidth(key));
  const change = useCallback(
    (next: number | null, persist: boolean) => {
      setWidth(next);
      if (persist) saveWidth(key, next);
    },
    [key],
  );
  return [width, change] as const;
}

const THREAD_PANEL: PanelLimits = {
  key: "code:thread-panel-width",
  side: "right",
  min: 360,
  keep: 420,
};

const ARTIFACT_PANEL: PanelLimits = {
  key: "artifact-panel-width",
  side: "right",
  min: 320,
  keep: 400,
};

function SidePane({
  limits,
  id,
  label,
  className,
  testId,
  children,
}: {
  limits: PanelLimits;
  id: string;
  label: string;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const [width, setWidth] = useStoredWidth(limits.key);
  const panelRef = useRef<HTMLElement>(null);
  return (
    <>
      <PanelResizer
        limits={limits}
        label={`Resize ${label.toLowerCase()}`}
        controls={id}
        className="lg:block"
        panelRef={panelRef}
        width={width}
        onWidth={setWidth}
      />
      <aside
        ref={panelRef}
        id={id}
        aria-label={label}
        data-testid={testId}
        className={cn(
          "bg-background flex w-full min-w-0 flex-col",
          width === null ? "lg:w-[46%] lg:max-w-2xl" : "lg:w-(--side-pane-width)",
          className,
        )}
        style={
          width === null ? undefined : ({ "--side-pane-width": `${width}px` } as CSSProperties)
        }
      >
        {children}
      </aside>
    </>
  );
}

export function ProjectSidePane({ children }: { children: ReactNode }) {
  return (
    <SidePane limits={PROJECT_PANEL} id="code-project-panel" label="Project panel">
      {children}
    </SidePane>
  );
}

export function ThreadSidePane({ children }: { children: ReactNode }) {
  return (
    <SidePane limits={THREAD_PANEL} id="code-thread-panel" label="Thread panel">
      {children}
    </SidePane>
  );
}

export function ArtifactSidePane({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidePane
      limits={ARTIFACT_PANEL}
      id="artifact-panel"
      label={label}
      testId="artifact-panel"
      className="fixed inset-0 z-40 min-h-0 lg:static lg:z-auto lg:h-full lg:shrink-0"
    >
      {children}
    </SidePane>
  );
}

function PanelResizer({
  limits,
  label,
  controls,
  className,
  panelRef,
  width,
  onWidth,
}: {
  limits: PanelLimits;
  label: string;
  controls: string;
  className: string;
  panelRef: RefObject<HTMLElement | null>;
  width: number | null;
  onWidth(width: number | null, persist: boolean): void;
}) {
  const [dragging, setDragging] = useState(false);
  const { min, keep, side } = limits;
  const bounds = () => {
    const panel = panelRef.current;
    const other =
      side === "right"
        ? panel?.previousElementSibling?.previousElementSibling
        : panel?.nextElementSibling?.nextElementSibling;
    const shared = (panel?.offsetWidth ?? 0) + ((other as HTMLElement | null)?.offsetWidth ?? 0);
    const room = Math.max(min, (shared || window.innerWidth) - keep);
    const max = Math.min(limits.max ?? room, room);
    return { max, current: width ?? panel?.offsetWidth ?? min };
  };
  const clamp = (value: number, max: number) => Math.round(Math.min(max, Math.max(min, value)));
  const grow = side === "left" ? 1 : -1;
  const { max, current } = bounds();
  const now = clamp(current, max);

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const { max: limit, current: start } = bounds();
    const startX = event.clientX;
    let latest = clamp(start, limit);
    setDragging(true);
    const move = (e: globalThis.PointerEvent) => {
      latest = clamp(start + grow * (e.clientX - startX), limit);
      onWidth(latest, false);
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      setDragging(false);
      onWidth(latest, true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? BIG_STEP : STEP;
    const next =
      event.key === "ArrowLeft"
        ? now - grow * step
        : event.key === "ArrowRight"
          ? now + grow * step
          : event.key === "Home"
            ? min
            : event.key === "End"
              ? max
              : event.key === "Enter"
                ? null
                : undefined;
    if (next === undefined) return;
    event.preventDefault();
    onWidth(next === null ? null : clamp(next, max), true);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={now}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      data-dragging={dragging || undefined}
      onPointerDown={startDrag}
      onDoubleClick={() => onWidth(null, true)}
      onKeyDown={onKeyDown}
      className={cn(
        "group bg-border relative z-10 hidden w-px shrink-0 cursor-col-resize touch-none outline-none select-none before:absolute before:inset-y-0 before:-left-1.5 before:w-3 before:content-['']",
        className,
      )}
    >
      <span
        aria-hidden
        className="bg-ring pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[dragging]:opacity-100"
      />
    </div>
  );
}
