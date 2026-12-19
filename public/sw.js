const CACHE_NAME = "avencia-mobile-v8";
const SHELL_ASSETS = [
  "/quick-price",
  "/mobile",
  "/mobile/sell",
  "/mobile/products",
  "/mobile/customers",
  "/mobile/sales",
  "/mobile/more",
  "/manifest.json",
  "/manifest-mobile.json",
  "/pwa-icon-192.png?v=6",
  "/pwa-icon-512.png?v=6",
  "/logo/avencia-mark-light.png",
  "/logo/avencia-mark-dark.png",
  "/logo/avencia-lockup-light.png",
  "/logo/avencia-lockup-dark.png",
  "/apple-icon.png",
  "/icon.png",
];

// 1. Install & Cache Shell
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(SHELL_ASSETS).catch((err) => {
        console.warn("Service worker cache pre-fetch warning:", err);
      });
    })
  );
  self.skipWaiting();
});

// 2. Activate & Clean Old Caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// 3. Fetch Strategy:
// Only intercept same-origin requests to prevent intercepting external Cloudflare/S3/CDN resources
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Skip non-GET requests
  if (event.request.method !== "GET") {
    return;
  }

  // Skip browser extensions, schemes other than http/https
  if (!url.protocol.startsWith("http")) {
    return;
  }

  // Skip cross-origin requests (e.g. Cloudflare R2, AWS S3, Google Fonts, external CDNs)
  // Let the browser handle external requests natively without service worker interception
  if (url.origin !== self.location.origin) {
    return;
  }

  // Bypass service worker for public digital contact page, vCard download, and public luxury storefront
  if (
    url.pathname === "/connect" ||
    url.pathname.startsWith("/connect/") ||
    [
      "/store",
      "/shop",
      "/collections",
      "/fragrance-finder",
      "/cart",
      "/checkout",
      "/order-confirmation",
      "/order-status",
      "/contact",
      "/account",
      "/review",
      "/api/storefront",
    ].some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))
  ) {
    return;
  }

  // API calls: Network first with safe offline JSON response
  // Quick Price & product catalog endpoints rely on versioned IndexedDB rather than stale SW CacheStorage
  if (url.pathname.startsWith("/api/")) {
    const bypassSwApiCache = url.pathname.startsWith("/api/products");
    event.respondWith(
      fetch(event.request)
        .catch(async () => {
          if (!bypassSwApiCache) {
            const cached = await caches.match(event.request);
            if (cached) return cached;
          }
          return new Response(
            JSON.stringify({ success: false, error: "Network request failed. Offline mode.", offline: true }),
            {
              status: 503,
              statusText: "Service Unavailable",
              headers: { "Content-Type": "application/json" },
            }
          );
        })
    );
    return;
  }

  // Shell assets & navigations: Stale-While-Revalidate with safe fallback Response
  event.respondWith(
    (async () => {
      const cachedResponse = await caches.match(event.request);

      try {
        const networkResponse = await fetch(event.request);
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      } catch (err) {
        // Network failed - return cached response if present
        if (cachedResponse) {
          return cachedResponse;
        }

        // Navigation fallback to /quick-price or /mobile
        if (event.request.mode === "navigate") {
          if (url.pathname === "/quick-price" || url.pathname.startsWith("/quick-price/")) {
            const qpFallback = await caches.match("/quick-price");
            if (qpFallback) return qpFallback;
          }
          const fallback = await caches.match("/mobile");
          if (fallback) return fallback;
        }

        // Return a valid Response object so Service Worker never rejects with
        // "TypeError: Failed to convert value to 'Response'"
        return new Response(null, {
          status: 504,
          statusText: "Gateway Timeout",
        });
      }
    })()
  );
});

// ==========================================
// 4. Web Push Notifications Engine
// ==========================================

self.addEventListener("push", (event) => {
  let data = {
    title: "Avencia — Payment Reminder",
    body: "You have an important business alert.",
    icon: "/pwa-icon-192.png?v=6",
    badge: "/icon.png",
    url: "/customers",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch (e) {
      data.body = event.data.text() || data.body;
    }
  }

  const notificationOptions = {
    body: data.body,
    icon: data.icon || "/pwa-icon-192.png?v=6",
    badge: data.badge || "/icon.png",
    tag: data.tag || `avencia-alert-${Date.now()}`,
    renotify: true,
    requireInteraction: false,
    data: {
      url: data.url || "/customers",
      ...data.data,
    },
  };

  event.waitUntil(
    self.registration.showNotification(data.title, notificationOptions)
  );
});

// ==========================================
// 5. Notification Click & App Navigation
// ==========================================

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || "/customers";

  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        // If an existing Avencia window/tab is open, focus it and navigate
        for (const client of windowClients) {
          if ("focus" in client) {
            client.focus();
            if ("navigate" in client) {
              return client.navigate(targetUrl);
            }
            return client;
          }
        }

        // If no window is currently open, open a new window to the target URL
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      })
  );
});

