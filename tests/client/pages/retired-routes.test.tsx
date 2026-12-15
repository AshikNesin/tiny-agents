import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import {
  createMemoryRouter,
  RouterProvider,
  useLocation,
  type RouteObject,
} from "react-router-dom";
import { appRoutes } from "@/App";

function routeAt(routes: RouteObject[], path: string): RouteObject | undefined {
  for (const route of routes) {
    if (route.path === path) return route;
    const found = routeAt(route.children ?? [], path);
    if (found) return found;
  }
  return undefined;
}

function Where() {
  const { pathname, search, hash } = useLocation();
  return <p>{`${pathname}${search}${hash}`}</p>;
}

function openAt(path: string) {
  const retired = ["/", "/routines", "/traces", "/traces/:id"].map((p) => {
    const route = routeAt(appRoutes, p);
    if (!route) throw new Error(`no route for ${p}`);
    return { path: p, element: route.element };
  });
  const router = createMemoryRouter([...retired, { path: "/tasks", element: <Where /> }], {
    initialEntries: [path],
  });
  render(<RouterProvider router={router} />);
}

describe("pages that moved into Home", () => {
  it("sends /routines to the Scheduled tab", async () => {
    openAt("/routines");
    expect(await screen.findByText("/tasks?tab=scheduled")).toBeInTheDocument();
  });

  it("sends /traces and a trace link to Home", async () => {
    openAt("/traces/abc");
    expect(await screen.findByText("/tasks")).toBeInTheDocument();
  });

  it("keeps the query and hash when / sends you to Home", async () => {
    openAt("/?tab=done#top");
    expect(await screen.findByText("/tasks?tab=done#top")).toBeInTheDocument();
  });
});
