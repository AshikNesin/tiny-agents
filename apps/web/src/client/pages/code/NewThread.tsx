import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ArrowUp, ChevronDown, FolderGit2, FolderOpen, GitFork } from "lucide-react";
import { Button } from "@groot/ui";
import { SearchSelect, type SearchSelectOption } from "@groot/ui/search-select";
import { Spinner } from "../../components/ui/spinner";
import { errorMessage } from "../../lib/errors";
import { codeApi, threadPath, type HarnessInfo, type PermissionMode } from "../../lib/code/api";
import type { ProjectView, ThreadWorkspace } from "../../../shared/api/code";
import {
  DEFAULT,
  ModelPicker,
  PermissionPicker,
  composerPermission,
  useHarnessModels,
} from "./controls";
import { useCodeStore } from "../../store/code";
import { z } from "zod";
import { readStored, writeStored } from "../../lib/browser-storage";
import { useDraft } from "../../lib/use-draft";
import { relativeTime } from "../../lib/bot-groups";
import { STATUS_DOT, groupOf, projectThreads } from "../../lib/code/list";
import { cn } from "@groot/ui/lib/utils";
import { COMPOSER_SURFACE } from "./Composer";

const PROJECT_KEY = "tiny-agents:code-project";
const WORKSPACE_KEY = "tiny-agents:code-workspace";
const DRAFT_KEY = "tiny-agents:code-new-thread";
const draftSchema = z.object({ text: z.string(), projectId: z.string() });
const NO_DRAFT: z.infer<typeof draftSchema> = { text: "", projectId: "" };
const RECENT_PROJECTS = 5;

function lastProject(): string | null {
  return readStored(PROJECT_KEY);
}

function rememberProject(id: string): void {
  writeStored(PROJECT_KEY, id);
}

const WORKSPACE_OPTIONS: SearchSelectOption[] = [
  {
    value: "worktree",
    label: "New worktree",
    description: "Its own worktree on a new branch, cut from the base branch.",
  },
  {
    value: "checkout",
    label: "Current checkout",
    description: "The project's checkout as it is, on its branch, or a new one off the base.",
  },
];

function storedWorkspace(): ThreadWorkspace {
  return readStored(WORKSPACE_KEY) === "checkout" ? "checkout" : "worktree";
}

function WorkspacePicker({
  value,
  onChange,
}: {
  value: ThreadWorkspace;
  onChange(value: ThreadWorkspace): void;
}) {
  return (
    <SearchSelect
      label="Where it works"
      value={value}
      onValueChange={(v) => onChange(v === "checkout" ? "checkout" : "worktree")}
      options={WORKSPACE_OPTIONS}
      searchable={false}
      side="top"
      contentClassName="w-80"
      data-testid="code-new-workspace"
    >
      {value === "checkout" ? <FolderOpen /> : <GitFork />}
      <span className="truncate">{value === "checkout" ? "Current checkout" : "New worktree"}</span>
      <ChevronDown className="opacity-60" />
    </SearchSelect>
  );
}

function useProjectOptions(projects: ProjectView[] | null): {
  options: SearchSelectOption[];
  latest: string | undefined;
} {
  const threads = useCodeStore((s) => s.threads);
  const ranked = useMemo(() => {
    const lastUsed = new Map<string, string>();
    for (const thread of threads ?? []) {
      if (!thread.projectId) continue;
      const seen = lastUsed.get(thread.projectId);
      if (!seen || thread.updatedAt > seen) lastUsed.set(thread.projectId, thread.updatedAt);
    }
    const all = projects ?? [];
    const recent = all
      .flatMap((p) => {
        const at = lastUsed.get(p.id);
        return at ? [{ p, at }] : [];
      })
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, RECENT_PROJECTS)
      .map(({ p }) => p);
    const rest = all.filter((p) => !recent.includes(p));
    const grouped = recent.length > 0 && rest.length > 0;
    const option = (p: ProjectView, group: string): SearchSelectOption => ({
      value: p.id,
      label: p.name,
      description: `${p.repo.owner}/${p.repo.name}`,
      ...(grouped ? { group } : {}),
    });
    return {
      options: [
        ...recent.map((p) => option(p, "Recent")),
        ...rest.map((p) => option(p, "Projects")),
      ],
      latest: recent[0]?.id,
    };
  }, [projects, threads]);
  const loaded = projects !== null && threads !== null;
  const [latest, setLatest] = useState<string | null>(null);
  if (loaded && latest === null) setLatest(ranked.latest ?? "");
  return { options: ranked.options, latest: latest || undefined };
}

interface AgentChoice {
  projectId: string;
  instanceId: string;
  model: string;
}

interface PermissionChoice {
  instanceId: string;
  mode: PermissionMode;
}

function modelFor(project: ProjectView | null, instanceId: string): string {
  return project && instanceId === project.defaultInstanceId
    ? (project.defaultModel ?? DEFAULT)
    : DEFAULT;
}

export function NewThread({
  focused,
  projects,
  harnesses: allHarnesses,
}: {
  focused: boolean;
  projects: ProjectView[] | null;
  harnesses: HarnessInfo[];
}) {
  const harnesses = useMemo(
    () => allHarnesses.filter((h) => h.status.state !== "disabled"),
    [allHarnesses],
  );
  const navigate = useNavigate();
  const box = useRef<HTMLTextAreaElement>(null);
  const [choice, setChoice] = useState<AgentChoice | null>(null);
  const [permissionChoice, setPermissionChoice] = useState<PermissionChoice | null>(null);
  const draft = useDraft(DRAFT_KEY, draftSchema, NO_DRAFT);
  const { text, projectId: chosenProject } = draft.value;
  const starting = draft.submitting;
  const [remembered] = useState(lastProject);
  const [workspace, setWorkspace] = useState<ThreadWorkspace>(storedWorkspace);
  const pickWorkspace = (next: ThreadWorkspace) => {
    setWorkspace(next);
    writeStored(WORKSPACE_KEY, next);
  };

  const { options: projectOptions, latest } = useProjectOptions(projects);
  const projectId =
    projects?.find((p) => p.id === chosenProject)?.id ??
    projects?.find((p) => p.id === remembered)?.id ??
    latest ??
    projects?.[0]?.id ??
    "";
  const project = projects?.find((p) => p.id === projectId) ?? null;
  const setText = (next: string) =>
    draft.update((current) => ({
      text: next,
      projectId: next ? current.projectId || projectId : current.text ? "" : current.projectId,
    }));
  const setProjectId = (next: string) =>
    draft.update((current) => ({ ...current, projectId: next }));
  const chosen =
    choice &&
    project &&
    choice.projectId === project.id &&
    harnesses.some((h) => h.id === choice.instanceId)
      ? choice
      : null;
  const instanceId =
    chosen?.instanceId ??
    (harnesses.find((h) => h.id === project?.defaultInstanceId) ?? harnesses[0])?.id ??
    "";
  const model = chosen?.model ?? modelFor(project, instanceId);
  const harness = harnesses.find((h) => h.id === instanceId);
  const placeable = harness !== undefined && !harness.binding;
  const models = useHarnessModels(harness?.id);
  const permission = harness
    ? permissionChoice?.instanceId === harness.id
      ? permissionChoice.mode
      : composerPermission(harness.capabilities.settings)
    : null;

  useEffect(() => {
    if (focused) box.current?.focus();
  }, [focused, projects]);

  const pickInstance = (id: string) => {
    if (project) setChoice({ projectId: project.id, instanceId: id, model: modelFor(project, id) });
  };
  const setModel = (next: string) => {
    if (project) setChoice({ projectId: project.id, instanceId, model: next });
  };
  const setPermission = (mode: PermissionMode) => {
    if (harness) setPermissionChoice({ instanceId: harness.id, mode });
  };

  const start = async () => {
    const message = text.trim();
    if (!message || !project || !harness || starting) return;
    try {
      await draft.submit(async () => {
        const { threadId } = await codeApi.create({
          body: {
            projectId: project.id,
            instanceId: harness.id,
            message,
            ...(model !== DEFAULT ? { model } : {}),
            ...(permission ? { permissionMode: permission } : {}),
            ...(placeable && workspace === "checkout" ? { workspace } : {}),
          },
        });
        rememberProject(project.id);
        navigate(threadPath(threadId));
      });
    } catch (error) {
      toast.error(errorMessage(error, "Could not start the thread."));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="code-new-thread">
      <header className="flex h-13 shrink-0 items-center gap-1 px-2 sm:px-3 lg:hidden">
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label="All threads"
          render={<Link to="/code" />}
        >
          <ArrowLeft />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 pb-[12vh]">
        <div className="w-full max-w-2xl">
          <h1 className="mb-5 px-1 text-center text-2xl font-medium text-balance">
            {project ? `What should we build in ${project.name}?` : "What should we build?"}
          </h1>
          {projects && projects.length === 0 ? (
            <p className="px-1 text-sm">
              A thread needs a project.{" "}
              <Link to="/settings/projects" className="underline underline-offset-2">
                Add a repository
              </Link>{" "}
              first.
            </p>
          ) : (
            <form
              className={COMPOSER_SURFACE}
              onSubmit={(event) => {
                event.preventDefault();
                void start();
              }}
            >
              <textarea
                ref={box}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
                    return;
                  event.preventDefault();
                  void start();
                }}
                rows={3}
                aria-label="What should the agent do?"
                placeholder="What should the agent do? Paste an issue link to have it fixed."
                className="placeholder:text-fg-tertiary field-sizing-content max-h-60 min-h-[4.5rem] w-full resize-none overflow-y-auto bg-transparent px-2 pt-1.5 text-base leading-7 outline-none md:text-sm md:leading-6"
                data-testid="code-new-message"
              />
              <div className="flex items-center gap-1.5">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <SearchSelect
                    label="Project"
                    value={projectId}
                    onValueChange={setProjectId}
                    options={projectOptions}
                    searchPlaceholder="Choose a project…"
                    emptyText="No project matches."
                    inlineDescriptions
                    contentClassName="w-96"
                    data-testid="code-new-project"
                  >
                    <FolderGit2 />
                    <span className="truncate">{project?.name ?? "Project"}</span>
                    <ChevronDown className="opacity-60" />
                  </SearchSelect>
                  {harnesses.length > 1 && (
                    <SearchSelect
                      label="Agent"
                      value={instanceId}
                      onValueChange={pickInstance}
                      options={harnesses.map((h) => ({ value: h.id, label: h.label }))}
                      searchable={false}
                      data-testid="code-new-agent"
                    />
                  )}
                  {placeable && <WorkspacePicker value={workspace} onChange={pickWorkspace} />}
                  {harness?.capabilities.settings.modelSwitch && models.length > 0 && (
                    <ModelPicker
                      models={models}
                      value={model}
                      onChange={setModel}
                      withDefault
                      bare
                    />
                  )}
                  {harness && permission && (
                    <PermissionPicker
                      modes={harness.capabilities.settings.permissionModes}
                      value={permission}
                      onChange={setPermission}
                    />
                  )}
                </div>
                <Button
                  type="submit"
                  size="icon-sm"
                  className="shrink-0 rounded-full"
                  aria-label="Start"
                  disabled={starting || !text.trim() || !project || !harness}
                >
                  {starting ? <Spinner /> : <ArrowUp />}
                </Button>
              </div>
            </form>
          )}
          {project && <Recent projectId={project.id} />}
        </div>
      </div>
    </div>
  );
}

const RECENT_THREADS = 3;

function Recent({ projectId }: { projectId: string }) {
  const threads = useCodeStore((s) => s.threads);
  const rows = projectThreads(threads ?? [], projectId, "")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, RECENT_THREADS);
  if (rows.length === 0) return null;
  return (
    <section aria-label="Recent threads" className="mt-6 px-1">
      <h2 className="text-muted-foreground px-2 pb-1 text-xs font-medium">Recent</h2>
      <ul className="space-y-px">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              to={threadPath(row.id)}
              className="hover:bg-hover flex h-8 items-center gap-2 rounded-lg px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span
                className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[groupOf(row)])}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{row.title || "Untitled"}</span>
              <span className="text-muted-foreground text-2xs shrink-0 tabular-nums">
                {relativeTime(row.updatedAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
