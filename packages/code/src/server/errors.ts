export class HarnessError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "HarnessError";
  }
}

export function upstreamFailed(message: string): HarnessError {
  return new HarnessError(424, message);
}

export function unavailable(message: string): HarnessError {
  return new HarnessError(503, message);
}

export function badRequest(message: string): HarnessError {
  return new HarnessError(400, message);
}

export function notFound(message: string): HarnessError {
  return new HarnessError(404, message);
}

export function capabilityMissing(what: string): HarnessError {
  return new HarnessError(404, `This harness cannot ${what}.`, "capability_missing");
}
