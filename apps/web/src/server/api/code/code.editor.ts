import { userInfo } from "node:os";
import type { EditorSshTarget } from "../../../shared/api/code";
import { appEnv, type AppEnv } from "../../env";
import { sandboxEditorTarget } from "../sandbox/sandbox-host";

function appHost(): EditorSshTarget {
  return { host: null, user: userInfo().username, port: null, keyFile: null };
}

export function editorSshTarget(env: AppEnv = appEnv()): EditorSshTarget {
  return sandboxEditorTarget(env) ?? appHost();
}
