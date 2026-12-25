import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { GrootUIProvider } from "@groot/ui/provider";
import { PeopleSettings } from "@/pages/settings/PeopleSettings";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

beforeEach(() => {
  const api = fakeApi();
  api.get("/people", () => ({ guests: [] }));
  api.get("/bots", () => []);
});

describe("Settings → People", () => {
  it("says what a guest can reach, and no page the app no longer has", async () => {
    render(
      <AppQueryProvider>
        <GrootUIProvider>
          <PeopleSettings />
        </GrootUIProvider>
      </AppQueryProvider>,
    );

    expect(
      await screen.findByText(
        "A guest chats with the bots you share with them, in the same chat as you. Everything else stays yours.",
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "No guests yet. Share a bot with a guest from its settings, under Sharing.",
      ),
    ).toBeInTheDocument();
  });
});
