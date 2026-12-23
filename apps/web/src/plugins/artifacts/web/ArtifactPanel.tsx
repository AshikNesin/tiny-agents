import { useState } from "react";
import {
  Copy,
  Download,
  ExternalLink,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  X,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { useHotkey } from "@groot/ui/hotkeys";
import type { ArtifactDetail, ArtifactVersion } from "../contract";
import { artifactRawUrl } from "./artifacts-api";
import {
  artifactFile,
  fenced,
  isBinaryArtifact,
  runsInFrame,
  sourceLanguage,
} from "./artifact-view";
import { copyText } from "../../../client/lib/clipboard";
import { errorMessage } from "../../../client/lib/errors";
import { Markdown } from "../../../client/lib/markdown";
import { useArtifact, useArtifactVersion, useRestoreArtifact, useSaveArtifact } from "./queries";
import { useRefreshOn } from "../../../client/queries/resource";
import { dismissArtifactPanel, useArtifactPanel } from "./store";
import { Textarea } from "@groot/ui/textarea";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
} from "../../../client/components/ui/code-block";
import { useHighlightedCode } from "../../../client/components/ui/hooks/use-highlighted-code";
import { PaneTabs } from "../../../client/components/PaneTabs";
import { ArtifactSidePane } from "../../../client/components/ResizablePane";
import { ArtifactFrame } from "./ArtifactFrame";
import { LATEST_VERSION } from "./use-artifact-url";

type View = "preview" | "source";

const VIEW_TABS = [
  { key: "preview", label: "Preview" },
  { key: "source", label: "Source" },
] as const;

const OP_LABEL: Record<ArtifactVersion["op"], string> = {
  create: "created",
  edit: "edited",
  rewrite: "rewritten",
  restore: "restored",
};

export function ArtifactPanel({
  botId,
  owner,
  chatLink = false,
}: {
  botId: string;
  owner: boolean;
  chatLink?: boolean;
}) {
  const open = useArtifactPanel((s) => s.open);
  const show = useArtifactPanel((s) => s.show);
  useHotkey("escape", dismissArtifactPanel, { enabled: open !== null });
  if (!open) return null;
  return (
    <ArtifactPanelBody
      key={open.artifactId}
      botId={botId}
      artifactId={open.artifactId}
      requestedSeq={open.seq}
      owner={owner}
      chatLink={chatLink}
      onShow={(seq) => show({ artifactId: open.artifactId, seq })}
      onClose={dismissArtifactPanel}
    />
  );
}

function ArtifactPanelBody({
  botId,
  artifactId,
  requestedSeq,
  owner,
  chatLink,
  onShow,
  onClose,
}: {
  botId: string;
  artifactId: string;
  requestedSeq: number;
  owner: boolean;
  chatLink: boolean;
  onShow: (seq: number) => void;
  onClose: () => void;
}) {
  const detail = useArtifact(botId, artifactId);
  useRefreshOn(requestedSeq, detail.refresh);
  const [view, setView] = useState<View>("preview");
  const artifact = detail.status === "ready" ? detail.data : undefined;
  const seq = requestedSeq === LATEST_VERSION ? (artifact?.headSeq ?? 0) : requestedSeq;
  const version = useArtifactVersion(botId, artifactId, seq);
  const restore = useRestoreArtifact(botId, artifactId);
  const binary = artifact !== undefined && isBinaryArtifact(artifact.kind);
  const raw = artifactRawUrl(botId, artifactId, seq);
  const save = useSaveArtifact(botId, artifactId);
  const [draft, setDraft] = useState<string | null>(null);
  const editable = owner && artifact !== undefined && !binary && seq === artifact.headSeq;

  const doSave = async () => {
    if (draft === null) return;
    try {
      const saved = await save.mutateAsync({ baseSeq: seq, content: draft });
      setDraft(null);
      onShow(saved.headSeq);
      toast.success(`Saved as version ${saved.headSeq}`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not save your edit"));
    }
  };

  const doRestore = async () => {
    try {
      const restored = await restore.mutateAsync(seq);
      onShow(restored.headSeq);
      toast.success(`Restored version ${seq} as version ${restored.headSeq}`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not restore that version"));
    }
  };

  return (
    <ArtifactSidePane label={artifact ? `Artifact: ${artifact.title}` : "Artifact"}>
      <div className="border-border flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Close artifact"
          title="Close artifact (Esc)"
          className="-ml-1 sm:order-last sm:ml-0"
        >
          <X />
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {artifact?.title ?? "Artifact"}
        </h2>
        <div className="hidden items-center gap-1 sm:flex">
          {!binary && (
            <PaneTabs
              label="Artifact view"
              className="flex-none"
              tabs={VIEW_TABS}
              value={view}
              onChange={setView}
            />
          )}
          {artifact && <VersionPicker artifact={artifact} seq={seq} onPick={onShow} />}
          {binary && artifact ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Download"
              title="Download"
              render={(linkProps) => (
                <a {...linkProps} href={raw} download={artifact.name}>
                  {linkProps.children}
                </a>
              )}
            >
              <Download />
            </Button>
          ) : (
            version.status === "ready" &&
            artifact && <PanelActions artifact={artifact} content={version.data.content} />
          )}
          {artifact && runsInFrame(artifact.kind) && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Open in new tab"
              title="Open in new tab"
              render={(linkProps) => (
                <a {...linkProps} href={raw} target="_blank" rel="noopener noreferrer">
                  {linkProps.children}
                </a>
              )}
            >
              <ExternalLink />
            </Button>
          )}
          {chatLink && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Open chat"
              title="Open chat"
              render={(linkProps) => (
                <Link {...linkProps} to={`/chats/${encodeURIComponent(botId)}`}>
                  {linkProps.children}
                </Link>
              )}
            >
              <MessageSquare />
            </Button>
          )}
        </div>
        {artifact && (
          <PanelMenu
            artifact={artifact}
            binary={binary}
            view={view}
            onView={setView}
            seq={seq}
            onPick={onShow}
            raw={raw}
            content={version.status === "ready" ? version.data.content : undefined}
            chatHref={chatLink ? `/chats/${encodeURIComponent(botId)}` : undefined}
          />
        )}
      </div>
      {artifact && owner && seq !== artifact.headSeq && (
        <div className="border-border text-muted-foreground flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs">
          <span className="flex-1">
            Viewing version {seq} of {artifact.headSeq}.
          </span>
          <Button size="xs" variant="outline" disabled={restore.isPending} onClick={doRestore}>
            Restore as latest
          </Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-auto">
        {detail.status === "failed" ? (
          <p className="text-destructive p-4 text-sm">{detail.loadError}</p>
        ) : version.status === "failed" ? (
          <p className="text-destructive p-4 text-sm">{version.loadError}</p>
        ) : artifact && version.status === "ready" ? (
          binary ? (
            <BinaryPreview artifact={artifact} title={version.data.title} raw={raw} />
          ) : view === "preview" ? (
            <ArtifactPreview artifact={artifact} version={version.data} />
          ) : draft !== null && editable ? (
            <div className="flex h-full flex-col gap-2 p-3">
              <Textarea
                aria-label="Artifact source"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="min-h-0 flex-1 resize-none font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={save.isPending || draft === version.data.content}
                  onClick={doSave}
                >
                  Save
                </Button>
              </div>
            </div>
          ) : (
            <>
              {editable && (
                <div className="flex justify-end px-3 pt-3">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setDraft(version.data.content)}
                  >
                    <Pencil />
                    Edit
                  </Button>
                </div>
              )}
              <ArtifactSource artifact={artifact} content={version.data.content} />
            </>
          )
        ) : (
          <p className="text-muted-foreground p-4 text-sm">Loading…</p>
        )}
      </div>
    </ArtifactSidePane>
  );
}

function VersionPicker({
  artifact,
  seq,
  onPick,
}: {
  artifact: ArtifactDetail;
  seq: number;
  onPick: (seq: number) => void;
}) {
  return (
    <Select value={String(seq)} onValueChange={(value) => onPick(Number(value))}>
      <SelectTrigger
        size="sm"
        aria-label="Version"
        className="text-muted-foreground w-auto border-0 bg-transparent shadow-none"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {artifact.versions.map((v) => (
          <SelectItem key={v.seq} value={String(v.seq)}>
            v{v.seq} · {OP_LABEL[v.op]}
            {v.author === "owner" ? " by you" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

async function copyContent(content: string) {
  if (await copyText(content)) toast.success("Copied");
}

function downloadContent(artifact: ArtifactDetail, content: string) {
  const file = artifactFile(artifact.slug, artifact.kind, artifact.language);
  const url = URL.createObjectURL(new Blob([content], { type: file.mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
}

function openLink(href: string, download?: string) {
  const link = document.createElement("a");
  link.href = href;
  if (download) link.download = download;
  else {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  link.click();
}

function PanelMenu({
  artifact,
  binary,
  view,
  onView,
  seq,
  onPick,
  raw,
  content,
  chatHref,
}: {
  artifact: ArtifactDetail;
  binary: boolean;
  view: View;
  onView: (view: View) => void;
  seq: number;
  onPick: (seq: number) => void;
  raw: string;
  content: string | undefined;
  chatHref: string | undefined;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="More artifact actions"
            title="More"
            className="sm:hidden"
          />
        }
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {!binary && (
          <>
            <DropdownMenuRadioGroup value={view} onValueChange={(next) => onView(next as View)}>
              {VIEW_TABS.map((tab) => (
                <DropdownMenuRadioItem key={tab.key} value={tab.key}>
                  {tab.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        )}
        {artifact.versions.length > 1 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Version {seq}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={String(seq)}
                onValueChange={(next) => onPick(Number(next))}
              >
                {artifact.versions.map((v) => (
                  <DropdownMenuRadioItem key={v.seq} value={String(v.seq)}>
                    v{v.seq} · {OP_LABEL[v.op]}
                    {v.author === "owner" ? " by you" : ""}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {content !== undefined && !binary && (
          <DropdownMenuItem onClick={() => void copyContent(content)}>
            <Copy />
            Copy
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() =>
            binary
              ? openLink(raw, artifact.name)
              : content !== undefined && downloadContent(artifact, content)
          }
        >
          <Download />
          Download
        </DropdownMenuItem>
        {runsInFrame(artifact.kind) && (
          <DropdownMenuItem onClick={() => openLink(raw)}>
            <ExternalLink />
            Open in new tab
          </DropdownMenuItem>
        )}
        {chatHref && <OpenChatItem href={chatHref} />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function OpenChatItem({ href }: { href: string }) {
  const navigate = useNavigate();
  return (
    <DropdownMenuItem onClick={() => navigate(href)}>
      <MessageSquare />
      Open chat
    </DropdownMenuItem>
  );
}

function PanelActions({ artifact, content }: { artifact: ArtifactDetail; content: string }) {
  const copy = () => copyContent(content);
  const download = () => downloadContent(artifact, content);
  return (
    <>
      <Button variant="ghost" size="icon-sm" onClick={copy} aria-label="Copy" title="Copy">
        <Copy />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={download}
        aria-label="Download"
        title="Download"
      >
        <Download />
      </Button>
    </>
  );
}

function ArtifactPreview({
  artifact,
  version,
}: {
  artifact: ArtifactDetail;
  version: ArtifactVersion;
}) {
  if (runsInFrame(artifact.kind)) {
    return <ArtifactFrame kind={artifact.kind} content={version.content} title={version.title} />;
  }
  const markdown =
    artifact.kind === "markdown"
      ? version.content
      : artifact.kind === "mermaid"
        ? fenced("mermaid", version.content)
        : fenced(artifact.language ?? "text", version.content);
  return (
    <div className="chat-md mx-auto max-w-184 min-w-0 p-4" data-testid="artifact-preview">
      <Markdown>{markdown}</Markdown>
    </div>
  );
}

function BinaryPreview({
  artifact,
  title,
  raw,
}: {
  artifact: ArtifactDetail;
  title: string;
  raw: string;
}) {
  if (artifact.kind === "image") {
    return (
      <div className="flex justify-center p-4" data-testid="artifact-preview">
        <img src={raw} alt={title} className="h-auto max-w-full" />
      </div>
    );
  }
  return (
    <div
      className="flex flex-col items-center gap-3 p-8 text-center text-sm"
      data-testid="artifact-preview"
    >
      <p className="font-medium">{artifact.name}</p>
      <p className="text-muted-foreground">This file can't be previewed here.</p>
      <Button
        size="sm"
        variant="outline"
        render={(linkProps) => (
          <a {...linkProps} href={raw} download={artifact.name}>
            {linkProps.children}
          </a>
        )}
      >
        <Download />
        Download
      </Button>
    </div>
  );
}

function ArtifactSource({ artifact, content }: { artifact: ArtifactDetail; content: string }) {
  const lines = useHighlightedCode(content, sourceLanguage(artifact.kind, artifact.language));
  return (
    <CodeBlock size="sm" className="m-3 w-auto" data-testid="artifact-source">
      <CodeBlockContent wrap>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
