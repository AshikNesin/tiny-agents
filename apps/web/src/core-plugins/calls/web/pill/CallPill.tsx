import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, Mic, MicOff, PhoneOff } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from "motion/react";
import * as m from "motion/react-m";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { RoundButton } from "./RoundButton";
import { faceUrl, useFaceAccent } from "./face";
import { Waveform } from "./Waveform";
import type { CallMeters, WaveMode } from "./levels";

export type CallDisplay =
  | "connecting"
  | "listening"
  | "speaking"
  | "working"
  | "needs_you"
  | "standing_by"
  | "reconnecting";

interface CallPillLine {
  id: string;
  speaker: "owner" | "assistant";
  text: string;
}

export interface CallPillAsk {
  id: string;
  kind?: "approval" | "question";
  title: string;
  detail: string | null;
  byVoice: boolean;
  busy: boolean;
  approve: () => void;
  deny: () => void;
}

export interface CallPillProps {
  botId: string;
  botName: string;
  display: CallDisplay;
  activity: string | null;
  timer: string | null;
  muted: boolean;
  lines: readonly CallPillLine[];
  transcriptOpen: boolean;
  ask: CallPillAsk | null;
  notice: string | null;
  readMeters: () => CallMeters;
  onToggleMute: () => void;
  onToggleTranscript: () => void;
  onHangUp: () => void;
}

const SPRING = { type: "spring", duration: 0.45, bounce: 0.24 } as const;
const ROW_HEIGHT = 58;

const WAVE: Record<CallDisplay, WaveMode> = {
  connecting: "pending",
  reconnecting: "pending",
  listening: "voices",
  speaking: "voices",
  working: "voices",
  needs_you: "voices",
  standing_by: "resting",
};

function statusText({
  display,
  activity,
  muted,
  ask,
}: Pick<CallPillProps, "display" | "activity" | "muted" | "ask">): string {
  switch (display) {
    case "connecting":
      return "Calling…";
    case "reconnecting":
      return "Reconnecting…";
    case "needs_you":
      if (ask?.kind === "question") {
        return ask.byVoice ? "Waiting for your answer" : "Question on screen";
      }
      return ask?.byVoice ? "Waiting for your yes" : "Waiting for you";
    case "working":
      return activity ?? "Working";
    case "speaking":
      return "Speaking";
    case "standing_by":
      return muted ? "Standing by, you're muted" : "Standing by. Just talk";
    case "listening":
      return muted ? "You're muted" : "Listening";
  }
}

function Tray({ children }: { children: ReactNode }) {
  return (
    <m.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={SPRING}
      className="overflow-hidden"
    >
      <div className="border-border border-t">{children}</div>
    </m.div>
  );
}

function Ask({ ask, botId }: { ask: CallPillAsk; botId: string }) {
  return (
    <div className="px-4 pt-3 pb-4" data-testid="voice-call-ask">
      <p className="text-sm font-medium break-words">{ask.title}</p>
      {ask.detail && (
        <p className="text-muted-foreground mt-0.5 line-clamp-3 text-xs break-words">
          {ask.detail}
        </p>
      )}
      {ask.kind === "question" ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!ask.byVoice && (
            <Button size="sm" variant="outline" render={<Link to={`/chats/${botId}`} />}>
              Answer in chat
            </Button>
          )}
          <span className="text-muted-foreground text-xs">
            {ask.byVoice ? "Just answer out loud" : "This one needs the chat screen"}
          </span>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={ask.approve} disabled={ask.busy}>
            Approve
          </Button>
          <Button size="sm" variant="outline" onClick={ask.deny} disabled={ask.busy}>
            Deny
          </Button>
          <span className="text-muted-foreground text-xs sm:ml-auto">
            {ask.byVoice ? "or just say yes" : "This one needs a tap"}
          </span>
        </div>
      )}
    </div>
  );
}

function Transcript({ lines }: { lines: readonly CallPillLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  const follows = useRef(true);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && follows.current) el.scrollTop = el.scrollHeight;
  }, [lines]);
  return (
    <div
      ref={box}
      role="log"
      aria-label="Call transcript"
      data-testid="voice-call-captions"
      onScroll={({ currentTarget: el }) => {
        follows.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }}
      className="flex max-h-60 flex-col gap-1.5 overflow-y-auto overscroll-y-contain p-3.5 text-ui"
    >
      {lines.length === 0 ? (
        <p className="text-muted-foreground py-1 text-center text-xs">Nothing said yet</p>
      ) : (
        lines.map((line) => (
          <p
            key={line.id}
            data-speaker={line.speaker}
            className={cn(
              "max-w-[85%] rounded-2xl px-3 py-1.5 break-words select-text",
              line.speaker === "owner"
                ? "bg-foreground text-background self-end"
                : "bg-muted text-foreground self-start",
            )}
          >
            {line.text}
          </p>
        ))
      )}
    </div>
  );
}

function Face({ name, asleep, accent }: { name: string; asleep: boolean; accent: string }) {
  return (
    <span className="relative size-9 shrink-0">
      <span
        aria-hidden
        style={{ backgroundColor: accent }}
        className="absolute inset-0 scale-[calc(1+var(--call-voice,0)*0.38)] rounded-full opacity-[calc(var(--call-voice,0)*0.5)] blur-md transition-opacity duration-150"
      />
      <img
        src={faceUrl(name, asleep)}
        alt=""
        aria-hidden
        data-asleep={asleep}
        className="bg-muted relative size-9 rounded-[28%]"
      />
    </span>
  );
}

export function CallPill(props: CallPillProps) {
  const { botId, botName, display, timer, muted, lines, transcriptOpen, ask, notice } = props;
  const accent = useFaceAccent(botName);
  const halo = useRef<HTMLDivElement>(null);
  const asleep = display === "standing_by";
  const status = statusText(props);
  useEffect(() => {
    new Image().src = faceUrl(botName, true);
  }, [botName]);
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <m.div
          ref={halo}
          role="group"
          aria-label={`Call with ${botName}`}
          data-testid="voice-call-bar"
          data-display={display}
          initial={{ opacity: 0, y: -34, scale: 0.4 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -34, scale: 0.4 }}
          transition={SPRING}
          style={{ borderRadius: ROW_HEIGHT / 2 }}
          className="bg-popover text-popover-foreground border-input pointer-events-auto w-120 max-w-full origin-top overflow-hidden border shadow-lg"
        >
          <div className="flex items-center gap-2.5 p-2.5 pl-3">
            <div
              className={cn(
                "flex min-w-0 flex-1 items-center gap-2.5 transition-opacity duration-500",
                asleep && "opacity-60",
              )}
            >
              <Face name={botName} asleep={asleep} accent={accent} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-1.5 text-ui">
                  <Link
                    to={`/chats/${botId}`}
                    className="min-w-0 truncate font-medium hover:underline"
                  >
                    {botName}
                  </Link>
                  {timer && (
                    <span
                      data-testid="voice-call-timer"
                      className="text-muted-foreground shrink-0 text-xs tabular-nums"
                    >
                      {timer}
                    </span>
                  )}
                </p>
                <p
                  role="status"
                  data-testid="voice-call-activity"
                  className="text-muted-foreground flex h-4 min-w-0 items-center gap-1.5 text-xs"
                >
                  {display === "needs_you" && (
                    <span aria-hidden className="bg-warning size-1.5 shrink-0 rounded-full" />
                  )}
                  <m.span
                    key={status}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className={cn("truncate", display === "working" && "shimmer-text")}
                  >
                    {status}
                  </m.span>
                </p>
              </div>
              <Waveform
                mode={WAVE[display]}
                accent={accent}
                readMeters={props.readMeters}
                halo={halo}
              />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <RoundButton
                label={transcriptOpen ? "Hide transcript" : "Show transcript"}
                tone={transcriptOpen ? "on" : "quiet"}
                expanded={transcriptOpen}
                testId="voice-call-captions-toggle"
                onClick={props.onToggleTranscript}
              >
                <MessageCircle />
              </RoundButton>
              <RoundButton
                label={muted ? "Unmute microphone" : "Mute microphone"}
                tone={muted ? "on" : "quiet"}
                pressed={muted}
                testId="voice-call-mute"
                onClick={props.onToggleMute}
              >
                {muted ? <MicOff /> : <Mic />}
              </RoundButton>
              <RoundButton
                label="Hang up"
                tone="end"
                testId="voice-call-hangup"
                onClick={props.onHangUp}
              >
                <PhoneOff />
              </RoundButton>
            </div>
          </div>
          {notice && (
            <p role="alert" className="text-warning px-4 pb-3 text-xs">
              {notice}
            </p>
          )}
          <AnimatePresence initial={false}>
            {ask && (
              <Tray key={ask.id}>
                <Ask ask={ask} botId={botId} />
              </Tray>
            )}
            {transcriptOpen && (
              <Tray key="transcript">
                <Transcript lines={lines} />
              </Tray>
            )}
          </AnimatePresence>
        </m.div>
      </MotionConfig>
    </LazyMotion>
  );
}
