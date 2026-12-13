import { describe, expect, it } from "vite-plus/test";
import { codeCheckpoints, db } from "../../../apps/web/src/server/db";
import {
  createCodeHub,
  holdSendLock,
  type SendLock,
} from "../../../apps/web/src/server/api/code/code.hub";
import { takeCheckpoint } from "../../../apps/web/src/server/api/code/code.checkpoints";
import { everyInterleaving, type Park } from "./explore";

const thread = { id: "fake:thread-1", branch: "agent/login", worktree: "/work/login" };

type Taker = { name: string; reason: "turn" | "before_revert"; locked: boolean };

function gitPort(name: string, park: Park) {
  let made = 0;
  return {
    async checkpoint() {
      await park(`${name}: git commit-tree`);
      made += 1;
      return `${name}-${made}`;
    },
    async headSha() {
      await park(`${name}: git rev-parse HEAD`);
      return "head";
    },
    async changedPaths() {
      await park(`${name}: git diff --name-only`);
      return ["src/login.ts"];
    },
  };
}

const lockNotHeld = {} as SendLock;

function explore(takers: Taker[]) {
  return everyInterleaving(
    async () => {
      db.delete(codeCheckpoints).run();
      db.insert(codeCheckpoints)
        .values({ threadId: thread.id, seq: 0, sha: "start", headSha: "head", reason: "start" })
        .run();
    },
    async (park) => {
      const hub = createCodeHub({ instances: [] });
      const take = (taker: Taker) => {
        const ws = gitPort(taker.name, park);
        const work = (lock: SendLock) => takeCheckpoint(lock, ws, thread, taker.reason);
        return taker.locked ? holdSendLock(hub, thread.id, work) : work(lockNotHeld);
      };
      const taken = Promise.all(takers.map(take));
      return {
        done: taken,
        check: async () => {
          const rows = await taken;
          const stored = db.select().from(codeCheckpoints).all();
          expect(rows.every(Boolean), "a checkpoint was silently dropped").toBe(true);
          expect(stored.map((r) => r.reason).sort()).toEqual(
            ["start", ...takers.map((t) => t.reason)].sort(),
          );
        },
      };
    },
  );
}

describe("checkpoints taken while a turn ends, a revert and a rewind race", () => {
  it("keeps every checkpoint, because the send lock leaves the git calls one order to finish in", async () => {
    const result = await explore([
      { name: "turn end", reason: "turn", locked: true },
      { name: "revert", reason: "before_revert", locked: true },
      { name: "rewind", reason: "before_revert", locked: true },
    ]);

    expect(result.failure).toBeUndefined();
    expect(result.schedules).toBe(1);
  });

  it("finds the dropped checkpoint of b2c119d's parent, where the turn end skipped the send lock", async () => {
    const result = await explore([
      { name: "turn end", reason: "turn", locked: false },
      { name: "revert", reason: "before_revert", locked: true },
    ]);

    expect(result.failure?.schedule).toEqual([
      "turn end: git commit-tree",
      "revert: git commit-tree",
      "turn end: git rev-parse HEAD",
      "revert: git rev-parse HEAD",
      "turn end: git diff --name-only",
    ]);
  });
});
