import { createNamespaceKv } from "@groot/core/kv";
import { fromWebToken, type FromWebTokenInit } from "@aws-sdk/credential-provider-web-identity";
import {
  microvmAwsApi,
  microvmMachine,
  openWebSocketStream,
  type MicrovmAwsOptions,
  type MicrovmRecord,
  type MicrovmRecordStore,
} from "@tiny-agents/sandbox-sdk/microvm";
import { appEnv, type AppEnv } from "../../env";
import { OIDC_SANDBOX_SUBJECT, oidcIssuer, signOidcToken } from "../system/oidc";
import { misconfiguredMachine, settingsOrProblem } from "@tiny-agents/sandbox";
import type { AppSandboxPlace } from "../sandbox/sandbox-place";

interface MicrovmSettings {
  region: string;
  image: string;
  imageVersion?: string;
  egressConnectors?: string[];
  user?: string;
  auth: "oidc" | "default";
  roleArn?: string;
  issuer?: string;
}

export function microvmSettings(env: AppEnv = appEnv()): MicrovmSettings {
  const missing = (name: string) =>
    new Error(`SANDBOX_PROVIDER=microvm needs ${name}. See docs/reference/config.md.`);
  const region = env.SANDBOX_MICROVM_REGION;
  const image = env.SANDBOX_MICROVM_IMAGE;
  if (!region) throw missing("SANDBOX_MICROVM_REGION");
  if (!image) throw missing("SANDBOX_MICROVM_IMAGE");
  const auth = env.SANDBOX_AWS_AUTH ?? "oidc";
  const roleArn = env.SANDBOX_MICROVM_ROLE_ARN;
  if (auth === "oidc" && !roleArn)
    throw missing("SANDBOX_MICROVM_ROLE_ARN (or SANDBOX_AWS_AUTH=default)");
  const egress = env.SANDBOX_MICROVM_EGRESS_CONNECTOR;
  return {
    region,
    image,
    imageVersion: env.SANDBOX_MICROVM_IMAGE_VERSION,
    egressConnectors: egress ? [egress] : undefined,
    user: env.SANDBOX_USER,
    auth,
    roleArn,
    issuer: oidcIssuer(env),
  };
}

type RoleAssumer = FromWebTokenInit["roleAssumerWithWebIdentity"];

export function sandboxAwsCredentials(
  settings: MicrovmSettings,
  roleAssumerWithWebIdentity?: RoleAssumer,
): MicrovmAwsOptions["credentials"] {
  if (settings.auth === "default") return undefined;
  const { roleArn, issuer, region } = settings;
  if (!roleArn || !issuer) throw new Error("OIDC sign-in needs a role ARN and an issuer.");
  return async () =>
    fromWebToken({
      roleArn,
      roleSessionName: "tiny-agents-sandbox",
      webIdentityToken: await signOidcToken(issuer, OIDC_SANDBOX_SUBJECT),
      clientConfig: { region },
      roleAssumerWithWebIdentity,
    })();
}

const MICROVM_RECORD = "microvm";

function microvmRecords(): MicrovmRecordStore {
  const store = createNamespaceKv("SANDBOX");
  return {
    get: () => store.get<MicrovmRecord>(MICROVM_RECORD),
    set: (record) => store.set(MICROVM_RECORD, record),
  };
}

function logReplacedMicrovm(previousId: string, nextId: string): void {
  console.warn(
    `[sandbox] MicroVM ${previousId} is near its 8-hour limit; new sandbox work runs on ${nextId}. ` +
      "Files, browser logins and terminal tabs on the old VM are not carried over.",
  );
}

export const microvmPlace: AppSandboxPlace = {
  id: "microvm",
  label: "AWS Lambda MicroVM",
  note: "The sandbox runs on an AWS Lambda MicroVM, set in the server environment as SANDBOX_PROVIDER.",
  inSettings: false,
  target({ env, hostKeys }) {
    const settings = settingsOrProblem(() => microvmSettings(env));
    if (settings instanceof Error) {
      return {
        key: JSON.stringify(settings.message),
        machine: misconfiguredMachine("aws-lambda-microvm", settings),
      };
    }
    const machine = microvmMachine({
      api: microvmAwsApi({ ...settings, credentials: sandboxAwsCredentials(settings) }),
      records: microvmRecords(),
      openStream: openWebSocketStream,
      user: settings.user,
      hostKeys,
      onReplaced: logReplacedMicrovm,
    });
    return { key: JSON.stringify(settings), machine };
  },
  configured: () => true,
};
