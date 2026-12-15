/**
 * @vitest-environment jsdom
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { BotAvatar } from "@/components/BotAvatar";

const avatar = () => document.querySelector<HTMLImageElement>("[data-slot=bot-avatar]")!;

describe("BotAvatar", () => {
  it("loads the gaze illustration from DiceBear seeded by the bot's name (ADR 0043)", () => {
    render(<BotAvatar name="research & Ops" />);
    expect(avatar().tagName).toBe("IMG");
    expect(avatar()).toHaveAttribute(
      "src",
      "https://api.dicebear.com/10.x/gaze/svg?seed=research%20%26%20Ops",
    );
    expect(avatar()).toHaveAttribute("alt", "");
    expect(avatar()).toHaveAttribute("aria-hidden", "true");
  });

  it("is size-11 by default and takes the caller's size instead", () => {
    const { unmount } = render(<BotAvatar name="Writer" />);
    expect(avatar()).toHaveClass("size-11");
    unmount();
    render(<BotAvatar name="Writer" className="size-5" />);
    expect(avatar()).toHaveClass("size-5");
    expect(avatar()).not.toHaveClass("size-11");
  });
});
