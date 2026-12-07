import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import type { OptionKey, OptionView } from "../../shared/api/options";
import { errorMessage } from "../lib/errors";
import { useOptions, useSaveOption } from "../queries/options";

interface OptionLabel {
  label: string;
  hint: string;
  placeholder?: string;
}

const LABELS: Record<OptionKey, OptionLabel> = {
  pushoverApiToken: {
    label: "Pushover application token",
    hint: "Make an application on pushover.net and paste its API token.",
  },
  pushoverUserKey: {
    label: "Pushover user key",
    hint: "Your user (or group) key from the pushover.net dashboard.",
  },
  tinyfishApiKey: {
    label: "TinyFish API key",
    hint: "Turns on web search and web page reading for bots.",
  },
  browserAllowedPrivateHosts: {
    label: "Private hosts the browser may open",
    hint: "Comma-separated hosts on your own network. Empty blocks all private hosts.",
    placeholder: "router.lan, 192.168.1.10",
  },
  browserLocale: {
    label: "Browser language",
    hint: "The language the browser tells sites.",
    placeholder: "en-IN",
  },
  browserTimezone: {
    label: "Browser time zone",
    hint: "The time zone the browser tells sites.",
    placeholder: "Asia/Kolkata",
  },
  sandboxHost: {
    label: "Sandbox host",
    hint: "The VM's host name or IP, reached over SSH.",
    placeholder: "tiny-agents-vm",
  },
  sandboxUser: {
    label: "Sandbox user",
    hint: "The SSH user on the VM. Empty uses the default.",
    placeholder: "exedev",
  },
  sandboxPort: {
    label: "Sandbox SSH port",
    hint: "Empty uses 22.",
    placeholder: "22",
  },
  sandboxSshKey: {
    label: "Sandbox SSH private key",
    hint: "Empty uses the key this app made.",
  },
  sandboxEgressAllowlist: {
    label: "Sandbox outbound allowlist",
    hint: "Hosts, IPs or CIDRs that sandbox commands may reach, comma-separated. Empty allows all.",
    placeholder: "github.com, 10.0.0.0/8",
  },
  sandboxProvider: {
    label: "Where the sandbox runs",
    hint: "ssh for a VM you connect, or instabox.",
  },
  sandboxInstaboxApiKey: {
    label: "Instabox API key",
    hint: "A key from the Instabox dashboard with machines:read and machines:write. It stays in this app.",
  },
  sandboxInstaboxMachine: {
    label: "Instabox machine name",
    hint: "The machine bots use. It is created if no machine has this name. Empty uses tiny-agents.",
    placeholder: "tiny-agents",
  },
  sandboxInstaboxTemplate: {
    label: "Instabox template",
    hint: "What a new machine starts from. The free plan allows only agent-browser. Empty uses agent-browser.",
    placeholder: "agent-browser",
  },
  computerDesktopSize: {
    label: "Desktop size",
    hint: "The size of the bots' desktop, WIDTHxHEIGHT.",
    placeholder: "1280x800",
  },
  computerExtraPackages: {
    label: "Extra desktop packages",
    hint: "Debian packages to install on the desktop, comma-separated.",
    placeholder: "libreoffice-calc, gimp",
  },
  timeZone: {
    label: "Time zone",
    hint: "The time zone bots use for today's date. Empty uses the server's.",
    placeholder: "Asia/Kolkata",
  },
};

export function OptionFields({ keys, onSaved }: { keys: OptionKey[]; onSaved?: () => void }) {
  const options = useOptions();
  if (options.status === "failed") {
    return <p className="text-muted-foreground text-sm">{options.loadError}</p>;
  }
  if (options.status === "loading") {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }
  const shown = keys.flatMap((key) => options.data.options.filter((o) => o.key === key));
  return (
    <div className="space-y-4">
      {shown.map((option) => (
        <OptionField key={option.key} option={option} onSaved={onSaved} />
      ))}
    </div>
  );
}

function OptionField({ option, onSaved }: { option: OptionView; onSaved?: () => void }) {
  const save = useSaveOption();
  const { label, hint, placeholder } = LABELS[option.key];
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = `option-${option.key}`;
  const value = draft ?? option.value ?? "";
  const changed = draft !== null && draft !== (option.value ?? "");

  const submit = async (event: FormEvent, next = value) => {
    event.preventDefault();
    setSaving(true);
    try {
      await save(option.key, next);
      setDraft(null);
      toast.success(next.trim() === "" ? `${label} cleared` : `${label} saved`);
      onSaved?.();
    } catch (error) {
      toast.error(errorMessage(error, `Failed to save ${label.toLowerCase()}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => (changed ? void submit(event) : event.preventDefault())}
      className="space-y-1.5"
    >
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-w-0 gap-2">
        <Input
          id={id}
          type={option.secret ? "password" : "text"}
          autoComplete="off"
          className="min-w-0 flex-1"
          disabled={option.env !== null || saving}
          value={value}
          placeholder={option.secret && option.set ? "Saved. Type to replace it." : placeholder}
          onChange={(event) => setDraft(event.target.value)}
        />
        {option.env === null && changed && (
          <Button type="submit" size="sm" disabled={saving}>
            Save
          </Button>
        )}
        {option.env === null && !changed && option.secret && option.set && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={(event) => void submit(event, "")}
          >
            Remove
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {option.env !== null ? `Set in the server environment as ${option.env}.` : hint}
      </p>
    </form>
  );
}
