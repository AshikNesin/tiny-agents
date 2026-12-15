import type { ClassifierAnswer, ClassifierContext } from "@earendil-works/pi-ai";
import type { Models } from "@earendil-works/pi-ai/models";
import type { ModelCatalog } from "@tiny-agents/models";

export type { ClassifierAnswer, ClassifierQuestion } from "@earendil-works/pi-ai";

export interface Classifier {
  readonly id: string;
  readonly configured?: boolean;
  classify(
    context: ClassifierContext,
    signal?: AbortSignal,
  ): Promise<Record<string, ClassifierAnswer>>;
}

export function createClassifier(source: {
  catalog(): ModelCatalog;
  models: Pick<Models, "classify">;
}): Classifier {
  const current = () => source.catalog().forRole("classifier");
  const modelForRole = () => {
    const role = current();
    return role ? source.catalog().classifierModel(role.id) : undefined;
  };
  return {
    get id() {
      return current()?.id ?? "none";
    },
    get configured() {
      return modelForRole() !== undefined;
    },
    async classify(context, signal) {
      const model = modelForRole();
      if (!model) throw new Error("No classifier model is set (Settings → Models).");
      const result = await source.models.classify(model, context, signal ? { signal } : {});
      if (result.stopReason !== "stop") {
        throw new Error(result.errorMessage ?? `Classifier ${result.stopReason}`);
      }
      for (const id of Object.keys(context.questions)) {
        if (!result.answers[id]) throw new Error(`Classifier gave no answer for "${id}"`);
      }
      return result.answers;
    },
  };
}
