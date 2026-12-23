import { endpoint } from "../../shared/api/endpoint";

export interface AssistantApproval {
  taskId: number;
  tool: string;
  preview?: string;
  subject?: string;
  expiresAt?: number;
}

interface AssistantCall {
  tool: string;
  failed: boolean;
  durationMs: number;
  createdAt: string;
}

export interface Assistant {
  id: string;
  clientId: string;
  bot: { id: string; name: string } | null;
  lastCallAt: string | null;
  createdAt: string;
  approvals: AssistantApproval[];
  calls: AssistantCall[];
}

export interface BindAssistantBody {
  botId: string | null;
}

export interface DecideAssistantApprovalBody {
  decision: "approved" | "denied";
}

export const assistantEndpoints = {
  list: endpoint<Assistant[]>()("get", "/assistants"),
  bind: endpoint<Assistant, BindAssistantBody>()("put", "/assistants/:id/bot"),
  decide: endpoint<Assistant, DecideAssistantApprovalBody>()(
    "post",
    "/assistants/:id/approvals/:taskId",
  ),
};
