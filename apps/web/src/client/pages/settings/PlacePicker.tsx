import { useState } from "react";
import { toast } from "sonner";
import { ToggleGroup, ToggleGroupItem } from "@groot/ui/toggle-group";
import { errorMessage } from "../../lib/errors";
import { useOptions, useSaveOption } from "../../queries/options";

const AUTOMATIC = "auto";

export function PlacePicker({
  id,
  setting,
  what,
  places,
  automatic,
  fallback,
}: {
  id: string;
  setting: string;
  what: string;
  places: readonly { id: string; label: string }[];
  automatic?: string;
  fallback?: string;
}) {
  const options = useOptions();
  const save = useSaveOption();
  const [saving, setSaving] = useState(false);
  if (options.status !== "ready") return null;
  const provider = options.data.options.find((o) => o.key === setting);
  const chosen = provider?.value || fallback || (automatic ? AUTOMATIC : "");
  const choose = async (next: string) => {
    if (!next || next === chosen) return;
    setSaving(true);
    try {
      await save(setting, next === AUTOMATIC ? "" : next);
      const label = places.find((candidate) => candidate.id === next)?.label ?? automatic ?? next;
      toast.success(`The ${what} runs on ${label}`);
    } catch (error) {
      toast.error(errorMessage(error, `Failed to change where the ${what} runs`));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium" id={id}>
        Where it runs
      </p>
      <ToggleGroup
        value={chosen}
        onValueChange={(next: string) => void choose(next)}
        disabled={saving || provider?.env !== null}
        spacing={0}
        size="sm"
        aria-labelledby={id}
      >
        {automatic && <ToggleGroupItem value={AUTOMATIC}>{automatic}</ToggleGroupItem>}
        {places.map((candidate) => (
          <ToggleGroupItem key={candidate.id} value={candidate.id}>
            {candidate.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {provider?.env !== null && (
        <p className="text-muted-foreground text-xs">
          Set in the server environment as {provider?.env}.
        </p>
      )}
      {chosen !== AUTOMATIC && !places.some((candidate) => candidate.id === chosen) && (
        <p className="text-destructive text-sm">
          No plugin here offers &quot;{chosen}&quot;. Choose another place.
        </p>
      )}
    </div>
  );
}
