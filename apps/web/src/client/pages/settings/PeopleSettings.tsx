import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { cn } from "@groot/ui/lib/utils";
import { useConfirm } from "@groot/ui/primitives";
import type { Guest } from "../../../shared/api/people";
import { useBotsStore } from "../../store/bots";
import { errorMessage } from "../../lib/errors";
import { useGuestMutations, useGuests } from "../../queries/people";
import { SETTINGS_ROW, SettingsGroup } from "../../components/SettingsRows";

const EMPTY = { name: "", email: "", password: "" };

export function PeopleSettings() {
  const list = useGuests();
  const { add: addGuest, remove: removeGuest } = useGuestMutations();
  const guests = list.latest;
  const loadError = list.loadError;
  const [form, setForm] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const addingGuard = useRef(false);
  const bots = useBotsStore((s) => s.bots);
  const confirm = useConfirm();

  useEffect(() => {
    if (loadError) toast.error(loadError);
  }, [loadError]);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (addingGuard.current) return;
    addingGuard.current = true;
    setAdding(true);
    try {
      await addGuest.mutateAsync({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      toast.success("Guest added", {
        description: "Share a bot with them from its settings, under Sharing.",
      });
      setForm(EMPTY);
      await list.refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to add guest"));
    } finally {
      addingGuard.current = false;
      setAdding(false);
    }
  };

  const remove = async (guest: Guest) => {
    const ok = await confirm({
      title: `Remove ${guest.name || guest.email}?`,
      description: "Their account is deleted and they leave every shared chat.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeGuest.mutateAsync(guest.id);
      await list.refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to remove guest"));
    }
  };

  const botName = (id: string) => bots.find((bot) => bot.id === id)?.name;

  return (
    <>
      <SettingsGroup title="Guests">
        {!guests && <SkeletonList label="Loading guests" rows={1} leading="none" secondaryLine />}
        {guests?.length === 0 && (
          <p className={cn(SETTINGS_ROW, "text-muted-foreground text-sm")}>
            No guests yet. Share a bot with a guest from its settings, under Sharing.
          </p>
        )}
        {guests?.map((guest) => {
          const shared = guest.botIds.map(botName).filter(Boolean);
          return (
            <div
              key={guest.id}
              className={cn(SETTINGS_ROW, "flex items-center gap-3")}
              data-testid="guest-row"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{guest.name || guest.email}</p>
                <p className="text-muted-foreground truncate text-xs">
                  {guest.email} ·{" "}
                  {shared.length > 0 ? `Shared: ${shared.join(", ")}` : "No bots shared"}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => void remove(guest)}
                aria-label={`Remove ${guest.name || guest.email}`}
              >
                <Trash2 />
              </Button>
            </div>
          );
        })}
      </SettingsGroup>

      <section aria-label="Add a guest">
        <h2 className="text-muted-foreground text-xs font-medium">Add a guest</h2>
        <p className="text-muted-foreground mt-1 mb-4 text-sm">
          A guest chats with the bots you share with them, in the same chat as you. Everything else
          stays yours.
        </p>
        <form onSubmit={add} className="grid gap-x-3 gap-y-5 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="guest-name">Name</Label>
            <Input
              id="guest-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="guest-email">Email</Label>
            <Input
              id="guest-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="guest-password">Password</Label>
            <Input
              id="guest-password"
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
            />
          </div>
          <div className="flex justify-end sm:col-span-3">
            <Button type="submit" disabled={adding}>
              {adding ? "Adding…" : "Add guest"}
            </Button>
          </div>
        </form>
      </section>
    </>
  );
}
