import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@groot/ui/input";
import { cn } from "@groot/ui/lib/utils";
import type { AppSetting } from "@groot/shell/hooks/useAppSettingsData";

export function SettingsKeyList({
  settings,
  selectedKey,
  onSelect,
}: {
  settings: AppSetting[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const filteredSettings = settings.filter((setting) =>
    setting.key.toLowerCase().includes(searchQuery.toLowerCase()),
  );
  return (
    <div className="min-w-0 space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Search settings…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-8"
        />
      </div>
      {settings.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">No settings yet.</p>
      ) : filteredSettings.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">No matches.</p>
      ) : (
        <div className="space-y-px">
          {filteredSettings.map((setting) => {
            const active = selectedKey === setting.key;
            return (
              <button
                type="button"
                key={setting.key}
                onClick={() => onSelect(setting.key)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "w-full rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-muted" : "hover:bg-muted/60",
                )}
              >
                <div className={cn("truncate text-ui", active && "font-medium")}>{setting.key}</div>
                {setting.metadata?.description && (
                  <div className="truncate text-xs text-muted-foreground">
                    {setting.metadata.description}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
