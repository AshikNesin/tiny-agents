import { spawnSync } from "node:child_process";
import net from "node:net";
import process from "node:process";

const VERIFY = ".agents/skills/verify-tiny-agents";
const args = process.argv.slice(2);
const at = args.indexOf("--viewport");
const viewport = at === -1 ? "phone" : args[at + 1];
const prod = args.includes("--prod");

const free = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });

async function freePair() {
  for (let port = 3700; port < 3900; port += 10) {
    if ((await free(port)) && (await free(port + 1))) return port;
  }
  throw new Error("no free port pair between 3700 and 3900 for the layout scan");
}

const run = `layout-${viewport}-${Date.now().toString(36)}`;
const verify = (...rest) =>
  spawnSync(process.execPath, [`${VERIFY}/scripts/ta-verify.mjs`, ...rest, "--run", run], {
    stdio: "inherit",
    env: { ...process.env, LAYOUT_VIEWPORT: viewport },
  }).status;

const started = performance.now();
const port = await freePair();
let status = verify("up", "--port", String(port), ...(prod ? ["--prod"] : []));
if (status === 0) status = verify("drive", `${VERIFY}/journeys/layout.mjs`);
const down = verify("down");
const seconds = ((performance.now() - started) / 1000).toFixed(0);
console.log(
  `layout scan at ${viewport} width: ${status === 0 ? "clean" : "failed"} in ${seconds}s`,
);
process.exit(status === 0 && down === 0 ? 0 : 1);
