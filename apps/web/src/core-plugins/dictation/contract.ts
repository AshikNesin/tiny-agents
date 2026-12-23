import { endpoint } from "../../shared/api/endpoint";

export interface DictationTicket {
  path: string;
}

export type DictationServerEvent =
  | { type: "loading"; message: string; progress: number }
  | { type: "ready"; sampleRate: number }
  | { type: "text"; committed: string; tentative: string }
  | { type: "done"; text: string }
  | { type: "error"; message: string };

export const dictationEndpoints = {
  ticket: endpoint<DictationTicket>()("post", "/dictation/ticket"),
};
