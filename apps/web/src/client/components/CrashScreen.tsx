import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { reportText, type CrashReport } from "../../shared/crash-report";
import { fixIsActive, type FixStatus } from "../../shared/machines/self-heal";
import { copyText } from "../lib/clipboard";
import { crashedPlugin, crashReport, isMissingChunk, isReloading } from "../lib/crash";
import { crashApi } from "../lib/crash-api";
import { errorMessage } from "../lib/errors";
import { ownerPluginsApi } from "../lib/owner-plugins-api";
import { RESOURCE_MUTATION, useResource } from "../queries/resource";

const POLL_MS = 5_000;

const PROGRESS: Readonly<Record<FixStatus, string>> = {
  sending: "T3 Code has not taken it yet. tiny-agents keeps trying.",
  running: "Sent to T3 Code. It is working on a fix.",
  needs_user: "T3 Code has a question for you.",
  waiting_merge: "The fix is ready for you to merge.",
  done: "T3 Code is done with this. Reload to get the new version once it is live.",
  failed: "T3 Code could not fix this.",
};

function useFix(report: CrashReport | null) {
  const send = useMutation({
    mutationFn: (body: CrashReport) => crashApi.send({ body }),
    ...RESOURCE_MUTATION,
  });
  const id = send.data?.id ?? "";
  const progress = useResource(
    ["crash", "fix", id],
    () => crashApi.read({ params: { id } }),
    "The progress could not be read.",
    {
      enabled: id !== "",
      refetchInterval: ({ state }) =>
        state.data && !fixIsActive(state.data.status) ? false : POLL_MS,
    },
  );
  return {
    fix: send.data ? { ...send.data, ...progress.latest, existing: send.data.existing } : null,
    sending: send.isPending,
    problem: send.error ? errorMessage(send.error, "It could not be sent to T3 Code.") : null,
    send: () => report && send.mutate(report),
  };
}

function CopyDetails({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => setState((await copyText(text)) ? "copied" : "failed");
  const label = { idle: "Copy details", copied: "Copied", failed: "Copy failed" }[state];
  return (
    <Button variant="outline" onClick={() => void copy()}>
      {label}
    </Button>
  );
}

function SwitchOff({ plugin }: { plugin: string }) {
  const off = useMutation({
    mutationFn: () => ownerPluginsApi.switchOff({ params: { id: plugin } }),
    onSuccess: () => window.location.assign("/settings/plugins"),
    ...RESOURCE_MUTATION,
  });
  return (
    <>
      <Button variant="outline" disabled={off.isPending} onClick={() => off.mutate()}>
        {off.isPending ? "Switching off…" : "Switch off plugin"}
      </Button>
      {off.error && (
        <p role="alert" className="text-destructive w-full text-sm">
          {errorMessage(off.error, "The plugin could not be switched off.")}
        </p>
      )}
    </>
  );
}

function wording(error: unknown, plugin: string | null, contained: boolean) {
  if (plugin) {
    return {
      title: `The plugin "${plugin}" stopped working`,
      text: contained
        ? "The rest of the app still works while this plugin is broken."
        : "The app cannot run until this plugin is fixed or switched off.",
    };
  }
  if (isMissingChunk(error)) {
    return {
      title: "This page could not load",
      text: "There may be a new version, or you are offline. Reload to try again.",
    };
  }
  return {
    title: "Something went wrong",
    text: contained
      ? "This page crashed. The rest of the app still works."
      : "The app crashed. Reload to try again.",
  };
}

interface CrashScreenProps {
  error: unknown;
  plugin?: string;
  contained?: boolean;
}

export function CrashScreen(props: CrashScreenProps) {
  const [queries] = useState(() => new QueryClient());
  if (isReloading()) {
    return (
      <p role="status" className="text-muted-foreground p-6 text-center text-sm">
        Loading the new version…
      </p>
    );
  }
  return (
    <QueryClientProvider client={queries}>
      <CrashDetails {...props} />
    </QueryClientProvider>
  );
}

function CrashDetails({ error, plugin: known, contained = false }: CrashScreenProps) {
  const plugin = known ?? crashedPlugin(error);
  const [report, setReport] = useState<CrashReport | null>(null);
  useEffect(() => setReport(crashReport(error, plugin)), [error, plugin]);
  const t3 = useResource(["crash", "t3code"], () => crashApi.t3code(), "T3 Code did not answer.");
  const owner = t3.latest !== undefined;
  const ready = t3.latest?.ready === true || t3.latest?.problem === "unreachable";
  const { fix, sending, problem, send } = useFix(report);
  const { title, text } = wording(error, plugin, contained);
  const details = report ? reportText(report) : "";
  return (
    <section
      aria-label="Error"
      className={cn(
        "mx-auto flex w-full max-w-lg flex-col items-center px-4 text-center",
        contained ? "py-10" : "py-6",
      )}
    >
      <AlertCircle aria-hidden className="text-destructive mb-3 size-5" />
      <h2 className="text-foreground text-base font-medium [overflow-wrap:anywhere]">{title}</h2>
      <p className="text-muted-foreground mt-1 text-sm">{text}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Button variant="outline" render={<a href="/">Go home</a>} />
        {plugin && owner && <SwitchOff plugin={plugin} />}
        {ready && !fix && (
          <Button variant="outline" disabled={sending || !report} onClick={send}>
            {sending ? "Sending…" : "Fix in T3 Code"}
          </Button>
        )}
        {(!ready || problem) && <CopyDetails text={details} />}
      </div>
      <div role="status" className="mt-4 text-sm empty:hidden">
        {fix && (
          <>
            <p>
              {fix.existing ? "T3 Code already has this error. " : ""}
              {PROGRESS[fix.status]}
            </p>
            {fix.href && (
              <a
                href={fix.href}
                target="_blank"
                rel="noreferrer"
                className="text-foreground mt-1 inline-block underline underline-offset-4"
              >
                Open the thread
              </a>
            )}
          </>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-destructive mt-4 text-sm [overflow-wrap:anywhere]">
          {problem}
        </p>
      )}
      <details className="mt-6 w-full text-left">
        <summary className="text-muted-foreground cursor-pointer text-center text-sm">
          Technical details
        </summary>
        <pre className="bg-muted text-foreground mt-3 max-h-72 overflow-auto rounded-lg p-3 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
          {details}
        </pre>
        {ready && !problem && (
          <div className="mt-2 flex justify-end">
            <CopyDetails text={details} />
          </div>
        )}
      </details>
    </section>
  );
}

export function FullCrashScreen({ error }: { error: unknown }) {
  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center">
      <CrashScreen error={error} />
    </main>
  );
}
