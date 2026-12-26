import { describe, expect, it } from "vite-plus/test";
import {
  createDuckingState,
  DUCK_VOLUME,
  FULL_VOLUME,
  stepDucking,
} from "../../../apps/web/src/core-plugins/calls/web/audio-ducking";

describe("browser audio ducking", () => {
  it("lowers volume to 15% after 120 ms of owner speech above echo baseline and restores after 600 ms of quiet", () => {
    let state = createDuckingState();
    for (let i = 0; i < 10; i++) {
      state = stepDucking(state, { micLevel: 0.04, remoteLevel: 0.25, muted: false, dtMs: 30 });
    }
    expect(state.ducked).toBe(false);
    expect(state.volume).toBe(FULL_VOLUME);

    for (let i = 0; i < 3; i++) {
      state = stepDucking(state, { micLevel: 0.22, remoteLevel: 0.25, muted: false, dtMs: 30 });
    }
    expect(state.ducked).toBe(false);

    state = stepDucking(state, { micLevel: 0.22, remoteLevel: 0.25, muted: false, dtMs: 30 });
    expect(state.ducked).toBe(true);
    expect(state.volume).toBe(DUCK_VOLUME);

    for (let i = 0; i < 19; i++) {
      state = stepDucking(state, { micLevel: 0.02, remoteLevel: 0.25, muted: false, dtMs: 30 });
    }
    expect(state.ducked).toBe(true);
    expect(state.volume).toBe(DUCK_VOLUME);

    state = stepDucking(state, { micLevel: 0.02, remoteLevel: 0.25, muted: false, dtMs: 30 });
    expect(state.ducked).toBe(false);
    expect(state.volume).toBe(FULL_VOLUME);
  });

  it("does not trigger on steady or fluctuating echo, short spikes, silence, or muted mic", () => {
    let echoState = createDuckingState();
    const echoLevels = [0.06, 0.07, 0.05, 0.08, 0.06, 0.07, 0.06, 0.05, 0.07, 0.06];
    for (const micLevel of echoLevels) {
      echoState = stepDucking(echoState, { micLevel, remoteLevel: 0.3, muted: false, dtMs: 30 });
    }
    expect(echoState.ducked).toBe(false);
    expect(echoState.volume).toBe(FULL_VOLUME);

    echoState = stepDucking(echoState, {
      micLevel: 0.25,
      remoteLevel: 0.3,
      muted: false,
      dtMs: 60,
    });
    echoState = stepDucking(echoState, {
      micLevel: 0.05,
      remoteLevel: 0.3,
      muted: false,
      dtMs: 30,
    });
    echoState = stepDucking(echoState, {
      micLevel: 0.25,
      remoteLevel: 0.3,
      muted: false,
      dtMs: 60,
    });
    expect(echoState.ducked).toBe(false);

    let idleState = createDuckingState();
    for (let i = 0; i < 10; i++) {
      idleState = stepDucking(idleState, {
        micLevel: 0.4,
        remoteLevel: 0.005,
        muted: false,
        dtMs: 30,
      });
    }
    expect(idleState.ducked).toBe(false);

    let mutedState = createDuckingState();
    for (let i = 0; i < 10; i++) {
      mutedState = stepDucking(mutedState, {
        micLevel: 0.4,
        remoteLevel: 0.3,
        muted: true,
        dtMs: 30,
      });
    }
    expect(mutedState.ducked).toBe(false);
  });
});
