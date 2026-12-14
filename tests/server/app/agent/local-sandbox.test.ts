import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  installStackCommand,
  STACK_VERSION,
} from "../../../../packages/browser-sdk/src/sandbox/vm-setup";
import {
  COMPUTER_PACKAGES,
  COMPUTER_STACK_VERSION,
} from "../../../../packages/computer-sdk/src/vm-setup";

const dir = join(import.meta.dirname, "../../../../docker/sandbox");
const dockerfile = readFileSync(join(dir, "Dockerfile"), "utf8");
const words = new Set(dockerfile.split(/[\s\\]+/));

describe("the local sandbox image", () => {
  it("preinstalls the computer stack", () => {
    const missing = COMPUTER_PACKAGES.filter((name) => !words.has(name));
    expect(missing).toEqual([]);
  });

  it("preinstalls the browser stack's apt packages", () => {
    const install = /apt-get install -y -qq --no-install-recommends ([^\n]+)/.exec(
      installStackCommand(),
    );
    const packages = install![1]!.split(/\s+/).filter((p) => /^[a-z0-9][a-z0-9+.-]+$/.test(p));
    expect(packages.length).toBeGreaterThan(3);
    expect(packages.filter((name) => !words.has(name))).toEqual([]);
    expect(dockerfile).toContain("google-chrome-stable_current_amd64.deb");
  });

  it("turns off Chrome's password manager on the VM and in the image", () => {
    const dirs = ["/etc/opt/chrome/policies/managed", "/etc/chromium/policies/managed"];
    const policy = JSON.parse(readFileSync(join(dir, "chrome-policy.json"), "utf8"));
    expect(policy).toEqual({ PasswordManagerEnabled: false });
    for (const path of dirs) {
      expect(dockerfile).toContain(`COPY chrome-policy.json ${path}/tiny-agents.json`);
      expect(installStackCommand()).toContain(`sudo -n tee ${path}/tiny-agents.json`);
    }
    expect(installStackCommand()).toContain(`'{"PasswordManagerEnabled":false}'`);
  });

  it("leaves the install markers the app checks", () => {
    expect(dockerfile).toContain(`ARG BROWSER_STACK_VERSION=${STACK_VERSION}`);
    expect(dockerfile).toContain(`ARG COMPUTER_STACK_VERSION=${COMPUTER_STACK_VERSION}`);
  });

  it("installs gh and codex at build time and again on start when missing", () => {
    expect(dockerfile).toContain('/usr/local/lib/tiny-agents/install-clis "$CODEX_VERSION"');
    const install = readFileSync(join(dir, "install-clis.sh"), "utf8");
    expect(install).toMatch(/for tool in gh codex; do\n\s+if have "\$tool"/);
    expect(install).toContain("https://cli.github.com/packages");
    expect(install).toContain("github.com/openai/codex/releases/latest/download");
    const entrypoint = readFileSync(join(dir, "entrypoint.sh"), "utf8");
    expect(entrypoint).toMatch(/SANDBOX_CLIS:-1\}" != 0/);
    expect(entrypoint).toMatch(/install-clis [^\n]*&$/m);
    expect(entrypoint.indexOf("install-clis")).toBeLessThan(
      entrypoint.indexOf("exec /usr/sbin/sshd"),
    );
  });

  it("serves the user the app dials, by key only, on loopback only", () => {
    const sshd = readFileSync(join(dir, "sshd_config"), "utf8");
    expect(sshd).toMatch(/^AllowUsers exedev$/m);
    expect(sshd).toMatch(/^PasswordAuthentication no$/m);
    expect(sshd).toMatch(/^AllowTcpForwarding (local|yes)$/m);
    const compose = readFileSync(join(dir, "compose.yml"), "utf8");
    expect(compose).toContain('"127.0.0.1:${SANDBOX_LOCAL_PORT:-2222}:22"');
  });
});
