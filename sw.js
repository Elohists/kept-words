/* Words of Life — service worker: makes the app open with no internet.
   Bump VERSION whenever any app file changes so phones pick up the new files. */
const VERSION = "kw-1.6.5";
const SHELL = ["./", "index.html", "styles.css", "app.js", "painter.js", "docparse.js", "bible.js", "natural.js", "natural-worker.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
const RUNTIME = "kw-runtime";
const PHOTOS = "kw-photos";
const BIBLE = "kw-bible";
const TTS = "kw-tts";   // the natural voice's library and runtime (tts/): kept through updates; rename files if they change
// kept by the natural voice's library itself: the voice model and voices, downloaded once
const TTS_LIB_CACHES = ["transformers-cache", "kokoro-voices"];   // the Bible text (bible/bsb.json): kept through updates; give the file a new name if it ever changes
const MAX_PHOTOS = 80;

self.addEventListener("install", e => {
  // "reload" skips the browser's own 10-minute copy so a new version never installs old files
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![VERSION, RUNTIME, PHOTOS, BIBLE, TTS, ...TTS_LIB_CACHES, "kw-data"].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim(name, max) {
  const c = await caches.open(name); const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

// "cross-origin isolation": lets the natural voice use several of the phone's cores at once (SharedArrayBuffer).
// GitHub Pages can't send these headers, so the service worker adds them to the app's own files.
function isolate(res) {
  if (!res || res.type !== "basic" || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // the Google Doc connection is never cached here; the app keeps its own copy of the quotes
  if (/(^|\.)script\.google(usercontent)?\.com$/.test(url.hostname)) return;

  // the Bible text and the natural voice's files: saved copy first, downloaded once
  const big = url.origin === location.origin && (url.pathname.endsWith("/bible/bsb.json") ? BIBLE : /\/tts\/[^/]+$/.test(url.pathname) ? TTS : "");
  if (big) {
    e.respondWith(caches.open(big).then(c => c.match(req, { ignoreSearch: true }).then(r => r || fetch(req).then(res => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))).then(isolate));
    return;
  }
  // app files: try the network first so updates arrive, fall back to the saved copy offline
  if (url.origin === location.origin) {
    e.respondWith(fetch(req, { cache: "no-cache" }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match("index.html"))).then(isolate));
    return;
  }
  // fonts: saved copy first
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.match(req).then(r => (r && r.type !== "opaque") ? r : fetch(req).then(res => {
      if (res.type !== "opaque") { const copy = res.clone(); caches.open(RUNTIME).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // online photos: keep the most recent ones so a few still work offline
  if (url.hostname.endsWith("picsum.photos")) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(PHOTOS).then(c => c.put(req, copy)).then(() => trim(PHOTOS, MAX_PHOTOS)); }
      return res;
    })));
  }
});

/* ---------- hourly quote notifications ----------
   The hourly GitHub job sends a push with a random quote. If the app has saved its own list
   (which leaves out quotes hidden on this phone), a quote is picked from that list instead. */
async function pickSaved() {
  try {
    const c = await caches.open("kw-data");
    const r = await c.match("quotes.json");
    if (!r) return null;
    const list = await r.json();
    if (!list.length) return null;
    const [k, t, a] = list[Math.floor(Math.random() * list.length)];
    return { k, t, a };
  } catch { return null; }
}
const NO_AUTHOR_TITLE = "A word for you";   // the title for quotes with no author
self.addEventListener("push", e => {
  e.waitUntil((async () => {
    let sent = null;
    try { sent = e.data ? e.data.json() : null; } catch {}
    const q = (await pickSaved()) || sent || { t: "Open Words of Life for a quote.", a: "", k: "" };
    // iPhones cut a notification's title to one line but show several lines of body (all of it when
    // pressed and held), so the quote goes in the body and the author is the title. An empty title would
    // show as the app's name, right above iOS's own "from Words of Life" line.
    await self.registration.showNotification(q.a || NO_AUTHOR_TITLE, {
      body: q.t,
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: "kept-words-hourly",
      data: { k: q.k || "" },
    });
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const k = (e.notification.data && e.notification.data.k) || "";
  const target = "./" + (k ? "#q=" + encodeURIComponent(k.replace(/ /g, "-")) : "");
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) { if (k) w.postMessage({ open: k }); return w.focus(); }
    return self.clients.openWindow(target);
  })());
});
