import { connectionEndpoints, type ConnectionUpdateBody } from "../contract";
import { client } from "../../../client/lib/endpoint-client";
import { steppedCall } from "../../../client/lib/vault-api";

const connections = client(connectionEndpoints);

const repoints = (input: ConnectionUpdateBody) =>
  input.url !== undefined || input.secretRef !== undefined;

const updateStepped = steppedCall(connections.update);

export const connectionsApi = {
  ...connections,
  update: (input: Parameters<typeof connections.update>[0]) =>
    repoints(input.body) ? updateStepped(input) : connections.update(input),
};
