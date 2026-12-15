import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { ErrorState } from "@groot/ui/empty-state";
import { useConfirm } from "@groot/ui/primitives";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { connectionAuth } from "../../lib/connection-auth";
import { useConnection, useConnectionMutations, useSetConnection } from "../../queries/connections";
import { useStepUp } from "../../components/vault/StepUp";
import { BotsUsingSection } from "../../components/BotsUsingSection";
import { onConnectionChange, useBotsStore } from "../../store/bots";
import {
  ConnectionStatusBadge,
  connectionProblem,
  errorMessage,
} from "../../components/connections/connection-status";
import { AddConnectionDialog } from "../../components/connections/AddConnectionDialog";
import { connectionsApi } from "../../lib/connections-api";
import type { ConnectionStatus } from "../../../shared/api/connections";

const SETTLE_MS = 20_000;

const toolCount = (count: number) => (count === 1 ? "1 tool" : `${count} tools`);

function settledStatus(id: string): Promise<ConnectionStatus> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve("connecting");
    }, SETTLE_MS);
    const off = onConnectionChange((change) => {
      if (change.id !== id || change.status === "connecting") return;
      clearTimeout(timer);
      off();
      resolve(change.status as ConnectionStatus);
    });
  });
}
import { ConnectionStatusCard } from "./detail/ConnectionStatusCard";
import { ConnectionToolsSection } from "./detail/ConnectionToolsSection";
import { removeConnectionWarning } from "./detail/RemoveConnection";

export function ConnectionDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const resource = useConnection(id);
  const refresh = resource.refresh;
  const connection = resource.status === "ready" ? resource.data : null;
  const setConnection = useSetConnection(id);
  const mutations = useConnectionMutations();
  const bots = useBotsStore((s) => (s.loading && s.bots.length === 0 ? null : s.bots));
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const { run } = useStepUp();
  const confirm = useConfirm();

  useEffect(
    () =>
      onConnectionChange((change) => {
        if (change.id === id) void refresh();
      }),
    [id, refresh],
  );

  useEffect(
    () =>
      connectionAuth.onCompleted(id, ({ error }) => {
        if (error) toast.error(error);
        else toast.success("Signed in");
        void refresh();
      }),
    [id, refresh],
  );

  const reconnect = async () => {
    setBusy(true);
    try {
      const settled = settledStatus(id);
      const started = await mutations.reconnect.mutateAsync(id);
      setConnection(started);
      const status = started.status === "connecting" ? await settled : started.status;
      const fresh = await connectionsApi.get({ params: { id } });
      setConnection(fresh);
      const problem = connectionProblem(fresh);
      if (problem) toast.error(problem.title);
      else if (status === "connecting") toast("Still connecting…");
      else toast.success(`Connected · ${toolCount(fresh.tools.length)}`);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to reconnect"));
    } finally {
      setBusy(false);
    }
  };

  const switchToSignIn = async () => {
    setBusy(true);
    try {
      const saved = await run(() =>
        mutations.update.mutateAsync({ id, input: { authType: "oauth" } }),
      );
      if (!saved) return;
      setConnection(saved);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to switch to sign-in"));
      return;
    } finally {
      setBusy(false);
    }
    signIn();
  };

  const signIn = () => {
    setBusy(true);
    const started = connectionAuth.signIn(id);
    void started.then((outcome) => {
      if (outcome.status === "no_url") toast.error("No sign-in URL returned");
      else if (outcome.status === "blocked") toast.error("Allow pop-ups to finish signing in");
      else if (outcome.status === "failed")
        toast.error(errorMessage(outcome.error, "Failed to start sign-in"));
      setBusy(false);
    });
  };

  const toggleBot = async (botId: string, enable: boolean) => {
    if (!connection) return;
    const botIds = enable
      ? [...connection.botIds, botId]
      : connection.botIds.filter((existing) => existing !== botId);
    setConnection({ ...connection, botIds });
    try {
      setConnection(await mutations.update.mutateAsync({ id, input: { botIds } }));
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update bots"));
      await refresh();
    }
  };

  const setAllBots = async (allBots: boolean) => {
    if (!connection) return;
    setConnection({ ...connection, allBots });
    try {
      setConnection(await mutations.update.mutateAsync({ id, input: { allBots } }));
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update bots"));
      await refresh();
    }
  };

  const toggleTool = async (serverName: string, enabled: boolean) => {
    if (!connection) return;
    const tools = connection.tools.map((tool) =>
      tool.serverName === serverName ? { ...tool, enabled } : tool,
    );
    setConnection({ ...connection, tools });
    try {
      await mutations.updateTool.mutateAsync({ id, tool: serverName, input: { enabled } });
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update tool"));
      await refresh();
    }
  };

  const remove = async () => {
    if (!connection) return;
    const confirmed = await confirm({
      title: "Remove connection?",
      description: removeConnectionWarning(connection),
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!confirmed) return;
    setRemoving(true);
    try {
      const removed = await run(async () => {
        await mutations.remove.mutateAsync(id);
        return true;
      });
      if (!removed) {
        setRemoving(false);
        return;
      }
      toast.success("Connection removed");
      navigate("/connections");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to remove connection"));
      setRemoving(false);
    }
  };

  if (resource.status === "failed") {
    return (
      <PageLayout title="Connections" backTo="/connections">
        <ErrorState
          title="Couldn't load connection"
          description={resource.loadError}
          action={
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              Retry
            </Button>
          }
        />
      </PageLayout>
    );
  }

  if (connection === null) {
    return (
      <PageLayout title="Connections" backTo="/connections">
        <SkeletonList />
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={connection.name}
      titleAdornment={<ConnectionStatusBadge status={connection.status} />}
      backTo="/connections"
    >
      <ConnectionStatusCard
        connection={connection}
        busy={busy}
        onSignIn={signIn}
        onUseSignIn={() => void switchToSignIn()}
        onReconnect={() => void reconnect()}
        onEdit={() => setEditing(true)}
      />
      <AddConnectionDialog
        open={editing}
        onOpenChange={setEditing}
        connection={connection}
        onCreated={(saved) => {
          setEditing(false);
          setConnection(saved);
          void refresh();
        }}
      />

      <ConnectionToolsSection
        id={id}
        connection={connection}
        onToggleTool={(serverName, enabled) => void toggleTool(serverName, enabled)}
      />

      <BotsUsingSection
        idPrefix="connection-bot"
        bots={bots}
        botIds={connection.botIds}
        allBots={connection.allBots}
        onToggleBot={(botId, enable) => void toggleBot(botId, enable)}
        onSetAllBots={(allBots) => void setAllBots(allBots)}
        checkboxLabel={(bot) => `Use ${connection.name} tools in ${bot.name}`}
        emptyDescription="Create a bot to use these tools."
      />

      <div className="border-t border-border pt-4">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 text-destructive hover:text-destructive"
          disabled={removing}
          onClick={() => void remove()}
        >
          Remove connection
        </Button>
      </div>
    </PageLayout>
  );
}
