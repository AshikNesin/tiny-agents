import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "./lib/utils";

export const metaLabelClass = "text-xs font-medium text-muted-foreground";

export const monoClass = "font-mono text-[0.9em]";

const titleClass = "text-sm leading-snug font-medium";
export const h1Class = "text-sm font-medium text-foreground";
export const statClass = "text-base font-medium tabular-nums";
export const displayClass = "text-xl font-medium leading-tight";

const textVariants = cva("text-foreground", {
  variants: {
    variant: {
      title: titleClass,
      body: "text-sm",
      meta: "text-xs text-muted-foreground",
      code: monoClass,
      stat: statClass,
      display: displayClass,
    },
    tone: {
      default: "",
      muted: "text-muted-foreground",
      primary: "text-primary",
      destructive: "text-destructive",
      success: "text-success",
      warning: "text-warning",
      info: "text-info",
      inverted: "text-primary-foreground",
    },
  },
  defaultVariants: { variant: "body", tone: "default" },
});

interface TextProps extends React.ComponentProps<"span">, VariantProps<typeof textVariants> {}

export function Text({ className, variant, tone, ...props }: TextProps) {
  return <span className={cn(textVariants({ variant, tone }), className)} {...props} />;
}
