import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Form, FormField } from "@groot/ui/form";
import { Skeleton, SkeletonList } from "@groot/ui/loading-skeleton";
import { useConfirm } from "@groot/ui/primitives";
import { Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { type AppSetting, useAppSettingsData } from "@groot/shell/hooks/useAppSettingsData";
import { useSettingDraft } from "@groot/shell/hooks/useSettingDraft";
import { useAction } from "@groot/shell/lib/feedback";
import { QueryView } from "@groot/shell/lib/query-view";
import { SettingEditorPane } from "./AppSettingsEditorPane.internal";
import { SettingsKeyList } from "./AppSettingsKeyList.internal";

const settingKeySchema = z.object({
  key: z.string().trim().min(1, "Key is required"),
});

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
  const [showNewSettingForm, setShowNewSettingForm] = useState(false);

  const selectedKey = userSelectedKey ?? settings[0]?.key ?? null;
  const selected = settings.find((setting) => setting.key === selectedKey) ?? null;
  const draft = useSettingDraft(selected);

  const save = useAction(
    (key: string) => data.save(key, draft.parse(), draft.description || undefined),
    {
      success: (saved) => `Saved “${saved.key}”`,
      errorTitle: "Save failed",
      fallback: "Unable to update setting",
    },
  );

  const remove = useAction((key: string) => data.remove(key), {
    confirm: (key) => ({
      title: `Delete “${key}”?`,
      description: "The setting and its value are removed for every user. This cannot be undone.",
      confirmLabel: "Delete",
      destructive: true,
    }),
    errorTitle: "Delete failed",
    fallback: "Unable to delete setting",
    onSuccess: () => setUserSelectedKey(null),
  });

  const create = useAction((key: string) => data.create(key, {}, "New setting"), {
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
          <p className="text-xs text-muted-foreground">Name its key. You edit the value next.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <SettingsKeyList
          settings={settings}
          selectedKey={selectedKey}
          onSelect={(key) => void selectKey(key)}
        />
        <SettingEditorPane
          selectedKey={selectedKey}
          draft={draft}
          onRemove={(key) => void remove.run(key)}
          removing={remove.isPending}
          onSave={(key) => void save.run(key)}
          saving={save.isPending}
        />
      </div>
    </div>
  );
}
