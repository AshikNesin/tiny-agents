import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@groot/ui/card";
import { Switch } from "@groot/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@groot/ui/toggle-group";
import type { FeatureName, OptionKey } from "../../shared/api/options";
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

interface FeatureInfo {
  name: FeatureName;
  title: string;
  description: string;
  keys: OptionKey[];
  needs?: FeatureName;
}

const FEATURES: FeatureInfo[] = [
  {
    name: "sandbox",
    title: "Sandbox",
    description:
      "Bots run commands, use files and the terminal on the place you choose: a VM you connect, or a machine a plugin offers. Code needs it too; Code starts or stops after a restart.",
    keys: ["sandboxEgressAllowlist"],
  },
  {
    name: "browser",
    title: "Browser",
    description:
      "Bots open and use web pages. Without the sandbox, Chromium must be installed on this server and needs a lot of memory.",
    keys: ["browserAllowedPrivateHosts", "browserLocale", "browserTimezone"],
  },
  {
    name: "computer",
    title: "Computer",
    description: "A desktop on the sandbox that bots see and click.",
    keys: ["computerDesktopSize", "computerExtraPackages"],
    needs: "sandbox",
  },
  {
    name: "webSearch",
    title: "Web search",
    description: "Bots search and read the web through TinyFish.",
    keys: ["tinyfishApiKey"],
  },
  {
    name: "voice",
    title: "Voice input",
    description:
      "A mic button in the composers. The first use downloads a speech model of about 730 MB.",
    keys: [],
  },
];

export function FeatureSettings() {
  const features = useFeatures();
  if (features.status === "failed") {
    return <p className="text-muted-foreground text-sm">{features.loadError}</p>;
  }
  if (features.status === "loading") {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }
  const on = features.data.features;
  return (
    <div className="space-y-6">
      <p className="text-muted-foreground text-sm">
        Every feature is off on a new install, so a small server runs only chat. Turn on what you
        need.
      </p>
      {FEATURES.map((feature) => (
        <FeatureCard
          key={feature.name}
          feature={feature}
          on={on[feature.name]}
          blocked={feature.needs !== undefined && !on[feature.needs]}
        />
      ))}
      <Card>
        <CardHeader>
          <CardTitle aria-level={2}>Clock</CardTitle>
          <CardDescription>What bots read as now.</CardDescription>
        </CardHeader>
        <CardContent>
          <OptionFields keys={["timeZone"]} />
        </CardContent>
      </Card>
    </div>
  );
}

function FeatureCard({
  feature,
  on,
  blocked,
}: {
  feature: FeatureInfo;
  on: boolean;
  blocked: boolean;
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
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <CardTitle aria-level={2}>{feature.title}</CardTitle>
            <CardDescription>
              {blocked ? "Turn on Sandbox first. " : ""}
              {feature.description}
            </CardDescription>
          </div>
          <Switch
            checked={on}
            disabled={saving || (blocked && !on)}
            onCheckedChange={(next) => void toggle(next)}
            aria-label={feature.title}
          />
        </div>
      </CardHeader>
      {on && feature.name === "sandbox" && (
        <CardContent className="space-y-4">
          <SandboxPlace />
          <OptionFields keys={feature.keys} />
        </CardContent>
      )}
      {on && feature.name === "browser" && (
        <CardContent className="space-y-4">
          <BrowserPlace />
          <OptionFields keys={feature.keys} />
        </CardContent>
      )}
      {on &&
        feature.name !== "sandbox" &&
        feature.name !== "browser" &&
        feature.keys.length > 0 && (
          <CardContent className="space-y-4">
            <OptionFields keys={feature.keys} />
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
}: {
  id: string;
  setting: string;
  what: string;
  places: readonly { id: string; label: string }[];
  automatic?: string;
}) {
  const options = useOptions();
  const save = useSaveOption();
  const [saving, setSaving] = useState(false);
  if (options.status !== "ready") return null;
  const provider = options.data.options.find((o) => o.key === setting);
  const chosen = provider?.value || (automatic ? AUTOMATIC : "");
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
