import { Suspense, use } from "react";

const loading = import("./markdown-view").then((module) => module.renderMarkdown);
void loading.then((value) => Object.assign(loading, { status: "fulfilled", value }));

function LoadedMarkdown({ children, streaming }: { children: string; streaming?: boolean }) {
  return use(loading)(children, streaming);
}

export function Markdown({ children, streaming }: { children: string; streaming?: boolean }) {
  return (
    <Suspense fallback={<div className="whitespace-pre-wrap break-words">{children}</div>}>
      <LoadedMarkdown streaming={streaming}>{children}</LoadedMarkdown>
    </Suspense>
  );
}
