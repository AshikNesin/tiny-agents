import { useMemo, type ReactNode } from "react";
import { AccountSettings } from "@groot/shell/components/AccountSettings";
import { AppSettings } from "@groot/shell/components/AppSettings";
import { McpSettings } from "@groot/shell/components/McpSettings";
import { NotificationSettings } from "@groot/shell/components/NotificationSettings";
import { PasskeyManager } from "@groot/shell/components/PasskeyManager";
import { ThemeSettings } from "@groot/shell/components/ThemeSettings";
import { Settings, type SettingsSection } from "@groot/shell/pages/settings/Settings";
import { AssistantsSettings } from "../../components/AssistantsSettings";
import { PeopleSettings } from "../../components/PeopleSettings";
import { PhoneNotificationSettings } from "../../components/PhoneNotificationSettings";
import { ToolDefaultsSettings } from "../../components/ToolDefaultsSettings";
import { FeatureSettings } from "../../components/FeatureSettings";
import { PushoverKeys } from "../../components/PushoverKeys";
import { UpdatesSettings } from "../../components/UpdatesSettings";
import { BackupSettings } from "../../components/BackupSettings";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useCodeStore } from "../../store/code";
import { CodeSettingsSection } from "../code/CodeSettings";
import { ModelsSettings } from "./models/ModelsSettings";
import { settingsSectionsFor, type SettingsSectionId } from "./sections";

const ELEMENTS: Record<SettingsSectionId, ReactNode> = {
  account: <AccountSettings />,
  appearance: <ThemeSettings />,
  security: <PasskeyManager />,
  mcp: (
    <div className="space-y-6">
      <AssistantsSettings />
      <McpSettings />
    </div>
  ),
  models: <ModelsSettings />,
  features: <FeatureSettings />,
  tools: <ToolDefaultsSettings />,
  notifications: (
    <NotificationSettings
      destinations={[{ id: "webpush", label: "Phone app", details: <PhoneNotificationSettings /> }]}
      pushoverSetup={<PushoverKeys />}
    />
  ),
  people: <PeopleSettings />,
  configuration: <AppSettings />,
  backup: <BackupSettings />,
  updates: <UpdatesSettings />,
  projects: <CodeSettingsSection section="projects" />,
  github: <CodeSettingsSection section="github" />,
  reviews: <CodeSettingsSection section="reviews" />,
};

export function SettingsPage() {
  const role = viewerRole(useViewer());
  const restricted = role !== "owner";
  const code = useCodeStore((s) => s.harnesses === null || s.harnesses.length > 0);
  const sections = useMemo<SettingsSection[]>(
    () => settingsSectionsFor(restricted, code).map((s) => ({ ...s, element: ELEMENTS[s.id] })),
    [restricted, code],
  );
  if (role === "loading" || role === "unknown") return null;
  return <Settings sections={sections} />;
}
