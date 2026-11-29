import { beforeEach, describe, expect, it } from "vite-plus/test";
import { client } from "@/lib/endpoint-client";
import { endpoint } from "../../../apps/web/src/shared/api/endpoint";
import { fakeApi } from "../fakes/api";

const things = client({
  rename: endpoint<{ id: string }, { name: string }>()("patch", "/things/:id"),
  remove: endpoint<{ deleted: true }, undefined, { moveTo?: string }>()("delete", "/things/:id"),
});

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

describe("client(endpoints)", () => {
  it("sends the headers a call names", async () => {
    api.patch("/things/:id", ({ params }) => ({ id: params.id }));
    await things.rename({
      params: { id: "t1" },
      body: { name: "n" },
      headers: { "If-Match": "3" },
    });
    expect(api.sent("PATCH", "/things/t1")[0]!.headers.get("If-Match")).toBe("3");
  });

  it("sends a write's query in its url", async () => {
    api.delete("/things/:id", () => ({ deleted: true }));
    await expect(
      things.remove({ params: { id: "t1" }, query: { moveTo: "t 2" } }),
    ).resolves.toEqual({ deleted: true });
    expect(api.sent("DELETE", "/things/t1")[0]!.query.get("moveTo")).toBe("t 2");
  });
});
