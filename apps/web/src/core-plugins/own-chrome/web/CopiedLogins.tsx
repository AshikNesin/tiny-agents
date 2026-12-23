import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatDisplayDate } from "@groot/shell/lib/utils";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { useConfirm } from "@groot/ui/primitives";
import type { CopiedLogin } from "../contract";
import { errorMessage } from "../../../client/lib/errors";
import { ownChromeApi } from "./own-chrome-api";
import { useResource } from "../../../client/queries/resource";
import { SETTINGS_ROW, SettingsGroup } from "../../../client/components/SettingsRows";

const LOGINS_KEY = ["own-chrome", "logins"] as const;
const REFRESH_MS = 4_000;

function LoginRow({ login, remove }: { login: CopiedLogin; remove: () => void }) {
  return (
    <li className={cn(SETTINGS_ROW, "flex items-center gap-3")}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{login.site}</p>
        <p className="text-muted-foreground text-xs">
          Last copied {formatDisplayDate(login.copiedAt)}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove the copy of ${login.site}`}
        onClick={remove}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

export function CopiedLogins() {
  const client = useQueryClient();
  const confirm = useConfirm();
  const logins = useResource(
    LOGINS_KEY,
    () => ownChromeApi.logins(),
    "Failed to load the copied logins",
    { refetchInterval: REFRESH_MS },
  );

  const remove = async ({ site }: CopiedLogin) => {
    const sure = await confirm({
      title: `Remove the copy of ${site}?`,
      description:
        "It is deleted from the server and signed out of the bots' shared browser. You stay signed in on your computer.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!sure) return;
    try {
      await ownChromeApi.removeLogin({ params: { site } });
      await client.invalidateQueries({ queryKey: LOGINS_KEY });
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't remove that login"));
    }
  };

  return (
    <SettingsGroup
      title="Copied logins"
      description="Every bot that uses the shared browser is signed in to these sites, even while your computer sleeps. To keep a bot out, give it its own browser profile. Copy a login from the extension, on the site itself."
    >
      {logins.status === "failed" ? (
        <p className={cn(SETTINGS_ROW, "text-muted-foreground text-sm")}>{logins.loadError}</p>
      ) : logins.status === "loading" ? (
        <SkeletonList label="Loading the copied logins" rows={1} leading="none" secondaryLine />
      ) : logins.data.length === 0 ? (
        <EmptyState
          size="row"
          icon={KeyRound}
          title="No logins copied"
          description="Open a site in your Chrome and press Copy my login in the extension."
        />
      ) : (
        <ul>
          {logins.data.map((login) => (
            <LoginRow key={login.site} login={login} remove={() => void remove(login)} />
          ))}
        </ul>
      )}
    </SettingsGroup>
  );
}
