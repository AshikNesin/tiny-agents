import { settingsRowClass, settingsRowsClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { useAuthStore } from "@groot/shell/store/auth";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={cn(settingsRowClass, "flex items-center justify-between gap-6")}>
      <dt className="text-sm font-medium">{label}</dt>
      <dd className="min-w-0 truncate text-sm text-muted-foreground">{children}</dd>
    </div>
  );
}

export function AccountSettings() {
  const user = useAuthStore((state) => state.user);
  if (!user) return null;

  const name = user.name?.trim();

  return (
    <dl className={settingsRowsClass}>
      <Row label="Name">{name || "Not set"}</Row>
      <Row label="Email">{user.email}</Row>
    </dl>
  );
}
