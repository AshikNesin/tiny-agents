export interface PollOptions<T> {
  first: T;
  next(previous: T): Promise<T>;
  done(value: T): boolean;
  timedOut(value: T): Error;
  timeoutMs: number;
  pollMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function singleFlight<T>(prepare: () => Promise<T>): () => Promise<T> {
  let preparing: Promise<T> | undefined;
  return () =>
    (preparing ??= prepare().finally(() => {
      preparing = undefined;
    }));
}

export async function pollUntil<T>(options: PollOptions<T>): Promise<T> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? pause;
  const deadline = now() + options.timeoutMs;
  let value = options.first;
  while (!options.done(value)) {
    if (now() >= deadline) throw options.timedOut(value);
    await sleep(options.pollMs);
    value = await options.next(value);
  }
  return value;
}
