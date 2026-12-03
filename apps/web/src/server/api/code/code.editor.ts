import { userInfo } from "node:os";
import { resolve } from "node:path";
import { DEFAULT_SSH_USER } from "@tiny-agents/sandbox";
import type { EditorSshTarget } from "../../../shared/api/code";
import { appEnv, type AppEnv } from "../../env";
import { sandboxHost } from "../sandbox/sandbox-host";
import { option } from "../options/options";

function remoteHost(host: string | undefined): string | null {
  if (!host) return null;
  return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1|\[::1\])$/i.test(host) ? null : host;
}

function sandboxTarget(env: AppEnv): EditorSshTarget | null {
  const host = sandboxHost(env);
  if (!host) return null;
  const port = Number(option("sandboxPort", env));
  const keyFile = env.SANDBOX_SSH_KEY_FILE;
  return {
    host: remoteHost(host),
    user: option("sandboxUser", env) ?? DEFAULT_SSH_USER,
    port: Number.isInteger(port) && port > 0 && port !== 22 ? port : null,
    keyFile: keyFile ? resolve(keyFile) : null,
  };
}

function appHost(): EditorSshTarget {
  return { host: null, user: userInfo().username, port: null, keyFile: null };
}

export function editorSshTarget(env: AppEnv = appEnv()): EditorSshTarget {
  return sandboxTarget(env) ?? appHost();
}
