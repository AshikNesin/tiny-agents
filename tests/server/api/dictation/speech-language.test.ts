import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { like } from "drizzle-orm";
import { db, kv } from "../../../../apps/web/src/server/db";
import { dictationLanguage } from "../../../../apps/web/src/core-plugins/dictation/server/dictation.engine";
import { speechLanguage } from "../../../../apps/web/src/core-plugins/dictation/server/public";
import type { OptionsData } from "../../../../apps/web/src/shared/api/options";
import { api, createTestApp } from "../../helpers";
import { authToken } from "../../fixtures";

const app = createTestApp();
let token: string;

beforeAll(async () => {
  token = await authToken("speech-language@example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
  db.delete(kv).where(like(kv.key, "OPTION:%")).run();
});

const save = (value: string) =>
  api<OptionsData>(app, "/api/v1/options/voiceInputLanguage", {
    method: "PUT",
    token,
    json: { value },
  });

const packOf = (language: string) => speechLanguage(language)?.pack.file;

describe("the language Voice input hears", () => {
  it("is found in the pack that recognizes it, by its code or its plain language", () => {
    expect(speechLanguage("en")?.code).toBe("en");
    expect(packOf("EN")).toBe("tinyasr-en-ru-uk.tzf.gz");
    expect(packOf("es")).toBe("tinyasr-en-es-it-pt.tzf.gz");
    expect(speechLanguage("zh")?.code).toBe("zh-Hans");
    expect(speechLanguage("uz-cyrl")?.code).toBe("uz-Cyrl");
    expect(speechLanguage("bn")?.code).toBe("bn");
    expect(packOf("bn")).toBe("tinyasr-gu-bn-pa-si-or-as.tzf.gz");
    expect(speechLanguage("tlh")).toBeUndefined();
    expect(speechLanguage(" ")).toBeUndefined();
    expect(speechLanguage("de")?.files.map(({ file }) => file)).toEqual([
      "tinyasr-c2e03f2-relaxed.wasm",
      "tinyasr-silero_vad.onnx.gz",
      "tinyasr-fr-de.tzf.gz",
    ]);
  });

  it("is English until the owner picks another in Settings, or the env sets one", async () => {
    expect(dictationLanguage().code).toBe("en");

    const saved = await save("de");
    expect(saved.status).toBe(200);
    expect(dictationLanguage().code).toBe("de");

    vi.stubEnv("VOICE_INPUT_LANGUAGE", "hi");
    expect(dictationLanguage().code).toBe("hi");
  });

  it("refuses a language no pack knows", async () => {
    const res = await save("klingon");
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('\\"klingon\\" is not a language voice input knows');
    expect(dictationLanguage().code).toBe("en");
  });
});
