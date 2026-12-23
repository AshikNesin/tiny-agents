import { beforeEach, describe, expect, it } from "vite-plus/test";
import { artifactsApi } from "../../../apps/web/src/core-plugins/artifacts/web/artifacts-api";
import type {
  ArtifactDetail,
  ArtifactVersion,
} from "../../../apps/web/src/core-plugins/artifacts/contract";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";

function detail(botId: string, id: string): ArtifactDetail {
  return {
    id,
    botId,
    slug: "notes",
    title: "Notes",
    name: "notes.md",
    kind: "markdown",
    language: null,
    headSeq: 2,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    versions: [],
  };
}

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

describe("artifactsApi", () => {
  it("fills and encodes each path param of the artifact's path", async () => {
    api.get("/bots/:id/artifacts/:artifactId", ({ params }) =>
      detail(params.id!, params.artifactId!),
    );
    await expect(
      artifactsApi.detail({ params: { id: "bot 1", artifactId: "a/1" } }),
    ).resolves.toMatchObject({ botId: "bot 1", id: "a/1" });
    expect(api.requests.map((request) => request.path)).toEqual(["/bots/bot%201/artifacts/a%2F1"]);
  });

  it("reads a version by its number", async () => {
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", ({ params }): ArtifactVersion => ({
      seq: Number(params.seq),
      op: "edit",
      title: "Notes",
      content: "# Notes",
      createdAt: FIXED_NOW,
    }));
    await expect(
      artifactsApi.version({ params: { id: "b1", artifactId: "a1", seq: 2 } }),
    ).resolves.toMatchObject({ seq: 2, content: "# Notes" });
  });

  it("restores with the version in the body", async () => {
    api.post("/bots/:id/artifacts/:artifactId/restore", ({ params }) =>
      detail(params.id!, params.artifactId!),
    );
    await artifactsApi.restore({ params: { id: "b1", artifactId: "a1" }, body: { seq: 1 } });
    expect(api.sent("POST", "/bots/b1/artifacts/a1/restore")[0]!.body).toEqual({ seq: 1 });
  });
});
