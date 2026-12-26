import { defineMachine } from "../../shared/state-machine";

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
