import { ToggleGroup, ToggleGroupItem } from "@groot/ui/toggle-group";
import { AUTONOMY_LEVELS, autonomyLabels, type Autonomy } from "../../../shared/autonomy";

export function AutonomySection({
  autonomy,
  onChange,
}: {
  autonomy: Autonomy;
  onChange: (next: Autonomy) => void;
}) {
  return (
    <div className="space-y-2 pt-2">
      <div className="min-w-0">
        <p id="bot-autonomy" className="text-sm font-medium">
          Works on its own
        </p>
        <p className="text-sm text-muted-foreground">{autonomyLabels[autonomy].hint}</p>
      </div>
      <ToggleGroup
        value={autonomy}
        onValueChange={(next: string) => {
          if (next) onChange(next as Autonomy);
        }}
        spacing={0}
        size="sm"
        aria-labelledby="bot-autonomy"
        className="flex-wrap"
      >
        {AUTONOMY_LEVELS.map((level) => (
          <ToggleGroupItem key={level} value={level}>
            {autonomyLabels[level].label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
