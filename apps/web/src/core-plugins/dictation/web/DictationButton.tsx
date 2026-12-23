import { type RefObject, useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { dictationApi } from "./dictation-api";
import { readDictationEvent, spliceTranscript, toPcm16 } from "./dictation";
import { Spinner } from "../../../client/components/ui/spinner";
import { socketUrl } from "../../../client/lib/socket-url";
import { useFeatureOn } from "../../../client/queries/options";
import type { ComposerControlProps } from "../../../client/lib/web-slots";

type DictationState = "idle" | "starting" | "recording" | "finishing";

interface Dictation {
  state: DictationState;
  active: boolean;
  label: string;
  note: string | null;
  toggle: () => void;
}

interface Session {
  ws?: WebSocket;
  audio?: AudioContext;
  mic?: MediaStream;
  prefix: string;
  suffix: string;
  caret: number;
}

function micMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Allow microphone access to use voice input";
  }
  return error instanceof Error ? error.message : "Could not start the microphone";
}

function useDictation(
  textarea: RefObject<HTMLTextAreaElement | null>,
  onText: (text: string) => void,
): Dictation {
  const [state, setState] = useState<DictationState>("idle");
  const [loading, setLoading] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  const write = useRef(onText);
  useEffect(() => {
    write.current = onText;
  }, [onText]);

  const stopAudio = (current: Session) => {
    current.mic?.getTracks().forEach((track) => track.stop());
    void current.audio?.close();
    current.mic = undefined;
    current.audio = undefined;
  };

  const end = (current: Session) => {
    stopAudio(current);
    current.ws?.close();
    if (session.current !== current) return;
    session.current = null;
    setState("idle");
    setLoading(null);
    const el = textarea.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.setSelectionRange(current.caret, current.caret);
    });
  };

  useEffect(
    () => () => {
      const current = session.current;
      session.current = null;
      if (current) {
        stopAudio(current);
        current.ws?.close();
      }
    },
    [],
  );

  const show = (current: Session, spoken: string) => {
    const next = spliceTranscript(current.prefix, spoken, current.suffix);
    current.caret = next.caret;
    write.current(next.text);
  };

  const capture = async (current: Session, ws: WebSocket, rate: number) => {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (session.current !== current) {
      mic.getTracks().forEach((track) => track.stop());
      return;
    }
    const audio = new AudioContext();
    const source = audio.createMediaStreamSource(mic);
    const processor = audio.createScriptProcessor(4096, 1, 1);
    const mute = audio.createGain();
    mute.gain.value = 0;
    processor.onaudioprocess = (event) => {
      if (ws.readyState !== WebSocket.OPEN || session.current?.audio !== audio) return;
      ws.send(toPcm16(event.inputBuffer.getChannelData(0), audio.sampleRate, rate));
    };
    source.connect(processor);
    processor.connect(mute);
    mute.connect(audio.destination);
    Object.assign(current, { mic, audio });
    setLoading(null);
    setState("recording");
  };

  const start = async () => {
    const el = textarea.current;
    const value = el?.value ?? "";
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? value.length;
    const current: Session = {
      prefix: value.slice(0, from),
      suffix: value.slice(to),
      caret: from,
    };
    session.current = current;
    setState("starting");
    const fail = (error: unknown) => {
      toast.error(micMessage(error));
      end(current);
    };
    const ticket = await dictationApi.ticket().catch(fail);
    if (!ticket || session.current !== current) return;
    const ws = new WebSocket(socketUrl(ticket.path));
    ws.binaryType = "arraybuffer";
    current.ws = ws;
    ws.onmessage = (message) => {
      const event = readDictationEvent(String(message.data));
      if (event.type === "loading") setLoading(`${event.message} ${event.progress}%`);
      else if (event.type === "ready") void capture(current, ws, event.sampleRate).catch(fail);
      else if (event.type === "text") show(current, event.committed + event.tentative);
      else if (event.type === "done") {
        show(current, event.text);
        end(current);
      } else fail(new Error(event.message));
    };
    ws.onclose = () => end(current);
  };

  const toggle = () => {
    const current = session.current;
    if (!current) return void start();
    if (state !== "recording" || !current.ws) return end(current);
    stopAudio(current);
    current.ws.send("finish");
    setState("finishing");
  };

  const label =
    state === "recording"
      ? "Stop voice input"
      : state === "finishing"
        ? "Finishing voice input"
        : state === "starting"
          ? "Cancel voice input"
          : "Voice input";
  return { state, active: state !== "idle", label, note: loading, toggle };
}

export function DictationControl({ textarea, setText, disabled, hold }: ComposerControlProps) {
  const dictation = useDictation(textarea, setText);
  const { active } = dictation;
  useEffect(() => {
    hold(active);
    return () => hold(false);
  }, [active, hold]);
  return <DictationButton dictation={dictation} disabled={disabled} />;
}

function DictationButton({ dictation, disabled }: { dictation: Dictation; disabled?: boolean }) {
  const [supported] = useState(() => Boolean(navigator.mediaDevices?.getUserMedia));
  const voice = useFeatureOn("voice");
  if (!supported || !voice) return null;
  const { state, label, note, toggle } = dictation;
  const recording = state === "recording";
  return (
    <>
      {note && (
        <span className="text-muted-foreground truncate text-xs" role="status">
          {note}
        </span>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        disabled={disabled || state === "finishing"}
        aria-label={label}
        aria-pressed={recording}
        title={label}
        className={cn(
          "text-muted-foreground shrink-0",
          recording && "bg-destructive/10 text-destructive hover:text-destructive",
        )}
        data-testid="dictation"
      >
        {state === "starting" || state === "finishing" ? (
          <Spinner />
        ) : (
          <Mic className={cn(recording && "animate-pulse")} />
        )}
      </Button>
    </>
  );
}
