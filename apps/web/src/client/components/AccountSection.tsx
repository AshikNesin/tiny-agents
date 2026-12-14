import { Link } from "react-router-dom";
import { LogOut } from "lucide-react";
import { AccountSettings } from "@groot/shell/components/AccountSettings";
import { Button } from "@groot/ui/button";
import { settingsRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { useSignOut } from "./shell/sign-out";

function ActionRow({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn(settingsRowClass, "flex items-center justify-between gap-6")}>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-muted-foreground text-sm">{detail}</p>
      </div>
      {children}
    </div>
  );
}

export function AccountSection() {
  const signOut = useSignOut();
  return (
    <div>
      <AccountSettings />
      <div className="divide-border border-border divide-y border-b">
        <ActionRow title="Appearance" detail="Theme and how the app looks on this device.">
          <Button variant="outline" size="sm" render={<Link to="/settings/appearance" />}>
            Change
          </Button>
        </ActionRow>
        <ActionRow title="Sign out" detail="End this session on this device.">
          <Button variant="outline" size="sm" onClick={signOut}>
            <LogOut className="size-4" /> Sign out
          </Button>
        </ActionRow>
      </div>
    </div>
  );
}
