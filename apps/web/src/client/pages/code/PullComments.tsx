import { PaneTabs } from "../../components/PaneTabs";
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button, metaLabelClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { relativeTime } from "../../lib/bot-groups";
import { Markdown } from "../../lib/markdown";
import {
  audienceCounts,
  byAudience,
  prComments,
  type Audience,
  type PrComment,
} from "../../lib/code/pr-comments";
import type { PullView } from "../../../shared/api/pulls";

const TABS: Array<{ id: Audience; label: string }> = [
  { id: "all", label: "All" },
  { id: "human", label: "Humans" },
  { id: "bot", label: "Bots" },
];

const HTML_COMMENT = /<!--[\s\S]*?-->/g;

const LONG = 700;

function CommentBody({ text }: { text: string }) {
  const shown = text.replace(HTML_COMMENT, "").trim();
  const long = shown.length > LONG;
  const [open, setOpen] = useState(false);
  if (!shown) return null;
  return (
    <div className="min-w-0 space-y-1">
      <div
        className={cn(
          "chat-md code-md min-w-0 text-sm [overflow-wrap:anywhere] [&_h1]:text-sm [&_h2]:text-sm [&_h3]:text-sm [&_h4]:text-sm",
          long &&
            !open &&
            "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]",
        )}
      >
        <Markdown>{shown}</Markdown>
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="text-muted-foreground hover:text-foreground text-xs"
        >
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function CommentByline({ author, bot, at }: { author: string; bot: boolean; at: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2 text-xs">
      <span className="truncate font-medium">{author.replace(/\[bot\]$/, "")}</span>
      {bot && <span className="text-muted-foreground shrink-0">bot</span>}
      <span className="text-muted-foreground shrink-0">{relativeTime(at)}</span>
    </div>
  );
}

const PILL = "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium";

export function PullComments({ pr, onAttach }: { pr: PullView; onAttach(text: string): void }) {
  const all = useMemo(() => prComments(pr), [pr]);
  const counts = audienceCounts(all);
  const [audience, setAudience] = useState<Audience>("all");
  const shown = byAudience(all, audience);

  if (all.length === 0) return null;
  return (
    <section aria-label="Comments" className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className={cn(metaLabelClass, "flex-1")}>Comments</h3>
        <PaneTabs
          label="Who wrote them"
          value={audience}
          onChange={setAudience}
          className="flex-none"
          tabs={TABS.map((t) => ({
            key: t.id,
            label: t.label,
            trail: <span className="text-xs tabular-nums opacity-70">{counts[t.id]}</span>,
          }))}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {audience === "bot" ? "No comments from bots." : "No comments from people."}
        </p>
      ) : (
        <ul className="divide-border divide-y">
          {shown.map((c) => (
            <CommentCard key={c.id} comment={c} autofix={pr.autofix} onAttach={onAttach} />
          ))}
        </ul>
      )}
    </section>
  );
}

const threadText = (c: PrComment) =>
  [
    `\`${c.where!.path}${c.where!.line ? `:${c.where!.line}` : ""}\``,
    `${c.author}: ${c.body}`,
    ...c.replies.map((r) => `${r.author}: ${r.body}`),
  ].join("\n");

function CommentBadges({ comment: c, autofix }: { comment: PrComment; autofix: boolean }) {
  return (
    <>
      {c.verdict && (
        <span
          className={cn(
            PILL,
            c.verdict === "approved" ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
          )}
        >
          {c.verdict === "approved" ? "Approved" : "Changes requested"}
        </span>
      )}
      {c.ignored && autofix && (
        <span
          className={cn(PILL, "bg-muted text-muted-foreground")}
          title="Auto-fix takes instructions only from you and trusted bots. Attach it to ask the agent."
        >
          Auto-fix skips
        </span>
      )}
    </>
  );
}

function CommentCard({
  comment: c,
  autofix,
  onAttach,
}: {
  comment: PrComment;
  autofix: boolean;
  onAttach(text: string): void;
}) {
  const settled = c.where && (c.where.resolved || c.where.outdated);
  return (
    <li className={cn("min-w-0 space-y-1.5 py-3", settled && "opacity-70")}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <CommentByline author={c.author} bot={c.bot} at={c.createdAt} />
        </div>
        <CommentBadges comment={c} autofix={autofix} />
        {c.where && !settled && (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onAttach(threadText(c))}
            aria-label="Add to the message"
            title="Add to the message"
            className="text-muted-foreground"
          >
            <Plus />
          </Button>
        )}
      </div>
      {c.where && (
        <p className="text-muted-foreground flex items-center gap-2 text-xs">
          <span className="truncate font-mono">
            {c.where.path}
            {c.where.line ? `:${c.where.line}` : ""}
          </span>
          {c.where.resolved ? (
            <span className="shrink-0">Resolved</span>
          ) : c.where.outdated ? (
            <span className="shrink-0">Outdated</span>
          ) : null}
        </p>
      )}
      <CommentBody text={c.body} />
      {c.replies.length > 0 && (
        <ul className="border-border space-y-2 border-l pl-3">
          {c.replies.map((r) => (
            <li key={r.id} className="space-y-1">
              <CommentByline author={r.author} bot={r.bot} at={r.createdAt} />
              <CommentBody text={r.body} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
