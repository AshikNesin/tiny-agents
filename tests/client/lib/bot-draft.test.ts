import { describe, expect, it } from "vite-plus/test";
import {
  canSaveDraft,
  draftFrom,
  draftModelId,
  draftPayload,
  draftProblem,
  fallbackModelId,
  toggleId,
} from "@/lib/bot-draft";
import type { Bot } from "../../../apps/web/src/shared/api/bots";

const bot = {
  id: "b1",
  name: "Ada",
  description: "Maths",
  systemPrompt: "Be brief.",
  modelId: "m-2",
  toolPermissions: { "tasks.add": "allow" },
  skillIds: ["s1"],
  connectionIds: ["c1"],
  browserProfile: "own",
  autoReview: true,
  autonomy: "look",
  yoloByDefault: true,
  guestIds: [7],
  browserPlace: null,
} as unknown as Bot;

describe("bot draft", () => {
  it("starts a new bot empty on the default model, else the catalog's first", () => {
    expect(fallbackModelId("m-default", [{ id: "m-1" }])).toBe("m-default");
    expect(fallbackModelId(undefined, [{ id: "m-1" }])).toBe("m-1");
    expect(fallbackModelId(undefined, [])).toBeUndefined();
    expect(draftFrom(null, "m-1")).toEqual({
      name: "",
      description: "",
      systemPrompt: "",
      modelId: "m-1",
      skillIds: [],
      connectionIds: [],
      autonomy: "prepare",
      guestIds: [],
      browserPlace: null,
    });
    expect(draftFrom(null, undefined).modelId).toBe("");
  });

  it("starts an edit from the fields the dialog shows, leaving tool permissions and YOLO out", () => {
    expect(draftFrom(bot, undefined)).toEqual({
      name: "Ada",
      description: "Maths",
      systemPrompt: "Be brief.",
      modelId: "m-2",
      skillIds: ["s1"],
      connectionIds: ["c1"],
      autonomy: "look",
      guestIds: [7],
      browserPlace: null,
    });
  });

  it("keeps a bot's own model while the catalog has it, else moves it to the default", () => {
    expect(draftModelId(bot, [{ id: "m-1" }, { id: "m-2" }], "m-1")).toBe("m-2");
    expect(draftModelId(bot, [{ id: "m-1" }], "m-1")).toBe("m-1");
    expect(draftModelId(bot, [], "m-1")).toBe("m-2");
    expect(draftModelId(null, [{ id: "m-1" }], "m-1")).toBe("m-1");
    expect(draftModelId(null, [], undefined)).toBe("");
  });

  it("needs a name and a model before it can be saved", () => {
    expect(draftProblem(draftFrom(null, "m-1"))).toBe("A name is required");
    expect(draftProblem({ ...draftFrom(null, "m-1"), name: "  " })).toBeDefined();
    expect(draftProblem({ ...draftFrom(null, undefined), name: "Ada" })).toBe(
      "Add a model in Settings → Models first",
    );
    expect(canSaveDraft({ ...draftFrom(null, "m-1"), name: "Ada" })).toBe(true);
  });

  it("trims the name and description in the payload and keeps the rest as edited", () => {
    const payload = draftPayload({
      ...draftFrom(bot, undefined),
      name: " Ada ",
      description: " x ",
    });
    expect(payload.name).toBe("Ada");
    expect(payload.description).toBe("x");
    expect(payload).not.toHaveProperty("toolPermissions");
    expect(payload).not.toHaveProperty("yoloByDefault");
    expect(payload.autonomy).toBe("look");
  });

  it("toggles an id in and out of a selection without duplicates", () => {
    expect(toggleId(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "b", true)).toEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "a", false)).toEqual(["b"]);
  });
});
