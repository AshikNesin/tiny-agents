import type { ThreadSummary } from "./api";

type Group = NonNullable<ThreadSummary["status"]>["group"];

export interface StatusSection {
  key: Group;
  label: string;
  rows: ThreadSummary[];
}

const SECTIONS: Array<Pick<StatusSection, "key" | "label">> = [
  { key: "needs-you", label: "Needs you" },
  { key: "working", label: "Working" },
  { key: "review", label: "In review" },
  { key: "done", label: "Done" },
];

export const groupOf = (row: ThreadSummary): Group =>
  row.status?.group ?? (row.working ? "working" : "done");

export function statusSections(rows: readonly ThreadSummary[]): StatusSection[] {
  const newestFirst = [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return SECTIONS.map((section) => ({
    ...section,
    rows: newestFirst.filter((row) => groupOf(row) === section.key),
  })).filter((section) => section.rows.length > 0);
}

export interface SidebarSection {
  key: string;
  label: string;
  projectId?: string;
  rows: ThreadSummary[];
}

export function sidebarSections(
  rows: readonly ThreadSummary[],
  projects: ReadonlyArray<{ id: string; name: string }>,
): SidebarSection[] {
  const newestFirst = [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const needs = newestFirst.filter((row) => groupOf(row) === "needs-you");
  const rest = newestFirst.filter((row) => groupOf(row) !== "needs-you");
  const known = new Set(projects.map((project) => project.id));
  const loose = rest.filter((row) => !row.projectId || !known.has(row.projectId));
  return [
    ...(needs.length > 0 ? [{ key: "needs-you", label: "Needs you", rows: needs }] : []),
    ...projects.map((project) => ({
      key: `project:${project.id}`,
      label: project.name,
      projectId: project.id,
      rows: rest.filter((row) => row.projectId === project.id),
    })),
    ...(loose.length > 0 ? [{ key: "other", label: "Other", rows: loose }] : []),
  ];
}

export function listOrder(sections: ReadonlyArray<{ rows: ThreadSummary[] }>): string[] {
  return sections.flatMap((section) => section.rows.map((row) => row.id));
}

export const STATUS_DOT: Record<Group, string> = {
  "needs-you": "bg-warning",
  working: "bg-info animate-pulse motion-reduce:animate-none",
  review: "bg-success",
  done: "bg-muted-foreground/40",
};

export function activeThreads(rows: readonly ThreadSummary[]): ThreadSummary[] {
  return statusSections(rows.filter((row) => !row.parentId && !row.review))
    .filter((section) => section.key === "needs-you" || section.key === "working")
    .flatMap((section) => section.rows);
}

export function starterOf(row: ThreadSummary): string | null {
  if (!row.startedBy) return null;
  return row.startedBy.project ? `${row.startedBy.name} chat` : row.startedBy.name;
}

export function projectThreads(
  rows: ThreadSummary[],
  projectId: string,
  query: string,
): ThreadSummary[] {
  const words = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      row.projectId === projectId &&
      !row.parentId &&
      !row.review &&
      (!words || `${row.title} ${row.branch ?? ""}`.toLowerCase().includes(words)),
  );
}

export function statusLine(row: ThreadSummary): string {
  if (row.status?.reason && row.status.reason !== "finished") return row.status.reason;
  const preview = row.preview?.split("\n").find((line) => line.trim());
  if (preview) return preview.trim();
  if (row.working) return "Working…";
  const starter = starterOf(row);
  return starter ? `Started by ${starter}` : (row.branch ?? "");
}
