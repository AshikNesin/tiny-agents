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
    <div className="bg-secondary/50 space-y-2.5 rounded-2xl p-3.5">
      <div className="min-w-0">
        <p id="bot-autonomy" className="text-sm font-medium">
          Works on its own
        </p>
        <p className="text-muted-foreground text-xs">{autonomyLabels[autonomy].hint}</p>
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
