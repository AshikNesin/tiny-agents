"use client";

import * as React from "react";
import {
  MessageScroller as MessageScrollerPrimitive,
  useMessageScroller as usePrimitiveMessageScroller,
  type MessageScrollerScrollOptions,
} from "@shadcn/react/message-scroller";
import { ArrowDownIcon } from "lucide-react";

import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";

const DEFAULT_SCROLL_EDGE_THRESHOLD = 16;
const JUMP_SETTLE_MS = 180;
const FALLBACK_FRAMES = 3;
const NAVIGATION_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

interface ScrollableEdges {
  start: boolean;
  end: boolean;
}

interface ScrollerController {
  subscribe: (listener: () => void) => () => void;
  getEdges: () => ScrollableEdges;
  setViewport: (el: HTMLDivElement | null) => void;
  setContent: (el: HTMLDivElement | null) => void;
  handleScroll: () => void;
  interruptJump: () => void;
  scrollToEnd: (options?: MessageScrollerScrollOptions) => boolean;
  scrollToStart: (options?: MessageScrollerScrollOptions) => boolean;
  scrollToMessage: (messageId: string, options?: MessageScrollerScrollOptions) => boolean;
}

const ScrollerControllerContext = React.createContext<ScrollerController | null>(null);

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)
  );
}

function activeSpacerHeight(content: HTMLElement | null): number {
  const spacer = content?.querySelector<HTMLElement>("[data-message-scroller-spacer]");
  if (!spacer || spacer.hidden) return 0;
  return spacer.offsetHeight || Number.parseFloat(spacer.style.height) || 0;
}

function hideSpacer(content: HTMLElement | null): void {
  const spacer = content?.querySelector<HTMLElement>("[data-message-scroller-spacer]");
  if (!spacer) return;
  spacer.hidden = true;
  spacer.style.height = "0px";
  spacer.style.marginTop = "";
}

function maxEndOffset(viewport: HTMLElement, content: HTMLElement | null): number {
  return Math.max(0, viewport.scrollHeight - activeSpacerHeight(content) - viewport.clientHeight);
}

function MessageScrollerInner({
  threshold,
  children,
}: {
  threshold: number;
  children: React.ReactNode;
}) {
  const primitive = usePrimitiveMessageScroller();
  const primitiveRef = React.useRef(primitive);
  primitiveRef.current = primitive;
  const thresholdRef = React.useRef(threshold);
  thresholdRef.current = threshold;

  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const edgesRef = React.useRef<ScrollableEdges>({ start: false, end: false });
  const listenersRef = React.useRef(new Set<() => void>());
  const jumpingRef = React.useRef<"start" | "end" | null>(null);
  const lastTargetRef = React.useRef(0);
  const settleTimerRef = React.useRef<number | null>(null);
  const fallbackFrameRef = React.useRef<number | null>(null);
  const syncFrameRef = React.useRef<number | null>(null);

  const emit = React.useCallback((next: ScrollableEdges) => {
    const prev = edgesRef.current;
    if (prev.start === next.start && prev.end === next.end) return;
    edgesRef.current = next;
    for (const listener of listenersRef.current) listener();
  }, []);

  const clearJumpTimers = React.useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (fallbackFrameRef.current !== null) {
      window.cancelAnimationFrame(fallbackFrameRef.current);
      fallbackFrameRef.current = null;
    }
  }, []);

  const computeEdges = React.useCallback((): ScrollableEdges => {
    const viewport = viewportRef.current;
    if (!viewport) return { start: false, end: false };
    const edge = thresholdRef.current;
    const maxTop = maxEndOffset(viewport, contentRef.current);
    const remainingEnd = maxTop - viewport.scrollTop;
    const jumping = jumpingRef.current;
    return {
      start: jumping === "start" ? false : viewport.scrollTop > edge,
      end: jumping === "end" ? false : remainingEnd > edge,
    };
  }, []);

  const sync = React.useCallback(() => {
    emit(computeEdges());
  }, [computeEdges, emit]);

  const scheduleSync = React.useCallback(() => {
    if (syncFrameRef.current !== null) return;
    syncFrameRef.current = window.requestAnimationFrame(() => {
      syncFrameRef.current = null;
      sync();
    });
  }, [sync]);

  const finishJump = React.useCallback(
    (direction: "start" | "end") => {
      const viewport = viewportRef.current;
      clearJumpTimers();
      jumpingRef.current = null;
      if (viewport) {
        if (direction === "end") {
          hideSpacer(contentRef.current);
          const target = maxEndOffset(viewport, contentRef.current);
          if (Math.abs(viewport.scrollTop - target) > 0.5) viewport.scrollTop = target;
          primitiveRef.current.scrollToEnd({ behavior: "auto" });
        } else {
          if (viewport.scrollTop > 0.5) viewport.scrollTop = 0;
          primitiveRef.current.scrollToStart({ behavior: "auto" });
        }
      }
      sync();
    },
    [clearJumpTimers, sync],
  );

  const armSettleTimer = React.useCallback(
    (direction: "start" | "end") => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        if (jumpingRef.current === direction) finishJump(direction);
      }, JUMP_SETTLE_MS);
    },
    [finishJump],
  );

  const extendJumpIfNeeded = React.useCallback(() => {
    const direction = jumpingRef.current;
    const viewport = viewportRef.current;
    if (!direction || !viewport) return;
    if (direction === "end") {
      const nextTarget = maxEndOffset(viewport, contentRef.current);
      if (nextTarget > lastTargetRef.current + 1) {
        lastTargetRef.current = nextTarget;
        viewport.scrollTo({ top: nextTarget, behavior: "smooth" });
        armSettleTimer("end");
        return;
      }
      if (nextTarget - viewport.scrollTop <= 1) {
        finishJump("end");
        return;
      }
    } else if (viewport.scrollTop <= 1) {
      finishJump("start");
      return;
    }
    armSettleTimer(direction);
  }, [armSettleTimer, finishJump]);

  const interruptJump = React.useCallback(() => {
    if (jumpingRef.current === null) return;
    clearJumpTimers();
    jumpingRef.current = null;
    sync();
  }, [clearJumpTimers, sync]);

  const runJump = React.useCallback(
    (direction: "start" | "end", options?: MessageScrollerScrollOptions): boolean => {
      const viewport = viewportRef.current;
      const behavior = options?.behavior ?? "auto";
      if (!viewport) {
        return direction === "end"
          ? primitiveRef.current.scrollToEnd(options)
          : primitiveRef.current.scrollToStart(options);
      }
      hideSpacer(contentRef.current);
      const instant = behavior === "auto" || behavior === "instant" || prefersReducedMotion();
      if (instant) {
        clearJumpTimers();
        jumpingRef.current = null;
        if (direction === "end") {
          primitiveRef.current.scrollToEnd({ behavior: "auto" });
          viewport.scrollTop = maxEndOffset(viewport, contentRef.current);
        } else {
          primitiveRef.current.scrollToStart({ behavior: "auto" });
          viewport.scrollTop = 0;
        }
        sync();
        return true;
      }

      clearJumpTimers();
      const startTop = viewport.scrollTop;
      const target = direction === "end" ? maxEndOffset(viewport, contentRef.current) : 0;
      if (Math.abs(startTop - target) <= 1) {
        finishJump(direction);
        return true;
      }

      jumpingRef.current = direction;
      lastTargetRef.current = target;
      sync();

      if (direction === "end") {
        primitiveRef.current.scrollToEnd({ behavior: "smooth" });
      } else {
        primitiveRef.current.scrollToStart({ behavior: "smooth" });
      }

      if (jumpingRef.current === direction) {
        armSettleTimer(direction);
        let remainingFrames = FALLBACK_FRAMES;
        const verifyAnimated = () => {
          fallbackFrameRef.current = null;
          if (jumpingRef.current !== direction) return;
          const current = viewportRef.current;
          if (!current) return;
          if (Math.abs(current.scrollTop - startTop) >= 0.5) return;
          remainingFrames -= 1;
          if (remainingFrames <= 0) {
            finishJump(direction);
            return;
          }
          fallbackFrameRef.current = window.requestAnimationFrame(verifyAnimated);
        };
        fallbackFrameRef.current = window.requestAnimationFrame(verifyAnimated);
      }
      return true;
    },
    [armSettleTimer, clearJumpTimers, finishJump, sync],
  );

  const handleScroll = React.useCallback(() => {
    if (jumpingRef.current !== null) extendJumpIfNeeded();
    sync();
  }, [extendJumpIfNeeded, sync]);

  const [viewportEl, setViewportState] = React.useState<HTMLDivElement | null>(null);
  const [contentEl, setContentState] = React.useState<HTMLDivElement | null>(null);

  const setViewport = React.useCallback(
    (el: HTMLDivElement | null) => {
      viewportRef.current = el;
      setViewportState(el);
      if (el) scheduleSync();
    },
    [scheduleSync],
  );

  const setContent = React.useCallback(
    (el: HTMLDivElement | null) => {
      contentRef.current = el;
      setContentState(el);
      if (el) scheduleSync();
    },
    [scheduleSync],
  );

  React.useLayoutEffect(() => {
    sync();
  }, [sync, viewportEl, contentEl]);

  React.useEffect(() => {
    if (!viewportEl && !contentEl) return;
    const onResize = () => {
      if (jumpingRef.current !== null) extendJumpIfNeeded();
      scheduleSync();
    };
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (viewportEl) resizeObserver?.observe(viewportEl);
    if (contentEl) resizeObserver?.observe(contentEl);

    const mutationObserver =
      contentEl && typeof MutationObserver !== "undefined" ? new MutationObserver(onResize) : null;
    mutationObserver?.observe(contentEl!, {
      childList: true,
      attributes: true,
      subtree: false,
      attributeFilter: ["hidden", "style"],
    });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [contentEl, extendJumpIfNeeded, scheduleSync, viewportEl]);

  React.useEffect(
    () => () => {
      clearJumpTimers();
      if (syncFrameRef.current !== null) {
        window.cancelAnimationFrame(syncFrameRef.current);
        syncFrameRef.current = null;
      }
    },
    [clearJumpTimers],
  );

  const controller = React.useMemo<ScrollerController>(
    () => ({
      subscribe: (listener) => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
      getEdges: () => edgesRef.current,
      setViewport,
      setContent,
      handleScroll,
      interruptJump,
      scrollToEnd: (options) => runJump("end", options),
      scrollToStart: (options) => runJump("start", options),
      scrollToMessage: (messageId, options) => {
        interruptJump();
        return primitiveRef.current.scrollToMessage(messageId, options);
      },
    }),
    [handleScroll, interruptJump, runJump, setContent, setViewport],
  );

  return (
    <ScrollerControllerContext.Provider value={controller}>
      {children}
    </ScrollerControllerContext.Provider>
  );
}

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null): void {
  if (typeof ref === "function") ref(value);
  else if (ref && typeof ref === "object") {
    (ref as React.MutableRefObject<T | null>).current = value;
  }
}

function MessageScrollerProvider({
  scrollEdgeThreshold = DEFAULT_SCROLL_EDGE_THRESHOLD,
  children,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Provider>) {
  return (
    <MessageScrollerPrimitive.Provider scrollEdgeThreshold={scrollEdgeThreshold} {...props}>
      <MessageScrollerInner threshold={scrollEdgeThreshold}>{children}</MessageScrollerInner>
    </MessageScrollerPrimitive.Provider>
  );
}

function MessageScroller({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Root>) {
  return (
    <MessageScrollerPrimitive.Root
      data-slot="message-scroller"
      className={cn(
        "group/message-scroller relative flex size-full min-h-0 flex-col overflow-hidden",
        className,
      )}
      {...props}
    />
  );
}

function MessageScrollerViewport({
  className,
  ref,
  onScroll,
  onWheel,
  onTouchMove,
  onKeyDown,
  onPointerDown,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Viewport>) {
  const controller = React.useContext(ScrollerControllerContext);
  const mergedRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      controller?.setViewport(node);
      assignRef(ref, node);
    },
    [controller, ref],
  );

  return (
    <MessageScrollerPrimitive.Viewport
      ref={mergedRef}
      data-slot="message-scroller-viewport"
      className={cn(
        "size-full min-h-0 min-w-0 scroll-fade-b overflow-y-auto outline-none overscroll-contain contain-content [scrollbar-gutter:stable] [scrollbar-width:thin] data-autoscrolling:[scrollbar-color:transparent_transparent] data-pending-scroll:invisible",
        className,
      )}
      onScroll={(event) => {
        controller?.handleScroll();
        onScroll?.(event);
      }}
      onWheel={(event) => {
        controller?.interruptJump();
        onWheel?.(event);
      }}
      onTouchMove={(event) => {
        controller?.interruptJump();
        onTouchMove?.(event);
      }}
      onKeyDown={(event) => {
        if (NAVIGATION_KEYS.has(event.key)) controller?.interruptJump();
        onKeyDown?.(event);
      }}
      onPointerDown={(event) => {
        const el = event.currentTarget;
        const rect = el.getBoundingClientRect();
        const onScrollbar =
          event.target === el &&
          (event.clientX >= rect.left + el.clientWidth ||
            event.clientX <= rect.left + el.clientLeft);
        if (onScrollbar) controller?.interruptJump();
        onPointerDown?.(event);
      }}
      {...props}
    />
  );
}

function MessageScrollerContent({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Content>) {
  const controller = React.useContext(ScrollerControllerContext);
  const mergedRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      controller?.setContent(node);
      assignRef(ref, node);
    },
    [controller, ref],
  );

  return (
    <MessageScrollerPrimitive.Content
      ref={mergedRef}
      data-slot="message-scroller-content"
      className={cn("flex h-max min-h-full flex-col gap-6", className)}
      {...props}
    />
  );
}

function MessageScrollerItem({
  className,
  scrollAnchor = false,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Item>) {
  return (
    <MessageScrollerPrimitive.Item
      data-slot="message-scroller-item"
      scrollAnchor={scrollAnchor}
      className={cn(
        "min-w-0 shrink-0 [contain-intrinsic-size:auto_10rem] [content-visibility:auto]",
        className,
      )}
      {...props}
    />
  );
}

type MessageScrollerButtonProps = Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  behavior?: ScrollBehavior;
  direction?: "start" | "end";
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
};

function MessageScrollerButton({
  behavior = "smooth",
  direction = "end",
  className,
  children,
  render,
  variant = "floating",
  size = "icon",
  tabIndex,
  type = "button",
  onClick,
  ...props
}: MessageScrollerButtonProps) {
  const controller = React.useContext(ScrollerControllerContext);
  const primitive = usePrimitiveMessageScroller();
  const subscribe = React.useCallback(
    (listener: () => void) => controller?.subscribe(listener) ?? (() => {}),
    [controller],
  );
  const getSnapshot = React.useCallback(() => {
    const edges = controller?.getEdges();
    if (!edges) return false;
    return direction === "start" ? edges.start : edges.end;
  }, [controller, direction]);
  const active = React.useSyncExternalStore(subscribe, getSnapshot, () => false);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!active) return;
    onClick?.(event);
    if (event.defaultPrevented) return;
    event.currentTarget.blur();
    if (controller) {
      if (direction === "start") controller.scrollToStart({ behavior });
      else controller.scrollToEnd({ behavior });
    } else if (direction === "start") {
      primitive.scrollToStart({ behavior });
    } else {
      primitive.scrollToEnd({ behavior });
    }
  };

  return (
    <div
      data-slot="message-scroller-button-rail"
      data-direction={direction}
      className={cn(
        "pointer-events-none absolute inset-x-0 z-10 flex justify-center",
        direction === "end" ? "bottom-3" : "top-3",
      )}
    >
      <div
        inert={!active}
        className={cn(
          "transition-[translate,scale,opacity] duration-200 ease-out motion-reduce:transition-none",
          active
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : cn(
                "pointer-events-none scale-95 opacity-0",
                direction === "end" ? "translate-y-2" : "-translate-y-2",
              ),
        )}
      >
        <Button
          data-slot="message-scroller-button"
          data-direction={direction}
          data-active={active ? "true" : "false"}
          variant={variant}
          size={size}
          type={type}
          tabIndex={active ? tabIndex : -1}
          render={render}
          className={className}
          onClick={handleClick}
          {...props}
        >
          {children ?? (
            <>
              <ArrowDownIcon className={direction === "start" ? "rotate-180" : undefined} />
              <span className="sr-only">
                {direction === "end" ? "Scroll to end" : "Scroll to start"}
              </span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function useMessageScroller() {
  const controller = React.useContext(ScrollerControllerContext);
  const primitive = usePrimitiveMessageScroller();
  return React.useMemo(
    () =>
      controller
        ? {
            scrollToEnd: controller.scrollToEnd,
            scrollToStart: controller.scrollToStart,
            scrollToMessage: controller.scrollToMessage,
          }
        : primitive,
    [controller, primitive],
  );
}

export {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
  useMessageScroller,
};
