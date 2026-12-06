import React, { useState, type ReactNode } from "react";
import { createShellQueryClient, ShellQueryProvider } from "@groot/shell/lib/query-client";

export const testQueryClient = () => createShellQueryClient({ mutations: { retry: 1 } });

export function AppQueryProvider({
  children,
  client: given,
}: {
  children: ReactNode;
  client?: ReturnType<typeof testQueryClient>;
}) {
  const [client] = useState(() => given ?? testQueryClient());
  return <ShellQueryProvider client={client}>{children}</ShellQueryProvider>;
}
