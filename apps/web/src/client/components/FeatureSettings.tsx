import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@groot/ui/card";
import { Skeleton, SkeletonCard } from "@groot/ui/loading-skeleton";
import { Switch } from "@groot/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@groot/ui/toggle-group";
import type { FeatureSwitchView } from "../../shared/api/options";
import { errorMessage } from "../lib/errors";
import {
  useFeatures,
  useOptions,
  useSandboxKey,
  useSaveFeature,
  useSaveOption,
} from "../queries/options";
import { CopyButton } from "./CopyButton";
import { OptionFields, PlaceOptionFields } from "./OptionFields";

export function FeatureSettings() {
  const features = useFeatures();
  if (features.status === "failed") {
    return <p className="text-muted-foreground text-sm">{features.loadError}</p>;
  }
  if (features.status === "loading") {
    return (
      <div role="status" aria-label="Loading features" className="space-y-6">
        <Skeleton className="h-4 w-3/4" />
        <SkeletonCard titleWidth="w-32" description lines={1} />
        <SkeletonCard titleWidth="w-40" description lines={1} />
        <SkeletonCard titleWidth="w-28" description lines={1} />
      </div>
    );
  }
  const on = features.data.features;
  const switches = features.data.switches;
  return (
    <div className="space-y-6">
      <p className="text-muted-foreground text-sm">
        Every feature is off on a new install, so a small server runs only chat. Turn on what you
        need.
      </p>
      {switches.map((feature) => (
        <FeatureCard
          key={feature.name}
          feature={feature}
          on={on[feature.name]}
          blockedBy={
            feature.needs && !on[feature.needs]
              ? switches.find((other) => other.name === feature.needs)?.title
              : undefined
          }
        />
      ))}
      <Card>
        <CardHeader>
          <CardTitle aria-level={2}>Clock</CardTitle>
          <CardDescription>What bots read as now.</CardDescription>
        </CardHeader>
        <CardContent>
          <OptionFields feature="clock" />
        </CardContent>
      </Card>
    </div>
  );
}

function FeatureCard({
  feature,
  on,
  blockedBy,
}: {
  feature: FeatureSwitchView;
  on: boolean;
  blockedBy: string | undefined;
}) {
  const save = useSaveFeature();
  const options = useOptions();
  const [saving, setSaving] = useState(false);
  const hasFields =
    options.status !== "ready" ||
    options.data.options.some((option) => option.core?.feature === feature.name);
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
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <CardTitle aria-level={2}>{feature.title}</CardTitle>
            <CardDescription>
              {blockedBy ? `Turn on ${blockedBy} first. ` : ""}
              {feature.description}
            </CardDescription>
          </div>
          <Switch
            checked={on}
            disabled={saving || (blockedBy !== undefined && !on)}
            onCheckedChange={(next) => void toggle(next)}
            aria-label={feature.title}
          />
        </div>
      </CardHeader>
      {on && feature.name === "sandbox" && (
        <CardContent className="space-y-4">
          <SandboxPlace />
          <OptionFields feature={feature.name} />
        </CardContent>
      )}
      {on && feature.name === "browser" && (
        <CardContent className="space-y-4">
          <BrowserPlace />
          <OptionFields feature={feature.name} />
        </CardContent>
      )}
      {on && feature.name !== "sandbox" && feature.name !== "browser" && hasFields && (
        <CardContent className="space-y-4">
          <OptionFields feature={feature.name} />
        </CardContent>
      )}
    </Card>
  );
}

const AUTOMATIC = "auto";

function PlacePicker({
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

function BrowserPlace() {
  const options = useOptions();
  const features = useFeatures();
  if (options.status !== "ready" || features.status !== "ready") return null;
  const places = features.data.browserPlaces;
  const chosen = options.data.options.find((o) => o.key === "browserProvider")?.value;
  const place = places.find((candidate) => candidate.id === chosen);
  return (
    <div className="space-y-4">
      <PlacePicker
        id="browser-place"
        setting="browserProvider"
        what="browser"
        places={places}
        automatic="Automatic"
      />
      {chosen ? (
        <PlaceOptionFields socket="browser" place={chosen} />
      ) : (
        <p className="text-muted-foreground text-sm">
          A CDP URL if one is set, else the sandbox when it is on, else this server.
        </p>
      )}
      {place?.note && <p className="text-muted-foreground text-sm">{place.note}</p>}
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
        <code className="bg-muted min-w-0 flex-1 rounded-md p-2 text-xs break-all">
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
