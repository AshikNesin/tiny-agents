import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { Label } from "@groot/ui/label";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type {
  MemoryPageRecord,
  MemoryPageScope,
  MemoryRevisionSource,
} from "../../../shared/api/memories";
import { errorMessage } from "../../lib/errors";
import { submitOnModEnter } from "../../lib/form-keys";
import { codeBlockClass, rowsClass } from "../../components/library";
import { useMemoryPageMutations, useMemoryPageRevisions } from "../../queries/memory";

export const SOURCE_LABELS: Record<MemoryRevisionSource, string> = {
  user: "You",
  tool: "Bot",
  capture: "Auto-learned",
  dream: "Tidied up",
  undo: "Undo",
  migration: "Migrated",
};

function slugifyTopic(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.md$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 62);
}

export function NewTopicDialog({
  target,
  onOpenChange,
  onCreated,
}: {
  target: { scope: MemoryPageScope; botId: string | null; label: string } | null;
  onOpenChange: (open: boolean) => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const { savePage } = useMemoryPageMutations();
  const slug = useMemo(() => slugifyTopic(name), [name]);
  const prefix = target?.scope === "owner" ? "shared" : "topics";
  const fullPath = slug ? `${prefix}/${slug}.md` : "";
  const missing = !fullPath
    ? "Name the topic to create it."
    : !content.trim()
      ? "Write a note to create the topic."
      : null;

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || missing || saving) return;
    setSaving(true);
    try {
      await savePage.mutateAsync({
        scope: target.scope,
        botId: target.botId,
        path: fullPath,
        content: content.trim(),
      });
      toast.success(`Created ${fullPath}`);
      setName("");
      setContent("");
      await onCreated();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to create topic"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New topic</DialogTitle>
          <DialogDescription>
            {target ? `Loaded only when needed, for ${target.label}.` : ""}
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="contents" onSubmit={(event) => void create(event)}>
          <div className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="topic-name">Topic name</Label>
              <Input
                id="topic-name"
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. deployment, writing-style, clients"
              />
              {fullPath && <p className="text-muted-foreground font-mono text-xs">{fullPath}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-content">
                Notes{" "}
                <span className="font-normal text-muted-foreground">(Markdown, required)</span>
              </Label>
              <Textarea
                id="topic-content"
                required
                rows={6}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                onKeyDown={submitOnModEnter}
                placeholder="- Staging runs on port 4100&#10;- Deploy with pnpm deploy"
                className="font-mono text-[13px]"
              />
            </div>
          </div>
          <DialogFooter className="sm:items-center">
            {missing && <p className="text-xs text-muted-foreground sm:mr-auto">{missing}</p>}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={missing !== null || saving}
              title={missing ?? undefined}
            >
              {saving ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RevisionHistoryDialog({
  page,
  onOpenChange,
  onUndone,
}: {
  page: MemoryPageRecord | null;
  onOpenChange: (open: boolean) => void;
  onUndone: () => Promise<void>;
}) {
  const { data, isLoading } = useMemoryPageRevisions(page?.id ?? null);
  const { undoPage, savePage } = useMemoryPageMutations();
  const [undoing, setUndoing] = useState(false);

  const restore = async (content: string, revision: number) => {
    if (!page) return;
    setUndoing(true);
    try {
      await savePage.mutateAsync({
        scope: page.scope,
        botId: page.botId,
        path: page.path,
        content,
        expectedRevision: page.revision,
      });
      toast.success(`Restored v${revision} of ${page.path}`);
      await onUndone();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't restore that version"));
    } finally {
      setUndoing(false);
    }
  };

  const undo = async () => {
    if (!page) return;
    setUndoing(true);
    try {
      await undoPage.mutateAsync(page.id);
      toast.success(`Reverted ${page.path}`);
      await onUndone();
    } catch (error) {
      toast.error(errorMessage(error, "Undo failed"));
    } finally {
      setUndoing(false);
    }
  };

  const revisions = data?.revisions ?? [];

  return (
    <Dialog open={page !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>History of {page?.path}</DialogTitle>
          <DialogDescription>
            Every change is recorded. Restore any version, or undo the latest change.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-80 overflow-y-auto">
          {isLoading ? (
            <SkeletonList rows={3} leading="none" />
          ) : revisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No revisions recorded yet.</p>
          ) : (
            <ul role="list" className={rowsClass}>
              {revisions.map((rev) => (
                <li key={rev.id} className="space-y-1.5 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm text-foreground">
                      v{rev.revision} · {SOURCE_LABELS[rev.source]}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatRelativeTime(rev.createdAt)}
                    </span>
                  </div>
                  {rev.reason && <p className="text-xs text-muted-foreground">{rev.reason}</p>}
                  <pre className={cn(codeBlockClass, "max-h-32")}>{rev.content || "(empty)"}</pre>
                  {page && rev.content !== page.content && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={undoing}
                      onClick={() => void restore(rev.content, rev.revision)}
                      aria-label={`Restore version ${rev.revision}`}
                    >
                      Restore this version
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {revisions.length > 0 && (
            <Button disabled={undoing} onClick={() => void undo()}>
              {undoing ? "Reverting…" : "Undo latest change"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
