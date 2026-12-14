import { useMemo } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { errorMessage } from "../../../lib/errors";
import type { Account, ModelRole, Roles } from "../../../../shared/api/models";
import { useModelMutations } from "../../../queries/models";
import { ModelPicker, type ModelPickerOption } from "../../../components/ModelPicker";
import { ROLE_LABEL, ROLES } from "./model-labels";
import { modelOptions } from "./model-options";
import { SETTINGS_ROW, SettingsGroup } from "../../../components/SettingsRows";

function fallbackLabel(options: ModelPickerOption[], modelId: string | null): string {
  const option = modelId ? options.find((o) => o.id === modelId) : undefined;
  if (!option) return modelId ? "Default (fallback)" : "None";
  return `${option.group ? `${option.group} / ` : ""}${option.label} (fallback)`;
}

export function DefaultModels({ accounts, roles }: { accounts: Account[]; roles: Roles | null }) {
  const chat = useMemo(() => modelOptions(accounts), [accounts]);
  const classifiers = useMemo(() => modelOptions(accounts, "classifier"), [accounts]);
  const { setRoles } = useModelMutations();
  const setRole = async (role: ModelRole, modelId: string | null) => {
    try {
      await setRoles.mutateAsync({ [role]: modelId });
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't set the model"));
    }
  };
  if (!roles) return null;
  return (
    <SettingsGroup title="Default models">
      {ROLES.map((role) => {
        const options = role === "classifier" ? classifiers : chat;
        const current = roles[role];
        const label = ROLE_LABEL[role];
        return (
          <div
            key={role}
            className={cn(
              SETTINGS_ROW,
              "grid gap-x-6 gap-y-2 min-[32rem]:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] min-[32rem]:items-center",
            )}
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">{label.title}</p>
              <p className="text-muted-foreground text-sm">{label.description}</p>
            </div>
            <div className="flex min-w-0 items-center gap-1.5">
              <ModelPicker
                className="min-w-0 flex-1"
                value={current.fallback ? "" : (current.modelId ?? "")}
                options={options}
                onChange={(value) => setRole(role, value)}
                label={label.title}
                placeholder={fallbackLabel(options, current.modelId)}
              />
              {!current.fallback && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setRole(role, null)}
                >
                  Reset
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </SettingsGroup>
  );
}
