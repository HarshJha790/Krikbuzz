/// <reference lib="webworker" />
const worker = self as unknown as ServiceWorkerGlobalScope;
const version = "krikbuzz-v3";
worker.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      const index = await fetch("/", { cache: "reload" });
      const html = await index.clone().text();
      const assets = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await cache.addAll([
        ...assets,
        "/mumbai.webp",
        "/delhi.webp",
        "/ball.svg",
        "/tiger.svg",
        "/falcon.svg",
        "/mark.svg",
        "/manifest.webmanifest",
      ]);
      for (const path of assets.filter((path) => path.endsWith(".css"))) {
        const css = await (await cache.match(path))?.text();
        const fonts = [
          ...(css ?? "").matchAll(/url\(["']?(\/assets\/[^)"']+latin-[^)"']+\.woff2)/g),
        ].map((m) => m[1]);
        await cache.addAll([...new Set(fonts)]);
      }
      await cache.put("/", index);
      await worker.skipWaiting();
    })(),
  ),
);
worker.addEventListener("activate", (event) =>
  event.waitUntil(
    Promise.all([worker.clients.claim(), caches.delete("krikbuzz-v1"), caches.delete("krikbuzz-v2")]),
  ),
);
worker.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== worker.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(version);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) ?? Response.error();
      }
    })(),
  );
});
worker.addEventListener("push", (event) => {
  const body = event.data?.json().text;
  event.waitUntil(
    worker.registration.showNotification("Wicket! · Krikbuzz Live", {
      body,
      tag: "wicket",
      icon: "/mark.svg",
    }),
  );
});
worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(worker.clients.openWindow("/"));
});
export {};
