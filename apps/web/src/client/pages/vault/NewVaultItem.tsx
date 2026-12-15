import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Field } from "@groot/ui/form";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { Section } from "@groot/shell/components/layout/Section";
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

export function NewVaultItem({ kind }: { kind: VaultKind }) {
  const navigate = useNavigate();
  const { create } = useVaultMutations();
  const [title, setTitle] = useState("");
  const [website, setWebsite] = useState("");
  const [values, setValues] = useState<Partial<Record<ValueField, string>>>({});
  const [policy, setPolicy] = useState<VaultPolicy>(() => defaultPolicy(kind));
  const handleTouched = useRef(false);
  const [saving, setSaving] = useState(false);
  const usesWebsite = kind === "login" || kind === "card";

  const canSave = !saving && title.trim() !== "" && policy.handle !== "";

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
      const item = await create.mutateAsync({
        kind,
        title: title.trim(),
        urls,
        values: Object.fromEntries(Object.entries(values).filter(([, v]) => v)),
        policy,
      });
      toast.success("Saved");
      void navigate(`/vault/items/${item.handle}`, { replace: true });
    } catch (error) {
      toast.error(apiError(error, "Couldn't save the item"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageLayout title={`New ${KIND_LABEL[kind].toLowerCase()}`} backTo="/vault">
      <form noValidate className="space-y-8" onSubmit={(event) => void save(event)}>
        <Section title="Details">
          <div className="space-y-5 pt-1">
            <Field label="Name" htmlFor="new-title">
              <Input
                id="new-title"
                autoFocus
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (!handleTouched.current)
                    setPolicy((prev) => ({ ...prev, handle: suggestHandle(event.target.value) }));
                }}
                placeholder={kind === "card" ? "Amex personal" : "GitHub"}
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
            {FIELDS_BY_KIND[kind].map((field) => (
              <Field key={field} label={FIELD_LABEL[field]} htmlFor={`new-${field}`}>
                <ValueFieldInput
                  field={field}
                  value={values[field] ?? ""}
                  onChange={(value) => setValues((prev) => ({ ...prev, [field]: value }))}
                  idPrefix="new"
                />
              </Field>
            ))}
          </div>
        </Section>

        <Section title="Who may use it">
          <div className="pt-1">
            <PolicyForm
              kind={kind}
              value={policy}
              onChange={(next) => {
                if (next.handle !== policy.handle) handleTouched.current = true;
                setPolicy(next);
              }}
              defaultTools={KIND_DEFAULT_TOOLS[kind]}
              idPrefix="new-policy"
            />
          </div>
        </Section>

        <div className="flex justify-end gap-2">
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
