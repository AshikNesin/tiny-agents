import { app } from "../../../server/app-root";
import { option } from "../../../server/api/options/options";
import { DEFAULT_SPEECH_LANGUAGE, speechLanguage, type SpeechLanguage } from "./tinyasr.catalog";
import { openRecognizer, type LiveRecognition } from "./tinyasr";

export const DICTATION_SAMPLE_RATE = 16_000;

export type DictationStream = LiveRecognition;

export interface DictationEngine {
  open(onDownload: (percent: number) => void): Promise<DictationStream>;
}

export function dictationEngine(): DictationEngine {
  return (app().dictationEngine ??= { open: openTinyAsrStream });
}

export function dictationLanguage(): SpeechLanguage {
  return (
    speechLanguage(option("voiceInputLanguage") ?? DEFAULT_SPEECH_LANGUAGE) ??
    speechLanguage(DEFAULT_SPEECH_LANGUAGE)!
  );
}

async function openTinyAsrStream(onDownload: (percent: number) => void): Promise<DictationStream> {
  const recognizer = await openRecognizer(dictationLanguage(), onDownload);
  onDownload(100);
  return recognizer.listen();
}
