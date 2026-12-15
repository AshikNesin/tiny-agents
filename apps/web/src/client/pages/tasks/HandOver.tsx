import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowUp, Eye } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Textarea } from "@groot/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { cn } from "@groot/ui/lib/utils";
import type { TaskHandOver } from "../../../shared/api/tasks";
import { errorMessage } from "../../lib/errors";
import { prefersCoarsePointer } from "../../lib/composer-browser";
import { isMac } from "../../lib/platform";
import { parseQuickTask } from "../../lib/task-quick-add";
import { useTaskMutations } from "../../queries/tasks";
import { useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import { DefaultBotMark, defaultFirst } from "../../components/DefaultBotMark";
import { QUIET_SELECT } from "./task-ui";

const ANY_BOT = "any";

const ROUTED_TEXT: Record<TaskHandOver["routed"], (bot: string, botCount: number) => string> = {
  chosen: (bot) => `Handed to ${bot}`,
  matched: (bot) => `Handed to ${bot}, the closest match`,
  default: (bot) => `Handed to ${bot}, your default bot`,
  usual: (bot, botCount) =>
    botCount > 1 ? `Handed to ${bot}, who takes most of your work` : `Handed to ${bot}`,
};

const QUIET_BUTTON = "text-muted-foreground h-7 rounded-lg px-2 text-[13px] font-normal";

export function HandOver({
  bots,
  only,
  onChanged,
}: {
  bots: readonly { id: string; name: string; isDefault: boolean }[];
  only: string | null;
  onChanged: () => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const mutations = useTaskMutations();
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!prefersCoarsePointer()) field.current?.focus({ preventScroll: true });
  }, []);
  const [botId, setBotId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const defaultBot = bots.find((bot) => bot.isDefault);
  const picked =
    only ??
    (botId && (botId === ANY_BOT || bots.some((bot) => bot.id === botId)) ? botId : null) ??
    defaultBot?.id ??
    ANY_BOT;
  const noBots = useBotsStore((s) => s.botsLoaded && s.bots.length === 0);
  const openCreateBot = useUiStore((s) => s.openCreateBot);
  const noModel = useBotsStore((s) => s.modelsLoaded && !s.canAnswer);
  const anyProvider = useBotsStore((s) => s.providers.some((provider) => provider.enabled));
  const empty = !text.trim();

  const moveTo = async (id: string, to: string, name: string) => {
    try {
      await mutations.move.mutateAsync({ id, botId: to });
      await onChanged();
      toast.success(`Moved to ${name}`);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to move the task"));
    }
  };

  const handOver = async () => {
    const request = text.trim();
    if (!request || busy || noBots) return;
    setBusy(true);
    try {
      const { task, routed, alternative } = await mutations.handOver.mutateAsync({
        text: request,
        ...(picked === ANY_BOT ? {} : { botId: picked }),
        ...(watching ? { watch: true } : {}),
      });
      setText("");
      setWatching(false);
      await onChanged();
      toast.success(ROUTED_TEXT[routed](task.bot?.name ?? "a bot", bots.length), {
        description: task.title,
        action: { label: "Open", onClick: () => navigate(`/tasks/${task.id}`) },
        ...(alternative
          ? {
              cancel: {
                label: `Move to ${alternative.name}`,
                onClick: () => void moveTo(task.id, alternative.id, alternative.name),
              },
            }
          : {}),
      });
    } catch (error) {
      toast.error(errorMessage(error, "Failed to hand this over"));
    } finally {
      setBusy(false);
    }
  };

  const addOwn = async () => {
    const parsed = parseQuickTask(text.trim());
    if (!parsed.title || busy) return;
    setBusy(true);
    try {
      await mutations.create.mutateAsync({
        title: parsed.title,
        ...(parsed.priority ? { priority: parsed.priority } : {}),
        ...(parsed.due ? { dueAt: parsed.due.toISOString() } : {}),
      });
      setText("");
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to add the to-do"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form
        className="border-input bg-composer focus-within:border-ring rounded-[18px] border shadow-xs"
        onSubmit={(event) => {
          event.preventDefault();
          void handOver();
        }}
      >
        <Textarea
          ref={field}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if ((event.metaKey || event.ctrlKey) && !watching) void addOwn();
            else void handOver();
          }}
          rows={1}
          maxLength={8000}
          placeholder={watching ? "What should a bot keep an eye on?" : "What do you want done?"}
          aria-label="What do you want done?"
          className="max-h-60 min-h-13 resize-none rounded-none border-0 bg-transparent px-4 pt-3.5 pb-1.5 text-[15px] leading-6 shadow-none focus-visible:ring-0 md:text-[15px] dark:bg-transparent"
        />
        <div className="flex items-center gap-0.5 px-2 pt-1 pb-2">
          <Select value={picked} onValueChange={setBotId} disabled={only !== null}>
            <SelectTrigger aria-label="Who takes it" size="sm" className={QUIET_SELECT}>
              <SelectValue>
                {picked === ANY_BOT
                  ? "Auto"
                  : (bots.find((bot) => bot.id === picked)?.name ?? "Auto")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-72">
              <SelectItem value={ANY_BOT}>Auto, pick a bot for me</SelectItem>
              {defaultFirst(bots).map((bot) => (
                <SelectItem key={bot.id} value={bot.id}>
                  {bot.name}
                  {bot.isDefault && <DefaultBotMark />}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={watching}
            title="The bot looks a few times a day and tells you only what is new"
            className={cn(QUIET_BUTTON, watching && "bg-muted text-foreground")}
            onClick={() => setWatching((on) => !on)}
          >
            <Eye /> Watch
          </Button>
          {!watching && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title={`Keep it as your own to-do (${isMac() ? "⌘↵" : "Ctrl+↵"})`}
              className={QUIET_BUTTON}
              disabled={empty || busy}
              onClick={() => void addOwn()}
            >
              Just a to-do
            </Button>
          )}
          <Button
            type="submit"
            size="icon-sm"
            className="ml-auto rounded-full"
            aria-label={watching ? "Start watching" : "Hand over"}
            title={watching ? "Start watching" : "Hand over"}
            disabled={empty || busy || noBots}
          >
            <ArrowUp />
          </Button>
        </div>
      </form>
      {noModel ? (
        <p role="status" className="text-muted-foreground mt-3 px-2 text-[13px]">
          {anyProvider ? "No model can run right now" : "No model is set up yet"}, so{" "}
          {noBots ? "a bot has nothing to think with" : "bots can't start work"}.{" "}
          <Link to="/settings/models" className="text-foreground underline underline-offset-4">
            Add a model
          </Link>
          {noBots && " first."}
        </p>
      ) : (
        noBots && (
          <p role="status" className="text-muted-foreground mt-3 px-2 text-[13px]">
            You have no bots yet, so there is no one to hand work to.{" "}
            <button
              type="button"
              onClick={openCreateBot}
              className="text-foreground underline underline-offset-4"
            >
              Create your first bot
            </button>
          </p>
        )
      )}
    </>
  );
}
