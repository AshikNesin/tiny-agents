import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { fetchJson } from "../../../../packages/sandbox-sdk/src/http-json";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function server(answer: (req: IncomingMessage, res: ServerResponse) => void) {
  const http = createServer(answer);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => http.closeAllConnections());
  cleanups.push(() => http.close());
  return `http://127.0.0.1:${(http.address() as { port: number }).port}`;
}

class BoxError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const call = (url: string, timeoutMs = 1000) =>
  fetchJson({
    fetch,
    url,
    init: { method: "POST", body: "ls" },
    timeoutMs,
    service: "Box",
    what: "ls",
    schema: z.object({ names: z.array(z.string()) }),
    failure: (status, text) => new BoxError(status, `Box ls answered ${status}: ${text}`),
  });

describe("one HTTP JSON call for the cloud machines", () => {
  it("reads the answer through its schema", async () => {
    const url = await server((_req, res) => res.end('{"names":["a","b"]}'));

    await expect(call(url)).resolves.toEqual({ names: ["a", "b"] });
  });

  it("says which service did not answer, and what, within how many seconds", async () => {
    const url = await server(() => {});

    await expect(call(url, 100)).rejects.toThrow("Box did not answer ls within 0.1 seconds.");
  });

  it("hands a refusal's status and body to the service's own error", async () => {
    const url = await server((_req, res) => {
      res.writeHead(403);
      res.end("not allowed");
    });

    const refused = call(url);

    await expect(refused).rejects.toBeInstanceOf(BoxError);
    await expect(refused).rejects.toMatchObject({
      status: 403,
      message: "Box ls answered 403: not allowed",
    });
  });

  it("names the service when its answer does not fit the shape", async () => {
    const url = await server((_req, res) => res.end('{"names":"a"}'));

    await expect(call(url)).rejects.toThrow("Box's answer to ls does not fit its shape:");
  });
});
