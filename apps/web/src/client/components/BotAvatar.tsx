import { cn } from "@groot/ui/lib/utils";

interface BotAvatarProps {
  name: string;
  className?: string;
}

function hueOf(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 360;
  return hash;
}

export function BotAvatar({ name, className }: BotAvatarProps) {
  const tint = `oklch(0.66 0.15 ${hueOf(name)})`;
  const initial = [...name.trim()][0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden
      data-slot="bot-avatar"
      style={{
        backgroundColor: `color-mix(in oklab, ${tint} 20%, transparent)`,
        color: `color-mix(in oklab, ${tint} 65%, var(--foreground))`,
        containerType: "size",
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[28%] font-medium select-none",
        className ?? "size-11",
      )}
    >
      <span className="text-[52cqw] leading-none">{initial}</span>
    </span>
  );
}
