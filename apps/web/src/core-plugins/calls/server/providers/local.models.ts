import { errorText } from "@tiny-agents/std";
import { logger } from "@groot/core/logger";
import { app } from "../../../../server/app-root";
import {
  ensureModelFile,
  hasModelFile,
  modelPath,
  RECOGNIZER_FILE,
  type ModelFile,
} from "../../../dictation/server/public";
import type { LocalVoiceStatus } from "../../contract";

const VOICE_REPO =
  "https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4";

function voiceFile(name: string, size: number, sha256: string): ModelFile {
  return { url: `${VOICE_REPO}/${name}`, file: `supertonic-3-${name}`, size, sha256 };
}

const VOICE_FILES = {
  durationPredictor: voiceFile(
    "duration_predictor.int8.onnx",
    3_700_147,
    "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
  ),
  textEncoder: voiceFile(
    "text_encoder.int8.onnx",
    36_416_150,
    "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
  ),
  vectorEstimator: voiceFile(
    "vector_estimator.int8.onnx",
    78_400_833,
    "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
  ),
  vocoder: voiceFile(
    "vocoder.int8.onnx",
    25_991_073,
    "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152",
  ),
  ttsJson: voiceFile(
    "tts.json",
    8_253,
    "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09",
  ),
  unicodeIndexer: voiceFile(
    "unicode_indexer.bin",
    262_144,
    "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30",
  ),
  voiceStyle: voiceFile(
    "voice.bin",
    517_168,
    "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8",
  ),
};

const DETECTOR_FILE: ModelFile = {
  url: "https://huggingface.co/handy-computer/silero-vad-v6.2-gguf/resolve/a9b2d61c20ae4ddf3644edb34969e8185a485448/silero-vad-v6.2-F32.gguf",
  file: "silero-vad-v6.2-F32.gguf",
  size: 1_241_056,
  sha256: "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6",
};

const ALL_FILES: readonly ModelFile[] = [
  DETECTOR_FILE,
  ...Object.values(VOICE_FILES),
  RECOGNIZER_FILE,
];

const DOWNLOAD_KEY = "calls.localVoiceDownload";

interface VoiceDownload {
  percent: number;
  running: boolean;
  error: string | null;
}

const currentDownload = () => app().pluginState.get(DOWNLOAD_KEY) as VoiceDownload | undefined;

export const detectorPath = () => modelPath(DETECTOR_FILE);

export function voicePaths(): Record<keyof typeof VOICE_FILES, string> {
  const path = (key: keyof typeof VOICE_FILES) => modelPath(VOICE_FILES[key]);
  return {
    durationPredictor: path("durationPredictor"),
    textEncoder: path("textEncoder"),
    vectorEstimator: path("vectorEstimator"),
    vocoder: path("vocoder"),
    ttsJson: path("ttsJson"),
    unicodeIndexer: path("unicodeIndexer"),
    voiceStyle: path("voiceStyle"),
  };
}

async function missingFiles(files: readonly ModelFile[]): Promise<ModelFile[]> {
  const present = await Promise.all(files.map(hasModelFile));
  return files.filter((_, index) => !present[index]);
}

const totalSize = (files: readonly ModelFile[]) => files.reduce((sum, { size }) => sum + size, 0);

export async function localVoiceStatus(
  files: readonly ModelFile[] = ALL_FILES,
): Promise<LocalVoiceStatus> {
  const download = currentDownload();
  if (download?.running) return { state: "downloading", percent: download.percent };
  const missing = await missingFiles(files);
  if (missing.length === 0) return { state: "ready" };
  return {
    state: "missing",
    downloadMb: Math.ceil(totalSize(missing) / 1_000_000),
    error: download?.error ?? null,
  };
}

export async function downloadLocalVoice(files: readonly ModelFile[] = ALL_FILES): Promise<void> {
  if (currentDownload()?.running) return;
  const download: VoiceDownload = { percent: 0, running: true, error: null };
  app().pluginState.set(DOWNLOAD_KEY, download);
  try {
    const missing = await missingFiles(files);
    const total = totalSize(missing);
    let done = 0;
    for (const model of missing) {
      await ensureModelFile(model, (percent) => {
        download.percent = Math.floor(((done + (model.size * percent) / 100) / total) * 100);
      });
      done += model.size;
    }
  } catch (error) {
    download.error = errorText(error).slice(0, 200);
    logger.warn({ error }, "Calls: could not download the local voice models");
  } finally {
    download.running = false;
  }
}
