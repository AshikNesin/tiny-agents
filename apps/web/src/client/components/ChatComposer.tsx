import { UNAVAILABLE_LABEL } from "./ai-elements/ModelSelector";
import {
  forwardRef,
  type MouseEvent,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { AtSign, ChevronDown, Cpu, ListPlus, Paperclip, Plus, Wrench, Zap } from "lucide-react";
import { useViewer, viewerRole } from "../queries/viewer";
import { useSkills } from "../queries/skills";
import { useBotTools } from "../queries/bot-tools";
import {
  addToolPick,
  SLASH_ICONS,
  slashEntries,
  toolPickLabel,
  type SlashEntry,
  type SlashKind,
} from "../lib/slash-menu";
import { ComposerChip } from "./ComposerChip";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { cn } from "@groot/ui/lib/utils";
import type { Bot } from "../../shared/api/bots";
import type { CatalogModel } from "../../shared/api/models";
import type { AttachmentRef } from "../lib/chat-types";
import { uploadsApi, uploadUrl } from "../lib/uploads-api";
import {
  editText,
  insertMention as draftInsertMention,
  isNewChatCommand,
  startMention as draftStartMention,
} from "../lib/composer-draft";
import {
  chatDraftKey,
  markMentionTipSeen,
  mentionTipSeen as readMentionTipSeen,
} from "../lib/composer-browser";
import { useComposer } from "../lib/use-composer";
import { mentionableBots, resolveMentions } from "../lib/mentions";
import { canStageMore } from "../lib/staged-uploads";
import { useBotsStore } from "../store/bots";
import type { OwnerSendOutcome, OwnerSubmission } from "../store/chats";
import { StagedAttachment } from "./Attachments";
import { MentionAutocomplete, type MentionableBot } from "./MentionAutocomplete";
import { SearchSelect, type SearchSelectOption } from "@groot/ui/search-select";
import { ComposerSendIcon } from "./composer-send-icon";
import { DictationButton, useDictation } from "./DictationButton";

const ACCEPTED_FILES =
  "image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.json,.csv,.yaml,.yml,.xml,.html,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.zip,.tar,.gz,.tgz,.bz2,.7z,.rar,.mp3,.wav,.ogg,.m4a,.mp4,.webm,.mov,.tsv,.log,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.go,.rs,.java,.kt,.rb,.php,.sh,.sql,.toml,.ini,.cfg,.diff,.patch,.css,.c,.h,.cpp,.swift";

function ambiguousMentionHint(names: string[]): string {
  const quoted = names.map((name) => `"${name}"`).join(", ");
  return `More than one bot is named ${quoted}. Type @ and pick the one you mean from the list.`;
}

function restageAttachment(attachment: AttachmentRef) {
  return {
    name: attachment.name,
    previewUrl: attachment.kind === "image" ? uploadUrl(attachment.uploadId) : undefined,
  };
}

function draftStaysWhenSendThrows(error: unknown): OwnerSendOutcome {
  console.warn("Sending the message threw; its text stays in the composer.", error);
  return "kept";
}

export interface ChatComposerHandle {
  stageFiles: (files: FileList | File[]) => void;
  focus: () => void;
  setText: (text: string) => void;
}

interface ChatComposerProps {
  bot: Bot;
  model: CatalogModel | undefined;
  models?: CatalogModel[];
  onModelChange?: (modelId: string) => Promise<void> | void;
  canAnswer: boolean;
  busy: boolean;
  onSend: (submission: OwnerSubmission) => Promise<OwnerSendOutcome>;
  onStop: () => Promise<void>;
  onEditBot: () => void;
  onNewChat?: () => boolean;
  yolo?: boolean;
  onYoloChange?: (on: boolean) => void;
  draftKey?: string;
  placeholder?: string;
  mentions?: boolean;
}

function YoloChip({ on, onChange }: { on: boolean; onChange?: (on: boolean) => void }) {
  if (!on && !onChange) return null;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={!onChange}
      onClick={() => onChange?.(!on)}
      title={on ? "YOLO: tools run without asking, except vault items" : "Run tools without asking"}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium outline-none focus-visible:ring-1 focus-visible:ring-ring [&_svg]:size-3.5",
        on ? "text-warning" : "text-muted-foreground hover:text-foreground",
        onChange ? "hover:bg-muted" : "cursor-default",
      )}
      data-testid="yolo-chip"
    >
      <Zap className={on ? "" : "opacity-70"} />
      YOLO
    </button>
  );
}

function formatContext(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 ? 1 : 0)}M`;
  return `${Math.round(tokens / 1000)}k`;
}

function ModelChip({
  models,
  value,
  onChange,
}: {
  models: CatalogModel[];
  value: string | null;
  onChange?: (modelId: string) => Promise<void> | void;
}) {
  const current = models.find((m) => m.id === value);
  const options: SearchSelectOption[] = models
    .filter((m) => m.enabled || m.id === value)
    .map((m) => ({
      value: m.id,
      label: m.name,
      group: m.providerName,
      description: [
        m.contextWindow ? `${formatContext(m.contextWindow)} context` : undefined,
        m.unavailableReason ? UNAVAILABLE_LABEL[m.unavailableReason] : m.note,
      ]
        .filter(Boolean)
        .join(" · "),
      keywords: [m.upstreamId, m.providerName],
      disabled: !m.available,
    }));
  const label = (
    <>
      <Cpu className="opacity-70" />
      <span className="max-w-28 truncate @xs:max-w-48">{current?.name ?? value}</span>
    </>
  );
  if (!onChange) {
    return (
      <span
        className="text-muted-foreground inline-flex h-7 min-w-0 items-center gap-1 px-2 text-xs font-medium [&_svg]:size-3.5 [&_svg]:shrink-0"
        title="Model"
      >
        {label}
      </span>
    );
  }
  return (
    <SearchSelect
      label="Model"
      value={value ?? ""}
      onValueChange={(next) => void onChange(next)}
      options={options}
      searchPlaceholder="Search models…"
      emptyText="No model matches."
      side="top"
      contentClassName="w-80"
      data-testid="chat-model"
    >
      {label}
      <ChevronDown className="opacity-50" />
    </SearchSelect>
  );
}

const NEW_CHAT_COMMANDS = [{ command: "/new", hint: "Start a new chat" }];

function slashId(entry: SlashEntry): string {
  return `${entry.kind}:${entry.value}`;
}

export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(function ChatComposer(
  {
    bot,
    model,
    models = [],
    onModelChange,
    canAnswer,
    busy,
    onSend,
    onStop,
    onEditBot,
    onNewChat,
    yolo,
    onYoloChange,
    draftKey,
    placeholder,
    mentions: mentionsOn = true,
  },
  ref,
) {
  const composer = useComposer<AttachmentRef>({
    draftKey: draftKey ?? chatDraftKey(bot.id),
    uploads: {
      upload: async (file) => {
        const form = new FormData();
        form.append("file", file);
        return (await uploadsApi.upload({ body: form })).ref;
      },
      deleteUpload: (ref) => uploadsApi.remove({ params: { id: ref.uploadId } }),
      previews: true,
    },
  });
  const { draft, uploads, tools, coarsePointer, textarea: textareaRef } = composer;
  const { staged } = uploads;
  const { text } = draft;
  const [mentionHint, setMentionHint] = useState<string | null>(null);
  const [stopRequested, setStopRequested] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dictation = useDictation(textareaRef, (spoken) =>
    composer.update((current) => editText(current, spoken)),
  );
  const mentionFromMenu = useRef(false);

  const roster = useBotsStore((s) => s.bots);
  const mentionCandidates = useMemo(
    () => (mentionsOn ? mentionableBots(roster, bot.id) : []),
    [mentionsOn, roster, bot.id],
  );
  const [mentionTipSeen, setMentionTipSeen] = useState(readMentionTipSeen);
  const mentionTip = !mentionTipSeen && mentionCandidates.length > 0;
  useEffect(() => {
    if (mentionTipSeen || !text.includes("@")) return;
    setMentionTipSeen(true);
    markMentionTipSeen();
  }, [text, mentionTipSeen]);
  const mention = composer.token?.kind === "@" ? composer.token : null;
  const mentionQuery = mention?.query.toLowerCase() ?? null;
  const mentionMatches = useMemo(
    () =>
      mentionQuery === null
        ? []
        : mentionCandidates.filter((candidate) =>
            candidate.name.toLowerCase().startsWith(mentionQuery),
          ),
    [mentionCandidates, mentionQuery],
  );
  const owner = viewerRole(useViewer()) === "owner";
  const skillLibrary = useSkills({ enabled: owner });
  const library = skillLibrary.latest ?? null;
  const botSkills = useMemo(
    () => (library ?? []).filter((skill) => bot.skillIds.includes(skill.id)),
    [library, bot.skillIds],
  );
  const botTools = useBotTools(bot.id, { enabled: owner });
  const toolChoices = botTools.latest ?? null;
  const slashQuery = owner && composer.token?.kind === "/" ? composer.token.query : null;
  const slash = useMemo(
    () =>
      slashQuery !== null
        ? slashEntries(slashQuery, {
            commands: onNewChat ? NEW_CHAT_COMMANDS : [],
            skills: botSkills,
            tools: toolChoices ?? [],
            picked: tools,
          })
        : [],
    [slashQuery, onNewChat, botSkills, toolChoices, tools],
  );
  const suggestions: MentionableBot[] = mention
    ? mentionMatches
    : slash.map((entry) => ({
        id: slashId(entry),
        name: entry.label,
        description: entry.detail,
      }));

  const modelKnown = model !== undefined;
  const enabled = canAnswer && modelKnown;
  const canSend = enabled && composer.canSend && !dictation.active;
  const showStop = busy && !canSend;
  const stopping = stopRequested && busy;

  useEffect(() => {
    if (!coarsePointer && enabled) textareaRef.current?.focus({ preventScroll: true });
  }, [coarsePointer, enabled, textareaRef]);

  const stageFiles = (files: FileList | File[]) => {
    void uploads.stage(files);
    textareaRef.current?.focus({ preventScroll: true });
  };

  useImperativeHandle(ref, () => ({
    stageFiles,
    focus: () => textareaRef.current?.focus({ preventScroll: true }),
    setText: (next: string) => {
      composer.setText(next, next.length);
      textareaRef.current?.focus({ preventScroll: true });
    },
  }));

  const send = async (whenBusy: "steer" | "followUp" = "steer") => {
    if (!canSend) return;
    if (onNewChat && isNewChatCommand(draft)) {
      if (!onNewChat()) return;
      composer.clear();
      setMentionHint(null);
      return;
    }
    await composer.send(async (sent, picked) => {
      const mentions = resolveMentions(sent.body, mentionCandidates, bot.id, sent.picked);
      if (mentions.ambiguous.length > 0) {
        setMentionHint(ambiguousMentionHint(mentions.ambiguous));
        return "kept";
      }
      const outcome = await onSend({
        body: sent.body,
        attachments: sent.attachments,
        mentions: mentions.ids,
        ...(picked.length > 0 ? { tools: picked } : {}),
        whenBusy,
      }).catch(draftStaysWhenSendThrows);
      if (typeof outcome === "string") return outcome;
      const putBack = composer.putBack;
      void outcome.queued.then((later) => {
        if (later === "kept") putBack(sent, picked, restageAttachment);
      });
      return "sent";
    });
  };

  const stop = async () => {
    if (!busy || stopping) return;
    setStopRequested(true);
    try {
      await onStop();
    } catch {
      setStopRequested(false);
    }
  };

  const insertMention = (chosen: MentionableBot) => {
    if (!mention) return;
    const next = draftInsertMention(
      { text, picked: draft.picked },
      mention,
      composer.caret,
      chosen,
    );
    composer.update(() => next.draft);
    setMentionHint(null);
    composer.placeCaret(next.draft.text, next.caret);
  };

  const replaceSlash = (start: string) =>
    composer.setText(start + text.slice(composer.caret), start.length);

  const pickSlash = (chosen: MentionableBot) => {
    const entry = slash.find((candidate) => slashId(candidate) === chosen.id);
    if (!entry) return;
    if (entry.kind === "command") {
      replaceSlash("");
      if (onNewChat?.()) composer.setTools([]);
      return;
    }
    if (entry.kind === "skill") {
      replaceSlash(`/${entry.value} `);
      return;
    }
    composer.setTools((current) => addToolPick(current, entry.value));
    replaceSlash("");
  };

  const menu = composer.menu(
    suggestions.map((item) => item.id),
    (index) => {
      const chosen = suggestions[index];
      if (!chosen) return;
      if (mention) insertMention(chosen);
      else pickSlash(chosen);
    },
  );

  const startMention = () => {
    const el = textareaRef.current;
    const next = draftStartMention(
      { text, picked: draft.picked },
      el?.selectionStart ?? text.length,
    );
    composer.update(() => next.draft);
    composer.placeCaret(next.draft.text, next.caret);
    mentionFromMenu.current = true;
    requestAnimationFrame(() => el?.focus({ preventScroll: true }));
  };

  const keepFocus = (e: MouseEvent) => e.preventDefault();

  return (
    <div
      data-slot="chat-composer"
      className={`px-3 pt-2 md:px-4 ${
        coarsePointer
          ? "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          : "pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      }`}
    >
      {canAnswer && !modelKnown && (
        <div className="mx-auto mb-2 flex max-w-[752px] items-center justify-center gap-2">
          <p className="text-muted-foreground truncate text-center text-xs">
            {bot.modelId} is no longer in the model catalog
          </p>
          <Button variant="link" size="sm" className="h-6 px-1.5 text-xs" onClick={onEditBot}>
            Choose a model
          </Button>
        </div>
      )}
      <div className="relative mx-auto max-w-[752px]">
        {staged.length > 0 && (
          <div className="mb-2 flex flex-wrap justify-end gap-1.5 px-1" data-testid="staged-strip">
            {staged.map((item) => (
              <StagedAttachment
                key={item.key}
                attachment={item}
                onRemove={() => uploads.unstage(item)}
              />
            ))}
          </div>
        )}
        {tools.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5 px-1" data-testid="tool-chips">
            {tools.map((name) => {
              const label = toolPickLabel(name, toolChoices ?? []);
              return (
                <ComposerChip
                  key={name}
                  icon={<Wrench className="size-3" />}
                  label={label}
                  onRemove={() => composer.setTools((current) => current.filter((n) => n !== name))}
                  removeLabel={`Remove tool ${label}`}
                />
              );
            })}
          </div>
        )}
        {mentionHint && (
          <p role="alert" className="text-destructive mb-1.5 px-1 text-xs">
            {mentionHint}
          </p>
        )}
        {staged.some((item) => item.ref?.kind === "image") && model && !model.vision && (
          <p className="text-muted-foreground mb-1.5 px-1 text-right text-xs">
            {model.name} reads images with the see_image tool
          </p>
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_FILES}
          onChange={(e) => {
            if (e.target.files?.length) stageFiles(e.target.files);
            e.target.value = "";
          }}
          aria-label="Attach files"
          data-testid="file-input"
        />
        <div
          data-slot="composer-frame"
          className={cn(
            "bg-composer relative flex flex-col gap-1 overflow-hidden rounded-3xl p-2",
            "shadow-[0_0_0_1px_var(--border),0_1px_2px_-1px_rgb(0_0_0/0.06),0_4px_12px_-4px_rgb(0_0_0/0.08)]",
            "hover:shadow-[0_0_0_1px_color-mix(in_oklab,var(--foreground)_18%,transparent),0_1px_2px_-1px_rgb(0_0_0/0.06),0_4px_12px_-4px_rgb(0_0_0/0.08)]",
            "focus-within:shadow-[0_0_0_1px_color-mix(in_oklab,var(--foreground)_32%,transparent),0_1px_2px_-1px_rgb(0_0_0/0.06),0_4px_12px_-4px_rgb(0_0_0/0.08)]",
            enabled && "cursor-text",
          )}
          onMouseDown={(e) => {
            if (!enabled || e.target !== e.currentTarget) return;
            e.preventDefault();
            textareaRef.current?.focus();
          }}
        >
          <textarea
            {...composer.bind}
            onChange={(e) => {
              composer.bind.onChange(e);
              setMentionHint(null);
            }}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData?.files ?? []);
              if (files.length > 0) {
                e.preventDefault();
                stageFiles(files);
              }
            }}
            onKeyDown={(e) => {
              if (menu.keyDown(e)) return;
              if (e.key === "Escape" && busy) {
                e.preventDefault();
                void stop();
                return;
              }
              if (composer.isSendKey(e)) {
                e.preventDefault();
                void send(e.altKey ? "followUp" : "steer");
              }
            }}
            placeholder={placeholder ?? `Message ${bot.name}`}
            rows={1}
            disabled={!enabled}
            readOnly={dictation.active}
            className="placeholder:text-fg-tertiary field-sizing-content max-h-60 min-h-[2.75rem] w-full resize-none overflow-y-auto bg-transparent px-2 pt-1.5 text-base leading-7 outline-none disabled:opacity-50 md:text-sm md:leading-6"
          />
          <div className="flex min-w-0 items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!enabled}
                    aria-label="Add files or mention a bot"
                    title="Add files or mention a bot"
                    className="text-muted-foreground shrink-0 rounded-full"
                    data-testid="composer-add"
                  />
                }
              >
                <Plus />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                side="top"
                className="w-64"
                finalFocus={() => {
                  if (!mentionFromMenu.current) return true;
                  mentionFromMenu.current = false;
                  textareaRef.current?.focus({ preventScroll: true });
                  return false;
                }}
              >
                <DropdownMenuItem
                  disabled={!canStageMore(staged)}
                  onSelect={() => fileInputRef.current?.click()}
                >
                  <Paperclip />
                  Add files or images
                  <span className="text-muted-foreground ml-auto text-xs">paste · drop</span>
                </DropdownMenuItem>
                {mentionCandidates.length > 0 && (
                  <DropdownMenuItem onSelect={startMention}>
                    <AtSign />
                    Mention a bot
                    <span className="text-muted-foreground ml-auto text-xs">@</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="@container flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
              {models.length > 0 && (
                <ModelChip
                  models={models}
                  value={model?.id ?? bot.modelId}
                  onChange={onModelChange}
                />
              )}
              {yolo !== undefined && <YoloChip on={yolo} onChange={onYoloChange} />}
            </div>
            <DictationButton dictation={dictation} disabled={!enabled} />
            {busy && !showStop && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground shrink-0 rounded-full"
                onMouseDown={keepFocus}
                onClick={() => void send("followUp")}
                disabled={!canSend}
                aria-label="Queue for after this reply"
                title="Queue for after this reply (Alt+Enter)"
                data-testid="composer-queue"
              >
                <ListPlus />
              </Button>
            )}
            <div className="shrink-0">
              <Button
                size="icon"
                onMouseDown={keepFocus}
                onClick={() => void (showStop ? stop() : send("steer"))}
                disabled={showStop ? stopping : !canSend}
                aria-label={
                  showStop
                    ? stopping
                      ? "Stopping"
                      : "Stop generating"
                    : busy
                      ? "Steer the reply"
                      : "Send message"
                }
                title={
                  showStop
                    ? "Stop generating (Esc)"
                    : busy
                      ? "Add to the running reply (Enter)"
                      : undefined
                }
                className="size-8 rounded-full disabled:opacity-30"
              >
                <ComposerSendIcon mode={showStop ? (stopping ? "busy" : "stop") : "send"} />
              </Button>
            </div>
          </div>
        </div>
        {!coarsePointer && (
          <p
            aria-hidden={!busy && !mentionTip}
            data-testid="composer-hint"
            className={`text-muted-foreground pointer-events-none absolute inset-x-0 top-full mt-1 truncate text-center text-[11px] leading-4 transition-opacity duration-200 ${
              busy || mentionTip ? "opacity-100" : "opacity-0"
            }`}
          >
            {busy ? "Enter steers · Alt+Enter queues · Esc stops" : "Type @ to tag another bot"}
          </p>
        )}
        {menu.open &&
          (mention ? (
            <MentionAutocomplete
              items={suggestions}
              active={menu.active}
              onPick={menu.pick}
              onHover={menu.hover}
            />
          ) : (
            <MentionAutocomplete
              items={suggestions}
              active={menu.active}
              onPick={menu.pick}
              onHover={menu.hover}
              label="Commands, skills and tools"
              icon={(item) => {
                const Icon = SLASH_ICONS[item.id.slice(0, item.id.indexOf(":")) as SlashKind];
                return <Icon className="text-muted-foreground size-4" />;
              }}
            />
          ))}
      </div>
    </div>
  );
});
