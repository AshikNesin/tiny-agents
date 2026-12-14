import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { BotListEntry } from "../../../shared/api/bots";
import { isActive, relativeTime } from "../../lib/bot-groups";
import { attentionOf } from "../../lib/attention";
import { projectChatPath } from "../../lib/code/api";
import { FolderGit2 } from "lucide-react";
import { SIDEBAR_ICON, SIDEBAR_ROW } from "./SidebarFrame";
import { MoreRow, SidebarSection } from "./SidebarSection";

const SHOWN = 3;

export function ProjectsSection({
  bots,
  onNavigate = () => {},
}: {
  bots: readonly BotListEntry[];
  onNavigate?: () => void;
}) {
  const { pathname } = useLocation();
  const projects = useMemo(
    () =>
      bots
        .filter((bot): bot is BotListEntry & { projectId: string } => bot.projectId !== null)
        .filter((bot) => !isActive(bot))
        .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt)),
    [bots],
  );
  const [expanded, setExpanded] = useState(false);
  if (projects.length === 0) return null;
  const head = projects.slice(0, SHOWN);
  const active = projects.find(
    (bot) => pathname === `/chats/${bot.id}` || pathname === projectChatPath(bot.projectId),
  );
  const shown =
    expanded || projects.length <= SHOWN
      ? projects
      : active && !head.includes(active)
        ? [...head, active]
        : head;
  return (
    <SidebarSection title="Projects">
      <ul className="space-y-px">
        {shown.map((bot) => {
          const to = `/chats/${bot.id}`;
          const active = pathname === to || pathname === projectChatPath(bot.projectId);
          const { unread } = attentionOf(bot);
          return (
            <li key={bot.id}>
              <Link
                to={to}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                data-project={bot.projectId}
                className={SIDEBAR_ROW}
              >
                <FolderGit2 className={SIDEBAR_ICON} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                {unread && !active && (
                  <span
                    aria-label="Unread"
                    className="bg-foreground block size-1.5 shrink-0 rounded-full"
                  />
                )}
                {bot.lastMessagePreview && (
                  <span className="text-muted-foreground/80 shrink-0 text-[11px] tabular-nums">
                    {relativeTime(bot.lastActivityAt)}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {projects.length > SHOWN && (
        <MoreRow
          hidden={projects.length - shown.length}
          expanded={expanded}
          onToggle={() => setExpanded((v) => !v)}
        />
      )}
    </SidebarSection>
  );
}
