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
  DEFAULT_DEEPGRAM_VOICE,
  DEFAULT_PI_SPEECH_VOICE,
  DEFAULT_VOICE_CALL_VOICE,
  DEEPGRAM_THINK_PRESETS,
  DEEPGRAM_VOICES,
  PI_SPEECH_VOICES,
  SPEECH_EAGERNESS_VALUES,
  VOICE_CALL_PROVIDERS,
  type DeepgramThinkPreset,
  type SpeechEagerness,
  type VoiceCallProvider,
  type VoiceCallSettings,
  type VoiceCallSettingsData,
  type VoiceCallVoice,
} from "../contract";
import { PiSpeechServerField, SpeechSpeedField } from "./PiSpeechFields";
import {
  useCallSettings,
  useDeleteDeepgramKey,
  useSaveCallSettings,
  useSaveDeepgramKey,
} from "./queries";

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

const DEEPGRAM_VOICE_LABELS: Record<(typeof DEEPGRAM_VOICES)[number], string> = Object.fromEntries(
  DEEPGRAM_VOICES.map((voice) => {
    const match = /^(aura-2|flux)-([a-z]+)-en$/.exec(voice);
    const name = (match?.[2] ?? voice).replace(/^./, (c) => c.toUpperCase());
    const family = match?.[1] === "aura-2" ? "Aura 2" : "Flux";
    return [voice, `${name} (${family}, English${voice === "flux-kit-en" ? ", default" : ""})`];
  }),
) as Record<(typeof DEEPGRAM_VOICES)[number], string>;

const PI_SPEECH_VOICE_LABELS = Object.fromEntries(
  PI_SPEECH_VOICES.map((voice) => {
    const [, kind, number] = /^supertonic-([FM])(\d)$/.exec(voice)!;
    const name = `${kind === "F" ? "Feminine" : "Masculine"} ${number}`;
    return [voice, voice === DEFAULT_PI_SPEECH_VOICE ? `${name} (default)` : name];
  }),
);

const PROVIDER_VOICES: Record<
  VoiceCallProvider,
  { initial: string; labels: Readonly<Record<string, string>> }
> = {
  openai: { initial: DEFAULT_VOICE_CALL_VOICE, labels: VOICE_LABELS },
  deepgram: { initial: DEFAULT_DEEPGRAM_VOICE, labels: DEEPGRAM_VOICE_LABELS },
  "pi-speech": { initial: DEFAULT_PI_SPEECH_VOICE, labels: PI_SPEECH_VOICE_LABELS },
};

const PROVIDER_COPY: Record<
  VoiceCallProvider,
  { label: string; description: string; switch: string }
> = {
  openai: {
    label: "OpenAI GPT-Live",
    description:
      "Call audio, recent chat, the bot's memory and its spoken answers go to OpenAI on the account you choose. About $0.05 a minute active, $0.02 on standby.",
    switch:
      "Talk to a bot in real time over OpenAI GPT-Live while it works in the chat. Uses your own OpenAI key.",
  },
  deepgram: {
    label: "Deepgram Voice Agent",
    description:
      "Call audio, recent chat, the bot's memory and its spoken answers go to Deepgram, and its reasoning model is the one you pick below. About $0.075 a minute while you talk or the bot works. After a minute of quiet the line closes and reopens when you speak, so standing by is free.",
    switch:
      "Talk to a bot in real time over the Deepgram Voice Agent API while it works in the chat. Audio runs through this server so the Deepgram key stays here.",
  },
  "pi-speech": {
    label: "pi-speech (your own server)",
    description:
      "Speech is recognized and spoken by a pi-speech server you run, so call audio goes to no voice company. What you say becomes a chat message, and your bot's own model answers it. There is no charge per minute.",
    switch:
      "Talk to a bot in real time through your own pi-speech server while it works in the chat.",
  },
};

function sameSettings(a: VoiceCallSettings, b: VoiceCallSettings): boolean {
  return (
    a.enabled === b.enabled &&
    a.provider === b.provider &&
    a.providerId === b.providerId &&
    a.thinkModel === b.thinkModel &&
    a.voice === b.voice &&
    a.speechSpeed === b.speechSpeed &&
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
  const saveKey = useSaveDeepgramKey();
  const deleteKey = useDeleteDeepgramKey();
  const [keyText, setKeyText] = useState("");
  const keyBusy = saveKey.isPending || deleteKey.isPending;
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

  const chooseProvider = (provider: VoiceCallProvider) => {
    setKeyText("");
    setLimitText(null);
    edit({ provider, voice: PROVIDER_VOICES[provider].initial });
  };

  const saveDeepgramKey = async () => {
    try {
      await saveKey.mutateAsync({ apiKey: keyText.trim() });
      setKeyText("");
      toast.success("Deepgram key saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the Deepgram key"));
    }
  };

  const removeDeepgramKey = async () => {
    try {
      await deleteKey.mutateAsync();
      toast.success("Deepgram key removed");
    } catch (error) {
      toast.error(errorMessage(error, "Could not remove the Deepgram key"));
    }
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
      <SettingsGroup title="Voice calls" description={PROVIDER_COPY[form.provider].description}>
        <SwitchRow
          label="Voice calls"
          description={PROVIDER_COPY[form.provider].switch}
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
                {form.provider !== "pi-speech" && (
                  <p className="text-muted-foreground text-xs">
                    Spent today: ${data.spentTodayUsd.toFixed(2)} of $
                    {data.settings.dailyLimitUsd.toFixed(2)}
                  </p>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="calls-provider">Voice provider</Label>
                  <Select
                    value={form.provider}
                    onValueChange={(value) => {
                      const next = VOICE_CALL_PROVIDERS.find((provider) => provider === value);
                      if (next) chooseProvider(next);
                    }}
                  >
                    <SelectTrigger
                      id="calls-provider"
                      aria-label="Voice provider"
                      className="w-full max-w-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VOICE_CALL_PROVIDERS.map((provider) => (
                        <SelectItem key={provider} value={provider}>
                          {PROVIDER_COPY[provider].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {form.provider === "pi-speech" && (
                  <PiSpeechServerField savedUrl={data.piSpeechUrl} />
                )}

                {form.provider === "deepgram" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="calls-deepgram-key">Deepgram API key</Label>
                    <p
                      className="text-muted-foreground text-xs"
                      data-testid="calls-deepgram-key-status"
                    >
                      {data.deepgramKeyHint
                        ? `Saved key ${data.deepgramKeyHint}. It stays in the vault on this server.`
                        : "No Deepgram key saved yet. Add one to call with Deepgram."}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        id="calls-deepgram-key"
                        type="password"
                        autoComplete="off"
                        className="w-full max-w-xs"
                        placeholder={
                          data.deepgramKeyHint ? "Replace with a new key" : "Paste your API key"
                        }
                        value={keyText}
                        onChange={(event) => setKeyText(event.target.value)}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={keyBusy || keyText.trim().length < 10}
                        onClick={() => void saveDeepgramKey()}
                      >
                        {saveKey.isPending ? "Checking…" : "Save key"}
                      </Button>
                      {data.deepgramKeyHint && (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={keyBusy}
                          onClick={() => void removeDeepgramKey()}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      The key is checked against Deepgram once, then kept in the vault. Browsers
                      never see it: call audio is relayed through this server.
                    </p>
                  </div>
                )}

                {form.provider === "openai" && data.accounts.length === 0 && (
                  <p className="text-muted-foreground text-xs">
                    No OpenAI account on api.openai.com with a saved API key was found. Add one in{" "}
                    <Link to="/settings/models" className="text-foreground underline">
                      Settings → Models
                    </Link>
                    .
                  </p>
                )}

                {form.provider === "openai" && data.accounts.length > 0 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="calls-account">OpenAI account</Label>
                    {data.accounts.length === 0 ? (
                      <p className="text-muted-foreground text-xs">
                        No OpenAI account on api.openai.com with a saved API key was found. Add one
                        in{" "}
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
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="calls-voice">Voice</Label>
                  <Select
                    value={form.voice}
                    onValueChange={(value) => {
                      if (value && value in PROVIDER_VOICES[form.provider].labels) {
                        edit({ voice: value });
                      }
                    }}
                  >
                    <SelectTrigger id="calls-voice" aria-label="Voice" className="w-full max-w-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(PROVIDER_VOICES[form.provider].labels).map(
                        ([voice, label]) => (
                          <SelectItem key={voice} value={voice}>
                            {label}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {form.provider === "pi-speech" && (
                  <SpeechSpeedField
                    voice={PI_SPEECH_VOICES.find((voice) => voice === form.voice)}
                    speed={form.speechSpeed}
                    canPlay={data.piSpeechUrl !== null}
                    onChange={(speechSpeed) => edit({ speechSpeed })}
                  />
                )}

                {form.provider === "deepgram" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="calls-think">Reasoning model</Label>
                    <Select
                      value={form.thinkModel}
                      onValueChange={(value) => {
                        if (
                          typeof value === "string" &&
                          DEEPGRAM_THINK_PRESETS.some((preset) => preset.id === value)
                        ) {
                          edit({ thinkModel: value });
                        }
                      }}
                    >
                      <SelectTrigger
                        id="calls-think"
                        aria-label="Reasoning model"
                        className="w-full max-w-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DEEPGRAM_THINK_PRESETS.map((preset: DeepgramThinkPreset) => (
                          <SelectItem key={preset.id} value={preset.id}>
                            {preset.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-muted-foreground text-xs">
                      Deepgram runs the conversation with this model. Your bot's own model still
                      does the work in the chat.
                    </p>
                  </div>
                )}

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

                {form.provider !== "pi-speech" && (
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
                )}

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
