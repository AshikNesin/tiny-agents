#!/usr/bin/env tsx
import { existsSync } from "node:fs";
import { bootstrap } from "@groot/core/bootstrap";
import { applyDatabaseDefaults, openNodeAppDatabase } from "../apps/web/src/server/db/open";
import { resealConnectionSecrets } from "../apps/web/src/server/api/connections/connection-secrets";
import { resealLocalItems } from "../apps/web/src/server/api/vault/backends/local";
import { importStoredSecrets } from "../apps/web/src/server/api/vault/vault.import";
import { resealOptions } from "../apps/web/src/server/api/options/options";
import { sandboxSettingDefs } from "../apps/web/src/server/api/sandbox/sandbox-settings";
import { browserSettingDefs } from "../apps/web/src/server/api/bots/browser-settings";

if (existsSync(".env")) process.loadEnvFile(".env");
if (!process.env.SECRETS_KEY?.trim()) {
  console.error("✗ Set SECRETS_KEY (the new key) and SECRETS_KEY_PREVIOUS (the old one) first.");
  process.exit(1);
}
applyDatabaseDefaults();
bootstrap({
  env: process.env,
  config: { logging: { level: "warn" } },
  db: (validated) => openNodeAppDatabase(validated),
});
importStoredSecrets();
const vault = resealLocalItems();
const connections = await resealConnectionSecrets();
const options = resealOptions(new Map([...sandboxSettingDefs(), ...browserSettingDefs()]));
const done = `Re-sealed ${vault.resealed} local vault item(s), ${connections} connection secret(s) and ${options.resealed} saved setting key(s).`;
if (options.skipped.length > 0) {
  console.error(
    `✗ ${done} ${options.skipped.length} saved setting key(s) couldn't be read (` +
      `${options.skipped.join(", ")}); re-enter them in Settings, then run this again.`,
  );
}
if (vault.skipped.length > 0) {
  console.error(
    `✗ ${done} ${vault.skipped.length} vault item(s) couldn't be read and were left as they ` +
      `were (${vault.skipped.join(", ")}); keep SECRETS_KEY_PREVIOUS until they are ` +
      "re-entered or deleted in the Vault, then run this again.",
  );
  process.exit(1);
}
console.log(`✓ ${done} You can now remove SECRETS_KEY_PREVIOUS.`);
