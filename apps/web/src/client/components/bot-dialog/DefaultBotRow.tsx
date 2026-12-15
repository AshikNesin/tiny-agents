import { Star, StarOff } from "lucide-react";
import { Button } from "@groot/ui/button";
import type { Bot } from "../../../shared/api/bots";
import { useBotsStore } from "../../store/bots";

export function DefaultBotRow({ bot }: { bot: Pick<Bot, "id" | "isDefault"> }) {
  const setDefault = useBotsStore((s) => s.setDefault);
  const isDefault = useBotsStore(
    (s) => s.bots.find((entry) => entry.id === bot.id)?.isDefault ?? bot.isDefault,
  );
  return (
    <div className="flex items-center gap-3">
      <p className="text-muted-foreground min-w-0 flex-1 text-[13px]">
        {isDefault
          ? "This is your default bot. It takes work no other bot covers."
          : "Make it your default bot to give it work no other bot covers."}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void setDefault(bot.id, !isDefault)}
      >
        {isDefault ? <StarOff /> : <Star />}
        {isDefault ? "Remove as default" : "Make default"}
      </Button>
    </div>
  );
}
