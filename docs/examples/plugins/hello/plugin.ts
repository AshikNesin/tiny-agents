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
      run({ name }: { name: string }): string {
        return `Hello, ${name}, from your own plugin.`;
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
