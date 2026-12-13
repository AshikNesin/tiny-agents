import { useMemo, useState, type ReactElement } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  GitPullRequest,
  MessagesSquare,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@groot/ui/lib/utils";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@groot/ui/context-menu";
import { useConfirm } from "@groot/ui/primitives";
import { errorMessage } from "../../lib/errors";
import { Spinner } from "../../components/ui/spinner";
import { waitingCount } from "../../lib/attention";
import { useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import {
  codeApi,
  projectChatPath,
  threadPath,
  type HarnessInfo,
  type ThreadSummary,
} from "../../lib/code/api";
import {
  STATUS_DOT,
  groupOf,
  sidebarSections,
  starterOf,
  type SidebarSection,
} from "../../lib/code/list";
import { relativeTime } from "../../lib/bot-groups";
import { codeKeys } from "../../lib/code/keys";
import type { ProjectView } from "../../../shared/api/code";
import { useResource } from "../../queries/resource";
import { PullChip, useArchive } from "./controls";
import { Kbd } from "../../components/keys";
import { ReviewList } from "./ReviewList";

function metaOf(row: ThreadSummary): string {
  if (row.status?.reason === "finished") return "";
  if (row.status?.reason) return row.status.reason;
  if (row.queuedCount) return `${row.queuedCount} queued`;
  return row.offline ? "offline" : "";
}

function ThreadMenu({
  row,
  active,
  harness,
  children,
}: {
  row: ThreadSummary;
  active: boolean;
  harness?: HarnessInfo;
  children: ReactElement;
}) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const archive = useArchive();
  const can = harness?.capabilities.threads;
  const title = row.title || "Untitled";
  const pr = row.pr;
  const remove = async () => {
    const yes = await confirm({
      title: `Delete “${title}”?`,
      description: "The thread and its transcript are deleted for good. Its branch stays.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!yes) return;
    try {
      await codeApi.remove({ params: { id: row.id } });
      if (active) navigate("/code");
      toast.success(`Deleted “${title}”`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not delete it."));
    }
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent>
        {pr && (
          <ContextMenuItem
            render={(linkProps) => (
              <a {...linkProps} href={pr.url} target="_blank" rel="noreferrer">
                {linkProps.children}
              </a>
            )}
          >
            <GitPullRequest />
            Open PR #{pr.number}
          </ContextMenuItem>
        )}
        {can?.archive && (
          <ContextMenuItem
            onSelect={() => void archive(row, !row.archived, { leave: active && !row.archived })}
          >
            {row.archived ? <ArchiveRestore /> : <Archive />}
            {row.archived ? "Unarchive" : "Archive"}
          </ContextMenuItem>
        )}
        {can?.delete && (
          <>
            {(row.pr || can.archive) && <ContextMenuSeparator />}
            <ContextMenuItem variant="destructive" onSelect={() => void remove()}>
              <Trash2 />
              Delete
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function Row({
  row,
  active,
  harness,
}: {
  row: ThreadSummary;
  active: boolean;
  harness?: HarnessInfo;
}) {
  const section = groupOf(row);
  const meta = metaOf(row);
  const starter = starterOf(row);
  return (
    <ThreadMenu row={row} active={active} harness={harness}>
      <Link
        to={threadPath(row.id)}
        aria-current={active ? "page" : undefined}
        data-testid="code-thread-row"
        data-thread={row.id}
        data-status={section}
        title={starter ? `Started by ${starter}` : undefined}
        className={cn(
          "group flex h-8 items-center gap-2 rounded-lg px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          active
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-sidebar-foreground hover:bg-sidebar-accent/60",
        )}
      >
        <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[section])} aria-hidden />
        <span className={cn("min-w-0 flex-1 truncate", row.unread && "font-medium")}>
          {row.title || "Untitled"}
        </span>
        {meta && <span className="text-muted-foreground shrink-0 text-2xs">{meta}</span>}
        {row.pr ? (
          <PullChip pr={row.pr} />
        ) : (
          !meta && (
            <span className="text-muted-foreground shrink-0 text-2xs tabular-nums">
              {relativeTime(row.updatedAt)}
            </span>
          )
        )}
      </Link>
    </ThreadMenu>
  );
}

function Archived({ activeId, harnesses }: { activeId?: string; harnesses: HarnessInfo[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="pt-1">
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        data-testid="code-archived-toggle"
        className="text-muted-foreground hover:text-foreground flex h-7 w-full items-center gap-1 px-2 text-xs font-medium"
      >
        <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} />
        Archived
      </button>
      {open && <ArchivedRows activeId={activeId} harnesses={harnesses} />}
    </section>
  );
}

function ArchivedRows({ activeId, harnesses }: { activeId?: string; harnesses: HarnessInfo[] }) {
  const archived = useResource(
    codeKeys.archived(),
    () => codeApi.list({ query: { view: "archived" } }),
    "Could not load archived threads.",
  );
  const data = archived.latest;
  if (!data) return <Spinner className="mx-2 my-1 size-3.5" />;
  const rows = data.filter((row) => !row.parentId && !row.review);
  if (rows.length === 0) return <p className="text-muted-foreground px-2 py-1 text-xs">None.</p>;
  return (
    <div className="space-y-px">
      {rows.map((row) => (
        <Row
          key={row.id}
          row={row}
          active={row.id === activeId}
          harness={harnesses.find((h) => h.id === row.instanceId)}
        />
      ))}
    </div>
  );
}

function Section({
  section,
  multi,
  collapsed,
  onToggle,
  children,
}: {
  section: SidebarSection;
  multi: boolean;
  collapsed: boolean;
  onToggle(): void;
  children: ReactElement[];
}) {
  const { projectId } = section;
  const chat = multi ? `${section.label} chat` : "Project chat";
  return (
    <section aria-label={section.label} className="pt-3">
      <div className="flex h-7 items-center gap-1 pr-1 pl-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="text-muted-foreground hover:text-sidebar-foreground flex min-w-0 flex-1 items-center gap-1 rounded-md text-left text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRight
            className={cn("size-3 shrink-0 transition-transform", !collapsed && "rotate-90")}
            aria-hidden
          />
          <span className="truncate">{section.label}</span>
          {collapsed && section.rows.length > 0 && (
            <span className="text-2xs tabular-nums">{section.rows.length}</span>
          )}
        </button>
        {projectId && (
          <Link
            to={projectChatPath(projectId)}
            data-testid="code-project-chat"
            aria-label={chat}
            title={chat}
            className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground flex size-6 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <MessagesSquare className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      {!collapsed &&
        (children.length > 0 ? (
          <div className="space-y-px">{children}</div>
        ) : (
          <p className="text-muted-foreground px-2 py-1 text-xs">No threads.</p>
        ))}
    </section>
  );
}

function connectionText(h: HarnessInfo): string {
  if (h.status.state === "connecting") return `Connecting to ${h.label}…`;
  if (h.status.state === "reconnecting") return `${h.label} is offline, retrying…`;
  return `${h.label} is not connected`;
}

function Connections({ offline }: { offline: HarnessInfo[] }) {
  const [open, setOpen] = useState(false);
  if (offline.length === 0) return null;
  const connecting = offline.some((h) => h.status.state === "connecting");
  const label = `${offline.length} ${offline.length === 1 ? "worker" : "workers"} not connected`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-label={label}
        title={label}
        data-testid="code-connections"
        className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground ml-auto flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {connecting ? (
          <Spinner className="size-3.5" />
        ) : (
          <CircleAlert className="size-3.5 opacity-70" />
        )}
        <span className="tabular-nums">{offline.length}</span>
      </button>
      {open && (
        <div className="border-sidebar-border bg-sidebar absolute inset-x-0 bottom-full border-t py-1">
          {offline.map((h) => (
            <p
              key={h.id}
              role="status"
              data-testid="code-connection"
              className="text-muted-foreground flex items-center gap-2 px-4 py-1.5 text-xs"
            >
              {h.status.state === "connecting" ? (
                <Spinner className="size-3.5 shrink-0" />
              ) : (
                <CircleAlert className="size-3.5 shrink-0 opacity-70" />
              )}
              <span className="min-w-0 truncate" title={h.status.detail}>
                {connectionText(h)}
              </span>
            </p>
          ))}
        </div>
      )}
    </>
  );
}

function BackToChats() {
  const to = useUiStore((s) => s.lastPath.chat);
  const waiting = useBotsStore((s) => waitingCount(s.bots));
  return (
    <div className="flex h-14 shrink-0 items-center px-2">
      <Link
        to={to}
        aria-label={waiting > 0 ? `Back to chats, ${waiting} waiting on you` : "Back to chats"}
        data-testid="code-back"
        className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground flex h-8 items-center gap-1.5 rounded-lg pr-2.5 pl-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ChevronLeft className="size-4" />
        Chats
        {waiting > 0 && (
          <span className="bg-primary text-primary-foreground ml-1 flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs">
            {waiting}
          </span>
        )}
      </Link>
    </div>
  );
}

export function ThreadList({
  threads,
  harnesses,
  projects,
  activeId,
  onNew,
  addingReview,
  onAddingReview,
}: {
  threads: ThreadSummary[] | null;
  harnesses: HarnessInfo[];
  projects?: ProjectView[] | null;
  activeId?: string;
  onNew(): void;
  addingReview: boolean;
  onAddingReview(open: boolean): void;
}) {
  const sections = useMemo(
    () => sidebarSections(threads ?? [], projects ?? []),
    [threads, projects],
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (key: string) =>
    setCollapsed((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const multi = (projects?.length ?? 0) > 1;
  const offline = harnesses.filter((h) => h.status.state !== "connected");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <BackToChats />
      <div className="px-2 pb-1">
        <button
          type="button"
          onClick={onNew}
          data-testid="code-new"
          className="text-sidebar-foreground hover:bg-sidebar-accent/60 flex h-8 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Plus className="size-4" />
          <span className="flex-1 text-left">New thread</span>
          <Kbd keys="n" />
        </button>
      </div>
      <nav aria-label="Threads" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {threads === null || !projects ? (
          <Spinner className="mx-2 my-2 size-4" />
        ) : sections.length === 0 ? (
          <p className="text-muted-foreground px-2 py-2 text-sm">No threads yet.</p>
        ) : (
          sections.map((section) => (
            <Section
              key={section.key}
              section={section}
              multi={multi}
              collapsed={collapsed.has(section.key)}
              onToggle={() => toggle(section.key)}
            >
              {section.rows.map((row) => (
                <Row
                  key={row.id}
                  row={row}
                  active={row.id === activeId}
                  harness={harnesses.find((h) => h.id === row.instanceId)}
                />
              ))}
            </Section>
          ))
        )}
        <ReviewList activeId={activeId} adding={addingReview} onAdding={onAddingReview} />
        <Archived activeId={activeId} harnesses={harnesses} />
      </nav>
      <div className="border-sidebar-border relative flex items-center gap-1 border-t p-2">
        <Link
          to="/settings/projects"
          data-testid="code-settings"
          className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground flex h-8 items-center gap-2 rounded-lg px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Settings className="size-4" />
          Settings
        </Link>
        <Connections offline={offline} />
      </div>
    </div>
  );
}
