import type { ModelOption } from "./threads";

export type WorkerState = "queued" | "running" | "needs_input" | "idle" | "failed" | "cancelled";

export interface WorkerCapabilities {
  cancel: boolean;
  steer: boolean;
  idempotentStart: boolean;
}

export interface BindingChoice {
  value: string;
  label: string;
  matchesRepo: boolean;
}

export interface WorkerBinding {
  label: string;
  hint: string;
  placeholder?: string;
  problem?(value: string): string | undefined;
  suggest?(repo: string): Promise<BindingChoice[]>;
}

export interface WorkerStart {
  key: string;
  binding: string;
  repo: string;
  branch: string;
  baseRef: string;
  title: string;
  brief: string;
  model?: string;
  requester?: string;
}

export interface WorkerStatus {
  state: WorkerState;
  note?: string;
}

export interface WorkerPullRequest {
  url: string;
  state: "open" | "draft" | "merged" | "closed";
}

export interface WorkerResult {
  summary: string;
  branch?: string;
  pullRequestUrl?: string;
  url?: string;
  workerPullRequests?: WorkerPullRequest[];
}

export interface CodeWorker {
  readonly id: string;
  readonly label: string;
  readonly capabilities: WorkerCapabilities;
  readonly binding: WorkerBinding;
  readonly pollMs?: number;

  problem(): string | undefined;
  check(): Promise<string | undefined>;
  start(input: WorkerStart): Promise<{ ref: string; url?: string; notice?: string }>;
  send(
    ref: string,
    message: string,
    options: { key: string; steer: boolean },
  ): Promise<void | { ref: string }>;
  status(ref: string): Promise<WorkerStatus>;
  result(ref: string): Promise<WorkerResult>;
  cancel?(ref: string): Promise<void>;
  models?(): Promise<ModelOption[]>;
  configure?(ref: string, change: { model: string }): Promise<void>;
}

export interface WorkPlace {
  binding: string;
  repo: string;
  branch: string;
  baseRef: string;
  title: string;
}

export function workerProblems(worker: CodeWorker): string[] {
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(worker.id)) {
    problems.push(`id "${worker.id}" must be lowercase letters, digits and dashes`);
  }
  if (worker.capabilities.cancel && typeof worker.cancel !== "function") {
    problems.push("capability cancel needs cancel() but the worker has none");
  }
  if (!worker.capabilities.cancel && typeof worker.cancel === "function") {
    problems.push("the worker has cancel() but does not declare the cancel capability");
  }
  if (typeof worker.configure === "function" && typeof worker.models !== "function") {
    problems.push("the worker has configure() but no models() to pick a model from");
  }
  if (!worker.binding.label.trim() || !worker.binding.hint.trim()) {
    problems.push("binding needs a label and a hint, so Settings can ask for it");
  }
  return problems;
}
