import {
  Navigate,
  Outlet,
  RouterProvider,
  matchPath,
  useLocation,
  createBrowserRouter,
  matchRoutes,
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
import { GrootUIProvider } from "@groot/ui";
import { ShellProvider, type ShellConfig } from "@groot/shell/lib/shell-config";
import { Settings as SettingsIcon } from "lucide-react";
import { AppShell } from "./components/shell/AppShell";
import { BrandMark } from "./components/shell/BrandMark";
import { appNav, guestNav } from "./components/shell/nav";
import { isGuestPage } from "../shared/guest-access";
import { SCHEDULED_PATH } from "../shared/routines-schedule";
import { setRouteFinder } from "./lib/crash";
import { AppError, PageError } from "./components/shell/RouteError";
import { ShellSkeleton } from "./components/shell/PageSkeleton";
import { openSidebar } from "./store/ui";
import { useViewer, viewerRole } from "./queries/viewer";
import type { WebPlugin } from "@tiny-agents/plugin/web";
import { Pages } from "./lib/web-slots";
import { builtInWebPlugins, webGifts } from "./plugins";
import { useLiveOwnerWebPlugins, useOwnerWebPlugins } from "./lib/use-owner-web-plugins";
import { onNotificationNavigate } from "./lib/pwa";
import { DESKTOP_QUERY, useMediaQuery } from "./lib/media-query";

function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

const Storage = page(() => import("@groot/shell/pages/storage/Storage"), "Storage");
const Jobs = page(() => import("@groot/jobs/client"), "Jobs");
const JobDetail = page(() => import("@groot/jobs/client"), "JobDetail");
const SettingsPage = page(() => import("./pages/settings/SettingsPage"), "SettingsPage");
const VaultPage = page(() => import("./pages/vault/Vault"), "VaultPage");
const TerminalPage = page(() => import("./pages/terminal"), "TerminalPage");
const SETTINGS_NAV = {
  label: "Settings",
  icon: SettingsIcon,
  to: "/settings",
  fullPage: true,
  shortcut: "mod+,",
};

const PHONE_TOASTER = { position: "top-center" } as const;
const DESKTOP_TOASTER = { position: "bottom-right" } as const;

function Root() {
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const restricted = viewerRole(useViewer()) !== "owner";
  const owned = useOwnerWebPlugins();
  useLiveOwnerWebPlugins(!restricted);
  const config = useMemo<ShellConfig>(() => {
    const nav = appNav([...builtInWebPlugins(), ...owned]);
    return {
      brand: { label: "tiny-agents", icon: BrandMark, to: "/" },
      openNav: openSidebar,
      nav: [...(restricted ? guestNav(nav) : nav), SETTINGS_NAV],
    };
  }, [restricted, owned]);
  return (
    <NuqsAdapter>
      <GrootUIProvider toaster={desktop ? DESKTOP_TOASTER : PHONE_TOASTER}>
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
      <Suspense fallback={<ShellSkeleton />}>
        <Outlet />
      </Suspense>
    );
  }
  if (role === "guest") return <Navigate to="/chats" replace />;
  return role === "loading" ? <ShellSkeleton /> : null;
}

function HomeRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/tasks", search, hash }} replace />;
}

export function pluginRoutes(list: readonly WebPlugin[] = builtInWebPlugins()): RouteObject[] {
  return webGifts(Pages, list).flatMap(({ paths, page: Page }) =>
    paths.map((path) => ({ path, element: <Page /> })),
  );
}

export function OwnerPages() {
  const { pathname } = useLocation();
  const found = webGifts(Pages, useOwnerWebPlugins()).find(({ paths }) =>
    paths.some((path) => matchPath(path, pathname)),
  );
  return found ? <found.page /> : <Outlet />;
}

export const appRoutes: RouteObject[] = [
  {
    element: <Root />,
    errorElement: <AppError />,
    children: [
      { path: "/login", element: <Login /> },
      { path: "/setup", element: <Setup /> },
      {
        element: (
          <ProtectedRoute pending={<ShellSkeleton />}>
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
                  {
                    element: <OwnerPages />,
                    errorElement: <PageError />,
                    children: [
                      { path: "/", element: <HomeRedirect /> },
                      { path: "/chats", element: <ChatWorkspace /> },
                      { path: "/chats/:botId", element: <ChatWorkspace /> },
                      { path: "/chats/:botId/history/:chatId", element: <ChatWorkspace /> },
                      { path: "/terminal", element: <TerminalPage /> },
                      {
                        path: "/routines",
                        element: <Navigate to={SCHEDULED_PATH} replace />,
                      },
                      { path: "/traces", element: <Navigate to="/tasks" replace /> },
                      { path: "/traces/:id", element: <Navigate to="/tasks" replace /> },
                      ...pluginRoutes(),
                      { path: "/vault", element: <VaultPage /> },
                      { path: "/vault/new/:kind", element: <VaultPage /> },
                      { path: "/vault/items/:handle", element: <VaultPage /> },
                      { path: "/vault/requests/:taskId", element: <VaultPage /> },
                      { path: "/storage", element: <Storage /> },
                      { path: "/jobs", element: <Jobs /> },
                      { path: "/jobs/:jobId", element: <JobDetail /> },
                      { path: "/jobs/:queueName/:jobId", element: <JobDetail /> },
                      { path: "/settings/*", element: <SettingsPage /> },
                      { path: "*", element: <Navigate to="/" replace /> },
                    ],
                  },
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

setRouteFinder((path) => matchRoutes(appRoutes, path)?.at(-1)?.route.path);

const router = createBrowserRouter(appRoutes);

function App() {
  const checkAuth = useAuthStore((state) => state.checkAuth);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => onNotificationNavigate((path) => void router.navigate(path)), []);

  return <RouterProvider router={router} />;
}

export default App;
