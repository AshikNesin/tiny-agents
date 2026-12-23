import { useOwnerWebPlugins } from "../lib/use-owner-web-plugins";
import { ComposerActions, ComposerControls } from "../lib/web-slots";
import { webGifts, webPlugins } from "../plugins";
import {
  forwardRef,
  type MouseEvent,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowUp, AtSign, ListPlus, Paperclip, Plus, Square, Wrench } from "lucide-react";
import { useViewer, viewerRole } from "../queries/viewer";
import { useSkills } from "../../core-plugins/skills/web/public";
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
import { ComposerSendIcon } from "./composer-send-icon";
import { ModelPicker } from "./ModelPicker";
import { isKeyboardDriving } from "./keys";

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
  restoreText: (text: string) => void;
}

interface ChatComposerProps {
  bot: Bot;
  model: CatalogModel | undefined;
  canAnswer: boolean;
  busy: boolean;
  onSend: (submission: OwnerSubmission) => Promise<OwnerSendOutcome>;
  onStop: () => Promise<void>;
  onResetContext?: () => Promise<void> | void;
  onUseDefaultModel?: () => void;
  models?: CatalogModel[];
  onModelChange?: (modelId: string) => void;
  draftKey?: string;
  placeholder?: string;
  mentions?: boolean;
  autoFocus?: boolean | null;
}

function slashId(entry: SlashEntry): string {
  return `${entry.kind}:${entry.value}`;
}

export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(function ChatComposer(
  {
    bot,
    model,
    canAnswer,
    busy,
    onSend,
    onStop,
    onResetContext,
    onUseDefaultModel,
    models,
    onModelChange,
    draftKey,
    placeholder,
    mentions: mentionsOn = true,
    autoFocus = true,
  },
  ref,
) {
  const owned = useOwnerWebPlugins();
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
  const [prevBusy, setPrevBusy] = useState(busy);
  if (busy !== prevBusy) {
    setPrevBusy(busy);
    if (!busy && stopRequested) setStopRequested(false);
  }
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [holders, setHolders] = useState<readonly number[]>([]);
  const held = holders.length > 0;
  const controls = useMemo(
    () =>
      webGifts(ComposerControls, webPlugins(owned)).map(({ card }, index) => ({
        card,
        hold: (on: boolean) =>
          setHolders((now) =>
            on === now.includes(index)
              ? now
              : on
                ? [...now, index]
                : now.filter((one) => one !== index),
          ),
      })),
    [owned],
  );
  const setSpokenText = useCallback(
    (spoken: string) => composer.update((current) => editText(current, spoken)),
    [composer],
  );
  const mentionFromMenu = useRef(false);

  const roster = useBotsStore((s) => s.bots);
  const mentionCandidates = useMemo(
    () => (mentionsOn ? mentionableBots(roster, bot.id) : []),
    [mentionsOn, roster, bot.id],
  );
  const addLabel = mentionCandidates.length > 0 ? "Add files or mention a bot" : "Add files";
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
  const slashCommands = useMemo(
    () =>
      owner && onResetContext ? [{ command: "/clear", hint: "Reset context and start fresh" }] : [],
    [owner, onResetContext],
  );
  const slash = useMemo(
    () =>
      slashQuery !== null
        ? slashEntries(slashQuery, {
            commands: slashCommands,
            skills: botSkills,
            tools: toolChoices ?? [],
            picked: tools,
          })
        : [],
    [slashQuery, slashCommands, botSkills, toolChoices, tools],
  );
  const suggestions: MentionableBot[] = mention
    ? mentionMatches
    : slash.map((entry) => ({
        id: slashId(entry),
        name: entry.label,
        description: entry.detail,
      }));

  const modelChoices = useMemo(
    () =>
      (models ?? [])
        .filter((choice) => choice.type === "chat" && choice.enabled)
        .map((choice) => ({
          id: choice.id,
          label: choice.name,
          group: choice.providerName,
          keywords: [choice.upstreamId],
          disabled: !choice.available,
        })),
    [models],
  );
  const modelKnown = model !== undefined;
  const enabled = canAnswer && modelKnown;
  const canSend = enabled && composer.canSend && !held;
  const showStop = busy && !canSend;
  const stopping = stopRequested && busy;

  const focusDecided = useRef(false);
  useEffect(() => {
    if (focusDecided.current || autoFocus === null || coarsePointer || !enabled) return;
    focusDecided.current = true;
    if (autoFocus && !isKeyboardDriving()) textareaRef.current?.focus({ preventScroll: true });
  }, [autoFocus, coarsePointer, enabled, textareaRef]);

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
    restoreText: (next: string) => {
      const combined = text.trim() ? `${next}\n${text}` : next;
      composer.setText(combined, next.length);
      textareaRef.current?.focus({ preventScroll: true });
    },
  }));

  const send = async (whenBusy: "steer" | "followUp" = "steer") => {
    if (
      owner &&
      onResetContext &&
      text.trim() === "/clear" &&
      staged.length === 0 &&
      tools.length === 0
    ) {
      composer.clear();
      void onResetContext();
      return;
    }
    if (!canSend) return;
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
      if (entry.value === "/clear" && onResetContext) {
        composer.clear();
        void onResetContext();
      }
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
      className={cn(
        "px-4 pt-2",
        coarsePointer
          ? "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          : "pb-[max(1.5rem,env(safe-area-inset-bottom))]",
      )}
    >
      <div className="relative mx-auto max-w-184">
        {canAnswer && !modelKnown && (
          <p className="text-muted-foreground mb-1.5 flex items-center gap-1 px-1 text-xs">
            <span className="truncate">{bot.modelId} is no longer in the model catalog</span>
            {onUseDefaultModel && (
              <button
                type="button"
                className="text-foreground shrink-0 underline underline-offset-4"
                onClick={onUseDefaultModel}
              >
                Use the default model
              </button>
            )}
          </p>
        )}
        {mentionHint && (
          <p role="alert" className="text-destructive mb-1.5 px-1 text-xs">
            {mentionHint}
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
            "bg-composer border-input focus-within:border-ring relative flex flex-col rounded-[18px] border shadow-xs",
            enabled && "cursor-text",
          )}
          onMouseDown={(e) => {
            if (!enabled || e.target !== e.currentTarget) return;
            e.preventDefault();
            textareaRef.current?.focus();
          }}
        >
          {staged.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-3" data-testid="staged-strip">
              {staged.map((item) => (
                <StagedAttachment
                  key={item.key}
                  attachment={item}
                  onRemove={() => uploads.unstage(item)}
                />
              ))}
            </div>
          )}
          {staged.some((item) => item.ref?.kind === "image") && model && !model.vision && (
            <p className="text-muted-foreground px-3.5 pt-1.5 text-2xs">
              {model.name} can’t see images itself; a helper describes them to it
            </p>
          )}
          {tools.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-3" data-testid="tool-chips">
              {tools.map((name) => {
                const label = toolPickLabel(name, toolChoices ?? []);
                return (
                  <ComposerChip
                    key={name}
                    icon={<Wrench className="size-3" />}
                    label={label}
                    onRemove={() =>
                      composer.setTools((current) => current.filter((n) => n !== name))
                    }
                    removeLabel={`Remove tool ${label}`}
                  />
                );
              })}
            </div>
          )}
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
              if (e.key === "Escape") {
                e.preventDefault();
                if (busy && !stopping) void stop();
                else e.currentTarget.blur();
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
            readOnly={held}
            className="placeholder:text-fg-tertiary field-sizing-content max-h-60 min-h-13 w-full resize-none overflow-y-auto bg-transparent px-4 pt-3.5 pb-1.5 text-base leading-[1.5] outline-none disabled:opacity-50 md:text-md"
          />
          {busy && coarsePointer && (
            <p
              data-testid="composer-busy-legend"
              className="text-muted-foreground flex flex-wrap items-center gap-x-1 px-4 text-2xs [&_svg]:size-3"
            >
              <ArrowUp aria-hidden /> adds to this reply · <ListPlus aria-hidden /> sends after it ·{" "}
              <Square aria-hidden /> stops it
            </p>
          )}
          <div className="flex min-w-0 items-center gap-0.5 px-2 pt-1 pb-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!enabled}
                    aria-label={addLabel}
                    title={addLabel}
                    className="text-muted-foreground shrink-0"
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
                {webGifts(ComposerActions).map((action) => (
                  <DropdownMenuItem
                    key={action.label}
                    onSelect={() =>
                      action.run({
                        botId: bot.id,
                        text,
                        setText: (next) => composer.setText(next, next.length),
                      })
                    }
                  >
                    <action.icon />
                    {action.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {onModelChange && modelChoices.length > 0 && (
              <ModelPicker
                variant="plain"
                value={model?.id ?? ""}
                options={modelChoices}
                onChange={onModelChange}
                label="Model"
                placeholder="Choose a model"
                showGroup={false}
                id="composer-model"
              />
            )}
            <div className="min-w-0 flex-1" />
            {controls.map(({ card: Control, hold }, index) => (
              <Control
                key={index}
                textarea={textareaRef}
                setText={setSpokenText}
                disabled={!enabled}
                hold={hold}
              />
            ))}
            {busy && !showStop && (
              <>
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-destructive hover:border-destructive/40 mr-0.5 shrink-0 rounded-full"
                  onMouseDown={keepFocus}
                  onClick={() => void stop()}
                  disabled={stopping}
                  aria-label={stopping ? "Stopping" : "Stop generating"}
                  title="Stop generating (Esc)"
                  data-testid="composer-stop-secondary"
                >
                  <ComposerSendIcon mode={stopping ? "busy" : "stop"} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground shrink-0"
                  onMouseDown={keepFocus}
                  onClick={() => void send("followUp")}
                  disabled={!canSend}
                  aria-label="Queue for after this reply"
                  title="Queue for after this reply (Alt+Enter)"
                  data-testid="composer-queue"
                >
                  <ListPlus />
                </Button>
              </>
            )}
            <Button
              size="icon-sm"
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
              className="ml-1 shrink-0 rounded-full disabled:opacity-30"
            >
              <ComposerSendIcon mode={showStop ? (stopping ? "busy" : "stop") : "send"} />
            </Button>
          </div>
        </div>
        {!coarsePointer && (
          <p
            aria-hidden={!busy && !mentionTip}
            data-testid="composer-hint"
            className={cn(
              "text-muted-foreground/70 pointer-events-none absolute inset-x-0 top-full mt-1 truncate text-center text-2xs leading-4 transition-opacity duration-200",
              busy || mentionTip ? "opacity-100" : "opacity-0",
            )}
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
