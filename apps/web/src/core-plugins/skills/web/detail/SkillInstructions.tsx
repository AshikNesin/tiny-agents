import { useState, type KeyboardEvent } from "react";
import { Textarea } from "@groot/ui/textarea";
import { Section } from "@groot/shell/components/layout/Section";
import { PaneTabs } from "../../../../client/components/PaneTabs";
import { Markdown } from "../../../../client/lib/markdown";

const TABS = [
  { key: "edit", label: "Edit" },
  { key: "preview", label: "Preview" },
] as const;

export function SkillInstructions({
  form,
  setForm,
  onKeyDown,
}: {
  form: { description: string; body: string };
  setForm: (form: { description: string; body: string }) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  return (
    <Section
      title="Instructions"
      actions={<PaneTabs label="Instructions view" tabs={TABS} value={tab} onChange={setTab} />}
    >
      {tab === "edit" ? (
        <Textarea
          id="skill-body"
          rows={14}
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
          onKeyDown={onKeyDown}
          aria-label="Skill instructions (markdown)"
          placeholder="Write the skill's instructions in markdown…"
          className="min-h-72 font-mono text-ui leading-relaxed"
        />
      ) : form.body.trim() ? (
        <div className="chat-md min-h-72 min-w-0 text-sm">
          <Markdown>{form.body}</Markdown>
        </div>
      ) : (
        <p className="min-h-72 text-sm text-muted-foreground">Nothing to preview yet.</p>
      )}
    </Section>
  );
}
