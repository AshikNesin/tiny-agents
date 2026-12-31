import { lazy, Suspense } from "react";
import { FileJson } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { Field } from "@groot/ui/form";
import { Input } from "@groot/ui/input";
import { cn } from "@groot/ui/lib/utils";
import type { useSettingDraft } from "@groot/shell/hooks/useSettingDraft";

const CodeMirrorEditor = lazy(() =>
  import("./CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor })),
);

export function SettingEditorPane({
  selectedKey,
  draft,
  onRemove,
  removing,
  onSave,
  saving,
}: {
  selectedKey: string | null;
  draft: ReturnType<typeof useSettingDraft>;
  onRemove: (key: string) => void;
  removing: boolean;
  onSave: (key: string) => void;
  saving: boolean;
}) {
  return (
    <div className={cn("min-w-0", !selectedKey && "max-md:hidden")}>
      {selectedKey ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="truncate text-sm font-medium">{selectedKey}</h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onRemove(selectedKey)}
              disabled={removing}
              className="text-destructive hover:text-destructive"
            >
              Delete
            </Button>
          </div>
          <Field label="Description" htmlFor="description">
            <Input
              id="description"
              value={draft.description}
              onChange={(e) => draft.setDescription(e.target.value)}
              placeholder="Brief description of this setting"
            />
          </Field>
          <Field label="JSON value" htmlFor="jsonEditor">
            <div className="overflow-hidden rounded-lg border border-input">
              <Suspense fallback={<div className="h-100" />}>
                <CodeMirrorEditor
                  value={draft.jsonValue}
                  height="400px"
                  onChange={(value) => draft.setJsonValue(value)}
                  basicSetup={{
                    lineNumbers: true,
                    highlightActiveLineGutter: true,
                    highlightActiveLine: true,
                    foldGutter: true,
                  }}
                />
              </Suspense>
            </div>
          </Field>
          <div className="flex items-center justify-end gap-1.5">
            {draft.isDirty && (
              <p className="mr-auto text-xs text-muted-foreground" role="status">
                {draft.serverChanged
                  ? "Unsaved changes. The saved value changed since you started editing."
                  : "Unsaved changes"}
              </p>
            )}
            {draft.isDirty && (
              <Button variant="ghost" onClick={draft.discard}>
                Discard
              </Button>
            )}
            <Button onClick={() => onSave(selectedKey)} disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      ) : (
        <EmptyState
          icon={FileJson}
          title="No setting selected"
          description="Choose a setting from the list to edit its value."
        />
      )}
    </div>
  );
}
