const ROOT = new URL(self.registration.scope);
const PREFIX = ROOT.pathname === "/" ? "inspecao-ferroviaria-" : "inspecao-pages-" + ROOT.pathname + "-";
const BUILD_ASSETS = ["assets/html2canvas-BZX-Imv8.js","assets/index-B0hzJ05Y.css","assets/index-CDbVarNe.js","assets/index.es-nrMP6lfZ.js","assets/purify.es-D0jS7ypB.js"]; // Replaced with the published build's offline assets.
const CACHE = PREFIX + "v27-f95298217990";
const APP_SHELL = ["", "manifest.webmanifest", "favicon.svg", "railway-segments-v3.bin.gz", ...BUILD_ASSETS]
  .map((path) => new URL(path, ROOT).href);
let cacheWritesEnabled = true;
let clearingCache = false;
const pendingWrites = new Set();

function saveCachedResponse(key, response) {
  if (!cacheWritesEnabled) return Promise.resolve();
  const write = caches.open(CACHE).then(async (cache) => {
    if (cacheWritesEnabled) await cache.put(key, response);
  });
  pendingWrites.add(write);
  write.then(() => pendingWrites.delete(write), () => pendingWrites.delete(write));
  return write;
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "RESUME_APP_CACHE") { if (!clearingCache) cacheWritesEnabled = true; return; }
  if (event.data?.type !== "CLEAR_APP_FILE_CACHE" || !event.ports[0]) return;
  cacheWritesEnabled = false;
  clearingCache = true;
  event.waitUntil((async () => {
    try {
      await Promise.allSettled([...pendingWrites]);
      const keys = (await caches.keys()).filter(key => key.startsWith(PREFIX));
      const files = await Promise.all(keys.map(async key => (await (await caches.open(key)).keys()).length));
      await Promise.all(keys.map(key => caches.delete(key)));
      if ((await caches.keys()).some(key => key.startsWith(PREFIX))) throw new Error("O cache foi recriado por outra aba. Feche as outras abas e tente novamente.");
      event.ports[0].postMessage({ ok: true, cacheCount: keys.length, fileCount: files.reduce((a, b) => a + b, 0) });
    } catch (error) { event.ports[0].postMessage({ ok: false, error: error.message || "Não foi possível limpar o cache." }); }
    finally { clearingCache = false; }
  })());
});

self.addEventListener("install", (event) => {
  // Let the browser activate the new worker once the previous worker has no clients.
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" }))),
  ));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => {
    const previous = keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE);
    // Keep the immediately previous files for pages restored by the browser.
    return Promise.all(previous.slice(0, -1).map((key) => caches.delete(key)));
  }));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)
      || url.pathname.startsWith(new URL("notas-lc-campo/", ROOT).pathname)) return;
  if (request.mode === "navigate") {
    if (url.pathname !== ROOT.pathname && url.pathname !== new URL("index.html", ROOT).pathname) return;
    event.respondWith(caches.match(ROOT.href, { cacheName: CACHE }).then(async (cached) => {
      if (cached) return cached;
      const response = await fetch(request).catch(() => Response.error());
      if (response.ok) await saveCachedResponse(ROOT.href, response.clone()).catch(() => undefined);
      return response;
    }));
    return;
  }
  event.respondWith(caches.match(request, { cacheName: CACHE }).then(async (cached) => {
    if (cached) return cached;
    if (url.pathname.startsWith(new URL("assets/", ROOT).pathname)
        || url.pathname.startsWith(new URL("_next/static/", ROOT).pathname)) {
      const previous = (await caches.keys()).filter((key) => key.startsWith(PREFIX) && key !== CACHE).at(-1);
      const oldAsset = previous && await caches.match(request, { cacheName: previous });
      if (oldAsset) return oldAsset;
    }
    const response = await fetch(request).catch(() => Response.error());
    if (response.ok) await saveCachedResponse(request, response.clone()).catch(() => undefined);
    return response;
  }));
});
