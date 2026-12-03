import { useMemo, type ReactNode } from "react";
import { AccountSettings } from "@groot/shell/components/AccountSettings";
import { AppSettings } from "@groot/shell/components/AppSettings";
import { NotificationSettings } from "@groot/shell/components/NotificationSettings";
import { PasskeyManager } from "@groot/shell/components/PasskeyManager";
import { ThemeSettings } from "@groot/shell/components/ThemeSettings";
import { Settings, type SettingsSection } from "@groot/shell/pages/settings/Settings";
import { PeopleSettings } from "../../components/PeopleSettings";
import { PhoneNotificationSettings } from "../../components/PhoneNotificationSettings";
import { ToolDefaultsSettings } from "../../components/ToolDefaultsSettings";
import { ToolSetupSettings } from "../../components/ToolSetupSettings";
import { PushoverKeys } from "../../components/PushoverKeys";
import { UpdatesSettings } from "../../components/UpdatesSettings";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useCodeStore } from "../../store/code";
import { CodeSettingsSection } from "../code/CodeSettings";
import { ModelsSettings } from "./models/ModelsSettings";
import { settingsSectionsFor, type SettingsSectionId } from "./sections";

const ELEMENTS: Record<SettingsSectionId, ReactNode> = {
  account: <AccountSettings />,
  appearance: <ThemeSettings />,
  security: <PasskeyManager />,
  models: <ModelsSettings />,
  tools: (
    <div className="space-y-8">
      <ToolDefaultsSettings />
      <ToolSetupSettings />
    </div>
  ),
  notifications: (
    <NotificationSettings
      destinations={[{ id: "webpush", label: "Phone app", details: <PhoneNotificationSettings /> }]}
      pushoverSetup={<PushoverKeys />}
    />
  ),
  people: <PeopleSettings />,
  configuration: <AppSettings />,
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
