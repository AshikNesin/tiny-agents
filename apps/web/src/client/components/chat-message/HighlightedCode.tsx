import { cn } from "@groot/ui/lib/utils";
import { useHighlightedCode } from "../ui/hooks/use-highlighted-code";

export const MONO_DETAIL =
  "font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere select-text";

export function HighlightedCode({
  value,
  lang,
  className,
}: {
  value: string;
  lang: string;
  className?: string;
}) {
  const lines = useHighlightedCode(value, lang);
  return (
    <pre
      className={cn(
        "max-h-72 overflow-auto overscroll-contain [scrollbar-width:thin]",
        MONO_DETAIL,
        className,
      )}
    >
      {lines.map((line, i) => (
        <span key={i} className="block">
          {line}
        </span>
      ))}
    </pre>
  );
}
