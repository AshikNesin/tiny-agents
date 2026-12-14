export const USER_PILL =
  "bg-bubble-user text-bubble-user-foreground min-w-0 max-w-full rounded-[18px] px-3.5 py-2 text-[15px] leading-6 wrap-break-word text-pretty";

export const OTHER_PILL =
  "bg-bubble min-w-0 max-w-full rounded-[18px] px-3.5 py-2 text-[15px] leading-6 wrap-break-word text-pretty";

export function TypingIndicator({ label = "thinking" }: { label?: string }) {
  const text = `${label.charAt(0).toUpperCase()}${label.slice(1)}…`;
  return (
    <p
      role="status"
      aria-label={`${label}…`}
      data-testid="typing-indicator"
      className="flex h-6 items-center text-[13px]"
    >
      <span className="shimmer-text">{text}</span>
    </p>
  );
}
