import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { Label } from "@groot/ui/label";
import type { Bot } from "../../../shared/api/bots";
import { SYSTEM_PROMPT_MAX, type BotDraft } from "../../lib/bot-draft";

export function ProfileSection({
  bot,
  draft,
  edit,
  nameError,
  onNameEdited,
}: {
  bot: Bot | null | undefined;
  draft: BotDraft;
  edit: <K extends keyof BotDraft>(key: K, value: BotDraft[K]) => void;
  nameError: string | null;
  onNameEdited: () => void;
}) {
  const { name, description, systemPrompt } = draft;
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="bot-name">Name</Label>
        <Input
          id="bot-name"
          value={name}
          onChange={(e) => {
            edit("name", e.target.value);
            onNameEdited();
          }}
          placeholder="e.g. Research helper"
          maxLength={100}
          autoFocus={!bot}
          aria-invalid={nameError !== null}
          aria-describedby={nameError ? "bot-name-error" : undefined}
        />
        {nameError && (
          <p id="bot-name-error" className="text-xs text-destructive">
            {nameError}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="bot-description">Description</Label>
        <Input
          id="bot-description"
          value={description}
          onChange={(e) => edit("description", e.target.value)}
          placeholder="One line, shown under the name"
          maxLength={200}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="bot-prompt">Instructions</Label>
        <Textarea
          id="bot-prompt"
          value={systemPrompt}
          onChange={(e) => edit("systemPrompt", e.target.value)}
          placeholder="Who is this bot? How should it reply?"
          rows={6}
          maxLength={SYSTEM_PROMPT_MAX}
          aria-describedby="bot-prompt-count"
        />
        {systemPrompt.length > SYSTEM_PROMPT_MAX * 0.8 && (
          <p id="bot-prompt-count" className="text-muted-foreground text-right text-xs">
            {systemPrompt.length.toLocaleString()} / {SYSTEM_PROMPT_MAX.toLocaleString()}
          </p>
        )}
      </div>
    </>
  );
}
