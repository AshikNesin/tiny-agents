import type { ComponentProps, ReactNode } from "react";
import { Button } from "@groot/ui/button";

const TONE = {
  quiet: "secondary",
  on: "default",
  end: "destructive-solid",
} as const satisfies Record<string, ComponentProps<typeof Button>["variant"]>;

export function RoundButton({
  label,
  tone,
  testId,
  pressed,
  expanded,
  onClick,
  children,
}: {
  label: string;
  tone: keyof typeof TONE;
  testId: string;
  pressed?: boolean;
  expanded?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={TONE[tone]}
      size="icon-round"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      title={label}
      data-testid={testId}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
