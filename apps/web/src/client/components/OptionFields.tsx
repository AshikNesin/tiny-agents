import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { Skeleton } from "@groot/ui/loading-skeleton";
import type { OptionCard, OptionView, PlaceSocket } from "../../shared/api/options";
import { errorMessage } from "../lib/errors";
import { useOptions, useSaveOption } from "../queries/options";

interface OptionLabel {
  label: string;
  hint: string;
  placeholder?: string;
}

function labelOf(option: OptionView): OptionLabel {
  const about = option.field ?? option.core;
  if (!about) return { label: option.key, hint: "" };
  return { label: about.label, hint: about.hint, placeholder: about.placeholder ?? undefined };
}

export function OptionFields({ feature, onSaved }: { feature: OptionCard; onSaved?: () => void }) {
  return (
    <OptionList
      pick={(options) => options.filter((o) => o.core?.feature === feature)}
      onSaved={onSaved}
    />
  );
}

export function KeyedOptionFields({ keys }: { keys: readonly string[] }) {
  return (
    <OptionList
      pick={(options) => options.filter((o) => keys.includes(o.key))}
      expected={keys.length}
    />
  );
}

export function PlaceOptionFields({ socket, place }: { socket: PlaceSocket; place: string }) {
  return (
    <OptionList
      pick={(options) =>
        options.filter((o) => o.field?.socket === socket && o.field.place === place)
      }
    />
  );
}

function OptionList({
  pick,
  onSaved,
  expected = 1,
}: {
  pick: (options: OptionView[]) => OptionView[];
  onSaved?: () => void;
  expected?: number;
}) {
  const options = useOptions();
  if (options.status === "failed") {
    return <p className="text-muted-foreground text-sm">{options.loadError}</p>;
  }
  if (options.status === "loading") {
    return (
      <div role="status" aria-label="Loading settings" className="space-y-4">
        {Array.from({ length: expected }, (_, i) => (
          <div key={`option-skeleton-${i}`} className="space-y-1.5">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-4 w-48 max-w-full" />
          </div>
        ))}
      </div>
    );
  }
  const shown = pick(options.data.options);
  return (
    <div className="space-y-4">
      {shown.map((option) => (
        <OptionField key={option.key} option={option} onSaved={onSaved} />
      ))}
    </div>
  );
}

function OptionField({ option, onSaved }: { option: OptionView; onSaved?: () => void }) {
  const save = useSaveOption();
  const { label, hint, placeholder } = labelOf(option);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = `option-${option.key}`;
  const value = draft ?? option.value ?? "";
  const changed = draft !== null && draft !== (option.value ?? "");

  const submit = async (event: FormEvent, next = value) => {
    event.preventDefault();
    setSaving(true);
    try {
      await save(option.key, next);
      setDraft(null);
      toast.success(next.trim() === "" ? `${label} cleared` : `${label} saved`);
      onSaved?.();
    } catch (error) {
      toast.error(errorMessage(error, `Failed to save ${label.toLowerCase()}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => (changed ? void submit(event) : event.preventDefault())}
      className="space-y-1.5"
    >
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-w-0 gap-2">
        <Input
          id={id}
          type={option.secret ? "password" : "text"}
          autoComplete="off"
          className="min-w-0 flex-1"
          disabled={option.env !== null || saving}
          value={value}
          placeholder={option.secret && option.set ? "Saved. Type to replace it." : placeholder}
          onChange={(event) => setDraft(event.target.value)}
        />
        {option.env === null && changed && (
          <Button type="submit" size="sm" disabled={saving}>
            Save
          </Button>
        )}
        {option.env === null && !changed && option.secret && option.set && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={(event) => void submit(event, "")}
          >
            Remove
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {option.env !== null ? `Set in the server environment as ${option.env}.` : hint}
      </p>
    </form>
  );
}
