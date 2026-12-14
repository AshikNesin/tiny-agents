import { Switch } from "@groot/ui/switch";
import { SettingsRow } from "./library";

export function EveryBotSwitch({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <SettingsRow
      label="Every bot"
      description="Bots you make later get it too, including bots shared with guests. Project chats get it only when ticked below."
      className="flex-row items-center justify-between gap-4 border-b border-border"
    >
      <Switch checked={checked} onCheckedChange={onCheckedChange} aria-label="Every bot" />
    </SettingsRow>
  );
}
