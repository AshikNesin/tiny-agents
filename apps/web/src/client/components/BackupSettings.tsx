import { useState } from "react";
import { Archive } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@groot/ui/card";
import { downloadBackup } from "../lib/backup-api";
import { errorMessage } from "../lib/errors";
import { StepUpProvider, useStepUp } from "./vault/StepUp";

function saveFile(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function BackupCard() {
  const { run } = useStepUp();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const blob = await run(() => downloadBackup({}));
      if (blob) saveFile(blob, `tiny-agents-backup-${new Date().toISOString().slice(0, 10)}.zip`);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't make the backup"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Back up</CardTitle>
        <CardDescription>
          Download a zip of everything this server keeps: both databases, uploaded files and{" "}
          <code>secrets.json</code>, which opens every saved key. Keep it somewhere safe.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <Button onClick={() => void download()} disabled={busy}>
          <Archive />
          {busy ? "Making backup…" : "Download backup"}
        </Button>
        <p className="text-muted-foreground">
          To restore, stop the server, unzip the file into its data folder (<code>/data</code> in
          Docker) and start it again.
        </p>
      </CardContent>
    </Card>
  );
}

export function BackupSettings() {
  return (
    <StepUpProvider>
      <BackupCard />
    </StepUpProvider>
  );
}
