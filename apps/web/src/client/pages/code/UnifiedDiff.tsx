import { useMemo } from "react";
import { PatchDiff, type FileDiffOptions } from "@pierre/diffs/react";
import { useTheme } from "@groot/shell/lib/theme";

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
        unsafeCSS: `:host { --diffs-font-size: 12.5px; --diffs-line-height: 20px; --diffs-bg: transparent; }`,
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
