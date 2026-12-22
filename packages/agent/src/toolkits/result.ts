import type { ToolExecutionResult } from "@earendil-works/pi-durable";

type Details = NonNullable<ToolExecutionResult["details"]>;

const withDetails = (details: Details | undefined) => (details === undefined ? {} : { details });

export const ok = (text: string, details?: Details): ToolExecutionResult => ({
  output: [{ type: "text", text }],
  ...withDetails(details),
});

export const fail = (text: string, details?: Details): ToolExecutionResult => ({
  output: [{ type: "text", text }],
  isError: true,
  ...withDetails(details),
});
