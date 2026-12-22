import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import type { BrowserPlaceView } from "../../../shared/api/options";
import type { BotDraft } from "../../lib/bot-draft";
import { ReachRow } from "./ReachRow";

const SERVER = "server";
const SERVER_LABEL = "The server's browser";

export function BrowserSection({
  places,
  draft,
  setPlace,
}: {
  places: BrowserPlaceView[];
  draft: BotDraft;
  setPlace: (place: string | null) => void;
}) {
  const shared = draft.guestIds.length > 0;
  const chosen = places.find((place) => place.id === draft.browserPlace);
  const label = (value: string) =>
    places.find((place) => place.id === value)?.label ??
    (value === SERVER ? SERVER_LABEL : `"${value}", which is not installed`);
  return (
    <div>
      <ReachRow title="Where it browses">
        <Select
          value={draft.browserPlace ?? SERVER}
          onValueChange={(next: string | null) =>
            setPlace(next === null || next === SERVER ? null : next)
          }
          disabled={shared && draft.browserPlace === null}
        >
          <SelectTrigger aria-label="Where it browses" className="w-48">
            <SelectValue>{label}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SERVER}>{SERVER_LABEL}</SelectItem>
            {places.map((place) => (
              <SelectItem key={place.id} value={place.id}>
                {place.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ReachRow>
      {(shared || chosen?.note) && (
        <p className="pt-1 text-xs text-muted-foreground">
          {shared
            ? "A shared bot uses the server's browser, so guests never act with your logins."
            : chosen?.note}
        </p>
      )}
    </div>
  );
}
