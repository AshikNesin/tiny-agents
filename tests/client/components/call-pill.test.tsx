/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  CallPill,
  type CallPillProps,
} from "../../../apps/web/src/core-plugins/calls/web/pill/CallPill";
import { accentOf } from "../../../apps/web/src/core-plugins/calls/web/pill/face";
import {
  ease,
  voiceBars,
  whoSpeaks,
} from "../../../apps/web/src/core-plugins/calls/web/pill/levels";

const base: CallPillProps = {
  botId: "b1",
  botName: "Atlas",
  display: "listening",
  activity: null,
  timer: "2:34",
  muted: false,
  lines: [],
  transcriptOpen: false,
  ask: null,
  notice: null,
  readMeters: () => ({ mic: null, bot: null }),
  onToggleMute: () => {},
  onToggleTranscript: () => {},
  onHangUp: () => {},
};

function show(props: Partial<CallPillProps> = {}) {
  return render(
    <MemoryRouter>
      <CallPill {...base} {...props} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response('<svg><path fill="#fbabaf"/></svg>'));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("call pill", () => {
  it.each([
    [{ display: "connecting" }, "Calling…"],
    [{ display: "working", activity: "Read the build log" }, "Read the build log"],
    [{ display: "listening", muted: true }, "You're muted"],
    [{ display: "standing_by" }, "Standing by. Just talk"],
    [{ display: "reconnecting" }, "Reconnecting…"],
  ] as const)("says what is happening: %o", (props, words) => {
    show(props);
    expect(screen.getByRole("status")).toHaveTextContent(words);
  });

  it("answers an approval in place, and says when a yes is not enough", async () => {
    const user = userEvent.setup();
    const approve = vi.fn();
    const deny = vi.fn();
    const ask = {
      id: "7",
      title: "Send mail to Sam?",
      detail: "Running late, see you at 4:30.",
      byVoice: true,
      busy: false,
      approve,
      deny,
    };
    const { rerender } = show({ display: "needs_you", ask });
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for your yes");
    expect(screen.getByText("or just say yes")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(approve).toHaveBeenCalledTimes(1);
    expect(deny).not.toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <CallPill {...base} display="needs_you" ask={{ ...ask, byVoice: false }} />
      </MemoryRouter>,
    );
    expect(screen.getByText("This one needs a tap")).toBeInTheDocument();
    expect(screen.queryByText("or just say yes")).not.toBeInTheDocument();
  });

  it("shows the transcript as two sides", () => {
    show({
      transcriptOpen: true,
      lines: [
        { id: "1", speaker: "owner", text: "Move it to Friday" },
        { id: "2", speaker: "assistant", text: "Done" },
      ],
    });
    expect(screen.getByText("Move it to Friday")).toHaveAttribute("data-speaker", "owner");
    expect(screen.getByText("Done")).toHaveAttribute("data-speaker", "assistant");
  });
});

describe("waveform", () => {
  it("is flat for silence and symmetric for a voice", () => {
    expect(voiceBars(new Uint8Array(128), 48_000, 6)).toEqual([0, 0, 0, 0, 0, 0]);
    const loud = voiceBars(new Uint8Array(128).fill(255), 48_000, 6);
    expect(loud).toEqual([1, 1, 1, 1, 1, 1]);
    const low = new Uint8Array(128);
    low.fill(255, 1, 3);
    const bars = voiceBars(low, 48_000, 6);
    expect(bars[2]).toBe(bars[3]);
    expect(bars[2]).toBeGreaterThan(0);
    expect(bars[0]).toBe(0);
  });

  it("rises faster than it falls", () => {
    expect(ease([0], [1])[0]).toBeCloseTo(0.34);
    expect(ease([1], [0])[0]).toBeCloseTo(0.88);
  });

  it("keeps the speaker through a pause and a cough, and changes on a clear voice", () => {
    expect(whoSpeaks("bot", 0, 0)).toBe("bot");
    expect(whoSpeaks("bot", 0.3, 0.25)).toBe("bot");
    expect(whoSpeaks("bot", 0.5, 0.2)).toBe("owner");
    expect(whoSpeaks("owner", 0.05, 0.4)).toBe("bot");
  });

  it("reads the face's own colour, not its eyes", () => {
    expect(accentOf('<g fill="none"><rect fill="#0f172a"/><path fill="#fbabaf"/></g>')).toBe(
      "#fbabaf",
    );
    expect(accentOf("<svg/>")).toBe("var(--info)");
  });
});
