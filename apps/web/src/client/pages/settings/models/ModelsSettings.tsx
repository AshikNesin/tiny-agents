import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@groot/ui/button";
import { ErrorState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { StepUpProvider } from "../../../components/vault/StepUp";
import type { Account, ProviderTemplate } from "../../../../shared/api/models";
import { useModelSettings, useTailnetGateway } from "../../../queries/models";
import { AccountCard } from "./AccountCard";
import { AddModelsDialog } from "./AddModelsDialog";
import { DefaultModels } from "./DefaultModels";
import { EditConnectionDialog } from "./EditConnectionDialog";
import { SettingsRow, SETTINGS_ROWS } from "../../../components/SettingsRows";

function ModelsSettingsBody() {
  const settings = useModelSettings();
  const data = settings.latest ?? null;
  const accounts = data?.accounts ?? null;
  const templates = useMemo(() => data?.templates ?? [], [data]);
  const roles = data?.roles ?? null;
  const [adding, setAdding] = useState<{ template?: ProviderTemplate } | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);

  const gatewayTemplate =
    accounts !== null && !accounts.some((a) => a.kind === "tiny-ai-gateway")
      ? templates.find((t) => t.kind === "tiny-ai-gateway")
      : undefined;
  const nearby = useTailnetGateway(gatewayTemplate !== undefined).latest?.gateway;

  const connected = useMemo(
    () => (accounts ?? []).some((a) => a.enabled && a.status === "ok"),
    [accounts],
  );

  return (
    <>
      <section aria-label="Model providers">
        <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
          <h2 className="text-muted-foreground text-xs font-medium">Model providers</h2>
          <Button size="sm" variant="outline" onClick={() => setAdding({})}>
            <Plus />
            Add models
          </Button>
        </div>
        {settings.status === "failed" && !data && (
          <ErrorState
            title="Couldn't load models"
            description={settings.loadError}
            onRetry={settings.refresh}
          />
        )}
        {settings.status === "loading" && <SkeletonList rows={2} secondaryLine />}
        {accounts !== null && accounts.length > 0 && (
          <div className={SETTINGS_ROWS}>
            {accounts.map((account) => (
              <AccountCard
                key={account.id}
                account={account}
                accounts={accounts}
                onEdit={() => setEditing(account)}
              />
            ))}
          </div>
        )}
        {gatewayTemplate && nearby && (
          <div className={SETTINGS_ROWS}>
            <SettingsRow
              label="tiny-ai-gateway is on your tailnet"
              description={
                nearby.keyless ? nearby.baseUrl : `${nearby.baseUrl} · it asks for a key`
              }
            >
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setAdding({ template: { ...gatewayTemplate, baseUrl: nearby.baseUrl } })
                }
              >
                Connect
              </Button>
            </SettingsRow>
          </div>
        )}
        {accounts !== null && !connected && (
          <div className="space-y-3 pt-6">
            <div>
              <p className="text-sm font-medium">
                {accounts.length === 0 ? "No model is set up" : "No provider is connected"}
              </p>
              <p className="text-muted-foreground text-sm">
                Connect a provider to give your bots a model. Keys are kept in the vault, used by
                the app only.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {templates.map((template) => (
                <Button
                  key={template.id}
                  size="sm"
                  variant="outline"
                  onClick={() => setAdding({ template })}
                >
                  {template.label}
                </Button>
              ))}
              <Button size="sm" variant="outline" onClick={() => setAdding({})}>
                Custom endpoint
              </Button>
            </div>
          </div>
        )}
      </section>

      {accounts !== null && accounts.length > 0 && (
        <DefaultModels accounts={accounts} roles={roles} />
      )}

      <AddModelsDialog
        open={adding !== null}
        onOpenChange={(open) => !open && setAdding(null)}
        templates={templates}
        {...(adding?.template ? { template: adding.template } : {})}
      />
      {editing && (
        <EditConnectionDialog key={editing.id} account={editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

export function ModelsSettings() {
  return (
    <StepUpProvider>
      <ModelsSettingsBody />
    </StepUpProvider>
  );
}
