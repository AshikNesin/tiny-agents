import type { ReactNode } from "react";
import { AccountSettings } from "@groot/shell/components/AccountSettings";
import { AppSettings } from "@groot/shell/components/AppSettings";
import { McpSettings } from "@groot/shell/components/McpSettings";
import { NotificationSettings } from "@groot/shell/components/NotificationSettings";
import { PasskeyManager } from "@groot/shell/components/PasskeyManager";
import { ThemeSettings } from "@groot/shell/components/ThemeSettings";
import { Navigate, useParams } from "react-router-dom";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { AssistantsSettings } from "../../components/AssistantsSettings";
import { PeopleSettings } from "../../components/PeopleSettings";
import { PhoneNotificationSettings } from "../../components/PhoneNotificationSettings";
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
};

export function SettingsPage() {
  const role = viewerRole(useViewer());
  const restricted = role !== "owner";
  const code = useCodeStore((s) => s.harnesses === null || s.harnesses.length > 0);
  const splat = (useParams()["*"] ?? "").split("/").filter(Boolean);
  if (role === "loading" || role === "unknown") return null;
  const sections = settingsSectionsFor(restricted, code);
  const first = sections[0];
  if (!first) return null;
  const active = sections.find((section) => section.id === splat[0]);
  if (!active || splat.length > 1) {
    return <Navigate to={`/settings/${(active ?? first).id}`} replace />;
  }
  return (
    <PageLayout
      title={active.label}
      description={active.description}
      maxWidth={active.wide ? "5xl" : "3xl"}
    >
      {ELEMENTS[active.id]}
    </PageLayout>
  );
}
