import type { ReactNode } from "react";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";
import { useLeaveTask } from "./task-ui";

export function BackHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const { fromHome, leave } = useLeaveTask();
  const label = "Back to Home";
  return (
    <PageHeader
      back={fromHome ? { onClick: leave, label } : { to: "/tasks", label }}
      actions={actions}
    >
      {children}
    </PageHeader>
  );
}
