import { useMemo, useState } from "react";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { Label } from "@groot/ui/label";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { metaLabelClass } from "@groot/ui/typography";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type {
  MemoryPageRecord,
  MemoryPageScope,
  MemoryRevisionSource,
} from "../../../shared/api/memories";
import { errorMessage } from "../../lib/errors";
import { useMemoryPageMutations, useMemoryPageRevisions } from "../../queries/memory";

export const SOURCE_LABELS: Record<MemoryRevisionSource, string> = {
  user: "You",
  tool: "Bot",
  capture: "Auto-learned",
  dream: "Dream",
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

  const create = async () => {
    if (!target || !fullPath || !content.trim()) return;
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
          <DialogTitle>New topic page</DialogTitle>
          <DialogDescription>
            {target
              ? `Loaded on demand for ${target.label}, costing zero tokens until needed.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="topic-name">Topic name</Label>
            <Input
              id="topic-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. deployment, writing-style, clients"
            />
            {fullPath && <p className="text-muted-foreground font-mono text-xs">{fullPath}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="topic-content">Notes (Markdown)</Label>
            <Textarea
              id="topic-content"
              rows={6}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="- Staging runs on port 4100&#10;- Deploy with pnpm deploy"
              className="font-mono text-[0.9em]"
            />
          </div>
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void create()} disabled={!fullPath || !content.trim() || saving}>
            {saving ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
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
  const { undoPage } = useMemoryPageMutations();
  const [undoing, setUndoing] = useState(false);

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
          <DialogTitle className="font-mono text-[0.9em]">{page?.path} history</DialogTitle>
          <DialogDescription>
            Every automatic and manual change is recorded so you can roll back in one click.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-80 space-y-3 overflow-y-auto">
          {isLoading ? (
            <SkeletonList rows={3} />
          ) : revisions.length === 0 ? (
            <p className="text-muted-foreground text-sm">No revisions recorded yet.</p>
          ) : (
            revisions.map((rev) => (
              <div key={rev.id} className="space-y-1.5 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={metaLabelClass}>
                    v{rev.revision} · {SOURCE_LABELS[rev.source]}
                  </span>
                  <span className="text-muted-foreground">{formatRelativeTime(rev.createdAt)}</span>
                </div>
                {rev.reason && <p className="text-xs font-medium">{rev.reason}</p>}
                <pre className="bg-muted/50 max-h-32 overflow-auto rounded p-2 font-mono text-xs whitespace-pre-wrap">
                  {rev.content || "(empty)"}
                </pre>
              </div>
            ))
          )}
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {revisions.length > 0 && (
            <Button variant="secondary" disabled={undoing} onClick={() => void undo()}>
              <RotateCcw className="size-3.5" />
              {undoing ? "Reverting…" : "Undo latest change"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
