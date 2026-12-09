import { availableParallelism, totalmem } from "node:os";

const GIB = 1024 ** 3;

export function parallelism(perCpu, gibEach, cpus = availableParallelism(), memory = totalmem()) {
  return Math.max(1, Math.min(cpus * perCpu, Math.floor(memory / (gibEach * GIB))));
}
