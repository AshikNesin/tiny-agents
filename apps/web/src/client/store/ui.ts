import { create } from "zustand";
import { toast } from "sonner";
import type { Bot } from "../../shared/api/bots";
import { errorMessage } from "../lib/errors";
import { useBotsStore } from "./bots";
import { readStored, readStoredJson, writeStored } from "../lib/browser-storage";
import { DESKTOP_QUERY } from "../lib/media-query";

const SIDEBAR_COLLAPSED_KEY = "tiny-agents.sidebar.collapsed";

const FOLDED_SECTIONS_KEY = "tiny-agents:sidebar-folded";

function readFoldedSections(): string[] {
  const saved = readStoredJson(FOLDED_SECTIONS_KEY);
  return Array.isArray(saved) ? saved.filter((name) => typeof name === "string") : [];
}

function readCollapsed(): boolean {
  return readStored(SIDEBAR_COLLAPSED_KEY) === "true";
}

interface UiState {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  foldedSections: string[];
  toggleSection: (name: string) => void;
  toggleSidebar: () => void;
  draftsSending: string[];
  setDraftSending: (key: string, sending: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  needsYou: number;
  setNeedsYou: (count: number) => void;
  settingsReturn: string;
  setSettingsReturn: (path: string) => void;
  homeCursor: string | null;
  setHomeCursor: (key: string | null) => void;

  botDialogOpen: boolean;
  editingBot: Bot | null;
  openCreateBot: () => void;
  openEditBot: (botId: string) => Promise<void>;
  setBotDialogOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  collapsed: readCollapsed(),
  setCollapsed: (collapsed) => {
    writeStored(SIDEBAR_COLLAPSED_KEY, String(collapsed));
    set({ collapsed });
  },
  foldedSections: readFoldedSections(),
  toggleSection: (name) => {
    const folded = useUiStore.getState().foldedSections;
    const next = folded.includes(name) ? folded.filter((n) => n !== name) : [...folded, name];
    writeStored(FOLDED_SECTIONS_KEY, JSON.stringify(next));
    set({ foldedSections: next });
  },
  draftsSending: [],
  setDraftSending: (key, sending) =>
    set((state) => ({
      draftsSending: sending
        ? [...state.draftsSending, key]
        : state.draftsSending.filter((other) => other !== key),
    })),
  toggleSidebar: () => useUiStore.getState().setCollapsed(!useUiStore.getState().collapsed),
  mobileOpen: false,
  setMobileOpen: (mobileOpen) => set({ mobileOpen }),
  needsYou: 0,
  setNeedsYou: (needsYou) => set({ needsYou }),
  settingsReturn: "/",
  setSettingsReturn: (settingsReturn) => set({ settingsReturn }),
  homeCursor: null,
  setHomeCursor: (homeCursor) => set({ homeCursor }),

  botDialogOpen: false,
  editingBot: null,
  openCreateBot: () => set({ botDialogOpen: true, editingBot: null, mobileOpen: false }),
  openEditBot: async (botId) => {
    try {
      const bot = await useBotsStore.getState().loadBot(botId, { fresh: true });
      set({ botDialogOpen: true, editingBot: bot, mobileOpen: false });
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load bot"));
    }
  },
  setBotDialogOpen: (botDialogOpen) => set({ botDialogOpen }),
}));

export function openSidebar(): void {
  const desktop =
    typeof window.matchMedia === "function" && window.matchMedia(DESKTOP_QUERY).matches;
  if (desktop) useUiStore.getState().setCollapsed(false);
  else useUiStore.getState().setMobileOpen(true);
}

export function useHomeCursor(): [string | null, (key: string | null) => void] {
  return [useUiStore((s) => s.homeCursor), useUiStore((s) => s.setHomeCursor)];
}
