import { useEffect, useState } from "react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vite-plus/test";

function ShowsUpLate({ afterMs }: { afterMs: number }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), afterMs);
    return () => clearTimeout(timer);
  }, [afterMs]);
  return shown ? <p>Loaded</p> : <p>Loading</p>;
}

it("waits for text that takes longer than a second, as a loaded machine makes it", async () => {
  render(<ShowsUpLate afterMs={1_300} />);

  expect(await screen.findByText("Loaded")).toBeInTheDocument();
});

it("still gives up before the test's own timeout, naming what it waited for", async () => {
  render(<ShowsUpLate afterMs={60_000} />);

  await expect(screen.findByText("Loaded")).rejects.toThrow(/Unable to find an element/);
}, 1_500);
