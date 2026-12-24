import { beforeEach, describe, expect, expectTypeOf, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { bots, db, handoffs, tasks, transition } from "../../../apps/web/src/server/db";
import type { TaskStatus } from "../../../apps/web/src/shared/machines/task";
import type { HandoffStatus } from "../../../apps/web/src/shared/machines/handoff";
import { resetAppTables } from "../fixtures";

beforeEach(resetAppTables);

async function handoffIn(status: HandoffStatus): Promise<string> {
  const [bot] = await db
    .insert(bots)
    .values({ name: "Bot", modelId: "m1", conversationId: "1" })
    .returning();
  const [row] = await db
    .insert(handoffs)
    .values({
      botId: bot!.id,
      conversationId: "1",
      idempotencyKey: "one",
      title: "Fix login",
      brief: "Fix login",
      status,
    })
    .returning();
  return row!.id;
}

const handoff = (id: string) => db.query.handoffs.findFirst({ where: eq(handoffs.id, id) });

describe("transition", () => {
  it("lets one of two moves that both read the same state win", async () => {
    const id = await handoffIn("running");
    let bothRead: () => void;
    const read = new Promise<void>((resolve) => (bothRead = resolve));
    let readers = 0;
    const move = async (to: "done" | "failed") => {
      const seen = await handoff(id);
      if (++readers === 2) bothRead();
      await read;
      return { seen: seen!.status, to, won: transition(db, handoffs, to, eq(handoffs.id, id)) };
    };

    const [first, second] = await Promise.all([move("done"), move("failed")]);

    expect([first.seen, second.seen]).toEqual(["running", "running"]);
    expect([first.won, second.won].filter(Boolean)).toHaveLength(1);
    expect((await handoff(id))!.status).toBe(first.won ? "done" : "failed");
  });

  it("refuses a jump the machine does not have, and writes none of its facts", async () => {
    const id = await handoffIn("stopped");

    const moved = transition(db, handoffs, "done", eq(handoffs.id, id), { summary: "Too late" });

    expect(moved).toBe(false);
    expect(await handoff(id)).toMatchObject({ status: "stopped", summary: null });
  });

  it("moves only the rows the caller names, with their facts", async () => {
    const [mine, other] = await db
      .insert(tasks)
      .values([{ title: "Mine" }, { title: "Other" }])
      .returning();

    expect(transition(db, tasks, "done", eq(tasks.id, mine!.id), { result: "Shipped" })).toBe(true);

    const rows = await db.select().from(tasks);
    expect(rows.find((row) => row.id === mine!.id)).toMatchObject({
      status: "done",
      result: "Shipped",
    });
    expect(rows.find((row) => row.id === other!.id)).toMatchObject({
      status: "todo",
      result: null,
    });
  });
});

describe("a status written past transition", () => {
  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
  type SetTask = Parameters<ReturnType<typeof db.update<typeof tasks>>["set"]>[0];
  type InsertTask = ReturnType<ReturnType<typeof db.insert<typeof tasks>>["values"]>;

  it("does not compile as a literal, a patch or a SQL expression", () => {
    expectTypeOf<{ title: string }>().toExtend<SetTask>();
    expectTypeOf<{ status: "done" }>().not.toExtend<SetTask>();
    expectTypeOf<{ title: string; status?: TaskStatus }>().not.toExtend<SetTask>();
    expectTypeOf<{ status: ReturnType<typeof eq> }>().not.toExtend<SetTask>();
  });

  it("does not compile in a transaction or an upsert", () => {
    expectTypeOf<Tx["update"]>().toEqualTypeOf<(typeof db)["update"]>();
    expectTypeOf<{ target: typeof tasks.id; set: { status: "done" } }>().not.toExtend<
      Parameters<InsertTask["onConflictDoUpdate"]>[0]
    >();
  });
});
