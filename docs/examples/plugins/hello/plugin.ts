interface Store {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export default {
  tools: [
    {
      name: "greet",
      description:
        "Greet someone by name. Use it when the owner asks you to say hello to a person.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "Who to greet" } },
        required: ["name"],
      },
      async run({ name }: { name: string }, { store }: { store: Store }): Promise<string> {
        const greeted = ((await store.get("greeted")) as number | undefined) ?? 0;
        await store.set("greeted", greeted + 1);
        return `Hello, ${name}, from your own plugin. That is greeting number ${greeted + 1}.`;
      },
    },
  ],
  fetch(request: Request): Response {
    const url = new URL(request.url);
    if (url.pathname === "/greet") {
      return Response.json({ message: "Hello from your own plugin." });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },
};
