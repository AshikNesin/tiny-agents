export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function truncated(text: string, max: number): string {
  return text.length > max
    ? `${text.slice(0, max)}\n… (${text.length - max} more characters)`
    : text;
}
