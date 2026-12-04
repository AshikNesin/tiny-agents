import { Suspense, use } from "react";

function markdownStaysPlain(error: unknown): undefined {
  console.error("The markdown renderer failed to load; showing plain text", error);
  return undefined;
}

const loading = import("./markdown-view")
  .then((module) => module.renderMarkdown)
  .catch(markdownStaysPlain);
void loading.then((value) => Object.assign(loading, { status: "fulfilled", value }));

function PlainText({ children }: { children: string }) {
  return <div className="whitespace-pre-wrap break-words">{children}</div>;
}

function LoadedMarkdown({ children, streaming }: { children: string; streaming?: boolean }) {
  const render = use(loading);
  return render ? render(children, streaming) : <PlainText>{children}</PlainText>;
}

export function Markdown({ children, streaming }: { children: string; streaming?: boolean }) {
  return (
    <Suspense fallback={<PlainText>{children}</PlainText>}>
      <LoadedMarkdown streaming={streaming}>{children}</LoadedMarkdown>
    </Suspense>
  );
}
