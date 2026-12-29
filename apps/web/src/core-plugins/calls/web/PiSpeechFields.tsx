import { useState } from "react";
import { Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { errorMessage } from "../../../client/lib/errors";
import { SPEECH_SPEEDS, type PiSpeechVoice, type SpeechSpeed } from "../contract";
import { useDeletePiSpeechServer, usePiSpeechSample, useSavePiSpeechServer } from "./queries";

export function PiSpeechServerField({ savedUrl }: { savedUrl: string | null }) {
  const save = useSavePiSpeechServer();
  const remove = useDeletePiSpeechServer();
  const [url, setUrl] = useState(savedUrl ?? "");
  const [token, setToken] = useState("");
  const busy = save.isPending || remove.isPending;

  const saveServer = async () => {
    try {
      await save.mutateAsync({ url: url.trim(), token: token.trim() });
      setToken("");
      toast.success("pi-speech server saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the pi-speech server"));
    }
  };

  const removeServer = async () => {
    try {
      await remove.mutateAsync();
      setUrl("");
      setToken("");
      toast.success("pi-speech server removed");
    } catch (error) {
      toast.error(errorMessage(error, "Could not remove the pi-speech server"));
    }
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor="calls-pi-speech-url">pi-speech server</Label>
      <p className="text-muted-foreground text-xs" data-testid="calls-pi-speech-status">
        {savedUrl
          ? `Connected to ${savedUrl}. Its token stays in the vault on this server.`
          : "No server saved yet. Run pi-speech on this machine or one it can reach, then add its address and token."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="calls-pi-speech-url"
          type="url"
          autoComplete="off"
          className="w-full max-w-xs"
          placeholder="http://127.0.0.1:8000"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <Input
          type="password"
          aria-label="pi-speech token"
          autoComplete="off"
          className="w-full max-w-xs"
          placeholder={savedUrl ? "Token, needed to save again" : "Token (VOICE_TOKEN)"}
          value={token}
          onChange={(event) => setToken(event.target.value)}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !url.trim() || !token.trim()}
          onClick={() => void saveServer()}
        >
          {save.isPending ? "Checking…" : "Save server"}
        </Button>
        {savedUrl && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void removeServer()}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

export function SpeechSpeedField({
  voice,
  speed,
  canPlay,
  onChange,
}: {
  voice: PiSpeechVoice | undefined;
  speed: SpeechSpeed;
  canPlay: boolean;
  onChange: (speed: SpeechSpeed) => void;
}) {
  const sample = usePiSpeechSample();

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
