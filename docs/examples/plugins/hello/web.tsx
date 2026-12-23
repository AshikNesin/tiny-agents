import { useEffect, useState } from "react";
import { ComposerActions, defineWebPlugin, Nav, PageLayout, Pages } from "@tiny-agents/app";

function Wave({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={className}
    >
      <path d="M3 12c3-6 6 6 9 0s6 6 9 0" strokeLinecap="round" />
    </svg>
  );
}

function HelloPage() {
  const [message, setMessage] = useState("Asking the server…");
  useEffect(() => {
    fetch("/api/v1/p/hello/greet")
      .then((response) => response.json())
      .then((body: { message: string }) => setMessage(body.message))
      .catch((error: unknown) => setMessage(`The server half did not answer: ${String(error)}`));
  }, []);
  return (
    <PageLayout title="Hello">
      <p>{message}</p>
    </PageLayout>
  );
}

export default defineWebPlugin({
  id: "hello",
  give: [
    Nav.give({ group: "library", label: "Hello", icon: Wave, to: "/hello" }),
    Pages.give({ paths: ["/hello"], page: HelloPage }),
    ComposerActions.give({
      label: "Write a greeting",
      icon: Wave,
      run: ({ text, setText }) => setText(`${text}Hello from your own plugin.`),
    }),
  ],
});
