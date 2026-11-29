import { useMemo, useState } from "react";
import { Link, matchPath, useLocation } from "react-router-dom";
import { cn } from "@groot/ui/lib/utils";
import type { BotListEntry } from "../../../shared/api/bots";
import { ACTIVE_FOLD_LIMIT, activeGroups } from "../../lib/active-list";
import { relativeTime } from "../../lib/bot-groups";
import { threadPath, type ThreadSummary } from "../../lib/code/api";
import { groupOf, STATUS_DOT, starterOf } from "../../lib/code/list";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useCodeStore } from "../../store/code";
import { BotAvatar } from "../BotAvatar";
import { BotRow, GroupLabel } from "./BotsSection";
import { useCodeAvailable } from "./ModeSwitch";
import { MoreRow, SidebarSection } from "./SidebarSection";

const NO_THREADS: ThreadSummary[] = [];

function ThreadRow({
  row,
  active,
  onNavigate,
}: {
  row: ThreadSummary;
  active: boolean;
  onNavigate: () => void;
}) {
  const starter = starterOf(row);
  const status = groupOf(row);
  const asks = row.status?.reason === "asks you";
  return (
    <li>
      <Link
        to={threadPath(row.id)}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        data-thread={row.id}
        data-status={status}
        title={starter ? `Started by ${starter}` : undefined}
        className={cn(
          "focus-visible:ring-sidebar-ring flex h-9 items-center gap-2.5 rounded-xl px-1.5 text-sm outline-none focus-visible:ring-1",
          active ? "bg-sidebar-accent" : "hover:bg-sidebar-accent",
        )}
      >
        <span className="relative grid size-6 shrink-0 place-items-center" aria-hidden>
          {starter ? (
            <BotAvatar name={row.startedBy?.name ?? starter} className="size-6" />
          ) : (
            <span className="bg-sidebar-accent size-6 rounded-lg" />
          )}
          <span
            className={cn(
              "ring-sidebar absolute size-2 rounded-full ring-2",
              starter ? "-right-0.5 -bottom-0.5" : "",
              STATUS_DOT[status],
            )}
          />
        </span>
        <span className={cn("min-w-0 flex-1 truncate", row.unread && "font-medium")}>
          {row.title || "Untitled"}
        </span>
        {starter && <span className="sr-only">, started by {starter}</span>}
        <span
          className={cn(
            "shrink-0 text-xs",
            asks ? "text-foreground font-medium" : "text-muted-foreground",
          )}
        >
          {asks ? "asks you" : relativeTime(row.updatedAt)}
        </span>
      </Link>
    </li>
  );
}

export function ActiveSection({
  bots,
  activeId,
  onNavigate = () => {},
}: {
  bots: BotListEntry[];
  activeId: string | null;
  onNavigate?: () => void;
}) {
  const { pathname } = useLocation();
  const owner = viewerRole(useViewer()) === "owner";
  const withThreads = useCodeAvailable() && owner;
  const storeThreads = useCodeStore((s) => s.threads);
  const threads = withThreads ? (storeThreads ?? NO_THREADS) : NO_THREADS;
  const [expanded, setExpanded] = useState(false);
  const { groups, more } = useMemo(
    () => activeGroups(bots, threads, expanded ? Number.MAX_SAFE_INTEGER : ACTIVE_FOLD_LIMIT),
    [bots, threads, expanded],
  );
  if (groups.length === 0) return null;
  const openThread = matchPath("/code/t/:threadId", pathname)?.params.threadId ?? null;
  return (
    <SidebarSection
      title="Active"
      action={
        withThreads && (
          <Link
            to="/code"
            onClick={onNavigate}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-sidebar-ring rounded-lg px-1.5 text-xs outline-none focus-visible:ring-1"
          >
            All threads
          </Link>
        )
      }
    >
      {groups.map((group) => (
        <div key={group.key}>
          <GroupLabel>{group.label}</GroupLabel>
          <ul className="space-y-0.5" aria-label={group.label}>
            {group.items.map((item) =>
              item.kind === "bot" ? (
                <BotRow
                  key={`bot-${item.id}`}
                  bot={item.bot}
                  active={item.id === activeId}
                  onNavigate={onNavigate}
                />
              ) : (
                <ThreadRow
                  key={`thread-${item.id}`}
                  row={item.thread}
                  active={item.id === openThread}
                  onNavigate={onNavigate}
                />
              ),
            )}
          </ul>
        </div>
      ))}
      {(more > 0 || expanded) && (
        <MoreRow hidden={more} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
      )}
    </SidebarSection>
  );
}
