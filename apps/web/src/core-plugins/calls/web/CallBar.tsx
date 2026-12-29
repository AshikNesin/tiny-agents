import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { useAuthStore } from "@groot/shell/store/auth";
import { errorMessage } from "../../../client/lib/errors";
import { useViewer, viewerRole } from "../../../client/queries/viewer";
import { readCallMeters, useCallSession } from "./call-session";
import { CallPill, type CallDisplay, type CallPillAsk } from "./pill/CallPill";
import { useCallSettings } from "./queries";
import { holdScreenAwake } from "./wake-lock";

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
  const displayState = useCallSession((s) => s.displayState);
  const botId = useCallSession((s) => s.botId);
  const botName = useCallSession((s) => s.botName);
  const startedAt = useCallSession((s) => s.startedAt);
  const activity = useCallSession((s) => s.activity);
  const prompt = useCallSession((s) => s.prompt);
  const muted = useCallSession((s) => s.muted);
  const captionsOpen = useCallSession((s) => s.captionsOpen);
  const captions = useCallSession((s) => s.captions);
  const warning = useCallSession((s) => s.warning);
  const error = useCallSession((s) => s.error);
  const switchPrompt = useCallSession((s) => s.switchPrompt);
  const approvePrompt = useCallSession((s) => s.approvePrompt);
  const denyPrompt = useCallSession((s) => s.denyPrompt);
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

  const [askBusy, setAskBusy] = useState(false);
  const promptTaskId = prompt?.taskId ?? null;
  useEffect(() => {
    setAskBusy(false);
  }, [promptTaskId]);

  useEffect(() => {
    if (active) return holdScreenAwake();
  }, [active]);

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

  const decide = (action: () => Promise<void>) => {
    if (askBusy) return;
    setAskBusy(true);
    void action()
      .catch((err: unknown) => {
        toast.error(errorMessage(err, "Could not send your decision."));
      })
      .finally(() => setAskBusy(false));
  };

  const ask: CallPillAsk | null = prompt
    ? {
        id: String(prompt.taskId),
        kind: prompt.kind,
        title: prompt.title,
        detail: prompt.detail,
        byVoice: prompt.voiceAllowed,
        busy: askBusy,
        approve: () => decide(approvePrompt),
        deny: () => decide(denyPrompt),
      }
    : null;

  const display: CallDisplay = displayState === "idle" ? "connecting" : displayState;

  return (
    <>
      <div className="pointer-events-none relative h-0 overflow-visible">
        <div className="absolute inset-x-0 top-2.5 flex justify-center px-3 sm:px-4">
          <LazyMotion features={domAnimation} strict>
            <MotionConfig reducedMotion="user">
              <AnimatePresence>
                {active && (
                  <CallPill
                    key="active-call"
                    botId={botId ?? ""}
                    botName={botName ?? "Bot"}
                    display={display}
                    activity={activity}
                    timer={phase === "connecting" ? null : formatTimer(startedAt, now)}
                    muted={muted}
                    lines={captions}
                    transcriptOpen={captionsOpen}
                    ask={ask}
                    notice={warning}
                    readMeters={readCallMeters}
                    onToggleMute={toggleMute}
                    onToggleTranscript={toggleCaptions}
                    onHangUp={() => void hangUp()}
                  />
                )}
              </AnimatePresence>
            </MotionConfig>
          </LazyMotion>
        </div>
      </div>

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
