import type { Account } from "../../../../shared/api/models";
import type { ModelPickerOption } from "../../../components/ModelPicker";

export function modelOptions(
  accounts: Account[],
  types: "chat" | "classifier" | readonly ("chat" | "classifier")[] = "chat",
): ModelPickerOption[] {
  const allowed = typeof types === "string" ? [types] : types;
  return allowed.flatMap((type) =>
    accounts.flatMap((account) =>
      account.models
        .filter((model) => model.type === type && model.enabled)
        .map((model) => ({
          id: model.id,
          label: model.name,
          group: account.name,
          ...(type === "classifier" ? { description: "Classifier" } : {}),
          keywords: [model.upstreamId, ...(type === "classifier" ? ["classifier"] : [])],
        })),
    ),
  );
}
