import { and, getTableColumns, getTableName, inArray, type SQL } from "drizzle-orm";
import type { RunResult } from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type {
  SQLiteInsertBase,
  SQLiteInsertBuilder,
  SQLiteInsertValue,
  SQLiteTable,
  SQLiteTransactionConfig,
  SQLiteUpdateBuilder,
  SQLiteUpdateSetSource,
} from "drizzle-orm/sqlite-core";
import { extractionMachine } from "../../shared/machines/extraction";
import { handoffMachine } from "../../shared/machines/handoff";
import { memoryMachine } from "../../shared/machines/memory";
import { pushSubscriptionMachine } from "../../shared/machines/push-subscription";
import { routineRunMachine } from "../../shared/machines/routine-run";
import { fixMachine, problemMachine } from "../../shared/machines/self-heal";
import { taskMachine } from "../../shared/machines/task";
import { voiceCallMachine } from "../../shared/machines/voice-call";
import type { StateMachine } from "../../shared/state-machine";
import type * as schema from "./schema";

type Tables = {
  [
    Key in keyof typeof schema as (typeof schema)[Key] extends SQLiteTable
      ? (typeof schema)[Key]["_"]["name"]
      : never
  ]: Extract<(typeof schema)[Key], SQLiteTable>;
};

type NamedLikeAState<Table extends SQLiteTable> = Extract<
  keyof Table["$inferSelect"],
  "status" | "state" | "phase" | `${string}Status`
>;

type MachineOf<Table extends SQLiteTable> = {
  [Column in NamedLikeAState<Table>]: {
    column: Column;
    machine: StateMachine<Table["$inferSelect"][Column] & string>;
  };
}[NamedLikeAState<Table>];

const STATE_MACHINES = {
  handoffs: { column: "status", machine: handoffMachine },
  jobs: null,
  memories: { column: "status", machine: memoryMachine },
  notification_log: null,
  providers: null,
  push_subscriptions: { column: "status", machine: pushSubscriptionMachine },
  routine_runs: { column: "status", machine: routineRunMachine },
  sandbox_runs: null,
  self_heal_fixes: { column: "status", machine: fixMachine },
  self_heal_problems: { column: "state", machine: problemMachine },
  tasks: { column: "status", machine: taskMachine },
  uploads: { column: "extractStatus", machine: extractionMachine },
  voice_calls: { column: "status", machine: voiceCallMachine },
} as const satisfies {
  [Name in keyof Tables as NamedLikeAState<Tables[Name]> extends never ? never : Name]: MachineOf<
    Tables[Name]
  > | null;
};

type Machines = typeof STATE_MACHINES;
type MachineTable = {
  [Name in keyof Machines]: Machines[Name] extends null ? never : Tables[Name];
}[keyof Machines];
type StateColumn<Table> = Table extends MachineTable
  ? NonNullable<Machines[Table["_"]["name"]]>["column"]
  : never;

type MovedByTransition =
  "Move this column with transition() from apps/web/src/server/db/transition.ts (ADR 0149)";

type Facts<Table extends SQLiteTable> = Omit<SQLiteUpdateSetSource<Table>, StateColumn<Table>>;

type Changes<Table extends SQLiteTable> = Facts<Table> & {
  [Column in StateColumn<Table>]?: MovedByTransition;
};

type Insert<Table extends SQLiteTable> = SQLiteInsertBase<
  Table,
  "sync",
  RunResult,
  undefined,
  false,
  "onConflictDoUpdate"
>;

type Unguarded = BetterSQLite3Database<typeof schema>;

export type Guarded<Database extends Unguarded = Unguarded> = Omit<
  Database,
  "insert" | "transaction" | "update" | "with"
> & {
  insert<Table extends SQLiteTable>(
    into: Table,
  ): Table extends MachineTable
    ? {
        values(rows: SQLiteInsertValue<Table> | SQLiteInsertValue<Table>[]): Omit<
          Insert<Table>,
          "onConflictDoUpdate"
        > & {
          onConflictDoUpdate(change: MovedByTransition): never;
        };
      }
    : SQLiteInsertBuilder<Table, "sync", RunResult>;
  update<Table extends SQLiteTable>(
    table: Table,
  ): {
    set(changes: Changes<Table>): ReturnType<SQLiteUpdateBuilder<Table, "sync", RunResult>["set"]>;
  };
  transaction<Result>(run: (tx: Guarded) => Result, config?: SQLiteTransactionConfig): Result;
};

export function transition<Table extends MachineTable>(
  db: Pick<Guarded, "update">,
  table: Table,
  to: Table["$inferSelect"][StateColumn<Table> & keyof Table["$inferSelect"]] & string,
  where: SQL | undefined,
  facts?: Facts<Table>,
): boolean {
  const { column, machine }: { column: string; machine: StateMachine<string> } =
    STATE_MACHINES[getTableName(table)];
  const current = getTableColumns<SQLiteTable>(table)[column]!;
  const { changes } = (db as Pick<Unguarded, "update">)
    .update(table)
    .set({ ...facts, [column]: to })
    .where(and(where, inArray(current, machine.sourcesOf(to))))
    .run();
  return changes > 0;
}
