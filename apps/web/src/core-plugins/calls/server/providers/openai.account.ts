import { asc } from "drizzle-orm";
import { db, providers } from "../../../../server/db";
import { providerHost, vaultCredentials } from "../../../../server/api/models/models.config";
import type { VoiceCallAccountOption, VoiceCallSettings } from "../../contract";

const OPENAI_HOST = "api.openai.com";

export function eligibleOpenAiAccounts(): VoiceCallAccountOption[] {
  const rows = db.select().from(providers).orderBy(asc(providers.name)).all();
  return rows
    .filter(
      (row) =>
        row.enabled &&
        row.credentialItemId !== null &&
        providerHost(row)?.toLowerCase() === OPENAI_HOST,
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
    }));
}

export function chosenOpenAiAccountId(
  settings: VoiceCallSettings,
  accounts: readonly VoiceCallAccountOption[] = eligibleOpenAiAccounts(),
): string | null {
  if (settings.providerId) {
    return accounts.some((account) => account.id === settings.providerId)
      ? settings.providerId
      : null;
  }
  return accounts.length === 1 ? accounts[0]!.id : null;
}

export async function resolveOpenAiCallKey(
  providerId: string,
  resolve: (id: string) => Promise<string | undefined> = vaultCredentials.resolve,
): Promise<string | undefined> {
  const accounts = eligibleOpenAiAccounts();
  if (!accounts.some((account) => account.id === providerId)) return undefined;
  return resolve(providerId);
}
