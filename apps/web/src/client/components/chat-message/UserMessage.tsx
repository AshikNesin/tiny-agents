import type { ChatMessage } from "../../lib/chat-types";
import { MessageAttachments } from "../Attachments";
import { OTHER_PILL, USER_PILL } from "../ui/transcript-parts";
import { Message } from "../ui/message";
import { useAuthStore } from "@groot/shell/store/auth";
import { LastTurnButtons } from "./last-turn";
import { MessageEnter, MessageMeta, isFresh } from "./message-chrome";
import { Wrench } from "lucide-react";
import { splitToolPicks } from "../../../shared/tool-picks";
import { sentToolName } from "../../lib/slash-menu";
import { cn } from "@groot/ui/lib/utils";

export function UserMessage({
  message,
  text: sent,
  failed,
}: {
  message: ChatMessage;
  text: string;
  failed: boolean;
}) {
  const me = useAuthStore((s) => s.user?.id);
  const { tools, text } = splitToolPicks(sent);
  const other = message.author !== undefined && message.author.id !== me;
  const align = other ? "start" : "end";
  return (
    <Message align={align} className="group" data-author={message.author?.name}>
      <MessageEnter
        fresh={isFresh(message)}
        align={align}
        className={cn("flex max-w-4/5 min-w-0 flex-col gap-1", other ? "items-start" : "items-end")}
      >
        {other && <p className="text-muted-foreground px-1 text-xs">{message.author!.name}</p>}
        {message.attachments && message.attachments.length > 0 && (
          <MessageAttachments attachments={message.attachments} />
        )}
        {tools.length > 0 && (
          <ul
            aria-label="Tools asked for"
            className={cn("flex flex-wrap gap-1 px-1", other ? "justify-start" : "justify-end")}
          >
            {tools.map((name) => (
              <li
                key={name}
                className="bg-muted text-muted-foreground flex h-5 items-center gap-1 rounded-md px-1.5 text-xs"
              >
                <Wrench className="size-3" />
                {sentToolName(name)}
              </li>
            ))}
          </ul>
        )}
        {text && (
          <div className={other ? OTHER_PILL : USER_PILL}>
            <p className="whitespace-pre-wrap">{text}</p>
          </div>
        )}
        {failed && (
          <p className={cn("text-destructive text-xs", !other && "text-right")}>{message.error}</p>
        )}
        {text && (
          <MessageMeta
            text={text}
            at={message.createdAt || undefined}
            align={align}
            actions={<LastTurnButtons messageId={message.id} />}
          />
        )}
      </MessageEnter>
    </Message>
  );
}
