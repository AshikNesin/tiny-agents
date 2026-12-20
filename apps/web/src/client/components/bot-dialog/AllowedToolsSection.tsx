import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import type { ToolPermission } from "@tiny-agents/agent";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import type { Bot } from "../../../shared/api/bots";
import { botsApi } from "../../lib/bots-api";
import { errorMessage } from "../../lib/errors";
import { toolLabel } from "../../lib/tool-call-text";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useCapabilities } from "../../queries/capabilities";
import { useBotsStore } from "../../store/bots";
import { useResource } from "../../queries/resource";

type Permissions = Record<string, ToolPermission>;

const VAULT_FILL = "browser_fill_secret";

const allowed = (permissions: Permissions) =>
  Object.entries(permissions)
    .filter(([, permission]) => permission === "allow")
    .map(([tool]) => tool);

function Chip({ label, onRevoke }: { label: string; onRevoke: () => void }) {
  return (
    <li className="inline-flex h-7 items-center gap-1 rounded-full border border-border ps-2.5 pe-1 text-xs text-foreground">
      {label}
      <button
        type="button"
        onClick={onRevoke}
        aria-label={`Ask before: ${label}`}
        title="Ask first again"
        className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
      >
        <X className="size-3" />
      </button>
    </li>
  );
}

function VaultFillNote({ tools }: { tools: string[] }) {
  if (!tools.includes(VAULT_FILL)) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Vault fills still need Use in schedules on the vault item.
    </p>
  );
}

export function AllowedToolsSection({ bot }: { bot: Bot }) {
  const labels = useToolLabels();
  const capabilities = useCapabilities("Failed to load tools");
  const [own, setOwn] = useState<Permissions>(bot.toolPermissions ?? {});
  const everyBot = useResource(
    ["tool-permissions"],
    () => botsApi.everyBotTools(),
    "Failed to load the tools every bot may run",
  );
  const shared = everyBot.latest ?? {};
  const ownAllowed = allowed(own);
  const sharedAllowed = allowed(shared).filter((tool) => !ownAllowed.includes(tool));
  const taken = new Set([...ownAllowed, ...sharedAllowed]);
  const addable = (capabilities.latest ?? [])
    .filter(
      (capability) =>
        capability.kind !== "connection" || bot.connectionCapabilities.includes(capability.id),
    )
    .flatMap((capability) => capability.tools)
    .filter(
      (tool) => !tool.askOnly && !tool.chatOnly && !tool.unattendedOnly && !taken.has(tool.name),
    )
    .map((tool) => tool.name)
    .filter((name, index, names) => names.indexOf(name) === index);

  const saveOwn = async (next: Permissions) => {
    const before = own;
    setOwn(next);
    try {
      const saved = await botsApi.update({
        params: { id: bot.id },
        body: { toolPermissions: next },
      });
      useBotsStore.getState().adoptBot(saved);
    } catch (error) {
      setOwn(before);
      toast.error(errorMessage(error, "Failed to update the bot"));
    }
  };
  const forgetOwn = (tool: string) => {
    const { [tool]: _gone, ...rest } = own;
    return saveOwn(rest);
  };
  const allowOwn = (tool: string) => saveOwn({ ...own, [tool]: "allow" });
  const forgetShared = async (tool: string) => {
    try {
      await botsApi.forgetEveryBotTool({ params: { tool } });
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update every bot"));
    }
    await everyBot.refresh();
  };

  return (
    <div className="space-y-2 py-2">
      {ownAllowed.length === 0 && sharedAllowed.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nothing yet. “Always allow” on an approval adds the tool here.
        </p>
      )}
      {ownAllowed.length > 0 && (
        <>
          <ul aria-label={`${bot.name} runs without asking`} className="flex flex-wrap gap-1.5">
            {ownAllowed.map((tool) => (
              <Chip
                key={tool}
                label={toolLabel(labels, tool)}
                onRevoke={() => void forgetOwn(tool)}
              />
            ))}
          </ul>
          <VaultFillNote tools={ownAllowed} />
        </>
      )}
      {sharedAllowed.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground/70">Every bot</p>
          <ul aria-label="Every bot runs without asking" className="flex flex-wrap gap-1.5">
            {sharedAllowed.map((tool) => (
              <Chip
                key={tool}
                label={toolLabel(labels, tool)}
                onRevoke={() => void forgetShared(tool)}
              />
            ))}
          </ul>
          <VaultFillNote tools={sharedAllowed} />
        </>
      )}
      {addable.length > 0 && (
        <Select value="" onValueChange={(tool) => void allowOwn(tool)}>
          <SelectTrigger aria-label="Add a tool" size="sm" className="w-48">
            <SelectValue placeholder="Add a tool" />
          </SelectTrigger>
          <SelectContent>
            {addable.map((tool) => (
              <SelectItem key={tool} value={tool}>
                {toolLabel(labels, tool)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
