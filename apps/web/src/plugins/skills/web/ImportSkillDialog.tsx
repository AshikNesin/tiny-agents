import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { TriangleAlert } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogBody,
} from "@groot/ui/dialog";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { Label } from "@groot/ui/label";
import type { Skill, SkillPreview } from "../contract";
import { useSkillMutations } from "./queries";
import { PaneTabs } from "../../../client/components/PaneTabs";
import { SkillFileList } from "./SkillFileList";
import { errorMessage } from "../../../client/lib/errors";
import { submitOnModEnter } from "../../../client/lib/form-keys";
import { Markdown } from "../../../client/lib/markdown";

type Mode = "paste" | "github";

const MODES = [
  { key: "paste", label: "Paste" },
  { key: "github", label: "GitHub URL" },
] as const;

const PASTE_PLACEHOLDER = `---
name: my-skill
description: What this skill does and when to load it
---

Instructions in markdown…`;

export function ImportSkillDialog({
  open,
  onOpenChange,
  onInstalled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInstalled: (skill: Skill) => void;
}) {
  const [mode, setMode] = useState<Mode>("paste");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<SkillPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const mutations = useSkillMutations();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMode("paste");
      setContent("");
      setUrl("");
      setPreview(null);
      setLoading(false);
      setInstalling(false);
    }
  }

  const canSubmit = mode === "paste" ? content.trim().length > 0 : url.trim().length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (preview) return void install();
    if (!canSubmit || loading) return;
    setLoading(true);
    try {
      const parsed =
        mode === "paste"
          ? await mutations.preview.mutateAsync({ source: "paste", content })
          : await mutations.preview.mutateAsync({ source: "github", url: url.trim() });
      setPreview(parsed);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to preview skill"));
    } finally {
      setLoading(false);
    }
  };

  const install = async () => {
    if (!preview || installing || preview.exists) return;
    setInstalling(true);
    try {
      const skill = await mutations.create.mutateAsync({
        name: preview.name,
        description: preview.description,
        body: preview.body,
        files: preview.files,
        ...(preview.sourceUrl ? { source: "url", sourceUrl: preview.sourceUrl } : {}),
      });
      toast.success("Skill installed");
      onOpenChange(false);
      onInstalled(skill);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to install skill"));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import skill</DialogTitle>
          <DialogDescription>
            {preview
              ? "Review the parsed skill before installing."
              : "Bring in a skill from pasted SKILL.md content or a GitHub link."}
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
          <DialogBody>
            {preview ? (
              <div className="space-y-4">
                <div>
                  <p className="font-mono text-ui text-foreground">{preview.name}</p>
                  <p className="text-sm text-muted-foreground">{preview.description}</p>
                </div>
                <div className="max-h-64 space-y-3 overflow-y-auto">
                  {preview.body.trim() ? (
                    <div className="chat-md min-w-0 rounded-lg bg-muted/50 p-3 text-sm">
                      <Markdown>{preview.body}</Markdown>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No instructions body.</p>
                  )}
                  <SkillFileList files={preview.files} />
                </div>
                {preview.warnings.length > 0 && (
                  <ul className="space-y-1.5">
                    {preview.warnings.map((warning) => (
                      <li key={warning} className="flex items-start gap-2 text-xs text-warning">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                        {warning}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <PaneTabs label="Import from" tabs={MODES} value={mode} onChange={setMode} />
                {mode === "paste" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="import-content">SKILL.md content</Label>
                    <Textarea
                      id="import-content"
                      rows={10}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      onKeyDown={submitOnModEnter}
                      placeholder={PASTE_PLACEHOLDER}
                      className="font-mono text-ui"
                    />
                    <p className="text-xs text-muted-foreground">
                      Needs frontmatter with a name and a description.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="import-url">GitHub URL</Label>
                    <Input
                      id="import-url"
                      type="url"
                      value={url}
                      maxLength={2000}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://github.com/owner/repo/tree/main/skills/my-skill"
                    />
                    <p className="text-xs text-muted-foreground">
                      A link to a public skill folder or its SKILL.md.
                    </p>
                  </div>
                )}
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            {preview ? (
              <>
                <Button type="button" variant="outline" onClick={() => setPreview(null)}>
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={installing || preview.exists}
                  title={preview.exists ? "A skill with this name already exists" : undefined}
                >
                  Install
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!canSubmit || loading}>
                  {loading ? "Previewing…" : "Preview"}
                </Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
