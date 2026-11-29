type Outcome<T> = { items: T[] } | { error: unknown };

interface LatestList<T> {
  load(fetch: () => Promise<T[]>): Promise<T[]>;
  patch(apply: (item: T) => T): void;
}

export function latestList<T>(onLanded: (items: T[]) => void): LatestList<T> {
  let newest = 0;
  let seq = 0;
  let patches: Array<{ seq: number; apply: (item: T) => T }> = [];
  let outcome: Outcome<T> | undefined;
  let waiters: Array<(settled: Outcome<T>) => void> = [];

  const rebase = (items: T[], since: number) => {
    patches = patches.filter((patch) => patch.seq > since);
    if (patches.length === 0) return items;
    return items.map((item) => patches.reduce((next, patch) => patch.apply(next), item));
  };

  const settle = (settled: Outcome<T>) => {
    outcome = settled;
    const waiting = waiters;
    waiters = [];
    for (const waiter of waiting) waiter(settled);
  };

  const newestOutcome = () =>
    new Promise<T[]>((resolve, reject) => {
      const deliver = (settled: Outcome<T>) =>
        "error" in settled ? reject(settled.error) : resolve(settled.items);
      if (outcome !== undefined) deliver(outcome);
      else waiters.push(deliver);
    });

  return {
    async load(fetch) {
      const request = ++newest;
      const since = seq;
      outcome = undefined;
      let landed: Outcome<T>;
      try {
        landed = { items: await fetch() };
      } catch (error) {
        landed = { error };
      }
      if (request !== newest) return newestOutcome();
      if ("items" in landed) {
        const items = rebase(landed.items, since);
        onLanded(items);
        settle({ items });
        return items;
      }
      settle(landed);
      throw landed.error;
    },

    patch(apply) {
      patches.push({ seq: ++seq, apply });
    },
  };
}
