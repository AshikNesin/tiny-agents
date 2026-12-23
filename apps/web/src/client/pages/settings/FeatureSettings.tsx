import { SkeletonList } from "@groot/ui/loading-skeleton";
import type { FeatureName } from "../../../shared/api/options";
import { useFeatures, useOptions } from "../../queries/options";
import { FeatureRow } from "./FeatureRow";
import { OptionFields } from "../../components/OptionFields";
import { SETTINGS_ROWS } from "../../components/SettingsRows";

const OWN_SECTION: ReadonlySet<FeatureName> = new Set(["browser", "sandbox", "computer"]);

export function FeatureSettings() {
  const features = useFeatures();
  const options = useOptions();
  if (features.status === "failed") {
    return <p className="text-muted-foreground text-sm">{features.loadError}</p>;
  }
  if (features.status === "loading" || options.status === "loading") {
    return <SkeletonList label="Loading features" rows={5} leading="none" secondaryLine />;
  }
  const on = features.data.features;
  const switches = features.data.switches;
  return (
    <div className={SETTINGS_ROWS}>
      {switches
        .filter((feature) => !OWN_SECTION.has(feature.name))
        .map((feature) => (
          <FeatureRow
            key={feature.name}
            feature={feature}
            on={on[feature.name]}
            blockedBy={
              feature.needs && !on[feature.needs]
                ? switches.find((other) => other.name === feature.needs)?.title
                : undefined
            }
          >
            <FeatureFields name={feature.name} />
          </FeatureRow>
        ))}
    </div>
  );
}

function FeatureFields({ name }: { name: FeatureName }) {
  const options = useOptions();
  const hasFields =
    options.status !== "ready" ||
    options.data.options.some((option) => option.core?.feature === name);
  if (!hasFields) return null;
  return (
    <div className="space-y-4 pb-4">
      <OptionFields feature={name} />
    </div>
  );
}
