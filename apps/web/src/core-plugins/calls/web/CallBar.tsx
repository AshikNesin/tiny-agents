import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Captions, Mic, MicOff, PhoneOff, X } from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { cn } from "@groot/ui/lib/utils";
import { useAuthStore } from "@groot/shell/store/auth";
import { useViewer, viewerRole } from "../../../client/queries/viewer";
import { useCallSession } from "./call-session";
import { useCallSettings } from "./queries";

function useTick(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, [running, now]);
  return now;
}

function formatTimer(startedAt: number | null, now: number): string {
  if (startedAt === null) return "0:00";
  const total = Math.max(0, Math.floor((now - startedAt) / 1000));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

export function CallBar() {
  const phase = useCallSession((s) => s.phase);
  const status = useCallSession((s) => s.status);
  const botId = useCallSession((s) => s.botId);
  const botName = useCallSession((s) => s.botName);
  const startedAt = useCallSession((s) => s.startedAt);
  const activity = useCallSession((s) => s.activity);
  const muted = useCallSession((s) => s.muted);
  const captionsOpen = useCallSession((s) => s.captionsOpen);
  const captions = useCallSession((s) => s.captions);
  const warning = useCallSession((s) => s.warning);
  const error = useCallSession((s) => s.error);
  const switchPrompt = useCallSession((s) => s.switchPrompt);
  const toggleMute = useCallSession((s) => s.toggleMute);
  const toggleCaptions = useCallSession((s) => s.toggleCaptions);
  const clearError = useCallSession((s) => s.clearError);
  const hangUp = useCallSession((s) => s.hangUp);
  const resumeActiveCall = useCallSession((s) => s.resumeActiveCall);
  const confirmSwitchCall = useCallSession((s) => s.confirmSwitchCall);
  const dismissSwitchPrompt = useCallSession((s) => s.dismissSwitchPrompt);

  const user = useAuthStore((s) => s.user);
  const owner = viewerRole(useViewer()) === "owner";
  const settings = useCallSettings(owner && user !== null && phase === "idle");
  const now = useTick(phase === "live");
  const active = phase !== "idle";

  const captionsBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = captionsBox.current;
    if (captionsOpen && box) box.scrollTop = box.scrollHeight;
  }, [captions, captionsOpen]);

  useEffect(() => {
    if (active && user === null) {
      void hangUp();
    }
  }, [active, user, hangUp]);

  useEffect(() => {
    if (
      phase === "idle" &&
      user !== null &&
      settings.status === "ready" &&
      settings.data.settings.enabled &&
      settings.data.activeCall
    ) {
      void resumeActiveCall(settings.data.activeCall);
    }
  }, [phase, user, settings, resumeActiveCall]);

  const statusLabel =
    phase === "connecting"
      ? "Connecting…"
      : status === "redialing"
        ? "Reconnecting…"
        : status === "asleep"
          ? "Standing by"
          : null;

  return (
    <>
      {active && (
        <div
          role="region"
          aria-label="Active voice call"
          data-testid="voice-call-bar"
          className="border-border bg-card shrink-0 border-b"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                aria-hidden
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  status === "asleep"
                    ? "bg-muted-foreground/50"
                    : phase === "connecting" || status === "redialing"
                      ? "bg-warning"
                      : activity
                        ? "bg-info"
                        : "bg-success",
                )}
              />
              {botId ? (
                <Link
                  to={`/chats/${botId}`}
                  className="text-foreground hover:underline min-w-0 truncate text-sm font-medium"
                >
                  {botName ?? "Bot"}
                </Link>
              ) : (
                <span className="text-foreground min-w-0 truncate text-sm font-medium">
                  {botName ?? "Bot"}
                </span>
              )}
              <span
                data-testid="voice-call-timer"
                className="text-muted-foreground shrink-0 text-xs tabular-nums"
              >
                {phase === "connecting" ? "Connecting…" : formatTimer(startedAt, now)}
              </span>
              {statusLabel && phase !== "connecting" && (
                <span
                  data-testid="voice-call-status"
                  className="text-muted-foreground shrink-0 text-xs"
                >
                  · {statusLabel}
                </span>
              )}
              {activity && status !== "asleep" && status !== "redialing" && (
                <span
                  data-testid="voice-call-activity"
                  className="text-muted-foreground min-w-0 truncate text-xs"
                >
                  · {activity}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant={muted ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={toggleMute}
                aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                aria-pressed={muted}
                title={muted ? "Unmute" : "Mute"}
                data-testid="voice-call-mute"
              >
                {muted ? <MicOff /> : <Mic />}
              </Button>
              <Button
                type="button"
                variant={captionsOpen ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={toggleCaptions}
                aria-label={captionsOpen ? "Hide captions" : "Show captions"}
                aria-pressed={captionsOpen}
                title={captionsOpen ? "Hide captions" : "Show captions"}
                data-testid="voice-call-captions-toggle"
              >
                <Captions />
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => void hangUp()}
                aria-label="Hang up"
                data-testid="voice-call-hangup"
              >
                <PhoneOff className="size-3.5" />
                <span className="hidden sm:inline">Hang up</span>
              </Button>
            </div>
          </div>

          {warning && (
            <div className="border-border bg-warning/15 text-warning border-t px-3 py-1.5 text-xs sm:px-4">
              {warning}
            </div>
          )}

          {captionsOpen && (
            <div
              ref={captionsBox}
              data-testid="voice-call-captions"
              className="border-border bg-background/60 max-h-40 space-y-1 overflow-y-auto border-t px-3 py-2 text-xs sm:px-4"
            >
              {captions.length === 0 ? (
                <p className="text-muted-foreground">Listening for speech…</p>
              ) : (
                captions.map((line) => (
                  <p key={line.id} className="text-foreground leading-relaxed break-words">
                    <span className="text-muted-foreground font-medium">
                      {line.speaker === "owner" ? "You" : (botName ?? "Bot")}:
                    </span>{" "}
                    {line.text}
                  </p>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {!active && error && (
        <div
          role="alert"
          data-testid="voice-call-error"
          className="border-border bg-card flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-xs sm:px-4"
        >
          <span className="text-destructive min-w-0 break-words">{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={clearError}
            aria-label="Dismiss call error"
          >
            <X />
          </Button>
        </div>
      )}

      <Dialog
        open={switchPrompt !== null}
        onOpenChange={(open) => {
          if (!open) dismissSwitchPrompt();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>End the current call?</DialogTitle>
            <DialogDescription>
              You are already on a call with {switchPrompt?.currentBotName}. End it and call{" "}
              {switchPrompt?.target.name} instead?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={dismissSwitchPrompt}>
              Stay on current call
            </Button>
            <Button type="button" onClick={() => void confirmSwitchCall()}>
              Switch call
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
