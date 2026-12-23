import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { FeatureSwitchView } from "../../../shared/api/options";
import { errorMessage } from "../../lib/errors";
import { useSaveFeature } from "../../queries/options";
import { SwitchRow } from "../../components/SettingsRows";

export function FeatureRow({
  feature,
  on,
  blockedBy,
  children,
}: {
  feature: FeatureSwitchView;
  on: boolean;
  blockedBy?: string;
  children?: ReactNode;
}) {
  const save = useSaveFeature();
  const [saving, setSaving] = useState(false);
  const toggle = async (next: boolean) => {
    setSaving(true);
    try {
      await save(feature.name, next);
      toast.success(`${feature.title} turned ${next ? "on" : "off"}`);
    } catch (error) {
      toast.error(errorMessage(error, `Failed to change ${feature.title.toLowerCase()}`));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section aria-label={feature.title} data-feature={feature.name}>
      <SwitchRow
        label={feature.title}
        description={
          <>
            {blockedBy ? `Turn on ${blockedBy} first. ` : ""}
            {feature.description}
          </>
        }
        checked={on}
        disabled={saving || (blockedBy !== undefined && !on)}
        onChange={(next) => void toggle(next)}
      />
      {on && children}
    </section>
  );
}
