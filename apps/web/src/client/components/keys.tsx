import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { formatShortcut, useHotkey, useIsMac } from "@groot/ui/hotkeys";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@groot/ui/dialog";
import { monoClass } from "@groot/ui/typography";
import { cn } from "@groot/ui/lib/utils";
import { useApprovalKeys } from "../lib/approval-keys";

export interface KeyCommand {
  id: string;
  label: string;
  group: "Go to" | "Thread" | "Pane" | "Chat" | "Task";
  keys?: string;
  enabled?: boolean;
  run(): void;
}

type CommandSource = "page" | "thread";

interface CommandState {
  sources: Record<CommandSource, KeyCommand[]>;
  commands: KeyCommand[];
  helpOpen: boolean;
  set(source: CommandSource, commands: KeyCommand[]): void;
  setHelp(open: boolean): void;
}

export const useKeyCommands = create<CommandState>((set) => ({
  sources: { page: [], thread: [] },
  commands: [],
  helpOpen: false,
  set: (source, commands) =>
    set((state) => {
      const sources = { ...state.sources, [source]: commands };
      return { sources, commands: [...sources.page, ...sources.thread] };
    }),
  setHelp: (helpOpen) => set({ helpOpen }),
}));

const isLetter = (key: string) => /^[a-z]$/i.test(key);

function keyOf(event: Pick<KeyboardEvent, "key" | "shiftKey">): string {
  if (!isLetter(event.key)) return event.key;
  return event.shiftKey ? event.key.toUpperCase() : event.key.toLowerCase();
}

let keyboardDriving = false;
let watched: Window | null = null;

export function markKeyboardDriving() {
  keyboardDriving = true;
  if (typeof window === "undefined" || watched === window) return;
  watched = window;
  window.addEventListener("pointerdown", () => (keyboardDriving = false), { capture: true });
}

export const isKeyboardDriving = () => keyboardDriving;

function KeyBinding({ base, commands }: { base: string; commands: KeyCommand[] }) {
  useHotkey(base, (event) => {
    const pressed = keyOf(event);
    const command = commands.find((each) => each.keys === pressed && each.enabled !== false);
    if (!command) return;
    markKeyboardDriving();
    command.run();
  });
  return null;
}

export function useApprovalCommands(group: KeyCommand["group"]): KeyCommand[] {
  const target = useApprovalKeys((s) => s.target);
  return useMemo(() => {
    const answer = (approve: boolean) => {
      const { target: aimed, cards } = useApprovalKeys.getState();
      const card = aimed === null ? undefined : cards[aimed];
      if (approve) card?.approve();
      else card?.deny();
    };
    return [
      {
        id: "approve",
        group,
        keys: "a",
        label: "Approve what the bot asks",
        enabled: target !== null,
        run: () => answer(true),
      },
      {
        id: "deny",
        group,
        keys: "d",
        label: "Deny what the bot asks",
        enabled: target !== null,
        run: () => answer(false),
      },
    ];
  }, [group, target]);
}

const OWN_BINDING = new Set(["Escape", "Enter"]);

export function PageKeys({
  commands,
  source = "page",
}: {
  commands: KeyCommand[];
  source?: CommandSource;
}) {
  const publish = useKeyCommands((s) => s.set);
  useEffect(() => {
    publish(source, commands);
    return () => publish(source, []);
  }, [commands, publish, source]);
  const bases = new Map<string, KeyCommand[]>();
  for (const command of commands) {
    if (!command.keys || OWN_BINDING.has(command.keys)) continue;
    const base = command.keys.toLowerCase();
    bases.set(base, [...(bases.get(base) ?? []), command]);
  }
  return (
    <>
      {[...bases].map(([base, bound]) => (
        <KeyBinding key={base} base={base} commands={bound} />
      ))}
    </>
  );
}

export function useShortcutText(keys: string): string {
  const mac = useIsMac();
  return formatShortcut(keys, mac).join(mac ? "" : "+");
}

export function Kbd({ keys, className }: { keys: string; className?: string }) {
  const mac = useIsMac();
  const caps =
    isLetter(keys) && keys === keys.toUpperCase() ? ["⇧", keys] : formatShortcut(keys, mac);
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        "border-border text-muted-foreground bg-background inline-flex h-4.5 pointer-coarse:hidden min-w-4.5 items-center justify-center gap-0.5 rounded border px-1 text-2xs leading-none font-medium",
        monoClass,
        className,
      )}
    >
      {caps.map((cap) => (
        <span key={cap}>{cap}</span>
      ))}
    </kbd>
  );
}

export const NEW_BOT_KEYS = "alt+n";

const GLOBAL_KEYS: { keys: string; label: string }[] = [
  { keys: "mod+k", label: "Search and commands" },
  { keys: "mod+b", label: "Show or hide the sidebar" },
  { keys: "mod+,", label: "Settings" },
  { keys: "mod+/", label: "Keyboard shortcuts" },
  { keys: NEW_BOT_KEYS, label: "New bot" },
];

const COMPOSER_KEYS: { keys: string; label: string }[] = [
  { keys: "Enter", label: "Send" },
  { keys: "shift+Enter", label: "New line" },
  { keys: "alt+Enter", label: "Queue for after the reply" },
  { keys: "Escape", label: "Stop the reply, then leave the box" },
];

const PAGE_GROUPS = ["Go to", "Chat", "Task", "Thread", "Pane"] as const;

function KeyRow({ keys, label }: { keys: string; label: string }) {
  return (
    <p className="flex items-center gap-2 text-sm">
      <Kbd keys={keys} />
      <span>{label}</span>
    </p>
  );
}

export function ShortcutsDialog() {
  const open = useKeyCommands((s) => s.helpOpen);
  const setOpen = useKeyCommands((s) => s.setHelp);
  const commands = useKeyCommands((s) => s.commands);
  useHotkey("mod+/", () => setOpen(!useKeyCommands.getState().helpOpen));
  const pageGroups = PAGE_GROUPS.filter((group) =>
    commands.some((command) => command.group === group && command.keys),
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2" data-testid="shortcuts">
          <section className="space-y-1.5">
            <h3 className="text-muted-foreground text-xs font-medium">Everywhere</h3>
            {GLOBAL_KEYS.map((key) => (
              <KeyRow key={key.keys} {...key} />
            ))}
          </section>
          <section className="space-y-1.5">
            <h3 className="text-muted-foreground text-xs font-medium">Message box</h3>
            {COMPOSER_KEYS.map((key) => (
              <KeyRow key={key.keys} {...key} />
            ))}
          </section>
        </div>
        {pageGroups.length > 0 && (
          <div className="grid gap-4 border-t pt-4 sm:grid-cols-2" data-testid="code-keys">
            {pageGroups.map((group) => (
              <section key={group} className="space-y-1.5">
                <h3 className="text-muted-foreground text-xs font-medium">{group}</h3>
                {commands
                  .filter((command) => command.group === group && command.keys)
                  .map((command) => (
                    <KeyRow key={command.id} keys={command.keys!} label={command.label} />
                  ))}
              </section>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
