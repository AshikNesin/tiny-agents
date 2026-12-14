import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { ignoreClipboardRefusal } from "../../lib/clipboard";
import { assetUrl, type AssetRef } from "../../lib/code/api";

function sayCopyRefused(error: unknown): void {
  ignoreClipboardRefusal(error);
  toast.error("Could not copy");
}

export function copy(text: string) {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.success("Copied"))
    .catch(sayCopyRefused);
}

export function Output({
  title,
  value,
  destructive,
}: {
  title: string;
  value: string;
  destructive?: boolean;
}) {
  return (
    <div className="bg-muted/50 min-w-0 rounded-lg">
      <div className="text-muted-foreground flex h-7 items-center pr-1 pl-3 text-xs">
        <span className={cn("flex-1 truncate", destructive && "text-destructive")}>{title}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => copy(value)}
          aria-label={`Copy ${title.toLowerCase()}`}
        >
          <Copy />
        </Button>
      </div>
      <pre
        className={cn(
          "max-h-80 overflow-y-auto font-mono overscroll-contain px-3 pb-2.5 text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] outline-none",
          destructive ? "text-destructive" : "text-foreground/90",
        )}
      >
        {value.replace(/\n$/, "")}
      </pre>
    </div>
  );
}

export function Images({ assets, instanceId }: { assets: AssetRef[]; instanceId: string }) {
  if (assets.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {assets.map((asset) => {
        const src = assetUrl(instanceId, asset.ref);
        return (
          <a key={asset.ref} href={src} target="_blank" rel="noreferrer" className="block">
            <img
              src={src}
              alt={asset.name || "Tool output"}
              loading="lazy"
              className="max-h-64 max-w-full rounded-lg object-contain"
            />
          </a>
        );
      })}
    </div>
  );
}
