const SPEECH_PACKS = [
  { name: "en-ru-uk", languages: ["en", "ru", "uk"] },
  { name: "en-es-it-pt", languages: ["es", "it", "pt"] },
  { name: "uz", languages: ["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"] },
  { name: "fa", languages: ["fa"] },
  { name: "en-km", languages: ["km"] },
  {
    name: "ar",
    languages: [
      "ar",
      "ar-EG",
      "ar-Levantine",
      "ar-Gulf",
      "ar-IQ",
      "ar-MA",
      "ar-DZ",
      "ar-TN",
      "ar-LY",
      "ar-SD",
      "ar-YE",
      "ar-MR",
    ],
  },
  { name: "id-ms", languages: ["id", "ms"] },
  { name: "fr-de", languages: ["fr", "de"] },
  { name: "zh", languages: ["zh-Hans", "zh-Hant"] },
  { name: "tr-az", languages: ["tr", "az"] },
  { name: "hi-mr-ur", languages: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"] },
  { name: "pl-cs-sk", languages: ["pl", "cs", "sk"] },
  { name: "bg-sr-hr-bs-sl-mk", languages: ["bg", "sr", "sr_latn", "hr", "bs", "sl", "mk"] },
  { name: "ko", languages: ["ko"] },
  { name: "vi", languages: ["vi"] },
  {
    name: "nl-sv-no-da-is-af",
    languages: ["nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af"],
  },
  { name: "ja", languages: ["ja", "ja-Hira", "ja-Kana"] },
  { name: "he", languages: ["he"] },
  { name: "kk-ky", languages: ["kk", "ky"] },
  { name: "th-lo", languages: ["th", "lo"] },
  { name: "my", languages: ["my"] },
  { name: "gu-bn-pa-si-or-as", languages: ["gu", "bn", "pa", "si", "or", "as"] },
  { name: "ta-te-kn-ml", languages: ["ta", "te", "kn", "ml"] },
  { name: "hu-fi-et", languages: ["hu", "fi", "et"] },
  { name: "ro-sq", languages: ["ro", "sq"] },
  { name: "el", languages: ["el"] },
  { name: "ka-hy", languages: ["ka", "hy"] },
  { name: "yue", languages: ["yue"] },
  { name: "lt-lv", languages: ["lt", "lv"] },
  { name: "ku", languages: ["ku-Kurmanji", "ku-Sorani"] },
  { name: "tt-ba", languages: ["tt", "ba"] },
  { name: "mn", languages: ["mn"] },
  { name: "tg", languages: ["tg"] },
  { name: "tk", languages: ["tk"] },
  { name: "am", languages: ["am"] },
  { name: "be", languages: ["be"] },
] as const;

export type SpeechPackName = (typeof SPEECH_PACKS)[number]["name"];

export interface SpeechLanguageCode {
  readonly code: string;
  readonly pack: SpeechPackName;
}

const base = (code: string) => code.toLowerCase().split(/[-_]/)[0]!;

export function findSpeechLanguage(input: string): SpeechLanguageCode | undefined {
  const wanted = input.trim().toLowerCase();
  if (!wanted) return undefined;
  for (const exact of [true, false]) {
    for (const pack of SPEECH_PACKS) {
      const code = pack.languages.find((language: string) =>
        exact ? language.toLowerCase() === wanted : base(language) === wanted,
      );
      if (code) return { code, pack: pack.name };
    }
  }
  return undefined;
}

export function speechLanguageProblem(value: string): string | undefined {
  return findSpeechLanguage(value)
    ? undefined
    : `"${value}" is not a language voice input knows, e.g. en, es, de, hi, zh-Hans.`;
}
