import { apiClient } from "@groot/shell/lib/api";
import type { DictationTicket } from "../../shared/api/dictation";

export const dictationApi = {
  ticket: () => apiClient.post<DictationTicket>("/dictation/ticket"),
};
