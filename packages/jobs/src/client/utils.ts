export function formatJobId(id: string): string {
  return id.length > 8 ? id.substring(0, 6) : id;
}

export function parseJobData(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("Job data is not valid JSON.");
  }
}
