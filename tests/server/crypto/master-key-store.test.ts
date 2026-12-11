import { describe, expect, it } from "vite-plus/test";
import {
  masterKeyCustody,
  platformKeychainDriver,
  resolveMasterKeyCascade,
  setMasterKeyCustody,
  type KeychainDriver,
} from "../../../apps/web/src/server/crypto/master-key-store";

function memoryKeychain(initial?: string, writable = true): KeychainDriver & { value?: string } {
  const state = { value: initial };
  return {
    name: "macos-keychain",
    get value() {
      return state.value;
    },
    read() {
      return state.value;
    },
    write(_service, _account, secret) {
      if (!writable) return false;
      state.value = secret;
      return true;
    },
  };
}

describe("OS Keychain / Secret Service / DPAPI master-key storage cascade", () => {
  it("prefers explicit env SECRETS_KEY over keychain and file", () => {
    setMasterKeyCustody("none");
    const kc = memoryKeychain("from-keychain");
    const resolved = resolveMasterKeyCascade({
      envKey: "from-env",
      driver: kc,
      readFileKey: () => "from-file",
      writeFileKey: () => {
        throw new Error("should not write file");
      },
      generateKey: () => "generated",
    });
    expect(resolved).toEqual({ key: "from-env", custody: "env" });
    expect(masterKeyCustody()).toBe("env");
  });

  it("reads from OS keychain before falling back to secrets.json", () => {
    const kc = memoryKeychain("from-keychain");
    const resolved = resolveMasterKeyCascade({
      driver: kc,
      readFileKey: () => "from-file",
      writeFileKey: () => {
        throw new Error("should not write file");
      },
      generateKey: () => "generated",
    });
    expect(resolved).toEqual({ key: "from-keychain", custody: "keychain" });
    expect(masterKeyCustody()).toBe("keychain");
  });

  it("stores a newly generated key in OS keychain without writing plaintext secrets.json", () => {
    const kc = memoryKeychain(undefined, true);
    let wroteFile = false;
    const resolved = resolveMasterKeyCascade({
      driver: kc,
      readFileKey: () => undefined,
      writeFileKey: () => {
        wroteFile = true;
      },
      generateKey: () => "fresh-32-byte-key",
    });
    expect(resolved).toEqual({ key: "fresh-32-byte-key", custody: "keychain" });
    expect(kc.value).toBe("fresh-32-byte-key");
    expect(wroteFile).toBe(false);
  });

  it("falls back to secrets.json when OS keychain is unavailable or disabled", () => {
    const kc = memoryKeychain(undefined, false);
    let saved = "";
    const resolved = resolveMasterKeyCascade({
      driver: kc,
      readFileKey: () => undefined,
      writeFileKey: (key) => {
        saved = key;
      },
      generateKey: () => "fallback-file-key",
    });
    expect(resolved).toEqual({ key: "fallback-file-key", custody: "file" });
    expect(saved).toBe("fallback-file-key");

    const disabled = resolveMasterKeyCascade({
      disableKeychain: true,
      driver: memoryKeychain("ignored-keychain"),
      readFileKey: () => "file-key",
      writeFileKey: () => {},
      generateKey: () => "unused",
    });
    expect(disabled).toEqual({ key: "file-key", custody: "file" });
  });

  it("selects the platform-native driver for darwin, linux, and win32", () => {
    expect(platformKeychainDriver("/tmp", "darwin")?.name).toBe("macos-keychain");
    expect(platformKeychainDriver("/tmp", "linux")?.name).toBe("linux-secret-service");
    expect(platformKeychainDriver("/tmp", "win32")?.name).toBe("windows-dpapi");
  });
});
