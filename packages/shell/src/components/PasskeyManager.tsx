import { Button } from "@groot/ui/button";
import { settingsRowClass, settingsRowsClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@groot/ui/dialog";
import { EmptyState } from "@groot/ui/empty-state";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Form, FormField } from "@groot/ui/form";
import { formatDisplayDate } from "@groot/shell/lib/utils";
import { useAction } from "@groot/shell/lib/feedback";
import { QueryView, usePageQuery } from "@groot/shell/lib/query-view";
import { type Passkey, passkeyService } from "@groot/shell/services/passkey";
import { Section } from "./layout/Section";

const PASSKEYS_KEY = ["passkeys"] as const;

const passkeyNameSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});

export function PasskeyManager() {
  const passkeys = usePageQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: () => passkeyService.listPasskeys(),
  });

  const [newPasskeyName, setNewPasskeyName] = useState("");
  const [passkeyToEdit, setPasskeyToEdit] = useState<Passkey | null>(null);

  const add = useAction((name: string | undefined) => passkeyService.registerPasskey(name), {
    errorTitle: "Add failed",
    fallback: "Unable to add passkey",
    invalidate: [PASSKEYS_KEY],
    onSuccess: () => setNewPasskeyName(""),
  });

  const remove = useAction((passkey: Passkey) => passkeyService.deletePasskey(passkey.id), {
    confirm: (passkey) => ({
      title: `Delete ${passkey.credentialName ? `“${passkey.credentialName}”` : "this passkey"}?`,
      description: "You won’t be able to sign in with it anymore.",
      confirmLabel: "Delete",
      destructive: true,
    }),
    errorTitle: "Delete failed",
    fallback: "Unable to delete passkey",
    invalidate: [PASSKEYS_KEY],
  });

  const rename = useAction(
    (vars: { id: number; name: string }) => passkeyService.updatePasskeyName(vars.id, vars.name),
    {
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

  return (
    <>
      <Section title="Your passkeys">
        <QueryView
          query={passkeys}
          loading={<SkeletonList label="Loading passkeys" rows={1} leading="none" secondaryLine />}
          subject="passkeys"
          empty={<EmptyState size="row" icon={KeyRound} title="No passkeys yet" />}
        >
          {(list) => (
            <ul className={settingsRowsClass}>
              {list.map((passkey) => (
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
                        passkey.canDelete
                          ? undefined
                          : "Add another passkey before deleting this one"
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
        </QueryView>
      </Section>

      <Section title="Add a passkey">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5 sm:flex-1">
            <Label htmlFor="passkey-name">Name (optional)</Label>
            <Input
              id="passkey-name"
              placeholder="e.g. My iPhone, work laptop"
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
        <p className="mt-1.5 text-xs text-muted-foreground">
          Face ID, Touch ID, a fingerprint or a security key.
        </p>
      </Section>

      <Dialog open={!!passkeyToEdit} onOpenChange={() => setPasskeyToEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename passkey</DialogTitle>
          </DialogHeader>
          <Form
            schema={passkeyNameSchema}
            defaultValues={{ name: passkeyToEdit?.credentialName ?? "" }}
            onSubmit={({ name }) => handleUpdatePasskeyName(name)}
            className="space-y-5"
          >
            <FormField name="name" label="Passkey name">
              <Input placeholder="e.g. My iPhone, work laptop" />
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
