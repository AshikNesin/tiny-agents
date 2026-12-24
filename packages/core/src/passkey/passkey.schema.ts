import { z } from "zod";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { signInResponseSchema } from "../auth/auth.schema";
import { defineContract, empty, json } from "../contract";

type WebAuthnJson<T, K extends keyof T> = Omit<T, K> & { [P in keyof Pick<T, K>]: object };

const passkeyKindSchema = z.enum(["security-key", "synced", "device"]);
export type PasskeyKind = z.infer<typeof passkeyKindSchema>;

const passkeySummarySchema = z.object({
  id: z.number(),
  credentialName: z.string().nullable(),
  kind: passkeyKindSchema,
  label: z.string(),
  backedUp: z.boolean(),
  canDelete: z.boolean(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PasskeySummary = z.infer<typeof passkeySummarySchema>;

export const verifyRegistrationSchema = z.object({
  response: z.custom<WebAuthnJson<RegistrationResponseJSON, "clientExtensionResults">>(),
  credentialName: z.string().trim().min(1).max(100).optional(),
});

export const verifyAuthenticationSchema = z.object({
  response: z.custom<WebAuthnJson<AuthenticationResponseJSON, "clientExtensionResults">>(),
});

export const generateAuthenticationOptionsSchema = z.object({
  email: z.email().trim().toLowerCase().optional(),
});

export const updatePasskeyNameSchema = z.object({
  credentialName: z
    .string()
    .trim()
    .min(1, "Passkey name must not be empty")
    .max(100, "Passkey name must be at most 100 characters"),
});

export const passkeyContract = defineContract("/passkey", {
  registerOptions: {
    route: "POST /register/options",
    returns: json(z.custom<WebAuthnJson<PublicKeyCredentialCreationOptionsJSON, "extensions">>()),
  },
  registerVerify: {
    route: "POST /register/verify",
    body: verifyRegistrationSchema,
    returns: json(passkeySummarySchema),
  },
  loginOptions: {
    route: "POST /login/options",
    body: generateAuthenticationOptionsSchema,
    returns: json(z.custom<WebAuthnJson<PublicKeyCredentialRequestOptionsJSON, "extensions">>()),
  },
  loginVerify: {
    route: "POST /login/verify",
    body: verifyAuthenticationSchema,
    returns: json(signInResponseSchema),
  },
  list: { route: "GET /list", returns: json(z.array(passkeySummarySchema)) },
  remove: { route: "DELETE /:id", returns: empty },
  rename: {
    route: "PATCH /:id",
    body: updatePasskeyNameSchema,
    returns: json(passkeySummarySchema),
  },
});
