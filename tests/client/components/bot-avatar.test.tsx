/**
 * @vitest-environment jsdom
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { BotAvatar } from "@/components/BotAvatar";

const tile = () => document.querySelector<HTMLElement>("[data-slot=bot-avatar]")!;

describe("BotAvatar", () => {
  it("is a letter tile with the first letter of the bot's name, and loads no image", () => {
    render(<BotAvatar name="  research & Ops" />);
    expect(tile()).toHaveTextContent(/^R$/);
    expect(tile()).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector("img")).toBeNull();
  });

  it("keeps one tint for one name, and falls back to ? for an empty name", () => {
    const { unmount } = render(<BotAvatar name="Writer" />);
    const first = tile().style.color;
    unmount();
    render(<BotAvatar name="Writer" />);
    expect(tile().style.color).toBe(first);
    expect(first).not.toBe("");
    render(<BotAvatar name="" />);
    expect(document.querySelectorAll("[data-slot=bot-avatar]")[1]).toHaveTextContent(/^\?$/);
  });
});
