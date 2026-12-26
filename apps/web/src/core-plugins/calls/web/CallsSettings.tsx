import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { SETTINGS_ROW, SettingsGroup, SwitchRow } from "../../../client/components/SettingsRows";
import { errorMessage } from "../../../client/lib/errors";
import {
  SPEECH_EAGERNESS_VALUES,
  VOICE_CALL_VOICES,
  type SpeechEagerness,
  type VoiceCallSettings,
  type VoiceCallSettingsData,
  type VoiceCallVoice,
} from "../contract";
import { useCallSettings, useSaveCallSettings } from "./queries";

const EAGERNESS_LABELS: Record<SpeechEagerness, string> = {
  low: "Patient (waits longer during pauses)",
  medium: "Balanced (default)",
  high: "Quick (replies faster)",
};

const VOICE_LABELS: Record<VoiceCallVoice, string> = {
  marin: "Marin (default)",
  gleam: "Gleam, North American, feminine",
  meridian: "Meridian, North American, masculine",
  delta: "Delta, Southern U.S., feminine",
  cinder: "Cinder, Southern U.S., masculine",
  aabha: "Aabha, Indian English, feminine",
  nira: "Nira, Hindi, feminine",
  halo: "Halo, British, feminine",
  vesper: "Vesper, British, masculine",
  willow: "Willow, Irish, feminine",
  stone: "Stone, Irish, masculine",
  pearl: "Pearl, Australian, feminine",
  quartz: "Quartz, Australian, feminine",
  ripple: "Ripple, Australian, masculine",
  beacon: "Beacon, Filipino English, masculine",
};

const AUTO_ACCOUNT = "__auto__";

function sameSettings(a: VoiceCallSettings, b: VoiceCallSettings): boolean {
  return (
    a.enabled === b.enabled &&
    a.providerId === b.providerId &&
    a.voice === b.voice &&
    a.speechEagerness === b.speechEagerness &&
    a.dailyLimitUsd === b.dailyLimitUsd &&
    a.approveByVoice === b.approveByVoice
  );
}

export function CallsSettings() {
  const resource = useCallSettings(true);

  if (resource.status === "loading") {
    return (
      <SkeletonList label="Loading voice call settings" rows={2} leading="none" secondaryLine />
    );
  }
  if (resource.status === "failed") {
    return <p className="text-muted-foreground text-sm">{resource.loadError}</p>;
  }
  return <CallsSettingsForm data={resource.data} />;
}

function CallsSettingsForm({ data }: { data: VoiceCallSettingsData }) {
  const save = useSaveCallSettings();
  const [draft, setDraft] = useState<VoiceCallSettings | null>(null);
  const [limitText, setLimitText] = useState<string | null>(null);
  const form = draft ?? data.settings;
  const limitValue = limitText ?? String(form.dailyLimitUsd);
  const parsedLimit = Number(limitValue);
  const limitValid = Number.isFinite(parsedLimit) && parsedLimit >= 0.5 && parsedLimit <= 500;
  const nextForm: VoiceCallSettings = {
    ...form,
    dailyLimitUsd: limitValid ? Math.round(parsedLimit * 100) / 100 : form.dailyLimitUsd,
  };
  const changed = !sameSettings(nextForm, data.settings) || limitText !== null;

  const edit = (patch: Partial<VoiceCallSettings>) => {
    setDraft({ ...nextForm, ...patch });
  };

  const toggleEnabled = async (enabled: boolean) => {
    try {
      await save.mutateAsync({ ...data.settings, enabled });
      setDraft(null);
      setLimitText(null);
      toast.success(`Voice calls turned ${enabled ? "on" : "off"}`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not update voice calls"));
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!limitValid) {
      toast.error("Enter a daily limit between $0.50 and $500.");
      return;
    }
    try {
      await save.mutateAsync(nextForm);
      setDraft(null);
      setLimitText(null);
      toast.success("Voice call settings saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save voice call settings"));
    }
  };

  return (
    <form onSubmit={(event) => void onSubmit(event)}>
      <SettingsGroup
        title="Voice calls"
        description="Call audio, recent chat, the bot's memory and its spoken answers go to OpenAI on the account you choose. About $0.05 a minute active, $0.02 on standby."
      >
        <SwitchRow
          label="Voice calls"
          description="Talk to a bot in real time over OpenAI GPT-Live while it works in the chat. Uses your own OpenAI key."
          checked={data.settings.enabled}
          disabled={save.isPending}
          onChange={(enabled) => void toggleEnabled(enabled)}
        />

        {data.settings.enabled && (
          <>
            <SwitchRow
              label="Approve by saying yes"
              description="Allow saying 'yes' during a call for prepare and commit actions. Deletes, vault uses, credentials, sign-ins, saving skills and 'Always allow' always stay on screen."
              checked={form.approveByVoice}
              disabled={save.isPending}
              onChange={(approveByVoice) => edit({ approveByVoice })}
            />
            <div className={SETTINGS_ROW}>
              <div className="space-y-4">
                <p className="text-muted-foreground text-xs">
                  Spent today: ${data.spentTodayUsd.toFixed(2)} of $
                  {data.settings.dailyLimitUsd.toFixed(2)}
                </p>

                <div className="space-y-1.5">
                  <Label htmlFor="calls-account">OpenAI account</Label>
                  {data.accounts.length === 0 ? (
                    <p className="text-muted-foreground text-xs">
                      No OpenAI account on api.openai.com with a saved API key was found. Add one in{" "}
                      <Link to="/settings/models" className="text-foreground underline">
                        Settings → Models
                      </Link>
                      .
                    </p>
                  ) : (
                    <Select
                      value={form.providerId ?? AUTO_ACCOUNT}
                      onValueChange={(value) => {
                        if (typeof value !== "string") return;
                        edit({ providerId: value === AUTO_ACCOUNT ? null : value });
                      }}
                    >
                      <SelectTrigger
                        id="calls-account"
                        aria-label="OpenAI account"
                        className="w-full max-w-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {data.accounts.length === 1 && (
                          <SelectItem value={AUTO_ACCOUNT}>
                            Automatic ({data.accounts[0]!.name})
                          </SelectItem>
                        )}
                        {data.accounts.map((account) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <p className="text-muted-foreground text-xs">
                    Only OpenAI accounts pointing at api.openai.com with a saved API key appear
                    here.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="calls-voice">Voice</Label>
                  <Select
                    value={form.voice}
                    onValueChange={(value) => {
                      if (
                        typeof value === "string" &&
                        VOICE_CALL_VOICES.includes(value as VoiceCallVoice)
                      ) {
                        edit({ voice: value as VoiceCallVoice });
                      }
                    }}
                  >
                    <SelectTrigger id="calls-voice" aria-label="Voice" className="w-full max-w-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VOICE_CALL_VOICES.map((voice) => (
                        <SelectItem key={voice} value={voice}>
                          {VOICE_LABELS[voice]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="calls-eagerness">Reply timing</Label>
                  <Select
                    value={form.speechEagerness}
                    onValueChange={(value) => {
                      if (
                        typeof value === "string" &&
                        SPEECH_EAGERNESS_VALUES.includes(value as SpeechEagerness)
                      ) {
                        edit({ speechEagerness: value as SpeechEagerness });
                      }
                    }}
                  >
                    <SelectTrigger
                      id="calls-eagerness"
                      aria-label="Reply timing"
                      className="w-full max-w-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SPEECH_EAGERNESS_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {EAGERNESS_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="calls-daily-limit">Daily spending limit (USD)</Label>
                  <Input
                    id="calls-daily-limit"
                    type="number"
                    min="0.5"
                    max="500"
                    step="0.5"
                    className="w-full max-w-36"
                    value={limitValue}
                    onChange={(event) => setLimitText(event.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    Default $5. Calls speak a warning and end when you reach this amount in a day.
                  </p>
                </div>

                <div>
                  <Button type="submit" disabled={!changed || !limitValid || save.isPending}>
                    {save.isPending ? "Saving…" : "Save"}
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </SettingsGroup>
    </form>
  );
}
