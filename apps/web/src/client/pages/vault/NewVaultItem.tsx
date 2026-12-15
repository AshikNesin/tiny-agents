import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Field } from "@groot/ui/form";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { MoreOptions } from "../../components/MoreOptions";
import type { ValueField, VaultKind, VaultPolicy } from "../../../shared/api/vault";
import {
  apiError,
  FIELD_LABEL,
  FIELDS_BY_KIND,
  KIND_LABEL,
  SECRET_FIELDS,
} from "../../lib/vault-api";
import { useVaultMutations } from "../../queries/vault";
import { submitOnModEnter } from "../../lib/form-keys";
import { defaultPolicy, PolicyForm, suggestHandle } from "../../components/vault/PolicyForm";
import { SecretInput } from "../../components/vault/SecretInput";
import { KIND_DEFAULT_TOOLS } from "../../../shared/vault-kinds";

const AUTOCOMPLETE: Partial<Record<ValueField, string>> = {
  username: "username",
  card_number: "cc-number",
  card_expiry: "cc-exp",
  card_cvc: "cc-csc",
  card_holder: "cc-name",
  identity_name: "name",
  identity_email: "email",
  identity_phone: "tel",
};

const PLACEHOLDER: Partial<Record<ValueField, string>> = {
  totp: "otpauth://totp/… or the setup key",
  card_expiry: "MM/YYYY",
};

export function ValueFieldInput({
  field,
  value,
  onChange,
  idPrefix,
}: {
  field: ValueField;
  value: string;
  onChange: (value: string) => void;
  idPrefix: string;
}) {
  const id = `${idPrefix}-${field}`;
  if (SECRET_FIELDS.has(field)) {
    return (
      <SecretInput
        id={id}
        value={value}
        onChange={onChange}
        generate={field === "password"}
        autoComplete={field === "password" ? "new-password" : (AUTOCOMPLETE[field] ?? "off")}
        placeholder={PLACEHOLDER[field]}
      />
    );
  }
  if (field === "notes" || field.endsWith("address")) {
    return (
      <Textarea
        id={id}
        rows={2}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={submitOnModEnter}
      />
    );
  }
  return (
    <Input
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      autoComplete={AUTOCOMPLETE[field] ?? "off"}
      placeholder={PLACEHOLDER[field]}
    />
  );
}

const MAIN_FIELDS: Record<VaultKind, ValueField[]> = {
  login: ["username", "password"],
  card: ["card_number", "card_expiry", "card_cvc", "card_holder"],
  identity: ["identity_name", "identity_email", "identity_phone"],
  api_key: ["value"],
};

const KNOWN_API_HOSTS: Array<[RegExp, string]> = [
  [/open ?weather/i, "api.openweathermap.org"],
  [/openai|chatgpt/i, "api.openai.com"],
  [/anthropic|claude/i, "api.anthropic.com"],
  [/github/i, "api.github.com"],
  [/stripe/i, "api.stripe.com"],
  [/notion/i, "api.notion.com"],
  [/slack/i, "slack.com"],
  [/linear/i, "api.linear.app"],
  [/resend/i, "api.resend.com"],
  [/twilio/i, "api.twilio.com"],
  [/sendgrid/i, "api.sendgrid.com"],
  [/mistral/i, "api.mistral.ai"],
  [/groq/i, "api.groq.com"],
  [/gemini|google ai/i, "generativelanguage.googleapis.com"],
  [/brave/i, "api.search.brave.com"],
  [/tavily/i, "api.tavily.com"],
  [/exa\b/i, "api.exa.ai"],
];

function knownApiHost(name: string): string | undefined {
  return KNOWN_API_HOSTS.find(([pattern]) => pattern.test(name))?.[1];
}

function hostOf(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    return new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`).hostname;
  } catch {
    return trimmed;
  }
}

function newItemTitle(kind: VaultKind): string {
  return kind === "api_key" ? "New API key" : `New ${KIND_LABEL[kind].toLowerCase()}`;
}

export function NewVaultItem({ kind }: { kind: VaultKind }) {
  const navigate = useNavigate();
  const { create } = useVaultMutations();
  const [title, setTitle] = useState("");
  const [website, setWebsite] = useState("");
  const [apiHost, setApiHost] = useState("");
  const [values, setValues] = useState<Partial<Record<ValueField, string>>>({});
  const [policy, setPolicy] = useState<VaultPolicy>(() => ({
    ...defaultPolicy(kind),
    allowUnattended: kind === "api_key",
  }));
  const handleTouched = useRef(false);
  const hostTouched = useRef(false);
  const [saving, setSaving] = useState(false);
  const usesWebsite = kind === "login" || kind === "card";
  const apiKey = kind === "api_key";
  const host = hostOf(apiHost);

  const missing =
    title.trim() === ""
      ? "Give it a name"
      : apiKey && !values.value
        ? "Paste the key"
        : apiKey && !host
          ? "Say where the key is sent, so bots can use it"
          : policy.handle === ""
            ? "Give it a handle under More options"
            : undefined;
  const canSave = !saving && missing === undefined;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    try {
      const urls = website
        .split(/\s+/)
        .map((url) => url.trim())
        .filter(Boolean)
        .map((url) => (/^https?:\/\//.test(url) ? url : `https://${url}`));
      const hosts = apiKey ? [...new Set([host, ...policy.hosts])] : policy.hosts;
      const item = await create.mutateAsync({
        kind,
        title: title.trim(),
        urls,
        values: Object.fromEntries(Object.entries(values).filter(([, v]) => v)),
        policy: { ...policy, hosts },
      });
      toast.success(`Saved ${item.label}`);
      void navigate(`/vault/items/${item.handle}`, { replace: true });
    } catch (error) {
      toast.error(apiError(error, "Couldn't save the item"));
    } finally {
      setSaving(false);
    }
  };

  const field = (name: ValueField) => (
    <Field
      key={name}
      label={apiKey && name === "value" ? "Key" : FIELD_LABEL[name]}
      htmlFor={`new-${name}`}
    >
      <ValueFieldInput
        field={name}
        value={values[name] ?? ""}
        onChange={(value) => setValues((prev) => ({ ...prev, [name]: value }))}
        idPrefix="new"
      />
    </Field>
  );
  const more = FIELDS_BY_KIND[kind].filter((name) => !MAIN_FIELDS[kind].includes(name));

  return (
    <PageLayout title={newItemTitle(kind)} backTo="/vault">
      <form noValidate className="space-y-6" onSubmit={(event) => void save(event)}>
        <div className="space-y-5">
          <Field label="Name" htmlFor="new-title">
            <Input
              id="new-title"
              autoFocus
              value={title}
              onChange={(event) => {
                const next = event.target.value;
                setTitle(next);
                if (!handleTouched.current)
                  setPolicy((prev) => ({ ...prev, handle: suggestHandle(next) }));
                if (apiKey && !hostTouched.current) setApiHost(knownApiHost(next) ?? "");
              }}
              placeholder={kind === "card" ? "Amex personal" : apiKey ? "OpenWeather" : "GitHub"}
            />
          </Field>
          {usesWebsite && (
            <Field
              label="Website"
              htmlFor="new-website"
              hint="Its origin is where bots may fill this item."
            >
              <Input
                id="new-website"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
                placeholder={
                  kind === "card" ? "https://shop.example.com" : "https://github.com/login"
                }
              />
            </Field>
          )}
          {MAIN_FIELDS[kind].map(field)}
          {apiKey && (
            <Field
              label="Website or API host"
              htmlFor="new-api-host"
              hint="Bots send the key only here."
            >
              <Input
                id="new-api-host"
                value={apiHost}
                onChange={(event) => {
                  hostTouched.current = true;
                  setApiHost(event.target.value);
                }}
                placeholder="api.example.com"
              />
            </Field>
          )}
        </div>

        <MoreOptions>
          {more.map(field)}
          <PolicyForm
            kind={kind}
            value={policy}
            onChange={(next) => {
              if (next.handle !== policy.handle) handleTouched.current = true;
              setPolicy(next);
            }}
            defaultTools={KIND_DEFAULT_TOOLS[kind]}
            idPrefix="new-policy"
            hostsLabel={apiKey ? "Other hosts it may go to" : undefined}
          />
        </MoreOptions>

        <div className="flex items-center justify-end gap-2">
          {missing && title.trim() !== "" && (
            <p role="status" className="mr-auto text-sm text-muted-foreground">
              {missing}
            </p>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => void navigate("/vault")}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={!canSave}>
            Save
          </Button>
        </div>
      </form>
    </PageLayout>
  );
}
