import type { ValueField, VaultKind } from "../../../shared/api/vault";

export const KIND_LABEL: Record<VaultKind, string> = {
  login: "Login",
  card: "Card",
  identity: "Contact",
  api_key: "API key",
};

export const FIELD_LABEL: Record<ValueField, string> = {
  username: "Username",
  password: "Password", // gitleaks:allow
  totp: "One-time password",
  notes: "Notes",
  card_number: "Card number",
  card_expiry: "Expiry",
  card_cvc: "Security code",
  card_holder: "Name on card",
  card_billing_address: "Billing address",
  identity_name: "Name",
  identity_email: "Email",
  identity_phone: "Phone",
  identity_address: "Address",
  value: "Key",
};

export const SECRET_FIELDS: ReadonlySet<ValueField> = new Set([
  "password",
  "totp",
  "card_number",
  "card_cvc",
  "value",
]);

export const FIELDS_BY_KIND: Record<VaultKind, ValueField[]> = {
  login: ["username", "password", "totp", "notes"],
  card: ["card_number", "card_expiry", "card_cvc", "card_holder", "card_billing_address", "notes"],
  identity: ["identity_name", "identity_email", "identity_phone", "identity_address", "notes"],
  api_key: ["value", "username", "notes"],
};
