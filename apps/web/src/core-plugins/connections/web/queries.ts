import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Connection,
  ConnectionCreateBody,
  ConnectionTestBody,
  ConnectionToolDetail,
  ConnectionToolUpdateBody,
  ConnectionUpdateBody,
} from "../contract";
import { connectionsApi } from "./connections-api";
import {
  RESOURCE_MUTATION,
  useResource,
  useSecretMutation,
} from "../../../client/queries/resource";

const connectionKey = (id: string) => ["connections", "detail", id] as const;
const toolKey = (id: string, tool: string) => ["connections", "tool", id, tool] as const;

export const useConnections = (options: { enabled?: boolean } = {}) =>
  useResource(
    ["connections", "list"],
    () => connectionsApi.list(),
    "Failed to load connections",
    options,
  );

export const useConnection = (id: string) =>
  useResource(
    connectionKey(id),
    () => connectionsApi.get({ params: { id } }),
    "Failed to load connection",
  );

export function useSetConnection(id: string) {
  const client = useQueryClient();
  return (connection: Connection) => client.setQueryData<Connection>(connectionKey(id), connection);
}

export const useConnectionTool = (id: string, tool: string) =>
  useResource(
    toolKey(id, tool),
    () => connectionsApi.getTool({ params: { id, tool } }),
    "Failed to load tool",
  );

export function useSetConnectionTool(id: string, tool: string) {
  const client = useQueryClient();
  return (detail: ConnectionToolDetail) =>
    client.setQueryData<ConnectionToolDetail>(toolKey(id, tool), detail);
}

export function useConnectionMutations() {
  const create = useSecretMutation((input: ConnectionCreateBody) =>
    connectionsApi.create({ body: input }),
  );
  const update = useSecretMutation(({ id, input }: { id: string; input: ConnectionUpdateBody }) =>
    connectionsApi.update({ params: { id }, body: input }),
  );
  const test = useSecretMutation((input: ConnectionTestBody) =>
    connectionsApi.test({ body: input }),
  );
  const remove = useMutation({
    mutationFn: (id: string) => connectionsApi.remove({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const reconnect = useMutation({
    mutationFn: (id: string) => connectionsApi.reconnect({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const updateTool = useMutation({
    mutationFn: (vars: { id: string; tool: string; input: ConnectionToolUpdateBody }) =>
      connectionsApi.updateTool({ params: { id: vars.id, tool: vars.tool }, body: vars.input }),
    ...RESOURCE_MUTATION,
  });
  const callTool = useMutation({
    mutationFn: (vars: { id: string; tool: string; args: Record<string, unknown> }) =>
      connectionsApi.callTool({
        params: { id: vars.id, tool: vars.tool },
        body: { arguments: vars.args },
      }),
    ...RESOURCE_MUTATION,
  });
  return { create, update, test, remove, reconnect, updateTool, callTool };
}
