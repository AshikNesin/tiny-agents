import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { monoClass } from "@groot/ui/typography";
import { cn } from "@groot/ui/lib/utils";
import {
  MAX_INTERVAL_MINUTES,
  MIN_CHECKED_INTERVAL_MINUTES,
  MIN_INTERVAL_MINUTES,
  localInputFromAt,
} from "../../../../shared/routines-schedule";
import { PaneTabs } from "../../../../client/components/PaneTabs";
import type { EditorForm, ScheduleKind } from "./routine-form";

const WEEK: { value: string; short: string; name: string }[] = [
  { value: "1", short: "M", name: "Monday" },
  { value: "2", short: "T", name: "Tuesday" },
  { value: "3", short: "W", name: "Wednesday" },
  { value: "4", short: "T", name: "Thursday" },
  { value: "5", short: "F", name: "Friday" },
  { value: "6", short: "S", name: "Saturday" },
  { value: "0", short: "S", name: "Sunday" },
];

const SCHEDULE_TABS: { key: ScheduleKind; label: string }[] = [
  { key: "once", label: "Once" },
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "interval", label: "Interval" },
  { key: "cron", label: "Cron" },
  { key: "manual", label: "Manual" },
];

const TIME_OPTIONS: string[] = Array.from(
  { length: 24 * 4 },
  (_, i) =>
    `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`,
);

export function ScheduleFields({
  form,
  set,
  timeZone,
}: {
  form: EditorForm;
  set: <K extends keyof EditorForm>(key: K, value: EditorForm[K]) => void;
  timeZone: string;
}) {
  const floor = form.checkUrl.trim() ? MIN_CHECKED_INTERVAL_MINUTES : MIN_INTERVAL_MINUTES;
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>Schedule</Label>
        <PaneTabs
          label="Schedule"
          tabs={SCHEDULE_TABS}
          value={form.kind}
          onChange={(kind) => set("kind", kind)}
          className="-ml-2 flex-wrap"
        />
      </div>

      {form.kind === "once" && (
        <div className="space-y-1.5">
          <Input
            type="datetime-local"
            aria-label="Run at"
            min={localInputFromAt(new Date().toISOString(), timeZone)}
            value={form.onceAt}
            onChange={(e) => set("onceAt", e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Read as a wall time in {timeZone}.</p>
        </div>
      )}
      {form.kind === "daily" && (
        <TimeSelect label="Time" value={form.dailyTime} onChange={(v) => set("dailyTime", v)} />
      )}
      {form.kind === "weekly" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label id="weekly-days">Days</Label>
            <div role="group" aria-labelledby="weekly-days" className="flex gap-1.5">
              {WEEK.map((day) => {
                const on = form.weeklyDays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={on}
                    aria-label={day.name}
                    title={day.name}
                    onClick={() =>
                      set(
                        "weeklyDays",
                        on
                          ? form.weeklyDays.filter((value) => value !== day.value)
                          : [...form.weeklyDays, day.value],
                      )
                    }
                    className={cn(
                      "flex size-9 items-center justify-center rounded-full border text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          </div>
          <TimeSelect label="Time" value={form.weeklyTime} onChange={(v) => set("weeklyTime", v)} />
        </div>
      )}
      {form.kind === "interval" && (
        <div className="space-y-1.5">
          <Input
            type="number"
            inputMode="numeric"
            aria-label="Interval minutes"
            min={floor}
            max={MAX_INTERVAL_MINUTES}
            step={1}
            value={form.intervalMinutes}
            onChange={(e) => set("intervalMinutes", e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Every {form.intervalMinutes || "…"} minutes, {floor} to {MAX_INTERVAL_MINUTES} allowed
            {floor === MIN_INTERVAL_MINUTES ? "; a check URL allows down to 5" : ""}.
          </p>
        </div>
      )}
      {form.kind === "manual" && (
        <p className="text-xs text-muted-foreground">
          No clock: runs when you press Run now, or when its webhook URL gets a POST (save, then use
          Webhook URL in its menu).
        </p>
      )}
      {form.kind === "cron" && (
        <div className="space-y-1.5">
          <Input
            aria-label="Cron expression"
            placeholder="0 9 * * 1-5"
            className={cn(monoClass, "w-full")}
            value={form.cronExpr}
            onChange={(e) => set("cronExpr", e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            5-field cron (minute hour day-of-month month day-of-week), read in {timeZone}.
          </p>
        </div>
      )}
    </div>
  );
}

function TimeSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-72">
          {TIME_OPTIONS.map((time) => (
            <SelectItem key={time} value={time}>
              {time}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
