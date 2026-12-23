import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { toast } from "sonner";
import { cliDownload } from "../../../shared/api/cli";
import { copyText } from "../../lib/clipboard";
import { SETTINGS_ROW, SettingsGroup } from "../../components/SettingsRows";

function Command({ label, text }: { label: string; text: string }) {
  return (
    <div className={cn(SETTINGS_ROW, "space-y-1.5")}>
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-start gap-2">
        <code className="bg-muted min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs break-all">
          {text}
        </code>
        <Button
          size="sm"
          variant="outline"
          aria-label={`Copy: ${label}`}
          onClick={() =>
            void copyText(text).then((copied) =>
              copied ? toast.success("Copied") : toast.error("Couldn't copy"),
            )
          }
        >
          Copy
        </Button>
      </div>
    </div>
  );
}

export function CommandLineSettings() {
  const { origin } = window.location;
  return (
    <SettingsGroup
      title="Command line"
      description="Drive a bot's browser from a terminal with tiny-agents. It needs Node 20 or newer. After you sign in, give it a bot under Assistants."
    >
      <Command
        label="Install"
        text={`mkdir -p ~/.local/bin && curl -fsSL ${origin}/api/v1${cliDownload.path} -o ~/.local/bin/tiny-agents && chmod +x ~/.local/bin/tiny-agents`}
      />
      <Command label="Sign in" text={`tiny-agents login ${origin}`} />
    </SettingsGroup>
  );
}
