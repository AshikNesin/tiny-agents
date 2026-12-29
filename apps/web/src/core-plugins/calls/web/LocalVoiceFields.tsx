import { Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Label } from "@groot/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { errorMessage } from "../../../client/lib/errors";
import {
  SPEECH_SPEEDS,
  type LocalVoice,
  type LocalVoiceStatus,
  type SpeechSpeed,
} from "../contract";
import { useDownloadLocalVoice, useLocalVoiceSample } from "./queries";

const VOICE_LICENCE = "https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE";

function statusText(status: LocalVoiceStatus): string {
  if (status.state === "ready") return "Ready. Speech is recognized and spoken on this server.";
  if (status.state === "downloading") return `Downloading the speech models: ${status.percent}%`;
  if (status.error) return `The download failed: ${status.error}`;
  return "This server needs its speech models before the first call.";
}

export function LocalVoiceModelsField({ status }: { status: LocalVoiceStatus }) {
  const download = useDownloadLocalVoice();

  const startDownload = async () => {
    try {
      await download.mutateAsync();
    } catch (error) {
      toast.error(errorMessage(error, "Could not start the download"));
    }
  };

  return (
    <div className="space-y-1.5">
      <Label>Speech models</Label>
      <p className="text-muted-foreground text-xs" role="status">
        {statusText(status)}
      </p>
      {status.state === "missing" && (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={download.isPending}
            onClick={() => void startDownload()}
          >
            Accept and download ({status.downloadMb} MB)
          </Button>
          <p className="text-muted-foreground text-xs">
            The voices are Supertonic 3. Downloading accepts their{" "}
            <a
              href={VOICE_LICENCE}
              target="_blank"
              rel="noreferrer"
              className="text-foreground underline"
            >
              OpenRAIL-M licence
            </a>
            , which limits some uses.
          </p>
        </>
      )}
    </div>
  );
}

export function SpeechSpeedField({
  voice,
  speed,
  canPlay,
  onChange,
}: {
  voice: LocalVoice | undefined;
  speed: SpeechSpeed;
  canPlay: boolean;
  onChange: (speed: SpeechSpeed) => void;
}) {
  const sample = useLocalVoiceSample();

  const playSample = async () => {
    if (!voice) return;
    try {
      const { wavBase64 } = await sample.mutateAsync({ voice, speechSpeed: speed });
      await new Audio(`data:audio/wav;base64,${wavBase64}`).play();
    } catch (error) {
      toast.error(errorMessage(error, "Could not play the sample"));
    }
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor="calls-speed">Speaking speed</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={String(speed)}
          onValueChange={(value) => {
            const next = SPEECH_SPEEDS.find((candidate) => String(candidate) === value);
            if (next !== undefined) onChange(next);
          }}
        >
          <SelectTrigger id="calls-speed" aria-label="Speaking speed" className="w-full max-w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SPEECH_SPEEDS.map((value) => (
              <SelectItem key={value} value={String(value)}>
                {value}×
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="secondary"
          disabled={!canPlay || !voice || sample.isPending}
          onClick={() => void playSample()}
        >
          <Volume2 />
          {sample.isPending ? "Preparing…" : "Play sample"}
        </Button>
      </div>
    </div>
  );
}
