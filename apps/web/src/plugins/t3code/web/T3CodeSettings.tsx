import { useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { formatLocaleDateTime } from "@groot/shell/lib/date.utils";
import type { T3CodeProblem, T3CodeStatus } from "../contract";
import { popupAuth } from "../../connections/web/public";
import { errorMessage } from "../../../client/lib/errors";
import { t3codeApi } from "./t3code-api";
import { useT3CodeActions, useT3CodeStatus } from "./queries";
import { OptionFields } from "../../../client/components/OptionFields";
import { SETTINGS_ROW, SettingsGroup, SettingsRow } from "../../../client/components/SettingsRows";

const PROBLEMS: Record<T3CodeProblem, string> = {
  not_set_up: "Not connected. Enter the server URL below, then sign in.",
  no_orchestrator: "No orchestrator thread is set.",
  sign_in: "The sign-in ran out. Sign in to T3 Code again.",
  unreachable: "The T3 Code server did not answer.",
};

function statusText(status: T3CodeStatus): string {
  if (status.ready) return "Connected";
  return status.detail ?? (status.problem ? PROBLEMS[status.problem] : "Not connected");
}

function tokenText(status: T3CodeStatus): string | null {
  if (!status.tokenExpiresAt) return null;
  const until = `The access token lasts until ${formatLocaleDateTime(status.tokenExpiresAt)}`;
  return status.renews
    ? `${until} and renews automatically.`
    : `${until}; sign in again before then.`;
}

const SIGN_IN = "t3code";
const t3codeAuth = popupAuth(() => t3codeApi.signIn());

export function T3CodeSettings() {
  const status = useT3CodeStatus();
  const { refresh } = status;
  const { check } = useT3CodeActions();
  useEffect(
    () =>
      t3codeAuth.onCompleted(SIGN_IN, ({ error }) => {
        void refresh();
        if (error) toast.error(error);
        else toast.success("Signed in to T3 Code");
      }),
    [refresh],
  );

  const runCheck = async () => {
    try {
      const next = await check.mutateAsync();
      if (next.ready) toast.success("T3 Code is connected");
      else toast.error(statusText(next));
    } catch (error) {
      toast.error(errorMessage(error, "Could not check T3 Code"));
    }
  };
  const startSignIn = async () => {
    const outcome = await t3codeAuth.signIn(SIGN_IN);
    if (outcome.status === "opened") return;
    if (outcome.status === "blocked") window.location.assign(outcome.authorizationUrl);
    else if (outcome.status === "no_url") toast.error("T3 Code sent no sign-in page");
    else toast.error(errorMessage(outcome.error, "Could not start the sign-in to T3 Code"));
  };

  const latest = status.latest;
  const token = latest ? tokenText(latest) : null;
  return (
    <>
      <SettingsGroup
        title="Connection"
        description="Bots hand coding work to the orchestrator thread on your T3 Code server. The work, its threads and its pull requests live there."
      >
        <SettingsRow
          label="Status"
          description={
            <>
              <span
                role="status"
                className={cn(
                  "block",
                  latest && !latest.ready && latest.problem !== "not_set_up" && "text-destructive",
                )}
              >
                {latest
                  ? statusText(latest)
                  : status.status === "failed"
                    ? status.loadError
                    : "Checking…"}
              </span>
              {token && <span className="block">{token}</span>}
            </>
          }
        >
          <Button type="button" size="sm" variant="outline" onClick={() => void startSignIn()}>
            {latest?.signedIn ? "Sign in again" : "Sign in"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={check.isPending}
            onClick={() => void runCheck()}
          >
            {check.isPending ? "Checking…" : "Check connection"}
          </Button>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Server">
        <div className={SETTINGS_ROW}>
          <OptionFields feature="t3code" onSaved={() => void refresh()} />
        </div>
      </SettingsGroup>
    </>
  );
}
