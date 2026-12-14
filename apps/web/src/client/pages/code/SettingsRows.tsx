import { useState, type ReactNode } from "react";
import { Input, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { settingsRowClass, settingsRowsClass } from "@groot/ui/list-row";
import { Switch } from "@groot/ui/switch";

export const SETTINGS_ROWS = settingsRowsClass;
export const SETTINGS_ROW = settingsRowClass;

export function SettingsGroup({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="mb-2 flex min-h-7 items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-muted-foreground text-xs font-medium">{title}</h2>
          {description && <p className="text-muted-foreground text-sm">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
      <div className={SETTINGS_ROWS}>{children}</div>
    </section>
  );
}

export function SettingsRow({
  label,
  description,
  htmlFor,
  children,
  stack = false,
}: {
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
  stack?: boolean;
}) {
  return (
    <div
      className={cn(
        SETTINGS_ROW,
        "flex gap-x-6 gap-y-2",
        stack ? "flex-col" : "flex-col min-[32rem]:flex-row min-[32rem]:items-center",
      )}
    >
      <div className="min-w-0 flex-1">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-medium">
            {label}
          </label>
        ) : (
          <p className="text-sm font-medium">{label}</p>
        )}
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </div>
      {children !== undefined && children !== null && children !== false && (
        <div
          className={cn(
            "min-w-0",
            stack ? "w-full" : "flex shrink-0 items-center gap-1.5 min-[32rem]:max-w-72",
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange(checked: boolean): void;
}) {
  return (
    <div className={cn(SETTINGS_ROW, "flex items-center gap-6")}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}

export function StatusDot({
  tone,
  children,
}: {
  tone: "success" | "warning" | "info" | "destructive" | "muted";
  children: ReactNode;
}) {
  return (
    <span className="text-muted-foreground inline-flex shrink-0 items-center gap-1.5 text-xs">
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          tone === "success" && "bg-success",
          tone === "warning" && "bg-warning",
          tone === "info" && "bg-info",
          tone === "destructive" && "bg-destructive",
          tone === "muted" && "bg-muted-foreground/50",
        )}
      />
      {children}
    </span>
  );
}

interface TextFieldProps {
  id: string;
  value: string;
  onSave(next: string): false | void;
  placeholder?: string;
  mono?: boolean;
  required?: boolean;
  inputMode?: "numeric";
  className?: string;
}

export function TextField(props: TextFieldProps) {
  return <DraftField key={props.value} {...props} />;
}

function DraftField({
  id,
  value,
  onSave,
  placeholder,
  mono,
  required,
  inputMode,
  className,
}: TextFieldProps) {
  const [draft, setDraft] = useState(value);
  const commit = () => {
    const next = draft.trim();
    if (next === value) return;
    if ((required && !next) || onSave(next) === false) setDraft(value);
  };
  return (
    <Input
      id={id}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(value);
      }}
      placeholder={placeholder}
      inputMode={inputMode}
      autoComplete="off"
      className={cn("w-full min-[32rem]:w-72", mono && monoClass, className)}
    />
  );
}

export const list = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
