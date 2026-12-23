import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { downloadBackup } from "./backup-api";
import { errorMessage } from "../../../client/lib/errors";
import { SETTINGS_ROWS, SettingsRow } from "../../../client/components/SettingsRows";
import { StepUpProvider, useStepUp } from "../../../client/components/vault/StepUp";

function saveFile(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function BackupRows() {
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
    <div className={SETTINGS_ROWS}>
      <SettingsRow
        label="Back up"
        description={
          <>
            A zip of both databases, uploaded files and <code>secrets.json</code>, which opens every
            saved key. Keep it somewhere safe.
          </>
        }
      >
        <Button variant="outline" onClick={() => void download()} disabled={busy}>
          {busy ? "Making backup…" : "Download backup"}
        </Button>
      </SettingsRow>
      <SettingsRow
        label="Restore"
        description={
          <>
            Stop the server, unzip the file into its data folder (<code>/data</code> in Docker) and
            start it again.
          </>
        }
      />
    </div>
  );
}

export function BackupSettings() {
  return (
    <StepUpProvider>
      <BackupRows />
    </StepUpProvider>
  );
}
