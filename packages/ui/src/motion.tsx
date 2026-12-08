import * as React from "react";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  useReducedMotion,
  type Transition,
} from "motion/react";
import * as m from "motion/react-m";

import { cn } from "./lib/utils";

export const spring = {
  moderate: {
    type: "spring",
    duration: 0.16,
    bounce: 0,
    exit: { duration: 0.12 },
  },
  slow: {
    type: "spring",
    duration: 0.24,
    bounce: 0.12,
    exit: { duration: 0.16 },
  },
} as const;

type Tier = (typeof spring)[keyof typeof spring];

const exitFallbackMs = (tier: Tier) => Math.round(tier.exit.duration * 1000) + 100;

export function useModalPresence(open: boolean, tier: Tier = spring.slow) {
  const reduceMotion = useReducedMotion() ?? false;
  const [mounted, setMounted] = React.useState(open);
  if (open && !mounted) setMounted(true);

  React.useEffect(() => {
    if (open) return;
    const id = setTimeout(() => setMounted(false), reduceMotion ? 0 : exitFallbackMs(tier));
    return () => clearTimeout(id);
  }, [open, reduceMotion, tier]);

  const transition: Transition = reduceMotion
    ? { duration: 0 }
    : open
      ? { type: tier.type, duration: tier.duration, bounce: tier.bounce }
      : { duration: tier.exit.duration, ease: [0.4, 0, 1, 1] };

  return {
    mounted,
    transition,
    onExitComplete: () => {
      if (!open) setMounted(false);
    },
  };
}

type HighlightRect = { top: number; left: number; width: number; height: number };

export function FluidHighlight({
  className,
  selector = "[data-highlighted]",
}: {
  className?: string;
  selector?: string;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [rect, setRect] = React.useState<HighlightRect | null>(null);
  const reduceMotion = useReducedMotion() ?? false;

  React.useLayoutEffect(() => {
    const container = ref.current?.parentElement;
    if (!container) return;
    const measure = () => {
      const row = container.querySelector<HTMLElement>(`:scope ${selector}`);
      if (!row || row.offsetHeight === 0) {
        setRect(null);
        return;
      }
      let top = 0;
      let left = 0;
      let el: HTMLElement | null = row;
      while (el && el !== container) {
        top += el.offsetTop;
        left += el.offsetLeft;
        el = el.offsetParent as HTMLElement | null;
      }
      const next = { top, left, width: row.offsetWidth, height: row.offsetHeight };
      setRect((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
    };
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-highlighted", "data-selected", "hidden"],
    });
    return () => observer.disconnect();
  }, [selector]);

  return (
    <LazyMotion features={domAnimation}>
      <span ref={ref} aria-hidden className="contents">
        <AnimatePresence>
          {rect && (
            <m.span
              data-slot="fluid-highlight"
              className={cn("pointer-events-none absolute -z-10 rounded-lg bg-accent", className)}
              initial={{ ...rect, opacity: 0 }}
              animate={{ ...rect, opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.06 } }}
              transition={
                reduceMotion ? { duration: 0 } : { ...spring.moderate, opacity: { duration: 0.08 } }
              }
            />
          )}
        </AnimatePresence>
      </span>
    </LazyMotion>
  );
}
