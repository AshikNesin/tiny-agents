import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface CollectedRequest {
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface FakeCollector {
  url: string;
  requests: CollectedRequest[];
  status: number;
  close(): Promise<void>;
}

export async function startFakeCollector(): Promise<FakeCollector> {
  const requests: CollectedRequest[] = [];
  const collector: FakeCollector = {
    url: "",
    requests,
    status: 200,
    close: () => closeServer(server),
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({
        path: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks),
      });
      const json = request.headers["content-type"] === "application/json";
      response.writeHead(collector.status, {
        "content-type": json ? "application/json" : "application/x-protobuf",
      });
      response.end(collector.status === 200 ? (json ? "{}" : "") : "nope");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  collector.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return collector;
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(() => resolve()));
}

export async function closedPortUrl(): Promise<string> {
  const collector = await startFakeCollector();
  await collector.close();
  return collector.url;
}

interface JsonLogRecord {
  body?: { stringValue?: string };
  severityText?: string;
  severityNumber?: number;
  attributes?: { key: string; value: Record<string, unknown> }[];
}

interface JsonLogsPayload {
  resourceLogs: {
    resource: { attributes: { key: string; value: Record<string, unknown> }[] };
    scopeLogs: { logRecords: JsonLogRecord[] }[];
  }[];
}

export function jsonLogs(requests: CollectedRequest[]) {
  return requests.flatMap((request) => {
    const payload = JSON.parse(request.body.toString("utf8")) as JsonLogsPayload;
    return payload.resourceLogs.flatMap((resourceLog) => {
      const resource = Object.fromEntries(
        resourceLog.resource.attributes.map((a) => [a.key, Object.values(a.value)[0]]),
      );
      return resourceLog.scopeLogs.flatMap((scope) =>
        scope.logRecords.map((record) => ({
          resource,
          body: record.body?.stringValue,
          severityText: record.severityText,
          severityNumber: record.severityNumber,
          attributes: Object.fromEntries(
            (record.attributes ?? []).map((a) => [a.key, Object.values(a.value)[0]]),
          ),
        })),
      );
    });
  });
}
