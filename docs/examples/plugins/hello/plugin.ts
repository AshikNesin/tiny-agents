export default {
  fetch(request: Request): Response {
    const url = new URL(request.url);
    if (url.pathname === "/greet") {
      return Response.json({ message: "Hello from your own plugin." });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },
};
