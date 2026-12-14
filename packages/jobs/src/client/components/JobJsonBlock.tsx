import { Section } from "@groot/shell/components/layout/Section";
import { lazy, Suspense } from "react";

const CodeMirrorEditor = lazy(() =>
  import("@groot/shell/components/CodeMirrorEditor").then((m) => ({
    default: m.CodeMirrorEditor,
  })),
);

const READONLY_SETUP = {
  lineNumbers: true,
  foldGutter: true,
  highlightActiveLineGutter: false,
  highlightActiveLine: false,
} as const;

export function JobJsonBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <Section title={label}>
      <div className="overflow-hidden rounded-lg border border-border">
        <Suspense fallback={<div className="h-48" />}>
          <CodeMirrorEditor
            value={JSON.stringify(value, null, 2) ?? ""}
            editable={false}
            lineWrapping
            basicSetup={READONLY_SETUP}
          />
        </Suspense>
      </div>
    </Section>
  );
}
