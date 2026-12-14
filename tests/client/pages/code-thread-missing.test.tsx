import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { CodeThreadPage } from "@/pages/tasks/CodeThreadPage";
import { useCodeStore } from "@/store/code";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const GONE =
  "This code run is not here: the link may be wrong, or its coding agent is not connected";

describe("a code run's own page", () => {
  beforeEach(() => {
    const api = fakeApi();
    api.get("/code/threads/:id", () => {
      throw new ApiFailure(404, GONE);
    });
    useCodeStore.setState({ harnesses: [], statuses: {}, threads: [] });
  });

  it("says in plain words that the run is not here and offers a way back to Home", async () => {
    render(
      <AppQueryProvider>
        <MemoryRouter initialEntries={["/code/t/nope"]}>
          <GrootUIProvider>
            <Routes>
              <Route path="/tasks" element={<p>home</p>} />
              <Route path="/code/t/:threadId" element={<CodeThreadPage />} />
            </Routes>
          </GrootUIProvider>
        </MemoryRouter>
      </AppQueryProvider>,
    );

    expect(await screen.findByText("Can't open this code run")).toBeInTheDocument();
    expect(screen.getByText(GONE)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Home" })).toHaveAttribute("href", "/tasks");
  });
});
