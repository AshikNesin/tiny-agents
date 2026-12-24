import { startRegistration } from "@simplewebauthn/browser";
import { passkeyContract, type PasskeySummary } from "@groot/core/passkey/passkey.schema";
import { contractClient } from "@groot/shell/lib/contract-client";
import { describeWebAuthnError } from "@groot/shell/lib/feedback";

type Passkey = PasskeySummary;

const passkeyApi = contractClient(passkeyContract);

class PasskeyService {
  async registerPasskey(credentialName?: string): Promise<Passkey> {
    try {
      const optionsJSON = await passkeyApi.registerOptions();

      const response = await startRegistration({ optionsJSON });

      return await passkeyApi.registerVerify({ body: { response, credentialName } });
    } catch (error: unknown) {
      const message = describeWebAuthnError(error);
      if (message) throw new Error(message, { cause: error });
      throw error;
    }
  }

  async listPasskeys(): Promise<Passkey[]> {
    return passkeyApi.list();
  }

  async deletePasskey(passkeyId: number): Promise<void> {
    await passkeyApi.remove({ params: { id: passkeyId } });
  }

  async updatePasskeyName(passkeyId: number, credentialName: string): Promise<Passkey> {
    return passkeyApi.rename({ params: { id: passkeyId }, body: { credentialName } });
  }
}

export const passkeyService = new PasskeyService();
export type { Passkey };
