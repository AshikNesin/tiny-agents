import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Check } from "lucide-react";
import { Button } from "@groot/ui/button";
import { askLabels } from "../../../shared/task-state";
import { HandoffSummary } from "../../t3code/web/public";
import { itemHref, itemTitle, itemWho, type AskItem } from "./task-inbox";
import { Age, Due, Flag, TitleLine, Who } from "./inbox-parts";
import { useTaskActions } from "./queries";
import { BotWaitsInPlace, TaskWaitsInPlace } from "./TaskWaits";
import { parseDue } from "./task-quick-add";
import { StateDot, TriageCard, FROM_HOME } from "./task-ui";

function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-muted/20 px-3.5 py-2">
      {children}
    </div>
  );
}

function AskAnswer({ item, highlighted }: { item: AskItem; highlighted: boolean }) {
  const actions = useTaskActions();
  const { ask } = item;
  if (item.kind === "outside") {
    const { outside } = item;
    if (outside.kind === "chat") {
      return (
        <BotWaitsInPlace botId={outside.bot.id} botName={outside.bot.name} aimed={highlighted} />
      );
    }
    if (outside.kind === "handoff") {
      return (
        <div className="min-w-0 border-t border-border/60 bg-muted/20 px-3.5 py-2.5">
          <HandoffSummary handoff={outside.handoff} by={outside.bot.name} actions compact />
        </div>
      );
    }
    return (
      <ActionBar>
        <Button size="sm" variant="outline" render={<Link to="/settings/mcp" />}>
          Sign in
        </Button>
      </ActionBar>
    );
  }
  const { task } = item;
  if (ask.kind === "approve" || ask.kind === "answer") {
    return <TaskWaitsInPlace task={task} aimed={highlighted} />;
  }
  if (ask.kind === "due") {
    return (
      <ActionBar>
        <Button size="sm" variant="outline" onClick={() => actions.markDone(task)}>
          <Check aria-hidden />
          Done
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void actions.save(task, { dueAt: parseDue("Tomorrow")?.toISOString() ?? null })
          }
        >
          Tomorrow
        </Button>
      </ActionBar>
    );
  }
  return (
    <ActionBar>
      {task.bot && (
        <Button size="sm" variant="outline" onClick={() => void actions.retry(task)}>
          Try again
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        render={<Link to={`/tasks/${task.id}`} state={FROM_HOME} />}
      >
        Open
      </Button>
    </ActionBar>
  );
}

export function AskCard({
  item,
  highlighted,
  later,
}: {
  item: AskItem;
  highlighted: boolean;
  later: ReactNode;
}) {
  const href = itemHref(item);
  const title = itemTitle(item);
  const task = item.kind === "task" ? item.task : null;
  const line = (
    <TitleLine title={title} line={item.ask.summary} strong>
      {task && item.ask.kind !== "due" && <Due task={task} />}
    </TitleLine>
  );
  return (
    <TriageCard highlighted={highlighted}>
      <div className="group/row flex min-w-0 items-center gap-3 px-3.5 py-2">
        <StateDot state="ask" label={askLabels[item.ask.kind].label} />
        <Who name={itemWho(item)} />
        {href ? (
          <Link to={href} state={FROM_HOME} className="group min-w-0 flex-1 text-left">
            {line}
          </Link>
        ) : (
          <span className="min-w-0 flex-1">{line}</span>
        )}
        {task && <Flag task={task} />}
        <Age at={item.ask.since} />
        <span className="flex shrink-0 items-center">
          {later}
          {href && (
            <Button
              size="icon-sm"
              variant="quiet"
              aria-label={`Open "${title}"`}
              title={`Open "${title}"`}
              render={<Link to={href} state={FROM_HOME} />}
            >
              <ArrowUpRight className="size-3.5" aria-hidden />
            </Button>
          )}
        </span>
      </div>
      <AskAnswer item={item} highlighted={highlighted} />
    </TriageCard>
  );
}
