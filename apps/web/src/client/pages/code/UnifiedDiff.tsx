import { useMemo } from "react";
import { PatchDiff, type FileDiffOptions } from "@pierre/diffs/react";
import { useTheme } from "@groot/shell/lib/theme";

const tint = (token: string, amount: number) =>
  `color-mix(in oklab, var(--${token}) ${amount}%, transparent)`;

const DIFF_TOKENS = `:host {
  --diffs-font-size: 12px;
  --diffs-line-height: 20px;
  --diffs-bg: transparent;
  --diffs-addition-color-override: var(--success);
  --diffs-deletion-color-override: var(--destructive);
  --diffs-bg-addition-override: ${tint("success", 10)};
  --diffs-bg-addition-number-override: ${tint("success", 10)};
  --diffs-bg-addition-emphasis-override: ${tint("success", 24)};
  --diffs-bg-deletion-override: ${tint("destructive", 10)};
  --diffs-bg-deletion-number-override: ${tint("destructive", 10)};
  --diffs-bg-deletion-emphasis-override: ${tint("destructive", 24)};
}`;

export function useBaseOptions() {
  const { resolvedTheme } = useTheme();
  return useMemo(
    () =>
      ({
        theme: { dark: "pierre-dark", light: "pierre-light" },
        themeType: resolvedTheme === "dark" ? "dark" : "light",
        diffStyle: "unified",
        overflow: "wrap",
        disableFileHeader: true,
        hunkSeparators: "line-info-basic",
        lineDiffType: "word",
        unsafeCSS: DIFF_TOKENS,
      }) satisfies FileDiffOptions<unknown, undefined>,
    [resolvedTheme],
  );
}

function withHeaders(patch: string, path: string): string {
  return /^(---|diff --git) /m.test(patch) ? patch : `--- a/${path}\n+++ b/${path}\n${patch}`;
}

export function PatchView({
  patch,
  path = "file",
  className,
}: {
  patch: string;
  path?: string;
  className?: string;
}) {
  const options = useBaseOptions();
  if (!/^@@ /m.test(patch)) {
    return (
      <p className="text-muted-foreground px-3 py-2 text-xs">
        No changes (the file already had this content).
      </p>
    );
  }
  return (
    <div className={className} data-testid="patch-diff">
      <PatchDiff patch={withHeaders(patch, path)} options={options} />
    </div>
  );
}

export const UNSHOWABLE_TEXT = {
  binary: "Binary file. Its contents are not shown.",
  tooLarge: "This file is too large to show here (over 2 MB).",
} as const;
