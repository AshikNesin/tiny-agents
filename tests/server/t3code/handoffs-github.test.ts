import { describe, expect, it } from "vite-plus/test";
import type { SandboxConnection } from "@tiny-agents/sandbox";
import { sandboxPullReader } from "../../../apps/web/src/core-plugins/t3code/server/handoffs.github";
import { GitHubUnreadable } from "../../../apps/web/src/core-plugins/t3code/server/handoffs.verify";

const PR = "https://github.com/acme/shop/pull/12";

const VIEW = {
  autoMergeRequest: null,
  headRefOid: "0933eeef327840c2f0252f184555f1c0f7937c08",
  isDraft: false,
  mergedAt: null,
  state: "OPEN",
  statusCheckRollup: [
    { __typename: "StatusContext", state: "SUCCESS", status: null, conclusion: null },
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "NEUTRAL" },
  ],
};

function sandbox(answer: { stdout?: unknown; stderr?: string; exitCode?: number } = {}) {
  const ran: string[] = [];
  const connection = {
    host: "sandbox",
    async exec(command: string) {
      ran.push(command);
      return {
        stdout: Buffer.from(
          typeof answer.stdout === "string" ? answer.stdout : JSON.stringify(answer.stdout ?? VIEW),
        ),
        stderr: answer.stderr ?? "",
        exitCode: answer.exitCode ?? 0,
        truncated: false,
      };
    },
  } as unknown as SandboxConnection;
  return { connection, ran };
}

const read = (connection: SandboxConnection | undefined) =>
  sandboxPullReader(() => connection).read(PR);

describe("reading a pull request with gh in the sandbox", () => {
  it("runs gh pr view for the URL and reads state, head and green CI", async () => {
    const { connection, ran } = sandbox();
    expect(await read(connection)).toEqual({
      url: PR,
      state: "open",
      headSha: "0933eeef327840c2f0252f184555f1c0f7937c08",
      ci: "green",
      autoMerge: false,
    });
    expect(ran).toEqual([
      "gh pr view 'https://github.com/acme/shop/pull/12' --json state,isDraft,mergedAt,headRefOid,statusCheckRollup,autoMergeRequest",
    ]);
  });

  it("reads one failed check as red, a running one as pending, and none as none", async () => {
    const red = sandbox({
      stdout: {
        ...VIEW,
        statusCheckRollup: [
          { __typename: "CheckRun", status: "IN_PROGRESS", conclusion: "" },
          { __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" },
        ],
      },
    });
    expect((await read(red.connection)).ci).toBe("red");

    const pending = sandbox({
      stdout: {
        ...VIEW,
        statusCheckRollup: [
          { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
          { __typename: "StatusContext", state: "PENDING" },
        ],
      },
    });
    expect((await read(pending.connection)).ci).toBe("pending");

    const none = sandbox({ stdout: { ...VIEW, statusCheckRollup: [] } });
    expect((await read(none.connection)).ci).toBe("none");
  });

  it("reads merged, draft and armed auto-merge", async () => {
    const merged = sandbox({
      stdout: { ...VIEW, state: "MERGED", mergedAt: "2026-12-17T09:19:18Z" },
    });
    expect((await read(merged.connection)).state).toBe("merged");

    const draft = sandbox({
      stdout: { ...VIEW, isDraft: true, autoMergeRequest: { mergeMethod: "SQUASH" } },
    });
    expect(await read(draft.connection)).toMatchObject({ state: "draft", autoMerge: true });
  });

  it("says why when there is no sandbox, gh fails or the URL is not a GitHub pull request", async () => {
    await expect(read(undefined)).rejects.toThrow(
      new GitHubUnreadable("no sandbox is set up to run gh"),
    );

    const signedOut = sandbox({ exitCode: 4, stderr: "gh auth login required\nmore\n" });
    await expect(read(signedOut.connection)).rejects.toThrow(
      "gh failed on https://github.com/acme/shop/pull/12: gh auth login required",
    );

    const garbled = sandbox({ stdout: "not json" });
    await expect(read(garbled.connection)).rejects.toThrow(
      "gh gave an unexpected answer for https://github.com/acme/shop/pull/12",
    );

    const { connection, ran } = sandbox();
    await expect(
      sandboxPullReader(() => connection).read("https://evil.test/pull/1; rm -rf /"),
    ).rejects.toThrow("https://evil.test/pull/1; rm -rf / is not a GitHub pull request");
    expect(ran).toEqual([]);
  });
});
