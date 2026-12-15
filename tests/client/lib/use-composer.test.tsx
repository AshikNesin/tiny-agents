/**
 * @vitest-environment jsdom
 *
 * useComposer is the one composer core under the chat and Code composers: the
 * token under the caret, the suggestion keys, caret placement and the send
 * policy (keep the draft until the send is accepted, keep what was added
 * meanwhile). The draft lives in the real browser storage; only the upload
 * port is a fake, since uploading is network.
 */
import { useEffect } from "react";
import type { ChangeEvent, KeyboardEvent, SyntheticEvent } from "react";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { tokenAt, useComposer, type Delivery } from "@/lib/use-composer";
import { useUiStore } from "@/store/ui";

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState({ draftsSending: [] });
});

function key(name: string, options: { composing?: boolean } = {}) {
  let prevented = false;
  const event = {
    key: name,
    shiftKey: false,
    altKey: false,
    preventDefault: () => {
      prevented = true;
    },
    nativeEvent: { isComposing: options.composing ?? false },
  } as unknown as KeyboardEvent<HTMLTextAreaElement>;
  return { event, prevented: () => prevented };
}

function typed(value: string, caret = value.length) {
  return {
    target: { value, selectionStart: caret },
  } as unknown as ChangeEvent<HTMLTextAreaElement>;
}

function selected(caret: number) {
  return {
    currentTarget: { selectionStart: caret },
  } as unknown as SyntheticEvent<HTMLTextAreaElement>;
}

function setup(keys: string[] = ["ada", "grace", "pi"]) {
  const chosen: number[] = [];
  const uploaded: string[] = [];
  const hook = renderHook(
    ({ list }) => {
      const composer = useComposer<string>({
        draftKey: "test-draft",
        uploads: {
          upload: async (file) => {
            if (file.name.startsWith("broken")) throw new Error("The upload was refused");
            uploaded.push(file.name);
            return `ref:${file.name}`;
          },
        },
      });
      const menu = composer.menu(list, (index) => chosen.push(index));
      return { composer, menu };
    },
    { initialProps: { list: keys } },
  );
  const type = (value: string, caret?: number) =>
    act(() => hook.result.current.composer.bind.onChange(typed(value, caret)));
  const press = (name: string, options?: { composing?: boolean }) => {
    const pressed = key(name, options);
    let handled = false;
    act(() => {
      handled = hook.result.current.menu.keyDown(pressed.event);
    });
    return { handled, prevented: pressed.prevented() };
  };
  return { ...hook, chosen, uploaded, type, press };
}

describe("tokenAt", () => {
  it("finds an @ token, a / token at the start, or nothing", () => {
    expect(tokenAt("hey @ad", 7)).toEqual({ kind: "@", start: 4, query: "ad" });
    expect(tokenAt("/sh", 3)).toEqual({ kind: "/", start: 0, query: "sh" });
    expect(tokenAt("mail a@ad", 9)).toBeNull();
    expect(tokenAt("say /sh", 7)).toBeNull();
  });
});

describe("useComposer token under the caret", () => {
  it("follows typing and caret moves, and closes on Escape until the caret or text moves", () => {
    const { result, type, press } = setup();
    type("hi @gr");
    expect(result.current.composer.token).toEqual({
      kind: "@",
      start: 3,
      query: "gr",
    });

    act(() => result.current.composer.bind.onSelect(selected(2)));
    expect(result.current.composer.token).toBeNull();

    act(() => result.current.composer.bind.onSelect(selected(6)));
    expect(result.current.menu.open).toBe(true);
    expect(press("Escape")).toEqual({ handled: true, prevented: true });
    expect(result.current.composer.token).toBeNull();
    act(() => result.current.composer.bind.onSelect(selected(6)));
    expect(result.current.menu.open).toBe(false);

    type("hi @gra");
    expect(result.current.menu.open).toBe(true);
  });
});

describe("useComposer suggestion keys", () => {
  it("moves the active row with the arrows, wrapping both ways", () => {
    const { result, type, press } = setup();
    type("@");
    expect(result.current.menu.active).toBe(0);
    press("ArrowDown");
    press("ArrowDown");
    expect(result.current.menu.active).toBe(2);
    press("ArrowDown");
    expect(result.current.menu.active).toBe(0);
    expect(press("ArrowUp")).toEqual({ handled: true, prevented: true });
    expect(result.current.menu.active).toBe(2);
  });

  it("picks the active row on Enter or Tab and closes the menu", () => {
    const { result, type, press, chosen } = setup();
    type("@");
    press("ArrowDown");
    expect(press("Enter").handled).toBe(true);
    expect(chosen).toEqual([1]);
    expect(result.current.menu.open).toBe(false);

    type("@g");
    press("Tab");
    expect(chosen).toEqual([1, 0]);
  });

  it("goes back to the first row when the list changes", () => {
    const { result, type, press, rerender } = setup();
    type("@");
    press("ArrowDown");
    rerender({ list: ["grace"] });
    expect(result.current.menu.active).toBe(0);
  });

  it("leaves keys alone with no token, so Enter can send, and swallows keys mid-composition", () => {
    const { result, type, press, chosen } = setup();
    type("hello");
    expect(press("Enter")).toEqual({ handled: false, prevented: false });
    expect(result.current.composer.isSendKey(key("Enter").event)).toBe(true);
    expect(result.current.composer.isSendKey(key("Enter", { composing: true }).event)).toBe(false);

    type("@");
    expect(press("Enter", { composing: true })).toEqual({
      handled: true,
      prevented: false,
    });
    expect(chosen).toEqual([]);
  });
});

describe("useComposer caret placement", () => {
  function Box({ onReady }: { onReady: (place: (text: string, at: number) => void) => void }) {
    const composer = useComposer<string>({
      draftKey: "caret-draft",
      uploads: { upload: async (file) => file.name },
    });
    useEffect(() => {
      onReady(composer.setText);
    });
    return <textarea {...composer.bind} />;
  }

  it("puts the caret where it was asked once the new text is in the box, and focuses it", () => {
    let setText: (text: string, at: number) => void = () => undefined;
    const view = render(<Box onReady={(place) => (setText = place)} />);
    const box = view.container.querySelector("textarea")!;

    act(() => setText("@Ada hello", 5));

    expect(box.value).toBe("@Ada hello");
    expect([box.selectionStart, box.selectionEnd]).toEqual([5, 5]);
    expect(document.activeElement).toBe(box);
  });
});

describe("useComposer send key", () => {
  it("reads the pointer when the key is pressed, so a mouse plugged in later sends on Enter", () => {
    const pointer = { coarse: true };
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)" && pointer.coarse,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    try {
      const { result } = setup();
      expect(result.current.composer.isSendKey(key("Enter").event)).toBe(false);
      pointer.coarse = false;
      expect(result.current.composer.isSendKey(key("Enter").event)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("useComposer send", () => {
  async function stage(result: ReturnType<typeof setup>["result"], name: string) {
    await act(() => result.current.composer.uploads.stage([new File(["x"], name)]));
  }

  it("empties the box as the send goes out, and keeps its files and tools until it is accepted", async () => {
    const { result, type } = setup();
    type("ship it");
    act(() => result.current.composer.setTools(["mcp__github__*"]));
    await stage(result, "a.txt");

    let accept: (outcome: Delivery) => void = () => undefined;
    const seen: unknown[] = [];
    let sending!: Promise<unknown>;
    act(() => {
      sending = result.current.composer.send((sent, tools) => {
        seen.push(sent, tools);
        return new Promise((resolve) => (accept = resolve));
      });
    });
    expect(seen).toEqual([
      { body: "ship it", picked: [], attachments: ["ref:a.txt"] },
      ["mcp__github__*"],
    ]);
    await waitFor(() => expect(result.current.composer.sending).toBe(true));
    expect(result.current.composer.draft.text).toBe("");
    expect(result.current.composer.draft.staged.map((item) => item.name)).toEqual(["a.txt"]);
    expect(result.current.composer.canSend).toBe(false);

    await act(async () => {
      accept("sent");
      await sending;
    });
    expect(result.current.composer.draft).toEqual({
      text: "",
      picked: [],
      staged: [],
    });
    expect(result.current.composer.tools).toEqual([]);
  });

  it("leaves everything in place when the send is not accepted", async () => {
    const { result, type } = setup();
    type("ship it");
    act(() => result.current.composer.setTools(["mcp__github__*"]));
    await stage(result, "a.txt");

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.composer.send(async () => "kept");
    });

    expect(outcome).toBe("kept");
    expect(result.current.composer.draft.text).toBe("ship it");
    expect(result.current.composer.draft.staged.map((item) => item.name)).toEqual(["a.txt"]);
    expect(result.current.composer.tools).toEqual(["mcp__github__*"]);
    expect(result.current.composer.sending).toBe(false);
  });

  it("keeps text, files and tools added while the send was out, and drops only what was sent", async () => {
    const { result, type } = setup();
    type("first");
    act(() => result.current.composer.setTools(["mcp__github__*"]));
    await stage(result, "a.txt");

    let accept: (outcome: Delivery) => void = () => undefined;
    let sending!: Promise<unknown>;
    act(() => {
      sending = result.current.composer.send(() => new Promise((resolve) => (accept = resolve)));
    });
    expect(result.current.composer.draft.text).toBe("");
    type("and second");
    act(() => result.current.composer.setTools((current) => [...current, "mcp__slack__*"]));
    await stage(result, "b.txt");

    await act(async () => {
      accept("sent");
      await sending;
    });
    expect(result.current.composer.draft.text).toBe("and second");
    expect(result.current.composer.draft.staged.map((item) => item.name)).toEqual(["b.txt"]);
    expect(result.current.composer.tools).toEqual(["mcp__slack__*"]);
  });

  it("puts refused text back ahead of what was typed while the send was out", async () => {
    const { result, type } = setup();
    type("first");

    let refuse: (outcome: Delivery) => void = () => undefined;
    let sending!: Promise<unknown>;
    act(() => {
      sending = result.current.composer.send(() => new Promise((resolve) => (refuse = resolve)));
    });
    type("second");

    await act(async () => {
      refuse("kept");
      await sending;
    });
    expect(result.current.composer.draft.text).toBe("first\n\nsecond");
  });

  it("keeps a tool removed and picked again while the send was out, and a failed upload that was not sent", async () => {
    const { result, type } = setup();
    type("first");
    act(() => result.current.composer.setTools(["mcp__github__*"]));
    await stage(result, "a.txt");
    await stage(result, "broken.txt");
    expect(result.current.composer.draft.staged.map((item) => item.status)).toEqual([
      "done",
      "error",
    ]);

    let accept: (outcome: Delivery) => void = () => undefined;
    let sending!: Promise<unknown>;
    const delivered: unknown[] = [];
    act(() => {
      sending = result.current.composer.send((sent, sentTools) => {
        delivered.push({ attachments: sent.attachments, tools: sentTools });
        return new Promise((resolve) => (accept = resolve));
      });
    });
    expect(delivered).toEqual([{ attachments: ["ref:a.txt"], tools: ["mcp__github__*"] }]);
    act(() => result.current.composer.setTools([]));
    act(() => result.current.composer.setTools(["mcp__github__*"]));

    await act(async () => {
      accept("sent");
      await sending;
    });
    expect(result.current.composer.tools).toEqual(["mcp__github__*"]);
    expect(result.current.composer.draft.staged.map((item) => item.name)).toEqual(["broken.txt"]);
  });

  it("clears the text, files and tool picks on clear", async () => {
    const { result, type } = setup();
    type("/new");
    act(() => result.current.composer.setTools(["mcp__github__*"]));
    await stage(result, "a.txt");

    act(() => result.current.composer.clear());

    expect(result.current.composer.draft).toEqual({
      text: "",
      picked: [],
      staged: [],
    });
    expect(result.current.composer.tools).toEqual([]);
  });

  it("does not send a second time while the first send is out", async () => {
    const { result, type } = setup();
    type("once");
    let accept: (outcome: Delivery) => void = () => undefined;
    let deliveries = 0;
    const deliver = () => {
      deliveries += 1;
      return new Promise<Delivery>((resolve) => (accept = resolve));
    };
    let first!: Promise<unknown>;
    act(() => {
      first = result.current.composer.send(deliver);
    });
    await waitFor(() => expect(result.current.composer.sending).toBe(true));
    await expect(result.current.composer.send(deliver)).resolves.toBe("busy");
    expect(deliveries).toBe(1);
    await act(async () => {
      accept("sent");
      await first;
    });
  });
});
