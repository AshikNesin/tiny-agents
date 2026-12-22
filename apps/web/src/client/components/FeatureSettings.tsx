import { SkeletonList } from "@groot/ui/loading-skeleton";
import type { FeatureName } from "../../shared/api/options";
import { useFeatures, useOptions, useSandboxKey } from "../queries/options";
import { CopyButton } from "./CopyButton";
import { FeatureRow } from "./FeatureRow";
import { OptionFields, PlaceOptionFields } from "./OptionFields";
import { PlacePicker } from "./PlacePicker";
import { SETTINGS_ROW, SETTINGS_ROWS, SettingsGroup } from "./SettingsRows";

const OWN_SECTION: ReadonlySet<FeatureName> = new Set(["browser"]);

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
    <>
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
      <SettingsGroup title="Clock" description="What bots read as now.">
        <div className={SETTINGS_ROW}>
          <OptionFields feature="clock" />
        </div>
      </SettingsGroup>
    </>
  );
}

function FeatureFields({ name }: { name: FeatureName }) {
  const options = useOptions();
  const hasFields =
    options.status !== "ready" ||
    options.data.options.some((option) => option.core?.feature === name);
  if (name !== "sandbox" && !hasFields) return null;
  return (
    <div className="space-y-4 pb-4">
      {name === "sandbox" && <SandboxPlace />}
      <OptionFields feature={name} />
    </div>
  );
}

function SandboxPlace() {
  const options = useOptions();
  const features = useFeatures();
  if (options.status !== "ready" || features.status !== "ready") return null;
  const places = features.data.sandboxPlaces;
  const provider = options.data.options.find((o) => o.key === "sandboxProvider");
  const chosen = provider?.value || "ssh";
  const place = places.find((candidate) => candidate.id === chosen);
  if (place && !place.inSettings) {
    return place.note ? <p className="text-muted-foreground text-sm">{place.note}</p> : null;
  }
  return (
    <div className="space-y-4">
      <PlacePicker
        id="sandbox-place"
        setting="sandboxProvider"
        what="sandbox"
        places={places.filter((candidate) => candidate.inSettings)}
        fallback={chosen}
      />
      <PlaceOptionFields socket="sandbox" place={chosen} />
      {place?.note && <p className="text-muted-foreground text-sm">{place.note}</p>}
      <SandboxKey place={chosen} />
    </div>
  );
}

function SandboxKey({ place }: { place: string }) {
  const key = useSandboxKey(place);
  if (key.status === "failed") {
    return <p className="text-muted-foreground text-sm">{key.loadError}</p>;
  }
  if (key.status === "loading" || !key.data.publicKey) return null;
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-sm font-medium">SSH key</p>
      <div className="flex min-w-0 items-start gap-2">
        <code className="bg-muted min-w-0 flex-1 rounded-lg p-2 text-xs break-all">
          {key.data.publicKey}
        </code>
        <CopyButton text={key.data.publicKey} label="Copy SSH key" />
      </div>
      <p className="text-muted-foreground text-sm">
        Add this line to ~/.ssh/authorized_keys for the sandbox user on the VM. Tailscale SSH needs
        no key.
      </p>
    </div>
  );
}
