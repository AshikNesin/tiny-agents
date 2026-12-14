import { Alert, AlertDescription, AlertTitle } from "@groot/ui/alert";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { StatusBadge } from "@groot/ui/status-badge";
import type {
  UpdateCommit,
  UpdatePhase,
  UpdateRelease,
  UpdateStatus,
} from "../../shared/local-updates";
import {
  SETTINGS_ROW,
  SETTINGS_ROWS,
  SettingsGroup,
  SettingsRow,
} from "../pages/code/SettingsRows";
import { useUpdates } from "../store/use-updates";

const PHASE_BADGE: Record<UpdatePhase, { variant: string; label: string }> = {
  idle: { variant: "success", label: "Running" },
  checking: { variant: "pending", label: "Checking" },
  building: { variant: "active", label: "Building" },
  restarting: { variant: "active", label: "Restarting" },
  failed: { variant: "error", label: "Failed" },
};

const MAX_COMMITS = 50;

export function UpdatesSettings() {
  const { view, status, busy, updatingFrom, check, apply } = useUpdates();
  if (view === null) {
    return <SkeletonList label="Loading updates" rows={2} leading="none" secondaryLine />;
  }
  if (!view.supervised || !status) return <NotSupervised />;

  const available = status.latest !== null && status.latest.sha !== status.current.sha;
  return (
    <>
      <StatusRows
        status={status}
        available={available}
        busy={busy}
        restarting={updatingFrom !== null}
        onApply={() => void apply()}
        onCheck={() => void check()}
      />
      {available && status.commits.length > 0 && <WhatsNew commits={status.commits} />}
      {(status.phase === "building" || status.phase === "failed") && status.log.length > 0 && (
        <BuildOutput log={status.log} />
      )}
    </>
  );
}

function NotSupervised() {
  return (
    <div className="text-muted-foreground space-y-2 text-sm">
      <p className="text-foreground">
        This server was not started with <code>pnpm local</code>, so it cannot update itself.
      </p>
      <p>
        On your own machine, stop the server and start it with <code>pnpm local</code> instead. It
        keeps a built copy of the latest commit, checks for new ones and lets you update and restart
        from here. Hosted deploys update by redeploying.
      </p>
    </div>
  );
}

interface StatusRowsProps {
  status: UpdateStatus;
  available: boolean;
  busy: boolean;
  restarting: boolean;
  onApply: () => void;
  onCheck: () => void;
}

function StatusRows({ status, available, busy, restarting, onApply, onCheck }: StatusRowsProps) {
  const badge = PHASE_BADGE[status.phase];
  return (
    <div className="space-y-4">
      <div className={SETTINGS_ROWS}>
        <SettingsRow
          label={
            <span className="flex flex-wrap items-center gap-2">
              Updates
              <StatusBadge status={badge.variant} label={badge.label} />
            </span>
          }
          description={
            <>
              Following <code>{status.track}</code>
              {status.auto ? ", updating automatically" : ""}. {checkedLabel(status.lastCheckedAt)}
            </>
          }
        >
          <Button variant="outline" onClick={onCheck} disabled={busy}>
            {status.phase === "checking" ? "Checking…" : "Check now"}
          </Button>
          <Button onClick={onApply} disabled={!available || busy}>
            {applyLabel(status.phase, restarting)}
          </Button>
        </SettingsRow>
        <div className={SETTINGS_ROW}>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]">
            <ReleaseRow label="Running" release={status.current} />
            {available && status.latest && <ReleaseRow label="Available" release={status.latest} />}
          </dl>
        </div>
      </div>
      {status.error && (
        <Alert variant="destructive">
          <AlertTitle>Update failed</AlertTitle>
          <AlertDescription>{status.error}</AlertDescription>
        </Alert>
      )}
      {available && status.sandboxChanged && <SandboxChangedAlert />}
      {!available && status.latest && !busy && (
        <p className="text-muted-foreground text-sm">You are on the latest commit.</p>
      )}
      <p className="text-muted-foreground text-xs">
        The new version builds while this one keeps running; replies in progress pick up again after
        the restart. A version that fails to start is rolled back.
      </p>
    </div>
  );
}

function ReleaseRow({ label, release }: { label: string; release: UpdateRelease }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>
        v{release.version} · {release.sha.slice(0, 7)}{" "}
        <span className="text-muted-foreground">{release.subject}</span>
      </dd>
    </>
  );
}

function SandboxChangedAlert() {
  return (
    <Alert>
      <AlertTitle>The sandbox image changed</AlertTitle>
      <AlertDescription>
        After updating, run <code>pnpm sandbox:up</code> to rebuild the local sandbox.
      </AlertDescription>
    </Alert>
  );
}

function WhatsNew({ commits }: { commits: UpdateCommit[] }) {
  return (
    <SettingsGroup
      title="What's new"
      description={`${commitCountLabel(commits.length)} since the running version.`}
    >
      <ul className={cn(SETTINGS_ROW, "space-y-1 text-sm")}>
        {commits.map((commit) => (
          <li key={commit.sha} className="flex gap-2">
            <code className="text-muted-foreground shrink-0">{commit.sha}</code>
            <span>{commit.subject}</span>
          </li>
        ))}
      </ul>
    </SettingsGroup>
  );
}

function BuildOutput({ log }: { log: string[] }) {
  return (
    <section aria-label="Build output">
      <h2 className="text-muted-foreground mb-2 text-xs font-medium">Build output</h2>
      <pre className="bg-muted max-h-72 overflow-auto rounded-lg p-3 text-xs whitespace-pre-wrap">
        {log.join("\n")}
      </pre>
    </section>
  );
}

function applyLabel(phase: UpdatePhase, restarting: boolean): string {
  if (phase === "building") return "Building…";
  if (phase === "restarting" || restarting) return "Restarting…";
  return "Update & restart";
}

function checkedLabel(lastCheckedAt: number | null): string {
  return lastCheckedAt
    ? `Checked ${new Date(lastCheckedAt).toLocaleString()}.`
    : "Not checked yet.";
}

function commitCountLabel(count: number): string {
  if (count >= MAX_COMMITS) return `The latest ${MAX_COMMITS} commits`;
  return count === 1 ? "1 commit" : `${count} commits`;
}
