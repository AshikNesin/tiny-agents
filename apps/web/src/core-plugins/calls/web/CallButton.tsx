import { Phone, PhoneOff } from "lucide-react";
import { Button } from "@groot/ui/button";
import type { ChatHeaderActionProps } from "../../../client/lib/web-slots";
import { useCallSession } from "./call-session";
import { useCallSettings } from "./queries";

export function CallButton({ bot, guest }: ChatHeaderActionProps) {
  const settings = useCallSettings(!guest);
  const phase = useCallSession((s) => s.phase);
  const activeBotId = useCallSession((s) => s.botId);
  const startCall = useCallSession((s) => s.startCall);
  const hangUp = useCallSession((s) => s.hangUp);

  if (guest || settings.status !== "ready" || !settings.data.settings.enabled) return null;

  const shared = (bot.guestIds?.length ?? 0) > 0;
  const onThisBot = phase !== "idle" && activeBotId === bot.id;

  return (
    <Button
      type="button"
      variant={onThisBot ? "secondary" : "ghost"}
      size="icon-sm"
      disabled={shared}
      onClick={() => {
        if (onThisBot) void hangUp();
        else
          void startCall(
            { id: bot.id, name: bot.name },
            { provider: settings.data.settings.provider },
          );
      }}
      aria-label={
        shared
          ? "Voice calls are disabled on shared bots"
          : onThisBot
            ? `End call with ${bot.name}`
            : `Call ${bot.name}`
      }
      title={
        shared
          ? "Voice calls are disabled on bots shared with guests"
          : onThisBot
            ? `End call with ${bot.name}`
            : `Call ${bot.name}`
      }
      data-testid="voice-call-button"
    >
      {onThisBot ? <PhoneOff /> : <Phone />}
    </Button>
  );
}
