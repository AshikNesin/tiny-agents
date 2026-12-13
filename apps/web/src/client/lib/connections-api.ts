import { connectionEndpoints, type ConnectionUpdateBody } from "../../shared/api/connections";
import { client } from "./endpoint-client";
import { steppedCall } from "./vault-api";

const connections = client(connectionEndpoints);

const repoints = (input: ConnectionUpdateBody) =>
  input.url !== undefined || input.secretRef !== undefined;

const updateStepped = steppedCall(connections.update);

export const connectionsApi = {
  ...connections,
  create: steppedCall(connections.create),
  update: (input: Parameters<typeof connections.update>[0]) =>
    repoints(input.body) ? updateStepped(input) : connections.update(input),
  remove: steppedCall(connections.remove),
};
