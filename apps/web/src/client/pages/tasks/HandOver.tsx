import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { isKeyboardDriving, Kbd } from "../../components/keys";
import { MentionAutocomplete } from "../../components/MentionAutocomplete";
import {
  activeMentionToken,
  leadingMention,
  trackPickedMentions,
  type PickedMention,
} from "../../lib/mentions";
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
  field,
  autoFocus,
  onArrowDown,
}: {
  bots: readonly { id: string; name: string; isDefault: boolean }[];
  only: string | null;
  onChanged: () => Promise<unknown>;
  field: RefObject<HTMLTextAreaElement | null>;
  autoFocus: boolean | null;
  onArrowDown?: () => void;
}) {
  const navigate = useNavigate();
  const mutations = useTaskMutations();
  const [text, setTextState] = useState("");
  const [picks, setPicks] = useState<PickedMention[]>([]);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const focusDecided = useRef(false);
  useEffect(() => {
    if (focusDecided.current || autoFocus === null) return;
    focusDecided.current = true;
    if (autoFocus && !prefersCoarsePointer() && !isKeyboardDriving()) {
      field.current?.focus({ preventScroll: true });
    }
  }, [autoFocus, field]);
  const setText = (next: string) => {
    setPicks((current) => trackPickedMentions(text, next, current));
    setTextState(next);
  };
  const pendingCaret = useRef<{ text: string; at: number } | null>(null);
  useLayoutEffect(() => {
    const target = pendingCaret.current;
    const box = field.current;
    if (!target || !box || box.value !== target.text) return;
    pendingCaret.current = null;
    box.setSelectionRange(target.at, target.at);
  });
  const mention = useMentionMenu(text, caret, focused, bots);
  const lead = leadingMention(text, bots, picks);
  const [botId, setBotId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const defaultBot = bots.find((bot) => bot.isDefault);
  const chosen =
    only ??
    (botId && (botId === ANY_BOT || bots.some((bot) => bot.id === botId)) ? botId : null) ??
    defaultBot?.id ??
    ANY_BOT;
  const picked = lead && "botId" in lead ? lead.botId : chosen;
  const noBots = useBotsStore((s) => s.botsLoaded && s.bots.length === 0);
  const openCreateBot = useUiStore((s) => s.openCreateBot);
  const noModel = useBotsStore((s) => s.modelsLoaded && !s.canAnswer);
  const anyProvider = useBotsStore((s) => s.providers.some((provider) => provider.enabled));
  const request = lead && "botId" in lead ? lead.rest : text.trim();
  const empty = !request;

  const pickMention = (bot: { id: string; name: string }) => {
    if (!mention.token) return;
    const insertion = `@${bot.name} `;
    const next = text.slice(0, mention.token.start) + insertion + text.slice(caret);
    setTextState(next);
    setPicks([{ start: mention.token.start, botId: bot.id, name: bot.name }]);
    const at = mention.token.start + insertion.length;
    setCaret(at);
    pendingCaret.current = { text: next, at };
  };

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
    if (lead && "ambiguous" in lead) {
      toast.error(
        `More than one bot is named "${lead.ambiguous}". Type @ and pick the one you mean.`,
      );
      return;
    }
    if (!request || busy || noBots) return;
    setBusy(true);
    try {
      const { task, routed, alternative } = await mutations.handOver.mutateAsync({
        text: request,
        ...(picked === ANY_BOT ? {} : { botId: picked }),
        ...(watching ? { watch: true } : {}),
      });
      setTextState("");
      setPicks([]);
      setBotId(null);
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
      setTextState("");
      setPicks([]);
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
        className="border-input bg-composer focus-within:border-ring relative rounded-[18px] border shadow-xs"
        onSubmit={(event) => {
          event.preventDefault();
          void handOver();
        }}
      >
        <Textarea
          ref={field}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setCaret(event.target.selectionStart ?? event.target.value.length);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (mention.keyDown(event, pickMention)) return;
            if (event.key === "ArrowDown" && !text && onArrowDown) {
              event.preventDefault();
              onArrowDown();
              return;
            }
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            if ((event.metaKey || event.ctrlKey) && !watching) void addOwn();
            else void handOver();
          }}
          rows={1}
          maxLength={8000}
          placeholder={
            watching
              ? "What should a bot keep an eye on?"
              : bots.length > 1
                ? "What do you want done? @ picks a bot"
                : "What do you want done?"
          }
          aria-label="What do you want done?"
          className="max-h-60 min-h-13 resize-none rounded-none border-0 bg-transparent px-4 pt-3.5 pb-1.5 text-[15px] leading-6 shadow-none focus-visible:ring-0 md:text-[15px] dark:bg-transparent"
        />
        {!focused && !text && (
          <span
            title="Press c or / to write here"
            className="pointer-events-none absolute top-4 right-4"
          >
            <Kbd keys="c" />
          </span>
        )}
        {mention.open && (
          <MentionAutocomplete
            below
            items={mention.items}
            active={mention.active}
            onPick={(index) => {
              const bot = mention.items[index];
              if (bot) pickMention(bot);
            }}
            onHover={mention.hover}
          />
        )}
        <div className="flex items-center gap-0.5 px-2 pt-1 pb-2">
          <Select
            value={picked}
            onValueChange={(value: string) => {
              setBotId(value);
              if (lead && "botId" in lead) setText(lead.rest);
            }}
            disabled={only !== null}
          >
            <SelectTrigger aria-label="Who takes it" size="sm" className={QUIET_SELECT}>
              <SelectValue>
                {picked === ANY_BOT
                  ? "Auto"
                  : (bots.find((bot) => bot.id === picked)?.name ?? "Auto")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-72" finalFocus={field}>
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

function useMentionMenu(
  text: string,
  caret: number,
  focused: boolean,
  bots: readonly { id: string; name: string }[],
) {
  const [active, setActive] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const raw = focused ? activeMentionToken(text, caret) : null;
  const token = raw && !text.slice(0, raw.start).trim() ? raw : null;
  const query = token?.query.toLowerCase() ?? null;
  const items = useMemo(
    () =>
      query === null
        ? []
        : bots
            .filter((bot) => bot.name.toLowerCase().startsWith(query))
            .map((bot) => ({ id: bot.id, name: bot.name, description: "" })),
    [bots, query],
  );
  const mark = token ? `${token.start}:${token.query}` : null;
  const open = items.length > 0 && mark !== dismissedAt;
  const current = Math.min(active, Math.max(0, items.length - 1));
  return {
    token,
    items,
    open,
    active: current,
    hover: setActive,
    keyDown: (
      event: KeyboardEvent<HTMLTextAreaElement>,
      pick: (bot: { id: string; name: string }) => void,
    ): boolean => {
      if (!open) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : items.length - 1;
        setActive((current + step) % items.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const bot = items[current];
        if (bot) pick(bot);
        setActive(0);
        return true;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissedAt(mark);
        return true;
      }
      return false;
    },
  };
}
