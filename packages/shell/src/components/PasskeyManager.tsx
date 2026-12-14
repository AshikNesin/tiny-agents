import { Button } from "@groot/ui/button";
import { settingsRowClass, settingsRowsClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { Form, FormField } from "@groot/ui/form";
import { formatDisplayDate } from "@groot/shell/lib/utils";
import { useAction } from "@groot/shell/lib/feedback";
import { type Passkey, passkeyService } from "@groot/shell/services/passkey";
import { Section } from "./layout/Section";

const PASSKEYS_KEY = ["passkeys"] as const;

const passkeyNameSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});

export function PasskeyManager() {
  const passkeysQuery = useQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: () => passkeyService.listPasskeys(),
  });
  const passkeys = passkeysQuery.data ?? [];
  const isLoading = passkeysQuery.isLoading;

  const [newPasskeyName, setNewPasskeyName] = useState("");
  const [passkeyToEdit, setPasskeyToEdit] = useState<Passkey | null>(null);

  const add = useAction((name: string | undefined) => passkeyService.registerPasskey(name), {
    success: "Passkey added successfully",
    errorTitle: "Add failed",
    fallback: "Unable to add passkey",
    invalidate: [PASSKEYS_KEY],
    onSuccess: () => setNewPasskeyName(""),
  });

  const remove = useAction((passkey: Passkey) => passkeyService.deletePasskey(passkey.id), {
    confirm: (passkey) => ({
      title: "Delete passkey",
      description: `Are you sure you want to delete “${passkey.credentialName || "this passkey"}”? You won’t be able to use it to sign in anymore.`,
      confirmLabel: "Delete",
      destructive: true,
    }),
    success: "Passkey deleted successfully",
    errorTitle: "Delete failed",
    fallback: "Unable to delete passkey",
    invalidate: [PASSKEYS_KEY],
  });

  const rename = useAction(
    (vars: { id: number; name: string }) => passkeyService.updatePasskeyName(vars.id, vars.name),
    {
      success: "Passkey name updated successfully",
      errorTitle: "Update failed",
      fallback: "Unable to update passkey name",
      invalidate: [PASSKEYS_KEY],
      onSuccess: () => setPasskeyToEdit(null),
    },
  );

  const handleUpdatePasskeyName = (name: string) => {
    if (!passkeyToEdit) return;
    void rename.run({ id: passkeyToEdit.id, name });
  };

  if (isLoading) {
    return <SkeletonList label="Loading passkeys" rows={1} leading="none" secondaryLine />;
  }

  return (
    <>
      <Section title="Your passkeys">
        {passkeysQuery.isError ? (
          <ErrorState
            title="Couldn’t load passkeys."
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => passkeysQuery.refetch()}
                disabled={passkeysQuery.isFetching}
              >
                {passkeysQuery.isFetching ? "Retrying…" : "Retry"}
              </Button>
            }
          />
        ) : passkeys.length === 0 ? (
          <EmptyState
            size="row"
            icon={KeyRound}
            title="No passkeys configured"
            description="Add a passkey below to sign in without a password."
          />
        ) : (
          <ul className={settingsRowsClass}>
            {passkeys.map((passkey) => (
              <li
                key={passkey.id}
                className={cn(settingsRowClass, "flex items-center justify-between gap-3")}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {passkey.credentialName || "Unnamed passkey"}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>{passkey.label}</span>
                    <span>Added {formatDisplayDate(passkey.createdAt)}</span>
                    {passkey.lastUsedAt && (
                      <span>Last used {formatDisplayDate(passkey.lastUsedAt)}</span>
                    )}
                    {passkey.backedUp && (
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="size-1.5 rounded-full bg-success" />
                        Backed up
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button size="sm" variant="ghost" onClick={() => setPasskeyToEdit(passkey)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void remove.run(passkey)}
                    disabled={!passkey.canDelete || remove.isPending}
                    title={
                      passkey.canDelete ? undefined : "Add another passkey before deleting this one"
                    }
                    className="text-destructive hover:text-destructive"
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Add a passkey">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5 sm:flex-1">
            <Label htmlFor="passkey-name">Name (optional)</Label>
            <Input
              id="passkey-name"
              placeholder="e.g. My iPhone, Work Laptop"
              value={newPasskeyName}
              onChange={(e) => setNewPasskeyName(e.target.value)}
              disabled={add.isPending}
            />
          </div>
          <Button
            variant="outline"
            className="self-start sm:self-auto"
            onClick={() => void add.run(newPasskeyName || undefined)}
            disabled={add.isPending}
          >
            {add.isPending ? "Adding…" : "Add passkey"}
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">Face ID, Touch ID or a security key.</p>
      </Section>

      <Dialog open={!!passkeyToEdit} onOpenChange={() => setPasskeyToEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit passkey name</DialogTitle>
            <DialogDescription>
              Give your passkey a memorable name to help identify it.
            </DialogDescription>
          </DialogHeader>
          <Form
            schema={passkeyNameSchema}
            defaultValues={{ name: passkeyToEdit?.credentialName ?? "" }}
            onSubmit={({ name }) => handleUpdatePasskeyName(name)}
            className="space-y-5"
          >
            <FormField name="name" label="Passkey name">
              <Input placeholder="e.g. My iPhone, Work Laptop" />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPasskeyToEdit(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={rename.isPending}>
                {rename.isPending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}
