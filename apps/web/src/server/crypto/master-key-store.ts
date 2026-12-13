import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { app } from "../app-root";

export type MasterKeyCustody = "env" | "keychain" | "file" | "none";

export interface KeychainDriver {
  readonly name: "macos-keychain" | "linux-secret-service" | "windows-dpapi" | "none";
  read(service: string, account: string): string | undefined;
  write(service: string, account: string, secret: string): boolean;
  remove?(service: string, account: string): boolean;
}

const DEFAULT_SERVICE = "tiny-agents";
const KEY_ACCOUNT = "SECRETS_KEY";
const HELPER_TIMEOUT_MS = 3_000;

function runHelper(
  command: string,
  args: readonly string[],
  input?: string,
): { ok: boolean; stdout: string } {
  const res = spawnSync(command, args, {
    input,
    encoding: "utf8",
    timeout: HELPER_TIMEOUT_MS,
    stdio: ["pipe", "pipe", "ignore"],
  });
  if (res.error || res.status !== 0) return { ok: false, stdout: "" };
  return { ok: true, stdout: (res.stdout ?? "").trim() };
}

function macOsKeychainDriver(): KeychainDriver {
  return {
    name: "macos-keychain",
    read(service, account) {
      const res = runHelper("security", [
        "find-generic-password",
        "-s",
        service,
        "-a",
        account,
        "-w",
      ]);
      return res.ok && res.stdout ? res.stdout : undefined;
    },
    write(service, account, secret) {
      const safe = (v: string) => `"${v.replace(/["\\]/g, "\\$&")}"`;
      const cmd = `add-generic-password -U -s ${safe(service)} -a ${safe(account)} -w ${safe(secret)}\n`;
      return runHelper("security", ["-i"], cmd).ok;
    },
    remove(service, account) {
      return runHelper("security", ["delete-generic-password", "-s", service, "-a", account]).ok;
    },
  };
}

function linuxSecretServiceDriver(): KeychainDriver {
  return {
    name: "linux-secret-service",
    read(service, account) {
      const res = runHelper("secret-tool", ["lookup", "service", service, "account", account]);
      return res.ok && res.stdout ? res.stdout : undefined;
    },
    write(service, account, secret) {
      return runHelper(
        "secret-tool",
        ["store", `--label=${service} ${account}`, "service", service, "account", account],
        `${secret}\n`,
      ).ok;
    },
    remove(service, account) {
      return runHelper("secret-tool", ["clear", "service", service, "account", account]).ok;
    },
  };
}

function windowsDpapiDriver(blobDir: string): KeychainDriver {
  const blobPath = (service: string, account: string) =>
    path.join(blobDir, `${service}-${account}.dpapi`);

  return {
    name: "windows-dpapi",
    read(service, account) {
      const file = blobPath(service, account);
      if (!existsSync(file)) return undefined;
      const cipherB64 = readFileSync(file, "utf8").trim();
      if (!cipherB64) return undefined;
      const script =
        "Add-Type -AssemblyName System.Security; " +
        "$b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
        "$p = [System.Security.Cryptography.ProtectedData]::Unprotect($b, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); " +
        "[Console]::Out.Write([Text.Encoding]::UTF8.GetString($p))";
      const res = runHelper(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        cipherB64,
      );
      return res.ok && res.stdout ? res.stdout : undefined;
    },
    write(service, account, secret) {
      const script =
        "Add-Type -AssemblyName System.Security; " +
        "$p = [Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); " +
        "$b = [System.Security.Cryptography.ProtectedData]::Protect($p, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); " +
        "[Console]::Out.Write([Convert]::ToBase64String($b))";
      const res = runHelper(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        secret,
      );
      if (!res.ok || !res.stdout) return false;
      mkdirSync(blobDir, { recursive: true });
      writeFileSync(blobPath(service, account), `${res.stdout}\n`, { mode: 0o600 });
      return true;
    },
    remove(service, account) {
      const file = blobPath(service, account);
      if (!existsSync(file)) return true;
      rmSync(file, { force: true });
      return true;
    },
  };
}

export function platformKeychainDriver(
  blobDir: string,
  platform: NodeJS.Platform = process.platform,
): KeychainDriver | undefined {
  if (platform === "darwin") return macOsKeychainDriver();
  if (platform === "linux") return linuxSecretServiceDriver();
  if (platform === "win32") return windowsDpapiDriver(blobDir);
  return undefined;
}

export function masterKeyCustody(): MasterKeyCustody {
  return app().vault.masterKeyCustody ?? "none";
}

export function setMasterKeyCustody(custody: MasterKeyCustody): void {
  app().vault.masterKeyCustody = custody;
}

export interface ResolveMasterKeyOptions {
  envKey?: string;
  disableKeychain?: boolean;
  driver?: KeychainDriver;
  service?: string;
  readFileKey: () => string | undefined;
  writeFileKey: (key: string) => void;
  generateKey: () => string;
}

export function resolveMasterKeyCascade(options: ResolveMasterKeyOptions): {
  key: string;
  custody: Exclude<MasterKeyCustody, "none">;
} {
  const service = options.service ?? DEFAULT_SERVICE;
  const fromEnv = options.envKey?.trim();
  if (fromEnv) {
    setMasterKeyCustody("env");
    return { key: fromEnv, custody: "env" };
  }

  const driver = options.disableKeychain ? undefined : options.driver;
  if (driver) {
    const fromKeychain = driver.read(service, KEY_ACCOUNT)?.trim();
    if (fromKeychain) {
      setMasterKeyCustody("keychain");
      return { key: fromKeychain, custody: "keychain" };
    }
  }

  const fromFile = options.readFileKey()?.trim();
  if (fromFile) {
    setMasterKeyCustody("file");
    return { key: fromFile, custody: "file" };
  }

  const generated = options.generateKey();
  if (driver && driver.write(service, KEY_ACCOUNT, generated)) {
    setMasterKeyCustody("keychain");
    return { key: generated, custody: "keychain" };
  }

  options.writeFileKey(generated);
  setMasterKeyCustody("file");
  return { key: generated, custody: "file" };
}
