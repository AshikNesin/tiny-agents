self.addEventListener("install", () => {
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function safePath(value) {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

function parsePushData(data) {
  if (!data) return null;
  try {
    const parsed = data.json();
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

self.addEventListener("push", (event) => {
  const payload = parsePushData(event.data);
  if (!payload) return;
  if (payload.kind === "dismiss" && typeof payload.tag === "string") {
    event.waitUntil(
      self.registration.getNotifications({ tag: payload.tag }).then((list) => {
        for (const notification of list) notification.close();
      }),
    );
    return;
  }
  if (payload.kind !== "show") return;
  const title = typeof payload.title === "string" && payload.title ? payload.title : "tiny-agents";
  const body = typeof payload.message === "string" ? payload.message : "";
  const tag = typeof payload.tag === "string" && payload.tag ? payload.tag : undefined;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { path: safePath(payload.path) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = safePath(event.notification.data?.path);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const open = clients.filter((client) => client.url.startsWith(self.location.origin));
      const client = open.find((candidate) => candidate.focused) ?? open[0];
      if (!client) return self.clients.openWindow(new URL(path, self.location.origin).href);
      client.postMessage({ type: "tiny-agents:navigate", path }, { transfer: [] });
      return client.focus();
    }),
  );
});
