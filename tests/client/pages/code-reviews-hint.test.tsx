/**
 * @vitest-environment jsdom
 *
 * When the review inbox cannot be read (the sandbox is off, so GitHub has no
 * credential to ask), the Reviews sidebar section shows the server hint as a
 * tidy empty state instead of free-floating text, with "Settings → Features"
 * rendered as a link like other sidebar steps.
 */
import { render as renderBare, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ReviewList } from "@/pages/code/ReviewList";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const SANDBOX_HINT =
  "Cannot read your review requests on GitHub: Code projects need a sandbox. Turn on Sandbox in Settings → Features.";

const render = () =>
  renderBare(
    <AppQueryProvider>
      <MemoryRouter>
        <ReviewList activeId={undefined} adding={false} onAdding={() => {}} />
      </MemoryRouter>
    </AppQueryProvider>,
  );

describe("the Reviews sidebar section when the sandbox is off", () => {
  it("shows the load hint as a tidy empty state with a link to Settings → Features", async () => {
    const api = fakeApi();
    api.get("/code/reviews/inbox", () => {
      throw new ApiFailure(400, SANDBOX_HINT);
    });
    api.get("/code/reviews", () => []);
    api.get("/code/reviews/settings", () => ({
      repos: "all",
      direct: true,
      drafts: false,
      bots: false,
      mute: [],
      limit: 10,
    }));

    render();

    const hint = await screen.findByRole("status");
    expect(hint).toHaveTextContent(SANDBOX_HINT);
    expect(hint.className).toContain("text-sm");
    const link = within(hint).getByRole("link", { name: "Settings → Features" });
    expect(link).toHaveAttribute("href", "/settings/features");
    expect(link.textContent).toBe("Settings → Features");
  });

  it("keeps other load errors as plain text", async () => {
    const api = fakeApi();
    api.get("/code/reviews/inbox", () => {
      throw new ApiFailure(500, "GitHub did not answer.");
    });
    api.get("/code/reviews", () => []);
    api.get("/code/reviews/settings", () => ({
      repos: "all",
      direct: true,
      drafts: false,
      bots: false,
      mute: [],
      limit: 10,
    }));

    render();

    const hint = await screen.findByRole("status");
    expect(hint).toHaveTextContent("GitHub did not answer.");
    expect(hint.querySelector("a")).toBeNull();
  });
});
