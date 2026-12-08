export const codeKeys = {
  thread: (id: string | undefined) => ["code", "thread", id] as const,
  archived: () => ["code", "threads", "archived"] as const,
  projectChat: (projectId: string) => ["code", "project-chat", projectId] as const,
  reviews: () => ["code", "reviews", "list"] as const,
  reviewInbox: () => ["code", "reviews", "inbox"] as const,
  reviewInboxSettings: () => ["code", "reviews", "settings"] as const,
  reviewDetail: (reviewId: string) => ["code", "reviews", "detail", reviewId] as const,
  reviewThreads: (reviewId: string | undefined) =>
    ["code", "reviews", "threads", reviewId] as const,
  threadPulls: (id: string) => ["code", "thread-pulls", id] as const,
  pullActions: (id: string) => ["code", "pull-actions", id] as const,
  reviewFiles: (id: string, scope?: string) =>
    scope === undefined
      ? (["code", "review-files", id] as const)
      : (["code", "review-files", id, scope] as const),
  checkpoints: (id: string) => ["code", "checkpoints", id] as const,
  fileList: (id: string) => ["code", "files", id, "list"] as const,
  changedFiles: (id: string) => ["code", "files", id, "changed"] as const,
  fileSearch: (id: string, query: string) => ["code", "files", id, "search", query] as const,
  fileContent: (id: string, path: string | null) => ["code", "files", id, "content", path] as const,
};
