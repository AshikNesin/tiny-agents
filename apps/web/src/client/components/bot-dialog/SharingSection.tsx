import { Link } from "react-router-dom";
import { Switch } from "@groot/ui/switch";
import type { Guest } from "../../../shared/api/people";
import type { BotDraft } from "../../lib/bot-draft";
import { ReachRow } from "./ReachRow";

export function SharingSection({
  guests,
  draft,
  setDraft,
  onLeave,
}: {
  guests: Guest[];
  draft: BotDraft;
  setDraft: (next: (current: BotDraft) => BotDraft) => void;
  onLeave: () => void;
}) {
  if (guests.length === 0) {
    return (
      <p className="py-2 text-sm text-muted-foreground">
        No guests yet.{" "}
        <Link
          to="/settings/people"
          onClick={onLeave}
          className="text-foreground underline underline-offset-4"
        >
          Add a guest
        </Link>
      </p>
    );
  }
  return (
    <div>
      <div className="divide-y divide-border">
        {guests.map((guest) => {
          const label = guest.name?.trim() || guest.email;
          return (
            <ReachRow key={guest.id} title={label} detail={guest.email}>
              <Switch
                checked={draft.guestIds.includes(guest.id)}
                onCheckedChange={(checked) =>
                  setDraft((current) => ({
                    ...current,
                    guestIds: checked
                      ? [...new Set([...current.guestIds, guest.id])]
                      : current.guestIds.filter((id) => id !== guest.id),
                  }))
                }
                aria-label={`Share with ${label}`}
              />
            </ReachRow>
          );
        })}
      </div>
      <p className="pt-2 text-xs text-muted-foreground">
        Guests join this bot's chat and see its history. The bot works for them as far as its
        autonomy allows; vault use still waits for you, and memory is off while it is shared.
      </p>
    </div>
  );
}
