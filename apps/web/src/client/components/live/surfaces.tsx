import { Globe, Monitor } from "lucide-react";
import type {
  BrowserStatus,
  ComputerStatus,
  Desktop,
  DesktopList,
  PageBrowser,
  PageBrowserList,
} from "../../../shared/api/live";
import { DESKTOP_SHORTCUTS } from "../../lib/desktop-keys";
import { browserBotApi, browserPageApi, computerBotApi, computerPageApi } from "../../lib/live-api";
import type { Driver } from "../../lib/live-view";
import type { LiveSurface } from "./surface";
import { SettingsLinkedText } from "../SettingsLinkedText";

const byBot = (api: Pick<typeof computerBotApi, "driver" | "start" | "reset">) => ({
  driver: (id: string, driver: Driver) => api.driver({ params: { id }, body: { driver } }),
  start: (id: string) => api.start({ params: { id } }),
  reset: (id: string) => api.reset({ params: { id } }),
});

const byProfile = (
  api: Pick<typeof computerPageApi, "start" | "vncTicket" | "driver" | "reset">,
) => ({
  start: (profile: string) => api.start({ params: { profile } }),
  ticket: (profile: string) => api.vncTicket({ params: { profile } }),
  driver: (profile: string, driver: Driver) =>
    api.driver({ params: { profile }, body: { driver } }),
  reset: (profile: string) => api.reset({ params: { profile } }),
});

export const browserSurface: LiveSurface<BrowserStatus, PageBrowserList, PageBrowser> = {
  kind: "browser",
  fitsWindow: true,
  panel: {
    title: "Browser",
    width: {
      key: "tiny-agents:browser-panel-width",
      initial: 640,
      cssVar: "--browser-panel-width",
      docked:
        "fixed inset-0 z-40 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] xl:static xl:p-0 xl:z-auto xl:h-full xl:w-[min(var(--browser-panel-width),calc(100vw-42rem))] xl:shrink-0 xl:border-l",
    },
    resizeLabel: "Resize browser panel",
    resizeTestId: "browser-resize",
    closeLabel: "Close browser panel",
    api: {
      ...byBot(browserBotApi),
      status: (id) => browserBotApi.status({ params: { id } }),
    },
    startFailed: "Failed to open the browser",
    resetCopy: (status) =>
      status?.place
        ? {
            confirm: {
              title: "Close this bot's tabs?",
              description: `This closes the tabs the bot opened in ${status.place.label}. Your own tabs and logins stay.`,
              confirmLabel: "Close tabs",
            },
            done: "The bot's tabs are closed.",
          }
        : status?.profile !== "own"
          ? {
              confirm: {
                title: "Reset the shared browser?",
                description:
                  "This closes the browser that every bot on the shared profile uses and deletes its cookies and logins, so all of those bots are signed out of every site.",
                confirmLabel: "Reset",
                destructive: true,
              },
              done: "Shared browser wiped; the next session starts fresh.",
            }
          : {
              confirm: {
                title: "Reset this bot's browser?",
                description: "This closes the browser and deletes its cookies and logins.",
                confirmLabel: "Reset",
                destructive: true,
              },
              done: "Browser profile wiped; the next session starts fresh.",
            },
    mode: (status) => (status.active ? (status.mode ?? "headless") : null),
    headlessDetail: (status) => (status.url ? { text: status.url, testId: "browser-url" } : null),
    takeTitle: (bot) => `Click and type in the browser yourself. ${bot} waits.`,
    releaseTitle: (bot) => `Hand the browser back to ${bot}`,
    takeover: { done: "I'm done", note: "It waits until you press I'm done." },
    openPage: {
      to: (status, bot) =>
        status?.place
          ? "/settings/browser"
          : `/browser?profile=${encodeURIComponent(status?.profile !== "own" ? "shared" : `bot-${bot.id}`)}`,
      label: "Open in the Browser page",
      forGuests: false,
    },
    reset: {
      label: "Reset browser profile",
      title: (shared) =>
        shared
          ? "Close the shared browser and wipe its profile (every bot on it)"
          : "Close the browser and wipe its profile",
    },
    connecting: "Connecting to the browser…",
    headless: {
      title: "No live view for this browser.",
      note: (bot, status) => (
        <SettingsLinkedText
          text={
            status.place?.hint ??
            `${bot} is using a headless browser on this server. Turn on Sandbox in Settings → Features to watch it and take control.`
          }
        />
      ),
    },
    off: {
      icon: Globe,
      installing: {
        title: "Setting up the browser on the VM",
        description:
          "First run only: installing Chrome and the display server. This takes a few minutes.",
      },
      starting: "Starting the browser",
      failed: "Couldn't open the browser",
      closed: {
        title: "No browser is open.",
        description: (bot) => `The browser also opens when ${bot} first uses it.`,
        open: "Open browser",
      },
    },
  },
  page: {
    title: "Browser",
    selectedKey: "tiny-agents:browser-page-profile",
    deepLink: true,
    api: {
      ...byProfile(browserPageApi),
      list: () => browserPageApi.list(),
      resize: (profile, size) => browserPageApi.resize({ params: { profile }, body: size }),
    },
    items: (list) => list.browsers,
    withItems: (list, browsers) => ({ ...list, browsers }),
    available: (list) => list.liveView,
    setupHint: (list) => list.setupHint,
    unavailable: {
      title: "No live browser on this server",
      hint: "The browser runs headless here.",
    },
    settings: "browser",
    loading: "Loading browsers…",
    loadFailed: { title: "Couldn't load the browsers", message: "Failed to load the browsers" },
    startFailed: "Failed to open the browser",
    resetCopy: (b) => {
      const others = b?.bots.map((bot) => bot.name) ?? [];
      return {
        confirm: {
          title: `Reset the ${b?.label ?? "Shared"} browser?`,
          description:
            "This closes the browser and deletes its profile: cookies, logins and history" +
            (b?.profile === "shared" && others.length > 0
              ? `. Every bot on it is signed out (${others.join(", ")}).`
              : "."),
          confirmLabel: "Reset",
          destructive: true,
        },
        done: "Browser reset; it starts fresh next time.",
      };
    },
    tabs: { label: "Browsers", own: "own browser", errorDot: true },
    takeTitle: "Click and type in this browser yourself. Bots on it wait.",
    takeover: { asked: "A bot asked you:", note: "It waits until you hand it back." },
    connecting: "Connecting to the browser…",
    headless: {
      title: "This browser is headless",
      description: "Bots can use it, but it has no display to show.",
    },
    off: {
      icon: Globe,
      installing: {
        title: "Installing Chrome on the VM",
        description:
          "First run only: installing the browser and its display. This takes a few minutes.",
      },
      starting: "Starting the browser",
      failed: "Couldn't start the browser",
      closed: {
        title: "This browser is closed.",
        description: "It also opens when a bot that uses it browses.",
        open: "Open browser",
      },
    },
    reset: { label: "Reset browser", title: "Close this browser and wipe its profile" },
  },
};

export const computerSurface: LiveSurface<ComputerStatus, DesktopList, Desktop> = {
  kind: "computer",
  fitsWindow: false,
  panel: {
    title: "Computer",
    width: {
      key: "tiny-agents:computer-panel-width",
      initial: 720,
      cssVar: "--computer-panel-width",
      docked:
        "fixed inset-0 z-40 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] xl:static xl:p-0 xl:z-auto xl:h-full xl:w-[min(var(--computer-panel-width),calc(100vw-42rem))] xl:shrink-0 xl:border-l",
    },
    resizeLabel: "Resize computer panel",
    closeLabel: "Close computer panel",
    api: {
      ...byBot(computerBotApi),
      status: (id) => computerBotApi.status({ params: { id } }),
    },
    startFailed: "Failed to open the computer",
    resetCopy: (status) => {
      const shared = status?.profile !== "own";
      return {
        confirm: {
          title: shared ? "Reset the shared computer?" : "Reset this bot's computer?",
          description: shared
            ? "This closes the desktop every bot on the shared profile uses and deletes its settings and app state. Files in the home folder stay."
            : "This closes the desktop and deletes its settings and app state. Files in the home folder stay.",
          confirmLabel: "Reset",
          destructive: true,
        },
        done: "Computer reset; the next session starts a fresh desktop.",
      };
    },
    mode: (status) => (status.active ? "vnc" : null),
    setup: {
      configured: (status) => status.configured,
      title: "No computer on this server.",
      hint: (status) => status.setupHint ?? "The computer is not configured.",
    },
    takeTitle: (bot) => `Click and type on the computer yourself. ${bot} waits and sees nothing.`,
    releaseTitle: (bot) => `Hand the computer back to ${bot}`,
    takeover: { done: "I'm done", note: "It sees nothing until you press I'm done." },
    openPage: { to: () => "/computer", label: "Open the Computer page", forGuests: true },
    reset: {
      label: "Reset computer",
      title: (shared) =>
        shared
          ? "Close the shared desktop and wipe its settings (every bot on it)"
          : "Close the desktop and wipe its settings",
    },
    connecting: "Connecting to the computer…",
    off: {
      icon: Monitor,
      installing: {
        title: "Setting up the computer on the VM",
        description:
          "First run only: installing the desktop and its tools. This takes a few minutes.",
      },
      starting: "Starting the computer",
      failed: "Couldn't open the computer",
      closed: {
        title: "The computer is off.",
        description: (bot) => `It also starts when ${bot} first uses it.`,
        open: "Open computer",
      },
    },
  },
  page: {
    title: "Computer",
    selectedKey: "tiny-agents:computer-desktop",
    deepLink: false,
    api: { ...byProfile(computerPageApi), list: () => computerPageApi.list() },
    items: (list) => list.desktops,
    withItems: (list, desktops) => ({ ...list, desktops }),
    available: (list) => list.configured,
    setupHint: (list) => list.setupHint,
    unavailable: { title: "No computer on this server", hint: "The computer is not configured." },
    settings: "features",
    loading: "Loading desktops…",
    loadFailed: { title: "Couldn't load the computer", message: "Failed to load the desktops" },
    startFailed: "Failed to start the desktop",
    resetCopy: (d) => ({
      confirm: {
        title: `Reset the ${d?.label ?? "Shared"} desktop?`,
        description:
          "This closes the desktop and deletes its settings and app state on the VM" +
          ((d?.bots.length ?? 0) > 1 ? ", for every bot that uses it" : "") +
          ". Files in the home folder stay.",
        confirmLabel: "Reset",
        destructive: true,
      },
      done: "Desktop reset; it starts fresh next time.",
    }),
    tabs: { label: "Desktops", own: "own desktop", errorDot: false },
    takeTitle: "Click and type on this desktop yourself. Bots on it wait and see nothing.",
    takeover: { asked: "A bot asked you:", note: "It sees nothing until you hand it back." },
    connecting: "Connecting to the desktop…",
    off: {
      icon: Monitor,
      installing: {
        title: "Setting up the computer on the VM",
        description:
          "First run only: installing the desktop and its tools. This takes a few minutes.",
      },
      starting: "Starting the desktop",
      failed: "Couldn't start the desktop",
      closed: {
        title: "This desktop is off.",
        description: "It also starts when a bot that uses it first needs the computer.",
        open: "Start desktop",
      },
    },
    reset: { label: "Reset desktop", title: "Close this desktop and wipe its settings" },
    apps: {
      list: (profile) => computerPageApi.apps({ params: { profile } }),
      open: (profile, id) => computerPageApi.openApp({ params: { profile }, body: { id } }),
    },
    keys: DESKTOP_SHORTCUTS,
  },
};
