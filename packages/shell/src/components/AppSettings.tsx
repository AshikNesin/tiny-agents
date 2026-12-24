import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { Input } from "@groot/ui/input";
import { Form, FormField, Field } from "@groot/ui/form";
import { Skeleton, SkeletonList } from "@groot/ui/loading-skeleton";
import { useConfirm } from "@groot/ui/primitives";
import { Plus, Search, FileJson } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { z } from "zod";
import { type AppSetting, useAppSettingsData } from "@groot/shell/hooks/useAppSettingsData";
import { useSettingDraft } from "@groot/shell/hooks/useSettingDraft";
import { useAction } from "@groot/shell/lib/feedback";
import { QueryView } from "@groot/shell/lib/query-view";
import { cn } from "@groot/ui/lib/utils";

const settingKeySchema = z.object({
  key: z.string().trim().min(1, "Key is required"),
});

const CodeMirrorEditor = lazy(() =>
  import("./CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor })),
);

function AppSettingsSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      <SkeletonList rows={3} leading="none" trailing={false} />
      <div className="space-y-5">
        <div className="space-y-1.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-full rounded-lg" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-100 w-full" />
        </div>
      </div>
    </div>
  );
}

export function AppSettings() {
  const data = useAppSettingsData();
  const editor = (settings: AppSetting[]) => <SettingsEditor data={data} settings={settings} />;
  return (
    <QueryView
      query={data.settings}
      loading={<AppSettingsSkeleton />}
      subject="settings"
      empty={editor([])}
    >
      {editor}
    </QueryView>
  );
}

function SettingsEditor({
  data,
  settings,
}: {
  data: ReturnType<typeof useAppSettingsData>;
  settings: AppSetting[];
}) {
  const confirm = useConfirm();

  const [userSelectedKey, setUserSelectedKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showNewSettingForm, setShowNewSettingForm] = useState(false);

  const selectedKey = userSelectedKey ?? settings[0]?.key ?? null;
  const selected = settings.find((setting) => setting.key === selectedKey) ?? null;
  const draft = useSettingDraft(selected);

  const filteredSettings = settings.filter((setting) =>
    setting.key.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const save = useAction(
    (key: string) => data.save(key, draft.parse(), draft.description || undefined),
    {
      success: (saved) => `"${saved.key}" updated successfully`,
      errorTitle: "Save failed",
      fallback: "Unable to update setting",
    },
  );

  const remove = useAction((key: string) => data.remove(key), {
    confirm: (key) => ({
      title: "Delete setting",
      description: `Are you sure you want to delete “${key}”? This action cannot be undone.`,
      confirmLabel: "Delete",
      destructive: true,
    }),
    success: "Setting deleted successfully",
    errorTitle: "Delete failed",
    fallback: "Unable to delete setting",
    onSuccess: () => setUserSelectedKey(null),
  });

  const create = useAction((key: string) => data.create(key, {}, "New setting"), {
    success: (created) => `"${created.key}" created successfully`,
    errorTitle: "Create failed",
    fallback: "Unable to create setting",
    onSuccess: (created) => {
      setUserSelectedKey(created.key);
      setShowNewSettingForm(false);
    },
  });

  const leaveDraft = async (): Promise<boolean> =>
    !draft.isDirty ||
    confirm({
      title: "Discard unsaved changes?",
      description: `Your edits to “${selectedKey}” have not been saved.`,
      confirmLabel: "Discard",
      destructive: true,
    });

  const selectKey = async (key: string) => {
    if (key === selectedKey) return;
    if (await leaveDraft()) setUserSelectedKey(key);
  };

  const createSetting = async (key: string) => {
    if (await leaveDraft()) await create.run(key);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => void data.refresh()}>
          Refresh
        </Button>
        <Button variant="outline" size="sm" onClick={() => setShowNewSettingForm(true)}>
          <Plus />
          Add setting
        </Button>
      </div>

      {showNewSettingForm && (
        <div className="space-y-1.5 border-y border-border py-3">
          <p className="text-sm font-medium">New setting</p>
          <Form
            schema={settingKeySchema}
            defaultValues={{ key: "" }}
            onSubmit={({ key }) => createSetting(key)}
            className="flex items-start gap-1.5"
          >
            <FormField name="key" className="flex-1">
              <Input placeholder="e.g. featureFlags, theme, rateLimits" />
            </FormField>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setShowNewSettingForm(false)}>
              Cancel
            </Button>
          </Form>
          <p className="text-xs text-muted-foreground">
            Give it a descriptive key. You can edit the value next.
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <div className="min-w-0 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search settings…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>
          {settings.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">No settings yet.</p>
          ) : filteredSettings.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">No matches.</p>
          ) : (
            <div className="space-y-px">
              {filteredSettings.map((setting) => {
                const active = selectedKey === setting.key;
                return (
                  <button
                    type="button"
                    key={setting.key}
                    onClick={() => void selectKey(setting.key)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "w-full rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "bg-muted" : "hover:bg-muted/60",
                    )}
                  >
                    <div className={cn("truncate text-ui", active && "font-medium")}>
                      {setting.key}
                    </div>
                    {setting.metadata?.description && (
                      <div className="truncate text-xs text-muted-foreground">
                        {setting.metadata.description}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className={cn("min-w-0", !selectedKey && "max-md:hidden")}>
          {selectedKey ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="truncate text-sm font-medium">{selectedKey}</h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void remove.run(selectedKey)}
                  disabled={remove.isPending}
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
                <Button onClick={() => void save.run(selectedKey)} disabled={save.isPending}>
                  {save.isPending ? "Saving…" : "Save changes"}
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
      </div>
    </div>
  );
}
