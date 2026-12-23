import { useOwnerWebPlugins } from "../../lib/use-owner-web-plugins";
import { SettingsCards } from "../../lib/web-slots";
import { webGifts } from "../../plugins";
import { Suspense, type ReactNode } from "react";
import { AppSettings } from "@groot/shell/components/AppSettings";
import { McpSettings } from "@groot/shell/components/McpSettings";
import { NotificationSettings } from "@groot/shell/components/NotificationSettings";
import { PasskeyManager } from "@groot/shell/components/PasskeyManager";
import { ThemeSettings } from "@groot/shell/components/ThemeSettings";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/media-query";
import { MoreOptions } from "../../components/MoreOptions";
import { rowClass, rowsClass, sectionLabelClass } from "../../components/library";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { AccountSection } from "../../components/AccountSection";
import { AssistantsSettings } from "../../../core-plugins/assistants/web/public";
import { T3CodeSettings } from "../../../core-plugins/t3code/web/public";
import { BrowserSettings } from "../../components/BrowserSettings";
import { CommandLineSettings } from "../../components/CommandLineSettings";
import { PeopleSettings } from "../../components/PeopleSettings";
import { PhoneNotificationSettings } from "../../components/PhoneNotificationSettings";
import { FeatureSettings } from "../../components/FeatureSettings";
import { OptionFields } from "../../components/OptionFields";
import { PushoverKeys } from "../../components/PushoverKeys";
import { OwnerPluginsSettings } from "../../components/OwnerPluginsSettings";
import { SandboxSettings } from "../../components/SandboxSettings";
import { SETTINGS_ROW, SettingsGroup } from "../../components/SettingsRows";
import { UpdatesSettings } from "../../components/UpdatesSettings";
import { useViewer, viewerRole } from "../../queries/viewer";
import { ModelsSettings } from "./models/ModelsSettings";
import {
  mergedSectionFor,
  settingsNavFor,
  settingsSectionsFor,
  type SettingsSectionId,
} from "./sections";

function AccountClock() {
  if (viewerRole(useViewer()) !== "owner") return null;
  return (
    <SettingsGroup title="Clock" description="What bots read as now.">
      <div className={SETTINGS_ROW}>
        <OptionFields feature="clock" />
      </div>
    </SettingsGroup>
  );
}

const ELEMENTS: Record<SettingsSectionId, ReactNode> = {
  account: (
    <div className="space-y-8">
      <AccountSection />
      <ThemeSettings />
      <AccountClock />
      <PasskeyManager />
    </div>
  ),
  mcp: (
    <div className="space-y-6">
      <AssistantsSettings />
      <CommandLineSettings />
      <McpSettings />
      <T3CodeSettings />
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
  browser: <BrowserSettings />,
  sandbox: <SandboxSettings />,
  plugins: <OwnerPluginsSettings />,
  server: (
    <div className="space-y-8">
      <UpdatesSettings />
      <MoreOptions label="Advanced: app-wide configuration">
        <AppSettings />
      </MoreOptions>
    </div>
  ),
};

function SectionList({ guest }: { guest: boolean }) {
  return (
    <PageLayout title="Settings">
      <nav aria-label="All settings" className="space-y-6">
        {settingsNavFor(guest).map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className={sectionLabelClass}>{group.label}</h2>
            <ul className={rowsClass}>
              {group.items.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className={rowClass}>
                    <item.icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-sm">{item.label}</span>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground/60" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </PageLayout>
  );
}

export function SettingsPage() {
  const role = viewerRole(useViewer());
  const restricted = role !== "owner";
  const splat = (useParams()["*"] ?? "").split("/").filter(Boolean);
  const { search, hash } = useLocation();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  useOwnerWebPlugins();
  if (role === "loading" || role === "unknown") return null;
  const sections = settingsSectionsFor(restricted);
  const first = sections[0];
  if (!first) return null;
  if (splat.length === 0 && !desktop) return <SectionList guest={restricted} />;
  const merged = splat[0] ? mergedSectionFor(splat[0]) : undefined;
  const active = sections.find((section) => section.id === (merged ?? splat[0]));
  if (!active || splat.length > 1 || merged) {
    return (
      <Navigate to={{ pathname: `/settings/${(active ?? first).id}`, search, hash }} replace />
    );
  }
  return (
    <PageLayout title={active.label} maxWidth="3xl">
      {active.card ? (
        <Suspense fallback={null}>
          <active.card />
        </Suspense>
      ) : (
        <div className="space-y-8">
          {webGifts(SettingsCards)
            .filter((given) => given.section === active.id)
            .map(({ card: Card }, index) => (
              <Suspense key={index} fallback={null}>
                <Card />
              </Suspense>
            ))}
          {ELEMENTS[active.id as SettingsSectionId]}
        </div>
      )}
    </PageLayout>
  );
}
