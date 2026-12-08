export type Park = (label: string) => Promise<void>;

export interface Run {
  done: Promise<unknown>;
  check: () => void | Promise<void>;
}

export interface Exploration {
  schedules: number;
  failure?: { schedule: string[]; error: unknown };
}

interface Parked {
  label: string;
  release: () => void;
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

async function runOnce(
  prefix: number[],
  scenario: (park: Park) => Promise<Run>,
): Promise<{
  choices: Array<{ at: number; of: number }>;
  schedule: string[];
  failed?: { error: unknown };
}> {
  const parked: Parked[] = [];
  const park: Park = (label) =>
    new Promise<void>((release) => {
      parked.push({ label, release });
    });
  const run = await scenario(park);
  const done = { settled: false };
  void run.done.then(
    () => (done.settled = true),
    () => (done.settled = true),
  );
  const settle = async () => {
    for (let quiet = 0; quiet < 3 || (parked.length === 0 && !done.settled); quiet++) {
      const before = parked.length;
      await turn();
      if (parked.length !== before) quiet = -1;
    }
  };
  const choices: Array<{ at: number; of: number }> = [];
  const schedule: string[] = [];
  await settle();
  while (parked.length > 0) {
    const at = prefix[choices.length] ?? 0;
    choices.push({ at, of: parked.length });
    const [next] = parked.splice(at, 1);
    schedule.push(next!.label);
    next!.release();
    await settle();
  }
  try {
    await run.done;
    await run.check();
    return { choices, schedule };
  } catch (error) {
    return { choices, schedule, failed: { error } };
  }
}

function nextPrefix(choices: Array<{ at: number; of: number }>): number[] | undefined {
  for (let i = choices.length - 1; i >= 0; i--) {
    const { at, of } = choices[i]!;
    if (at + 1 < of) return [...choices.slice(0, i).map((c) => c.at), at + 1];
  }
  return undefined;
}

export async function everyInterleaving(
  reset: () => Promise<void>,
  scenario: (park: Park) => Promise<Run>,
): Promise<Exploration> {
  let prefix: number[] | undefined = [];
  let schedules = 0;
  while (prefix) {
    await reset();
    const result = await runOnce(prefix, scenario);
    schedules += 1;
    if (result.failed) {
      return { schedules, failure: { schedule: result.schedule, error: result.failed.error } };
    }
    prefix = nextPrefix(result.choices);
  }
  return { schedules };
}
