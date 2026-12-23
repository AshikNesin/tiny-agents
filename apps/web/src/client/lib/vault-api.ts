import { startAuthentication } from "@simplewebauthn/browser";
import { ApiError } from "@groot/shell/lib/api";
import {
  vaultEndpoints,
  type StepUpToken,
  type VaultBackendName,
  type VaultItemUpdateBody,
} from "../../shared/api/vault";
import { client } from "./endpoint-client";

const { stepUp: sendStepUp, stepUpOptions, ...vault } = client(vaultEndpoints);

let stepUp: StepUpToken | undefined;

export function hasStepUp(): boolean {
  return stepUp !== undefined && stepUp.expiresAt > Date.now() + 5_000;
}

function setStepUp(next: typeof stepUp) {
  stepUp = next;
}

export class StepUpRequiredError extends Error {
  constructor() {
    super("Confirm it's you first");
    this.name = "StepUpRequiredError";
  }
}

async function confirmWithPassword(password: string) {
  setStepUp(await sendStepUp({ body: { password } }));
}

async function confirmWithPasskey() {
  const response = await startAuthentication({ optionsJSON: await stepUpOptions() });
  setStepUp(await sendStepUp({ body: { passkey: { ...response } } }));
}

async function withStepUp<T>(call: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  if (!hasStepUp()) throw new StepUpRequiredError();
  try {
    return await call({ "X-Vault-Step-Up": stepUp!.token });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      setStepUp(undefined);
      throw new StepUpRequiredError();
    }
    throw error;
  }
}

export function steppedCall<I extends object, R>(
  call: (input: I) => Promise<R>,
): (input: I) => Promise<R> {
  return (input) => withStepUp((headers) => call({ ...input, headers }));
}

const changesReach = (input: VaultItemUpdateBody) =>
  input.urls !== undefined || input.policy !== undefined;

const updateStepped = steppedCall(vault.update);

export const vaultApi = {
  ...vault,
  confirmWithPassword,
  confirmWithPasskey,
  forgetStepUp: () => setStepUp(undefined),
  link: steppedCall(vault.link),
  update: (input: Parameters<typeof vault.update>[0]) =>
    changesReach(input.body) ? updateStepped(input) : vault.update(input),
  remove: steppedCall(vault.remove),
  reveal: steppedCall(vault.reveal),
};

export const BACKEND_LABEL: Record<VaultBackendName, string> = {
  onepassword: "1Password", // gitleaks:allow
  local: "Local",
};
