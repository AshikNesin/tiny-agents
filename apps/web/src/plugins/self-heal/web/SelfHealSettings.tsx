import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import {
  FIXES_PER_DAY_MAX,
  OWNER_VERDICTS,
  SELF_HEAL_INTERVALS,
  type OwnerVerdict,
  type Problem,
  type SelfHeal,
  type SelfHealSettings as Settings,
} from "../contract";
import {
  fixWaitsForOwner,
  problemLabels,
  type ProblemState,
} from "../../../shared/machines/self-heal";
import { errorMessage } from "../../../client/lib/errors";
import { handoffLink } from "../../../client/lib/handoff-link";
import { useSelfHeal, useSelfHealActions } from "./queries";
import { useT3CodeStatus } from "../../../client/queries/t3code";
import { OutLink } from "../../../client/components/HandoffSummary";
import { MachineStatusBadge } from "../../../client/components/MachineStatusBadge";
import { MoreOptions } from "../../../client/components/MoreOptions";
import {
  SETTINGS_ROW,
  SettingsGroup,
  SettingsRow,
  SwitchRow,
} from "../../../client/components/SettingsRows";

const VERDICT_LABEL: Record<OwnerVerdict, string> = {
  expected: "Expected, ignore it",
  watching: "Temporary",
  setup: "My setup",
  queued: "A bug, fix it",
};

const LOCKED: readonly ProblemState[] = ["fixing", "verifying"];

type Shelf = "needs" | "working" | "fixed" | "quiet";

const SHELF: Record<ProblemState, Shelf> = {
  setup: "needs",
  unsure: "needs",
  gave_up: "needs",
  new: "working",
  queued: "working",
  fixing: "working",
  verifying: "working",
  resolved: "fixed",
  unproven: "fixed",
  expected: "quiet",
  watching: "quiet",
};

function shelfOf(problem: Problem): Shelf {
  const { fix, state } = problem;
  return state === "fixing" && fix && fixWaitsForOwner(fix.status) ? "needs" : SHELF[state];
}

const intervalLabel = (minutes: number) =>
  minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "hour" : `${minutes / 60} hours`;

export function SelfHealSettings() {
  const resource = useSelfHeal();
  if (resource.status === "loading") {
    return <SkeletonList label="Loading self-heal" rows={4} leading="none" secondaryLine />;
  }
  if (!resource.latest) {
    return <p className="text-muted-foreground text-sm">{resource.loadError}</p>;
  }
  const data = resource.latest;
  const on = (shelf: Shelf) => data.problems.filter((problem) => shelfOf(problem) === shelf);
  return (
    <div className="space-y-8">
      <Controls data={data} />
      <ProblemList title="Needs you" problems={on("needs")} />
      <ProblemList title="In progress" problems={on("working")} />
      <ProblemList title="Fixed" problems={on("fixed")} />
      {on("quiet").length > 0 && (
        <MoreOptions label={`Nothing to do (${on("quiet").length})`}>
          <ProblemList title="Nothing to do" problems={on("quiet")} />
        </MoreOptions>
      )}
      {data.problems.length === 0 && (
        <p className="text-muted-foreground text-sm">No errors caught yet.</p>
      )}
    </div>
  );
}

function statusText(data: SelfHeal): string {
  const checked = data.lastRunAt
    ? `Last checked ${formatRelativeTime(data.lastRunAt)}.`
    : "Not checked yet.";
  const missed = data.modelMissed > 0 ? " No model answered last time." : "";
  return `${checked}${missed} ${data.ignored} harmless entries skipped so far.`;
}

function Controls({ data }: { data: SelfHeal }) {
  const { save, run } = useSelfHealActions();
  const { settings } = data;
  const change = async (next: Partial<Settings>) => {
    try {
      await save.mutateAsync({ ...settings, ...next });
    } catch (error) {
      toast.error(errorMessage(error, "Could not save self-heal"));
    }
  };
  const check = async () => {
    try {
      await run.mutateAsync();
    } catch (error) {
      toast.error(errorMessage(error, "Could not check now"));
    }
  };
  return (
    <SettingsGroup
      title="Self-heal"
      description="Reads the app's own errors, sorts them with a small model, and sends real bugs to T3 Code."
    >
      <SwitchRow
        label="Check errors"
        description="Off, errors are still collected but nothing is judged or sent."
        checked={settings.enabled}
        disabled={save.isPending}
        onChange={(enabled) => void change({ enabled })}
      />
      <SettingsRow label="Check every" description={statusText(data)}>
        <Select
          value={String(settings.intervalMinutes)}
          onValueChange={(next) => void change({ intervalMinutes: Number(next) })}
        >
          <SelectTrigger aria-label="Check every" className="w-36">
            <SelectValue>{intervalLabel(settings.intervalMinutes)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {SELF_HEAL_INTERVALS.map((minutes) => (
              <SelectItem key={minutes} value={String(minutes)}>
                {intervalLabel(minutes)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={run.isPending || !settings.enabled}
          onClick={() => void check()}
        >
          {run.isPending ? "Checking…" : "Check now"}
        </Button>
      </SettingsRow>
      <SwitchRow
        label="Send bugs to T3 Code"
        description={
          data.t3codeReady
            ? "One at a time. Off, bugs wait here."
            : "Connect T3 Code in Settings first. Until then bugs wait here."
        }
        checked={settings.sendFixes}
        disabled={save.isPending}
        onChange={(sendFixes) => void change({ sendFixes })}
      />
      <SwitchRow
        label="Merge small fixes"
        description="Once CI is green. Migrations, sign-in, vault, payments and deletes always ask you."
        checked={settings.mergeFixes}
        disabled={save.isPending || !settings.sendFixes}
        onChange={(mergeFixes) => void change({ mergeFixes })}
      />
      <TextSetting
        id="self-heal-per-day"
        label="New fixes a day"
        value={String(settings.fixesPerDay)}
        inputMode="numeric"
        onSave={(value) => {
          const fixesPerDay = Number(value);
          if (Number.isInteger(fixesPerDay) && fixesPerDay > 0 && fixesPerDay <= FIXES_PER_DAY_MAX)
            return change({ fixesPerDay });
          toast.error(`Enter a number from 1 to ${FIXES_PER_DAY_MAX}.`);
        }}
      />
      <TextSetting
        id="self-heal-repo"
        label="Repository to fix"
        value={settings.repo}
        onSave={(repo) => change({ repo })}
      />
    </SettingsGroup>
  );
}

function TextSetting({
  id,
  label,
  value,
  inputMode,
  onSave,
}: {
  id: string;
  label: string;
  value: string;
  inputMode?: "numeric";
  onSave(value: string): Promise<void> | void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (draft === null || draft.trim() === value) return;
    await onSave(draft.trim());
    setDraft(null);
  };
  return (
    <SettingsRow label={label} htmlFor={id}>
      <form onSubmit={(event) => void submit(event)} className="flex w-full items-center gap-1.5">
        <Input
          id={id}
          autoComplete="off"
          inputMode={inputMode}
          value={draft ?? value}
          onChange={(event) => setDraft(event.target.value)}
        />
        {draft !== null && draft.trim() !== value && (
          <Button type="submit" size="sm" variant="outline">
            Save
          </Button>
        )}
      </form>
    </SettingsRow>
  );
}

function ProblemList({ title, problems }: { title: string; problems: Problem[] }) {
  if (problems.length === 0) return null;
  return (
    <SettingsGroup title={title}>
      {problems.map((problem) => (
        <ProblemRow key={problem.id} problem={problem} />
      ))}
    </SettingsGroup>
  );
}

function ProblemRow({ problem }: { problem: Problem }) {
  const { title, message, setting, reason, fix } = problem;
  const times = problem.count === 1 ? "Once" : `${problem.count} times`;
  return (
    <article aria-label={title} className={cn(SETTINGS_ROW, "min-w-0 space-y-2")}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{title}</h3>
        <MachineStatusBadge status={problem.state} labels={problemLabels} />
      </div>
      {setting && <p className="text-sm [overflow-wrap:anywhere]">{setting}</p>}
      {reason && <p className="text-muted-foreground text-sm [overflow-wrap:anywhere]">{reason}</p>}
      {message !== title && (
        <p className="text-muted-foreground line-clamp-3 text-xs [overflow-wrap:anywhere]">
          {message}
        </p>
      )}
      <p className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span>{`${times}, last ${formatRelativeTime(problem.lastSeenAt)}`}</span>
        {problem.seenIn.map((place) => (
          <Link
            key={place.path}
            to={place.path}
            className="hover:text-foreground underline-offset-2 hover:underline"
          >
            {place.label}
          </Link>
        ))}
      </p>
      {fix && <FixView fix={fix} title={title} />}
      {!LOCKED.includes(problem.state) && <VerdictPicker problem={problem} />}
    </article>
  );
}

function VerdictPicker({ problem }: { problem: Problem }) {
  const { decide } = useSelfHealActions();
  const pick = async (verdict: OwnerVerdict) => {
    try {
      await decide.mutateAsync({ id: problem.id, verdict });
    } catch (error) {
      toast.error(errorMessage(error, "Could not save your decision"));
    }
  };
  const current = OWNER_VERDICTS.find((verdict) => verdict === problem.state);
  return (
    <Select
      value={current ?? ""}
      onValueChange={(next) => {
        const verdict = OWNER_VERDICTS.find((one) => one === next);
        if (verdict && verdict !== current) void pick(verdict);
      }}
    >
      <SelectTrigger
        aria-label={`Decide what ${problem.title} is`}
        className="w-48"
        disabled={decide.isPending}
      >
        <SelectValue placeholder="Decide yourself">
          {current ? VERDICT_LABEL[current] : "Decide yourself"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {OWNER_VERDICTS.map((verdict) => (
          <SelectItem key={verdict} value={verdict}>
            {VERDICT_LABEL[verdict]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FixView({ fix, title }: { fix: NonNullable<Problem["fix"]>; title: string }) {
  const { reply } = useSelfHealActions();
  const baseUrl = useT3CodeStatus(fix.threads.length > 0).latest?.baseUrl ?? null;
  const [text, setText] = useState("");
  const waits = fixWaitsForOwner(fix.status);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    try {
      await reply.mutateAsync({ id: fix.id, text: text.trim() });
      setText("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not send your reply"));
    }
  };
  return (
    <div className="space-y-2">
      {fix.status === "waiting_merge" && (
        <p className="text-sm">The fix is ready for you to merge.</p>
      )}
      {fix.question && <p className="text-sm [overflow-wrap:anywhere]">{fix.question}</p>}
      {(fix.threads.length > 0 || fix.pullRequests.length > 0) && (
        <ul className="text-muted-foreground flex min-w-0 flex-col gap-0.5 text-xs">
          {fix.threads.map((thread) => {
            const link = handoffLink(thread.link, baseUrl);
            return (
              <li key={thread.threadId} className="flex min-w-0">
                {link.href ? <OutLink href={link.href}>{link.text}</OutLink> : link.text}
              </li>
            );
          })}
          {fix.pullRequests.map((pull) => (
            <li key={pull.url} className="flex min-w-0">
              <OutLink href={pull.url}>{pull.url.replace(/^https?:\/\//, "")}</OutLink>
            </li>
          ))}
        </ul>
      )}
      {waits && (
        <form onSubmit={(event) => void send(event)} className="flex items-center gap-1.5">
          <Input
            aria-label={`Reply about ${title}`}
            placeholder="Reply to T3 Code…"
            autoComplete="off"
            value={text}
            disabled={reply.isPending}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={reply.isPending || !text.trim()}>
            {reply.isPending ? "Sending…" : "Reply"}
          </Button>
        </form>
      )}
    </div>
  );
}
