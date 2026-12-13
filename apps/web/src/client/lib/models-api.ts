import { modelEndpoints, type AccountConnectionBody } from "../../shared/api/models";
import { client } from "./endpoint-client";
import { steppedCall } from "./vault-api";

const models = client(modelEndpoints);

const movesReach = (input: AccountConnectionBody) =>
  Object.entries(input).some(([key, value]) => key !== "apiKey" && value !== undefined);

const updateConnectionStepped = steppedCall(models.updateConnection);

export const modelsApi = {
  ...models,
  create: steppedCall(models.create),
  updateConnection: (input: Parameters<typeof models.updateConnection>[0]) =>
    movesReach(input.body) ? updateConnectionStepped(input) : models.updateConnection(input),
  remove: steppedCall(models.remove),
};
