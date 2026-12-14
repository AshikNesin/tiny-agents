import { settingsRowClass, settingsRowsClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { THEME_OPTIONS, useTheme } from "@groot/shell/lib/theme";

export function ThemeSettings() {
  const { theme, setTheme } = useTheme();

  return (
    <div className={settingsRowsClass}>
      <div
        className={cn(
          settingsRowClass,
          "flex flex-col gap-x-6 gap-y-2 min-[32rem]:flex-row min-[32rem]:items-center",
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Theme</p>
          <p className="text-sm text-muted-foreground">How the app looks on this device.</p>
        </div>
        <div
          role="group"
          aria-label="Theme"
          className="inline-flex w-fit shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
        >
          {THEME_OPTIONS.map(({ value, label }) => {
            const selected = theme === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                aria-pressed={selected}
                className={cn(
                  "inline-flex h-6.5 items-center rounded-md px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  selected
                    ? "bg-background font-medium text-foreground shadow-xs dark:bg-foreground/10"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
