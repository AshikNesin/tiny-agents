import * as React from "react";

import { cn } from "./lib/utils";

const VARIANTS = {
  default: "",
  compact: "bg-background text-xs sm:text-ui",
};

type InputProps = React.ComponentProps<"input"> & { variant?: keyof typeof VARIANTS };

const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, type, variant = "default", ...props },
  ref,
) {
  return (
    <input
      type={type}
      data-slot="input"
      ref={ref}
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-3 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
});

export { Input };
