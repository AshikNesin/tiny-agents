import { writeFileSync } from "node:fs";
import path from "node:path";
import {
  builtInHostImports,
  PLUGIN_HOSTS,
  pluginHostKeysSource,
  pluginHostSource,
} from "../apps/web/src/server/api/owner-plugins/owner-plugins.host";

const src = path.resolve("apps/web/src");

for (const host of PLUGIN_HOSTS) {
  const keys = await builtInHostImports(src, host);
  writeFileSync(path.join(src, host.file), pluginHostSource(host, keys));
  if (host.keysFile !== null) {
    writeFileSync(path.join(src, host.keysFile), pluginHostKeysSource(host, keys));
  }
  console.log(`${host.file}: ${keys.length} modules`);
}
