import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { copyText } from "../lib/clipboard";

export function CopyButton({ text, label, wide }: { text: string; label: string; wide?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size={wide ? "sm" : "icon-sm"}
      aria-label={label}
      title={label}
      onClick={() =>
        void copyText(text).then((ok) => {
          if (!ok) {
            toast.error("Copy failed");
            return;
          }
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? <Check /> : <Copy />}
      {wide && (copied ? "Copied" : label)}
    </Button>
  );
}
