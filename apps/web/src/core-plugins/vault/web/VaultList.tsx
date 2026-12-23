import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { KeyRound, Plus, RefreshCw } from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { Section } from "@groot/shell/components/layout/Section";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type {
  UnlinkedItem,
  VaultBackendView,
  VaultItem,
  VaultKind,
  VaultPolicy,
} from "../../../shared/api/vault";
import { errorMessage } from "../../../client/lib/errors";
import { BACKEND_LABEL } from "../../../client/lib/vault-api";
import { KIND_LABEL } from "./fields";
import { useVaultMutations, useVaultOverview } from "./queries";
import { defaultPolicy, PolicyForm, suggestHandle } from "./PolicyForm";
import { useStepUp } from "../../../client/components/vault/StepUp";
import { StatusDot, rowClass, rowsClass } from "../../../client/components/library";
import { SettingsLinkedText } from "../../../client/components/SettingsLinkedText";

const SECTIONS: { kind: VaultKind; title: string }[] = [
  { kind: "login", title: "Logins" },
  { kind: "card", title: "Cards" },
  { kind: "identity", title: "Contacts" },
  { kind: "api_key", title: "API keys" },
];

function subtitle(item: VaultItem): string {
  if (item.card)
    return `${item.card.brand} ••${item.card.last4}${item.card.expiry ? ` · ${item.card.expiry}` : ""}`;
  const where = item.kind === "api_key" ? item.hosts : item.origins;
  return [item.username, where.join(", ")].filter(Boolean).join(" · ") || "No origin yet";
}

function lastUsed(item: VaultItem): string | undefined {
  if (!item.lastUsedAt) return undefined;
  return `used ${formatRelativeTime(item.lastUsedAt)}${item.lastUsedBy ? ` by ${item.lastUsedBy}` : ""}`;
}

function MoveLocalItems({ count, onMoved }: { count: number; onMoved: () => void }) {
  const { moveToOnePassword } = useVaultMutations();
  const move = async () => {
    try {
      const result = await moveToOnePassword.mutateAsync();
      if (result.failed.length === 0) {
        toast.success(
          `Moved ${result.moved.length} item${result.moved.length === 1 ? "" : "s"} to 1Password`,
        );
      } else {
        toast.error(
          `Moved ${result.moved.length}; ${result.failed.length} stayed local: ${result.failed
            .map((f) => `${f.handle} (${f.reason})`)
            .join(", ")}`,
        );
      }
      onMoved();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't move the items"));
    }
  };
  return (
    <Button size="sm" variant="ghost" disabled={moveToOnePassword.isPending} onClick={move}>
      {moveToOnePassword.isPending
        ? "Moving…"
        : `Move ${count} local item${count === 1 ? "" : "s"} here`}
    </Button>
  );
}

function BackendRow({
  backend,
  movable = 0,
  onMoved,
}: {
  backend: VaultBackendView;
  movable?: number;
  onMoved?: () => void;
}) {
  const states = [backend.read, backend.write].filter(Boolean);
  const problem = states.find((s) => s!.state !== "ready");
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">{BACKEND_LABEL[backend.name]}</p>
        {backend.configured && (
          <p className="truncate text-xs text-muted-foreground">
            {problem?.detail ?? backend.read.detail}
          </p>
        )}
      </div>
      {movable > 0 && !problem && onMoved && <MoveLocalItems count={movable} onMoved={onMoved} />}
      <StatusDot tone={!backend.configured ? "neutral" : problem ? "danger" : "success"}>
        {!backend.configured ? "Not set up" : problem ? "Error" : "Ready"}
      </StatusDot>
    </li>
  );
}

function ItemRows({ items, showBackend }: { items: VaultItem[]; showBackend: boolean }) {
  return (
    <ul role="list" className={rowsClass}>
      {items.map((item) => (
        <li key={item.id}>
          <Link to={`/vault/items/${item.handle}`} className={rowClass}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-foreground">
                {item.label}{" "}
                <span className="font-mono text-xs text-muted-foreground">{item.handle}</span>
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[subtitle(item), lastUsed(item)].filter(Boolean).join(" · ")}
              </p>
            </div>
            {item.disabled && <StatusDot tone="neutral">Off</StatusDot>}
            {showBackend && (
              <span className="hidden shrink-0 text-xs text-muted-foreground/70 sm:inline">
                {BACKEND_LABEL[item.backend]}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function LinkDialog({
  candidate,
  defaults,
  onClose,
  onLinked,
}: {
  candidate: UnlinkedItem | null;
  defaults: Record<VaultKind, string[]>;
  onClose: () => void;
  onLinked: (item: VaultItem) => void;
}) {
  const { run } = useStepUp();
  const { link: linkItem } = useVaultMutations();
  const kind: VaultKind = candidate && candidate.kind !== "other" ? candidate.kind : "login";
  const [policy, setPolicy] = useState<VaultPolicy>(() => defaultPolicy(kind));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (candidate) setPolicy(defaultPolicy(kind, suggestHandle(candidate.title)));
  }, [candidate, kind]);

  const link = async () => {
    if (!candidate) return;
    setBusy(true);
    try {
      const item = await run(() =>
        linkItem.mutateAsync({
          backend: candidate.backend,
          externalId: candidate.externalId,
          policy,
        }),
      );
      if (item) onLinked(item);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't link the item"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={candidate !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Let bots use “{candidate?.title}”</DialogTitle>
          <DialogDescription>
            Give it a handle and say where it may be used. The value stays in{" "}
            {candidate ? BACKEND_LABEL[candidate.backend] : "the vault"}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <PolicyForm
            kind={kind}
            value={policy}
            onChange={setPolicy}
            defaultTools={defaults[kind] ?? []}
            idPrefix="link"
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void link()} disabled={busy || !policy.handle}>
            Link
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const NEW_ITEM_ORDER: VaultKind[] = ["api_key", "login", "card", "identity"];

function NewItemMenu({ disabled = false }: { disabled?: boolean }) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" disabled={disabled} />}>
        <Plus />
        New item
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {NEW_ITEM_ORDER.map((kind) => (
          <DropdownMenuItem key={kind} onSelect={() => void navigate(`/vault/new/${kind}`)}>
            {KIND_LABEL[kind]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AppItemsSection({ items, showBackend }: { items: VaultItem[]; showBackend: boolean }) {
  const appItems = items.filter((item) => item.audience === "app");
  if (appItems.length === 0) return null;
  return (
    <Section
      title="Used by the app"
      meta={String(appItems.length)}
      description={
        <SettingsLinkedText text="Keys the server uses itself, such as model providers'. Bots never see them; change them in Settings → Models." />
      }
    >
      <ItemRows items={appItems} showBackend={showBackend} />
    </Section>
  );
}

export function VaultList() {
  const navigate = useNavigate();
  const resource = useVaultOverview();
  const { reload } = resource;
  const overview = resource.latest ?? null;
  const [linking, setLinking] = useState<UnlinkedItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async (force = false) => {
    setRefreshing(force);
    await reload(force);
    setRefreshing(false);
  };

  const primary = overview?.backends.find((b) => b.name === overview.primaryBackend);
  const canCreate =
    !!overview &&
    (primary?.capabilities?.create ?? false) &&
    [primary?.read.state, primary?.write?.state].every((s) => !s || s === "ready");
  const createBlockedWhy =
    primary?.read.state !== "ready" || primary?.write?.state !== "ready"
      ? (primary?.read.detail ?? primary?.write?.detail)
      : undefined;

  const configured = overview?.backends.filter((backend) => backend.configured) ?? [];
  const manyBackends = configured.length > 1;
  const backendTrouble = configured.some((backend) =>
    [backend.read.state, backend.write?.state].some((state) => state && state !== "ready"),
  );

  const byKind = useMemo(() => {
    const groups: Record<VaultKind, VaultItem[]> = {
      login: [],
      card: [],
      identity: [],
      api_key: [],
    };
    for (const item of overview?.items ?? []) {
      if (item.audience === "bots") groups[item.kind].push(item);
    }
    return groups;
  }, [overview]);

  return (
    <PageLayout
      title="Vault"
      actions={
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void refresh(true)}
            disabled={refreshing}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw />
          </Button>
          <span
            title={
              canCreate
                ? undefined
                : `${createBlockedWhy ?? "The vault backend isn't ready."} New items are disabled until it is.`
            }
          >
            <NewItemMenu disabled={!canCreate} />
          </span>
        </>
      }
    >
      {resource.status === "failed" ? (
        <ErrorState
          title="Couldn't load the vault"
          description={resource.loadError}
          action={
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              Retry
            </Button>
          }
        />
      ) : overview === null ? (
        <SkeletonList rows={4} secondaryLine />
      ) : (
        <>
          {overview.items.length === 0 && (
            <EmptyState
              icon={KeyRound}
              title="No vault items yet"
              description="Add a login, card or API key. Bots use it by its handle and never see the value."
              action={canCreate && <NewItemMenu />}
            />
          )}

          {SECTIONS.map(({ kind, title }) =>
            byKind[kind].length > 0 ? (
              <Section key={kind} title={title} meta={String(byKind[kind].length)}>
                <ItemRows items={byKind[kind]} showBackend={manyBackends} />
              </Section>
            ) : null,
          )}

          <AppItemsSection items={overview.items} showBackend={manyBackends} />

          {overview.unlinked.length > 0 && (
            <Section
              title="Not linked yet"
              meta={String(overview.unlinked.length)}
              description="In the vault, but no bot can use them until you give them a handle."
            >
              <ul role="list" className={rowsClass}>
                {overview.unlinked.map((item) => (
                  <li
                    key={`${item.backend}:${item.externalId}`}
                    className="flex min-h-11 items-center gap-3 px-2 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[
                          item.kind === "other" ? "Not usable by bots" : KIND_LABEL[item.kind],
                          item.username,
                          item.card ? `${item.card.brand} ••${item.card.last4}` : undefined,
                          item.urls[0],
                          BACKEND_LABEL[item.backend],
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={item.kind === "other"}
                      onClick={() => setLinking(item)}
                    >
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {(manyBackends || backendTrouble) && (
            <Section title="Backends">
              <ul role="list" className={rowsClass}>
                {overview.backends.map((backend) => (
                  <BackendRow
                    key={backend.name}
                    backend={backend}
                    {...(backend.name === "onepassword"
                      ? { movable: overview.movableToOnePassword, onMoved: () => void reload(true) }
                      : {})}
                  />
                ))}
              </ul>
            </Section>
          )}
        </>
      )}

      <LinkDialog
        candidate={linking}
        defaults={overview?.kindDefaults ?? { login: [], card: [], identity: [], api_key: [] }}
        onClose={() => setLinking(null)}
        onLinked={(item) => {
          setLinking(null);
          void navigate(`/vault/items/${item.handle}`);
        }}
      />
    </PageLayout>
  );
}
