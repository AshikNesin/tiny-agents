export interface DictationTicket {
  path: string;
}

export type DictationServerEvent =
  | { type: "loading"; message: string; progress: number }
  | { type: "ready"; sampleRate: number }
  | { type: "text"; committed: string; tentative: string }
  | { type: "done"; text: string }
  | { type: "error"; message: string };
