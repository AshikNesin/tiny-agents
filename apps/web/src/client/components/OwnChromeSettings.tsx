import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Globe, KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatDisplayDate } from "@groot/shell/lib/utils";
import { Badge } from "@groot/ui/badge";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { useConfirm } from "@groot/ui/primitives";
import { ownChromeExtension, type CopiedLogin, type OwnChrome } from "../../shared/api/own-chrome";
import { copyText } from "../lib/clipboard";
import { errorMessage } from "../lib/errors";
import { ownChromeApi } from "../lib/own-chrome-api";
import { useResource } from "../queries/resource";
import { SETTINGS_ROW, SettingsGroup } from "./SettingsRows";

const OWN_CHROME_KEY = ["own-chrome"] as const;
const LOGINS_KEY = ["own-chrome", "logins"] as const;
const REFRESH_MS = 4_000;

function ChromeRow({ chrome, remove }: { chrome: OwnChrome; remove: () => void }) {
  return (
    <li className={cn(SETTINGS_ROW, "flex items-center gap-3")}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{chrome.name}</span>
          {chrome.connected && <Badge variant="success">Connected</Badge>}
        </p>
        <p className="text-muted-foreground text-xs">
          {chrome.connected
            ? "Bots you gave My Chrome can use it now"
            : chrome.lastSeenAt
              ? `Last connected ${formatDisplayDate(chrome.lastSeenAt)}`
              : "Not connected yet"}
        </p>
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${chrome.name}`} onClick={remove}>
        <Trash2 />
      </Button>
    </li>
  );
}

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

function CopiedLogins() {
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

function PairingLink({ link }: { link: string }) {
  return (
    <div className={cn(SETTINGS_ROW, "space-y-1.5")}>
      <Label htmlFor="pairing-link">Pairing link</Label>
      <div className="flex gap-2">
        <Input id="pairing-link" readOnly value={link} onFocus={(e) => e.target.select()} />
        <Button
          variant="outline"
          onClick={() =>
            void copyText(link).then((copied) =>
              copied ? toast.success("Link copied") : toast.error("Couldn't copy the link"),
            )
          }
        >
          Copy
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Paste it in the extension within 5 minutes. It works once.
      </p>
    </div>
  );
}

export function OwnChromeSettings() {
  const client = useQueryClient();
  const confirm = useConfirm();
  const chromes = useResource(
    OWN_CHROME_KEY,
    () => ownChromeApi.list(),
    "Failed to load your Chromes",
    { refetchInterval: REFRESH_MS },
  );
  const [link, setLink] = useState("");

  const connect = async () => {
    try {
      const { code } = await ownChromeApi.startPairing();
      setLink(`${window.location.origin}/settings/own-chrome#pair=${code}`);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't make a pairing link"));
    }
  };

  const remove = async (chrome: OwnChrome) => {
    const sure = await confirm({
      title: `Remove ${chrome.name}?`,
      description:
        "It disconnects at once, and bots can't use it until you pair it again. Logins it copied are removed too.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!sure) return;
    try {
      await ownChromeApi.remove({ params: { id: chrome.id } });
      await client.invalidateQueries({ queryKey: OWN_CHROME_KEY });
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't remove that Chrome"));
    }
  };

  return (
    <div className="space-y-8">
      <SettingsGroup
        title="Set up"
        description="A bot you give My Chrome works in its own tab group in your browser, with your logins. Other bots keep the server's browser."
        actions={
          <Button size="sm" onClick={() => void connect()}>
            Connect a Chrome
          </Button>
        }
      >
        <ol className={cn(SETTINGS_ROW, "list-inside list-decimal space-y-1 text-sm")}>
          <li>
            <a
              href={`/api/v1${ownChromeExtension.path}`}
              download
              className="underline underline-offset-4"
            >
              Download the extension
            </a>{" "}
            and unzip it somewhere it can stay.
          </li>
          <li>
            Open <code>chrome://extensions</code>, turn on Developer mode, choose Load unpacked and
            pick the folder.
          </li>
          <li>Click Connect a Chrome here, and paste the link into the extension.</li>
          <li>In a bot&apos;s settings, set Where it browses to My Chrome.</li>
        </ol>
        {link && <PairingLink link={link} />}
      </SettingsGroup>
      <SettingsGroup title="Paired Chromes">
        {chromes.status === "failed" ? (
          <p className={cn(SETTINGS_ROW, "text-muted-foreground text-sm")}>{chromes.loadError}</p>
        ) : chromes.status === "loading" ? (
          <SkeletonList label="Loading your Chromes" rows={1} leading="none" secondaryLine />
        ) : chromes.data.length === 0 ? (
          <EmptyState
            size="row"
            icon={Globe}
            title="No Chrome paired"
            description="Set one up with the steps above."
          />
        ) : (
          <ul>
            {chromes.data.map((chrome) => (
              <ChromeRow key={chrome.id} chrome={chrome} remove={() => void remove(chrome)} />
            ))}
          </ul>
        )}
      </SettingsGroup>
      <CopiedLogins />
    </div>
  );
}
