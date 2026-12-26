import { defineMachine } from "../state-machine";

export const voiceCallMachine = defineMachine({
  name: "voice call",
  states: ["connecting", "live", "asleep", "redialing", "ended"],
  initial: ["connecting"],
  transitions: {
    connecting: ["live", "ended"],
    live: ["asleep", "redialing", "ended"],
    asleep: ["live", "redialing", "ended"],
    redialing: ["live", "ended"],
    ended: [],
  },
});

export type VoiceCallStatus = (typeof voiceCallMachine.states)[number];

export const OPEN_VOICE_CALL_STATES: readonly VoiceCallStatus[] = [
  "connecting",
  "live",
  "asleep",
  "redialing",
];
