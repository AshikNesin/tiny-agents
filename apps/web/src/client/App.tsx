import {
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  createBrowserRouter,
  type RouteObject,
} from "react-router-dom";
import { Suspense, lazy, useEffect, useMemo, type ComponentType } from "react";
import { NuqsAdapter } from "nuqs/adapters/react-router";
import { useAuthStore } from "@groot/shell/store/auth";
import { ProtectedRoute } from "@groot/shell/components/ProtectedRoute";
import { ChatWorkspace } from "./pages/chats/ChatsLayout";
import { Login } from "@groot/shell/pages/auth/Login";
import { Setup } from "@groot/shell/pages/auth/Setup";
import { Consent } from "@groot/shell/pages/oauth/Consent";
import { GrootUIProvider, LoadingState } from "@groot/ui";
import { ShellProvider, type ShellConfig } from "@groot/shell/lib/shell-config";
import { BotMessageSquare, History, Settings as SettingsIcon, ShieldCheck } from "lucide-react";
import { AppShell } from "./components/shell/AppShell";
import { BrandMark } from "./components/shell/BrandMark";
import { APP_NAV, guestNav } from "./components/shell/nav";
import { isGuestPage } from "../shared/guest-access";
import { useUiStore } from "./store/ui";
import { useViewer, viewerRole } from "./queries/viewer";

function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

const Tasks = page(() => import("./pages/tasks/Tasks"), "Tasks");
const TaskPage = page(() => import("./pages/tasks/TaskPage"), "TaskPage");
const Routines = page(() => import("./pages/routines/Routines"), "Routines");
const ArtifactsPage = page(() => import("./pages/artifacts/Artifacts"), "ArtifactsPage");
const Storage = page(() => import("@groot/shell/pages/storage/Storage"), "Storage");
const Jobs = page(() => import("@groot/jobs/client"), "Jobs");
const JobDetail = page(() => import("@groot/jobs/client"), "JobDetail");
const SettingsPage = page(() => import("./pages/settings/SettingsPage"), "SettingsPage");
const SkillsPage = page(() => import("./pages/skills/Skills"), "SkillsPage");
const MemoryPage = page(() => import("./pages/memory"), "MemoryPage");
const TracesPage = page(() => import("./pages/traces"), "TracesPage");
const TraceDetailPage = page(() => import("./pages/traces"), "TraceDetailPage");
const ConnectionsPage = page(() => import("./pages/connections/Connections"), "ConnectionsPage");
const VaultPage = page(() => import("./pages/vault/Vault"), "VaultPage");
const TerminalPage = page(() => import("./pages/terminal"), "TerminalPage");
const ComputerPage = page(() => import("./pages/computer"), "ComputerPage");
const BrowserPage = page(() => import("./pages/browser"), "BrowserPage");
const OpenProjectChat = page(() => import("./pages/code"), "OpenProjectChat");
const OpenReviewLink = page(() => import("./pages/tasks/OpenReviewLink"), "OpenReviewLink");
const ReviewRedirect = page(() => import("./pages/tasks/OpenReviewLink"), "ReviewRedirect");
const CodeThreadPage = page(() => import("./pages/tasks/CodeThreadPage"), "CodeThreadPage");
const ReviewTask = page(() => import("./pages/tasks/ReviewTask"), "ReviewTask");

const SHELL_CONFIG: ShellConfig = {
  brand: { label: "tiny-agents", icon: BrandMark, to: "/" },
  openNav: () => useUiStore.getState().setMobileOpen(true),
  nav: [
    ...APP_NAV,
    {
      label: "Settings",
      icon: SettingsIcon,
      to: "/settings",
      fullPage: true,
      shortcut: "mod+,",
    },
  ],
  login: {
    tagline: "Your team of always-on agents.",
    description:
      "Every contact is an AI bot you chat with. Durable conversations that survive refreshes, crashes and redeploys.",
    features: [
      {
        icon: BotMessageSquare,
        title: "Bots that remember",
        desc: "One continuous conversation per bot, kept forever.",
      },
      {
        icon: History,
        title: "Durable by default",
        desc: "Replies resume mid-stream after restarts.",
      },
      {
        icon: ShieldCheck,
        title: "Yours alone",
        desc: "Single-owner app with passkey or password login.",
      },
    ],
  },
};

const TOASTER = { position: "top-center" } as const;

function Root() {
  const restricted = viewerRole(useViewer()) !== "owner";
  const config = useMemo<ShellConfig>(
    () =>
      restricted
        ? {
            ...SHELL_CONFIG,
            nav: [
              ...guestNav(APP_NAV),
              {
                label: "Settings",
                icon: SettingsIcon,
                to: "/settings",
                fullPage: true,
                shortcut: "mod+,",
              },
            ],
          }
        : SHELL_CONFIG,
    [restricted],
  );
  return (
    <NuqsAdapter>
      <GrootUIProvider toaster={TOASTER}>
        <ShellProvider config={config}>
          <Outlet />
        </ShellProvider>
      </GrootUIProvider>
    </NuqsAdapter>
  );
}

function GuestGate() {
  const role = viewerRole(useViewer());
  const { pathname } = useLocation();
  if (role === "owner" || isGuestPage(pathname)) {
    return (
      <Suspense fallback={<LoadingState />}>
        <Outlet />
      </Suspense>
    );
  }
  if (role === "guest") return <Navigate to="/chats" replace />;
  return null;
}

export const appRoutes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      { path: "/login", element: <Login /> },
      { path: "/setup", element: <Setup /> },
      {
        element: (
          <ProtectedRoute>
            <Outlet />
          </ProtectedRoute>
        ),
        children: [
          {
            id: "guest-gate",
            element: <GuestGate />,
            children: [
              { path: "/connect", element: <Consent /> },
              {
                element: <AppShell />,
                children: [
                  { path: "/", element: <Navigate to="/tasks" replace /> },
                  { path: "/chats", element: <ChatWorkspace /> },
                  { path: "/chats/:botId", element: <ChatWorkspace /> },
                  { path: "/chats/:botId/history/:chatId", element: <ChatWorkspace /> },
                  { path: "/tasks", element: <Tasks /> },
                  { path: "/tasks/:id", element: <TaskPage /> },
                  { path: "/terminal", element: <TerminalPage /> },
                  { path: "/computer", element: <ComputerPage /> },
                  { path: "/browser", element: <BrowserPage /> },
                  { path: "/code", element: <Navigate to="/tasks" replace /> },
                  { path: "/code/new", element: <Navigate to="/tasks" replace /> },
                  { path: "/code/t/:threadId", element: <CodeThreadPage /> },
                  { path: "/code/p/:projectId", element: <OpenProjectChat /> },
                  { path: "/code/reviews/:reviewId", element: <ReviewRedirect /> },
                  { path: "/reviews/:reviewId", element: <ReviewTask /> },
                  { path: "/code/review", element: <OpenReviewLink /> },
                  { path: "/code/review/:owner/:repo/:number", element: <OpenReviewLink /> },
                  { path: "/code/review/:owner/:repo/pull/:number/*", element: <OpenReviewLink /> },
                  {
                    path: "/code/settings/projects",
                    element: <Navigate to="/settings/projects" replace />,
                  },
                  { path: "/artifacts", element: <ArtifactsPage /> },
                  { path: "/routines", element: <Routines /> },
                  { path: "/skills", element: <SkillsPage /> },
                  { path: "/skills/:id", element: <SkillsPage /> },
                  { path: "/memory", element: <MemoryPage /> },
                  { path: "/traces", element: <TracesPage /> },
                  { path: "/traces/:id", element: <TraceDetailPage /> },
                  { path: "/connections", element: <ConnectionsPage /> },
                  { path: "/connections/:id", element: <ConnectionsPage /> },
                  { path: "/connections/:id/tools/:tool", element: <ConnectionsPage /> },
                  { path: "/vault", element: <VaultPage /> },
                  { path: "/vault/new/:kind", element: <VaultPage /> },
                  { path: "/vault/items/:handle", element: <VaultPage /> },
                  { path: "/vault/requests/:taskId", element: <VaultPage /> },
                  { path: "/storage", element: <Storage /> },
                  { path: "/jobs", element: <Jobs /> },
                  { path: "/jobs/:jobId", element: <JobDetail /> },
                  { path: "/jobs/:queueName/:jobId", element: <JobDetail /> },
                  { path: "/settings/*", element: <SettingsPage /> },
                ],
              },
            ],
          },
        ],
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

const router = createBrowserRouter(appRoutes);

function App() {
  const checkAuth = useAuthStore((state) => state.checkAuth);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return <RouterProvider router={router} />;
}

export default App;
