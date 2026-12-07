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
import { OptionFields } from "./OptionFields";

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
      "Bots run commands, use files and the terminal on a VM you connect or an Instabox machine. Code needs it too; Code starts or stops after a restart.",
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
      {on && feature.name !== "sandbox" && feature.keys.length > 0 && (
        <CardContent className="space-y-4">
          <OptionFields keys={feature.keys} />
        </CardContent>
      )}
    </Card>
  );
}

const VM_KEYS: OptionKey[] = ["sandboxHost", "sandboxUser", "sandboxPort"];
const INSTABOX_KEYS: OptionKey[] = [
  "sandboxInstaboxApiKey",
  "sandboxInstaboxMachine",
  "sandboxInstaboxTemplate",
];

function SandboxPlace() {
  const options = useOptions();
  const save = useSaveOption();
  const [saving, setSaving] = useState(false);
  if (options.status !== "ready") return null;
  const provider = options.data.options.find((o) => o.key === "sandboxProvider");
  const place = provider?.value ?? "ssh";
  if (place === "microvm") {
    return (
      <p className="text-muted-foreground text-sm">
        The sandbox runs on an AWS Lambda MicroVM, set in the server environment as
        SANDBOX_PROVIDER.
      </p>
    );
  }
  const choose = async (next: string) => {
    if (!next || next === place) return;
    setSaving(true);
    try {
      await save("sandboxProvider", next === "ssh" ? "" : next);
      toast.success(
        next === "instabox" ? "The sandbox runs on Instabox" : "The sandbox runs on your VM",
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to change where the sandbox runs"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-sm font-medium" id="sandbox-place">
          Where it runs
        </p>
        <ToggleGroup
          value={place}
          onValueChange={(next: string) => void choose(next)}
          disabled={saving || provider?.env !== null}
          spacing={0}
          size="sm"
          aria-labelledby="sandbox-place"
        >
          <ToggleGroupItem value="ssh">Your VM</ToggleGroupItem>
          <ToggleGroupItem value="instabox">Instabox</ToggleGroupItem>
        </ToggleGroup>
        {provider?.env !== null && (
          <p className="text-muted-foreground text-xs">
            Set in the server environment as {provider?.env}.
          </p>
        )}
      </div>
      {place === "instabox" ? (
        <>
          <OptionFields keys={INSTABOX_KEYS} />
          <p className="text-muted-foreground text-sm">
            Instabox runs the machine and can see what runs on it. The server must reach
            ssh.instabox.sh on port 2222.
          </p>
        </>
      ) : (
        <>
          <OptionFields keys={VM_KEYS} />
          <SandboxKey />
        </>
      )}
    </div>
  );
}

function SandboxKey() {
  const key = useSandboxKey();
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
