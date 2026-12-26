/* Words of Life (repository: kept-words) — app logic.
   Quotes (and sermons, from a second doc) come from the owner's Google Docs through a private
   Apps Script web app (see apps-script/Code.gs). Sermons open with a PIN kept on the device.
   The connection link is kept only on the device (localStorage), never in this code.
   Favorites, hidden quotes, settings and your own photos also stay on the device. */
(() => {
"use strict";

const APP_VERSION = "1.13.1";
// public half of the notification signing key; the private half is a GitHub secret (VAPID_PRIVATE_KEY)
const VAPID_PUBLIC = "BBAwooJ8Jzujy0fpCuCps1YyIE0aIaeAS2H8fawmGUpYjWLUONTyV3tOKAjhF56P4EDaUy-6V-q-dwyEj5AnZlA";

/* ============ small helpers ============ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = n => n.toLocaleString("en-US");
const store = {
  get(k, d) { try { const v = localStorage.getItem("kw." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("kw." + k, JSON.stringify(v)); return true; } catch { return false; } }
};
const rid = (n = 10) => { const a = "abcdefghijkmnopqrstuvwxyz23456789"; let s = ""; const b = new Uint32Array(n); crypto.getRandomValues(b); for (const x of b) s += a[x % a.length]; return s; };
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const HEART = '<svg class="h" viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.7 3.6 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.4 0 5.6 3.2 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z"/></svg>';

let toastTimer;
function toast(msg, ms = 2200) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}
function copyText(text, okMsg = "Copied") {
  const fallback = () => { const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand("copy"); } catch {} ta.remove(); toast(ok ? okMsg : "Couldn't copy that."); };
  try { navigator.clipboard.writeText(text).then(() => toast(okMsg, 1300), fallback); } catch { fallback(); }
}
const ago = t => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24); return d < 30 ? `${d} day${d === 1 ? "" : "s"} ago` : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/* The stage: one screen-sized base that holds the whole app (see styles.css).
   With a see-through status bar (the page starts under the clock), iPhones cut off anything pinned to
   the screen a status bar's height above the bottom, but draw the page itself all the way down.
   So the stage is made as tall as the real screen. With a solid status bar it's just the page height. */
function standaloneMode() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }
function probeBox() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;width:1px;height:100%;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);box-sizing:content-box";
  document.documentElement.appendChild(probe);
  const cs = getComputedStyle(probe), r = { h: Math.round(parseFloat(cs.height)), top: parseFloat(cs.paddingTop) || 0 };
  probe.remove();
  return r;
}
function boxHeight() { return probeBox().h; }
let stageH = 0;
// Right after launch (or when opened from a notification) iOS can report the status bar's height as 0
// for a moment. The status bar style is fixed when the app is added to the Home Screen, so once this
// copy has seen its page under the status bar, remember it, and check again shortly after starting.
function underStatusBar() {
  if (!standaloneMode() || !/iPhone|iPad|iPod/.test(navigator.userAgent)) return false;
  if (probeBox().top > 0) { store.set("underBar", true); return true; }
  return store.get("underBar", false);
}
function fitStage() {
  let h = window.innerHeight;
  if (underStatusBar()) {
    const portrait = window.matchMedia("(orientation: portrait)").matches;
    const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    h = Math.max(full, window.innerHeight);
  }
  if (h !== stageH) { stageH = h; document.documentElement.style.setProperty("--stage-h", h + "px"); }
}
fitStage();
[100, 400, 1200, 3000].forEach(ms => setTimeout(fitStage, ms));
window.addEventListener("resize", fitStage);
window.addEventListener("pageshow", fitStage);
window.addEventListener("orientationchange", () => setTimeout(fitStage, 300));
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { fitStage(); setTimeout(fitStage, 400); } });
// the page is a little taller than iOS's view of the screen; keep it from sliding up (except while typing in a panel)
window.addEventListener("scroll", () => { if (window.scrollY && !document.querySelector("dialog.sheet[open]")) window.scrollTo(0, 0); }, { passive: true });

/* film grain tile */
(function makeGrain() {
  try {
    const c = document.createElement("canvas"); c.width = c.height = 160;
    const x = c.getContext("2d"); const d = x.createImageData(160, 160);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 26; }
    x.putImageData(d, 0, 0);
    document.documentElement.style.setProperty("--grain", `url(${c.toDataURL()})`);
  } catch {}
})();

/* ============ state ============ */
const EXAMPLES = [
  { id: "ex1", t: "Not all those who wander are lost.", a: "J.R.R. Tolkien" },
  { id: "ex2", t: "Hope is the thing with feathers that perches in the soul.", a: "Emily Dickinson" },
  { id: "ex3", t: "Act as if what you do makes a difference. It does.", a: "William James" },
  { id: "ex4", t: "Well done is better than well said.", a: "Benjamin Franklin" },
  { id: "ex5", t: "The best way out is always through.", a: "Robert Frost" },
].map(q => ({ ...q, ex: true }));

const S = {
  src: store.get("src", ""),            // Apps Script web app link (private)
  doc: store.get("doc", null),          // last good answer: {text, name, url, at}
  quotes: new Map(),                    // key -> {id, t, a, i}
  favs: new Set(store.get("favs", [])), // keys
  hidden: new Set(store.get("hidden", [])),
  photos: [],                           // [{id, url}] from IndexedDB
  mode: ({ all: "quotes", fav: "excerpts" })[store.get("mode", "quotes")] || store.get("mode", "quotes"),
  excerpts: new Map(),                  // key -> {id, x: true, title, book, bookN, chapter, chapterN, lines, i}
  xdoc: null,                           // last excerpts answer, kept in IndexedDB: {key, text, hash, names, urls, at}
  xloading: false, xerror: "",
  sermons: new Map(),                   // key -> {id, s: true, title, topic, lines, i}
  sdoc: null,                           // last sermons doc answer, kept in IndexedDB: {key, text, hash, name, url, at}
  sloading: false, serror: "", snone: false,
  unlocked: false,                      // set below: the PIN is asked once on each phone, then never again
  bg: store.get("bg", "painted"),
  font: store.get("font", "random"),
  loading: false, error: "",
};
const saveFavs = () => store.set("favs", [...S.favs]);
const saveHidden = () => { store.set("hidden", [...S.hidden]); if (typeof saveForNotifications === "function") saveForNotifications(); };
const isFav = q => !!q && S.favs.has(q.id);

/* ============ Google Doc connection ============ */
const validSrc = v => /^https:\/\/script\.google(usercontent)?\.com\/.+/.test(String(v || "").trim());
async function callScript(opts = {}, url = S.src) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal, cache: "no-store", redirect: "follow" });
    const body = await res.text();
    let j; try { j = JSON.parse(body); } catch { throw { code: /<html/i.test(body) ? "access" : "bad" }; }
    if (!j.ok) throw { code: "script", message: j.error || "" };
    return j;
  } catch (e) {
    if (e && e.name === "AbortError") throw { code: "timeout" };
    if (e instanceof TypeError) throw { code: navigator.onLine === false ? "offline" : "network" };
    throw e;
  } finally { clearTimeout(timer); }
}
function errText(e) {
  const c = e && e.code;
  if (c === "offline") return "You're offline. Showing the quotes saved on this phone.";
  if (c === "access") return "Google asked for a sign-in. In Apps Script, set the web app's access to “Anyone”, deploy again, and paste the new link.";
  if (c === "script") return "Your script answered with an error: " + (e.message || "unknown") + ".";
  if (c === "timeout") return "Google took too long to answer. Try Refresh in a minute.";
  if (c === "bad") return "That link didn't answer like the Words of Life script. Check that you pasted the web app link that ends in /exec.";
  // Google answers a link it won't serve publicly with a sign-in page, which the browser blocks; it looks like a network error
  if (c === "network") return "Google didn't hand over your quotes. Open your connection link in Safari: if it shows a sign-in page, set the web app's access to “Anyone” (Deploy → Manage deployments → edit → New version), and check the link ends in /exec.";
  return "Couldn't reach your Google Doc. Check your connection and try Refresh.";
}
function acceptDoc(j) {
  const same = S.quotes.size > 0 && !!S.doc && S.doc.text === (j.text || "");   // nothing new: the feed is left as it is
  S.doc = { text: j.text || "", name: j.name || "", url: j.url || "", at: Date.now() };
  if (!store.set("doc", S.doc)) console.warn("Couldn't cache the doc on this device");
  if (!same) applyQuotes(S.doc.text);
}
async function refresh(manual) {
  if (!S.src || S.loading) return;
  S.loading = true; renderSync();
  try {
    const j = await callScript();
    const before = S.quotes.size;
    acceptDoc(j);
    S.error = "";
    flushPending();
    const diff = S.quotes.size - before;
    if (manual) toast(diff > 0 && before ? `${fmt(diff)} new quote${diff === 1 ? "" : "s"}` : "Up to date with your Google Doc");
    else if (diff > 0 && before) toast(`${fmt(diff)} new quote${diff === 1 ? "" : "s"} from your Google Doc`, 2600);
  } catch (e) {
    console.warn("refresh", e);
    S.error = errText(e);
    if (manual || !S.quotes.size) toast(S.error, 4200);
    if (!S.quotes.size) resetTabs(["quotes"]);
  } finally { S.loading = false; renderSync(); }
}
async function addQuote(t, a) {
  const j = await callScript({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "add", t, a }) });
  acceptDoc(j);
}
/* quotes written while offline wait on the phone and go to the doc once it's reachable */
const pending = () => store.get("pending", []);
const isNetErr = e => e && ["offline", "network", "timeout"].includes(e.code);
let flushing = false;
async function flushPending() {
  if (flushing || !S.src) return;
  let list = pending(); if (!list.length) return;
  flushing = true;
  let sent = 0;
  try {
    while (list.length) {
      const q = list[0];
      if (!S.quotes.has(norm(q.t))) await addQuote(q.t, q.a);
      list = pending().slice(1); store.set("pending", list); sent++;
    }
  } catch (e) { console.warn("pending", e); }
  finally { flushing = false; }
  if (sent) toast(`${fmt(sent)} quote${sent === 1 ? "" : "s"} written offline ${sent === 1 ? "is" : "are"} now in your Google Doc`, 3000);
}
window.addEventListener("online", () => { refresh(false); });

/* ============ quotes ============ */
// the doc's quotes, then the ones under "Longer Quotes and Father's Handwritten Notes and Letters" that aren't among
// them already. Those are quotes (long: true) shown on the excerpts' panel (x: true).
function quoteMap(text) {
  const m = new Map(); let i = 0;
  for (const p of parseDocText(text)) m.set(p.k, { id: p.k, t: p.t, a: p.a, i: i++ });
  // each of Father's letters is one card with all its notes, also the ones that are in the main list on their own
  for (const p of parseLongQuotes(text)) if (!m.has(p.k)) {
    m.set(p.k, { id: p.k, long: true, x: true, t: p.t, a: p.a, quoted: p.quoted, book: p.source, chapter: "", chapterN: "", lead: "", under: p.about, title: p.title, lines: p.lines, notes: p.notes, i: i++ });
    // a note that was a favorite on its own card (1.11.0–1.11.2) makes its letter one
    for (const n of p.notes || []) if (!m.has(n.k) && S.favs.delete(n.k)) { S.favs.add(p.k); saveFavs(); }
  }
  return m;
}
function applyQuotes(text) {
  const wasEmpty = S.quotes.size === 0;
  const before = new Set(S.quotes.keys());
  S.quotes = quoteMap(text);
  updateCount(); saveForNotifications();
  if (wasEmpty || S.quotes.size === 0) { resetTabs(["quotes"]); return; }
  if (openFirst && S.quotes.has(openFirst)) { openOn(openFirst); return; }
  if (views.quotes.built) withView("quotes", () => mergeIntoFeed(before, S.quotes));
  updateDock();
}
/* new and removed items slot into the running feed without starting it over */
function mergeIntoFeed(before, now) {
  const added = [...now.keys()].filter(k => !before.has(k));
  const gone = new Set([...before].filter(k => !now.has(k)));
  const pool = new Set(realPool().map(q => q.id));
  deck = deck.filter(id => pool.has(id));
  for (const id of added) if (pool.has(id)) deck.splice(Math.floor(Math.random() * (deck.length + 1)), 0, id);
  cards.forEach((c, i) => {
    if (!c.qid) return;
    if (gone.has(c.qid) && i >= current) { const id = drawId(); if (id) c.qid = id; }
    fillCard(c);
  });
  if (cards.length - current < 4) appendCards(4);
  updateDock(); schedule();
  if ($("#sheetLibrary").open) renderLibrary();
}
/* the service worker picks notification quotes from this copy, so hidden quotes stay out of notifications */
let saveT;
function saveForNotifications() {
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    try {
      if (!("caches" in window) || !S.quotes.size) return;
      const list = [...S.quotes.values()].filter(q => !q.long && !S.hidden.has(q.id)).map(q => [q.id, q.t, q.a]);
      const c = await caches.open("kw-data");
      await c.put("quotes.json", new Response(JSON.stringify(list), { headers: { "Content-Type": "application/json" } }));
    } catch (e) { console.warn("save quotes", e); }
  }, 800);
}

/* ============ your photos (IndexedDB, on this device) ============ */
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open("keptwords", 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "key" });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn, store = "photos") => {
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction(store, mode); const req = fn(t.objectStore(store)); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); });
  };
  return {
    all: () => run("readonly", s => s.getAll()), put: o => run("readwrite", s => s.put(o)), del: id => run("readwrite", s => s.delete(id)),
    getDoc: key => run("readonly", s => s.get(key), "docs"), putDoc: o => run("readwrite", s => s.put(o), "docs"),
  };
})();
async function loadPhotos() {
  try {
    const rows = (await idb.all()) || [];
    S.photos.forEach(p => p.url && URL.revokeObjectURL(p.url));
    const th = new Map(store.get("photoThumbs", []).map(t => [t.id, t.th]));
    S.photos = rows.sort((a, b) => a.c - b.c).map(r => ({ id: r.id, url: URL.createObjectURL(r.blob), th: th.get(r.id) || "" }));
    setTimeout(makeThumbs, 1500);
  } catch (e) { console.warn("photos", e); S.photos = []; }
}

// a very small copy of each photo (~1 KB), kept in localStorage: the next time the app opens it knows its photos at
// once and shows these while the real ones are opened and decoded
let thumbing = false;
async function makeThumbs() {
  if (thumbing) return; thumbing = true;
  try {
    for (const p of S.photos.filter(p => !p.th)) {
      const img = new Image(); img.src = p.url;
      try { await img.decode(); } catch { continue; }
      const k = document.createElement("canvas"); k.width = 36; k.height = Math.max(8, Math.round(36 * img.naturalHeight / img.naturalWidth));
      const x = k.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, k.width, k.height);
      p.th = k.toDataURL("image/jpeg", .7);
      await new Promise(r => setTimeout(r, 120));   // one at a time, in the gaps
    }
    store.set("photoThumbs", S.photos.filter(p => p.th).map(p => ({ id: p.id, th: p.th })));
  } finally { thumbing = false; }
}

/* ============ feeds: one per tab, side by side ============ */
/* Each tab (Quotes · Favorites · Sermons) has its own feed — its own cards, shuffle and place — on a
   track that slides sideways, so changing tabs never loses your place. The rest of the code works on
   the "active" feed through feed / cards / deck / current / io; showTab and withView swap those over. */
const TABS = ["quotes", "excerpts", "sermons"];
if (!TABS.includes(S.mode)) S.mode = "quotes";
const track = document.createElement("div"); track.id = "track";
const firstFeed = $("#feed"); firstFeed.parentNode.insertBefore(track, firstFeed);
const views = {};
TABS.forEach((m, i) => {
  const el = i === 0 ? firstFeed : document.createElement("main");
  el.className = "feed"; el.dataset.tab = m; el.style.setProperty("--i", i);
  el.setAttribute("aria-label", { quotes: "Quotes", excerpts: "Excerpts", sermons: "Sermons" }[m]);
  track.appendChild(el);
  const v = views[m] = { m, el, cards: [], deck: [], current: 0, built: false };
  v.io = new IntersectionObserver(entries => onIntersect(v, entries), { root: el, threshold: [.55, .9] });
});
let view = views[S.mode], feed = view.el, cards = view.cards, deck = view.deck, current = 0, io = view.io;
let lastScene = "", lastPhoto = "";
function saveView() { view.cards = cards; view.deck = deck; view.current = current; }
function loadView(v) { view = v; feed = v.el; cards = v.cards; deck = v.deck; current = v.current; io = v.io; }
// run fn with tab m as the active feed (realPool and drawId read S.mode), then switch back
function withView(m, fn) {
  if (m === view.m) return fn();
  saveView(); const prev = view, prevMode = S.mode;
  loadView(views[m]); S.mode = m;
  try { return fn(); } finally { saveView(); loadView(prev); S.mode = prevMode; }
}
// do something to every tab's feed that has been built
function eachView(fn) { TABS.forEach(m => { if (views[m].built) withView(m, fn); }); updateDock(); }
function resetTabs(list) { list.forEach(m => { if (views[m].built) withView(m, resetFeed); }); updateDock(); }

function realPool() {
  const visible = m => [...m.values()].filter(q => !S.hidden.has(q.id));
  if (S.mode === "sermons") return S.unlocked ? visible(S.sermons) : [];
  if (S.mode === "excerpts") return visible(S.excerpts);
  return visible(S.quotes);
}
const exampleMode = () => S.mode === "quotes" && S.quotes.size === 0;
const getQ = id => S.quotes.get(id) || S.excerpts.get(id) || S.sermons.get(id) || EXAMPLES.find(e => e.id === id);
const hasPanel = c => c.type === "sermon" || c.type === "excerpt";
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function drawId() {
  if (!deck.length) {
    const pool = exampleMode() ? EXAMPLES : realPool();
    if (!pool.length) return null;
    deck = shuffle(pool.map(q => q.id));
    const recent = cards.slice(-3).map(c => c.qid);
    if (deck.length > 3 && recent.includes(deck[0])) deck.push(deck.shift());
  }
  return deck.shift();
}
// only your own photos: online photos came from a random photo service that can't be limited to nature
function photoPool() { return S.photos.length; }
function bgKind() {
  if (!photoPool()) return "paint";
  if (S.bg === "photos") return "photo";
  if (S.bg === "mix") return Math.random() < .5 ? "photo" : "paint";
  return "paint";
}
function pickPhoto() {
  const own = S.photos.length;
  let p = S.photos[Math.floor(Math.random() * own)];
  if (own > 1 && p.id === lastPhoto) p = S.photos[(S.photos.indexOf(p) + 1) % own];
  lastPhoto = p.id; return { own: p.id };
}
function assignBg(c) {
  const item = c.qid && getQ(c.qid);
  if (item && item.s) { c.kind = "paper"; c.seed = (Math.random() * 2 ** 32) >>> 0; return; }
  c.kind = bgKind();
  c.seed = (Math.random() * 2 ** 32) >>> 0;
  if (c.kind === "photo") c.photo = pickPhoto(c.seed);
  else { c.scene = chooseScene(rng(c.seed), lastScene); lastScene = c.scene; }
}
function fontSize(t) {
  const len = t.length, w = Math.min(feed.clientWidth || 390, 640);
  let px = 46 - Math.sqrt(len) * 1.65;
  if (len > 420) px -= Math.min(4, (len - 420) / 80);
  px = Math.max(15, Math.min(38, px));
  return px * Math.max(.85, Math.min(1.3, w / 390));
}
const FONTS = ["serif", "italic", "sans", "script"];
let lastFont = "";
function pickFont() {
  if (S.font !== "random") return S.font;
  const choices = FONTS.filter(f => f !== lastFont);
  return (lastFont = choices[Math.floor(Math.random() * choices.length)]);
}
const QUOTE_HTML = '<figure class="q"><blockquote class="q-text"></blockquote><figcaption class="q-meta"><span class="q-author"></span><span class="q-no"></span></figcaption></figure>';
const SERMON_HTML = '<article class="s"><h2 class="s-title"></h2><div class="s-body"></div></article>';
const EXCERPT_HTML = '<article class="s x"><div class="x-meta"><span class="x-book"></span><span class="x-chapter"></span></div><p class="x-lead"></p><h2 class="s-title"></h2><p class="x-lead x-under"></p><div class="s-body"></div></article>';
function fillCard(c) {
  const q = getQ(c.qid); if (!q) return;
  const el = c.el, type = q.s ? "sermon" : q.x ? "excerpt" : "quote";
  if (c.type !== type) {
    el.querySelectorAll(".q, .s").forEach(n => n.remove());
    el.classList.toggle("sermon", type === "sermon");
    el.classList.toggle("excerpt", type === "excerpt");
    if (sermonSizes) el.querySelectorAll(".s").forEach(n => sermonSizes.unobserve(n));
    el.insertAdjacentHTML("beforeend", type === "sermon" ? SERMON_HTML : type === "excerpt" ? EXCERPT_HTML : QUOTE_HTML);
    if (type !== "quote" && sermonSizes) { const art = el.querySelector(".s"); art._card = c; sermonSizes.observe(art); }
    // a card switching between quote and sermon needs the other kind of background
    if (c.type && (c.kind === "paper") !== (type === "sermon")) { releaseBg(c); assignBg(c); if (typeof schedule === "function") schedule(); }
    c.type = type;
  }
  if (q.s) { fillSermon(c, q); return; }
  if (q.x) { fillExcerpt(c, q); return; }
  const tx = el.querySelector(".q-text");
  tx.textContent = q.t; tx.style.setProperty("--fs", fontSize(q.t) + "px");
  const au = el.querySelector(".q-author"); au.textContent = q.a || ""; au.hidden = !q.a;
  el.querySelector(".q-no").innerHTML = q.ex ? '<span class="tag">Example</span>' : "";
}
function fillPanel(c, q) {
  const el = c.el;
  el.querySelector(".s-title").textContent = q.title;
  const body = el.querySelector(".s-body"); body.textContent = "";
  for (const l of q.lines) {
    const p = document.createElement("p"); p.className = "s-line";
    if (l.r) { const r = document.createElement("span"); r.className = "ref"; r.textContent = l.r; p.appendChild(r); }
    if (l.t) p.appendChild(document.createTextNode(l.t));
    if (l.c) { p.className = "s-cite"; p.textContent = l.c; }
    body.appendChild(p);
  }
}
// where an excerpt comes from: the book's name (no number) and "Chapter 1 · God Helps"
const excerptBook = q => q.book;
const excerptChapter = q => (q.chapterN ? `Chapter ${q.chapterN} · ` : "") + q.chapter;
function fillExcerpt(c, q) {
  fillPanel(c, q);
  // (a longer quote may have no letter, or only an author)
  for (const [cls, t] of [[".x-book", excerptBook(q)], [".x-chapter", excerptChapter(q)], [".s-title", q.title]]) { const n = c.el.querySelector(cls); n.textContent = t; n.hidden = !t; }
  const ld = c.el.querySelector(".x-lead"); ld.textContent = q.lead || ""; ld.hidden = !q.lead;
  const un = c.el.querySelector(".x-under"); un.textContent = q.under || ""; un.hidden = !q.under;   // a letter's "Read this when…"
  fitSermon(c);
  if (!c.el.isConnected) requestAnimationFrame(() => fitSermon(c));
}
function fillSermon(c, q) {
  fillPanel(c, q);
  fitSermon(c);
  // a card built before it's on the page (e.g. the first one after View in feed) is measured once it is
  if (!c.el.isConnected) requestAnimationFrame(() => fitSermon(c));
}
/* size the sermon's text so the whole outline fits its panel; very long ones scroll inside the panel */
// When a sermon's panel changes size after it was fitted — iOS can report the clock and home-bar areas a moment
// after launch, which shrinks the panel; hiding or showing the buttons changes it too — fit it again.
const sermonSizes = "ResizeObserver" in window ? new ResizeObserver(entries => {
  for (const e of entries) {
    const c = e.target._card;
    if (c && hasPanel(c) && Math.abs((c.fitH || 0) - e.target.clientHeight) > 1) fitSermon(c);
  }
}) : null;
function fitSermon(c) {
  const art = c.el.querySelector(".s");
  if (!art || !c.el.isConnected || !c.el.clientHeight) return;
  const body = art.querySelector(".s-body");
  art.classList.remove("scrolls", "short");
  c.fitH = art.clientHeight;
  // fits when the last line ends at least 3 px above the panel's bottom edge (measured from where the lines
  // really are, not scrollHeight, and with a margin so "only just fits" can't round the wrong way)
  const fits = px => {
    art.style.setProperty("--ss", px + "px");
    const last = body.lastElementChild; if (!last) return true;
    return last.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom - 3;
  };
  body.scrollTop = 0;
  // excerpts are running prose: keep them a little larger, and let the longest scroll
  const MAX = c.type === "excerpt" ? 17 : 17.5, MIN = c.type === "excerpt" ? 12.5 : 11.5;
  // a longer quote with room to spare: the panel closes around it, in the middle of the screen
  if (fits(MAX)) { if ((getQ(c.qid) || {}).long) art.classList.add("short"); return; }
  if (!fits(MIN)) { art.classList.add("scrolls"); art.classList.remove("at-end"); fits(c.type === "excerpt" ? 14 : 12.5); body.scrollTop = 0; return; }
  let lo = MIN, hi = MAX;
  for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  fits(Math.floor(lo * 4) / 4);
}
function makeCard(qid) {
  const el = document.createElement("section");
  el.className = "card";
  el.innerHTML = '<div class="scrim"></div>';
  const c = { el, qid, painted: false, font: pickFont() };
  el.dataset.font = c.font;
  assignBg(c); fillCard(c);
  return c;
}
function appendCards(n) {
  for (let i = 0; i < n; i++) {
    const id = drawId(); if (!id) break;
    const c = makeCard(id); cards.push(c); feed.appendChild(c.el); io.observe(c.el);
    if (hasPanel(c)) fitSermon(c);
  }
}
function introCard(kind) {
  const el = document.createElement("section");
  el.className = "card";
  const fig = document.createElement("div");
  fig.className = "q intro";
  if (kind === "loading") {
    fig.innerHTML = "<h1>Words of Life</h1><p>Opening your quotes…</p>";
  } else if (kind === "connect") {
    fig.innerHTML = `<h1>Words of Life</h1>
      <p>Connect your Google Doc and every quote in it comes back to you here, one at a time.</p>
      <input type="url" id="f-connect" placeholder="Paste your connection link" autocomplete="off" spellcheck="false" aria-label="Connection link">
      <div class="row"><button class="btn solid" data-act="connect">Connect</button></div>
      <span class="hint">Swipe up to see a few examples first</span>`;
  } else if (kind === "error") {
    fig.innerHTML = `<h1>Couldn't open your quotes</h1><p></p><div class="row"><button class="btn solid" data-act="retry">Try again</button><button class="btn" data-act="settings">Settings</button></div>`;
    fig.querySelector("p").textContent = S.error;
  } else if (kind === "nofav") {
    fig.innerHTML = `<h1>No favorites yet</h1><p>Double-tap any quote or sermon, or tap the heart below it, to keep it here.</p><div class="row"><button class="btn solid" data-act="all">Show all quotes</button></div>`;
  } else if (kind === "locked") {
    fig.innerHTML = `<h1>Sermons</h1><p>Enter your PIN to open them.</p><div class="row"><button class="btn solid" data-act="unlock">Unlock</button></div>`;
  } else if (kind === "xloading") {
    fig.innerHTML = "<h1>Excerpts</h1><p>Opening your sermon books…</p>";
  } else if (kind === "xerror") {
    fig.innerHTML = `<h1>Couldn't open your excerpts</h1><p></p><div class="row"><button class="btn solid" data-act="xretry">Try again</button></div>`;
    fig.querySelector("p").textContent = S.xerror;
  } else if (kind === "sloading") {
    fig.innerHTML = "<h1>Sermons</h1><p>Opening your sermons…</p>";
  } else if (kind === "serror") {
    fig.innerHTML = `<h1>Couldn't open your sermons</h1><p></p><div class="row"><button class="btn solid" data-act="sretry">Try again</button></div>`;
    fig.querySelector("p").textContent = S.serror;
  }
  el.appendChild(document.createElement("div")).className = "scrim";
  el.appendChild(fig);
  const c = { el, qid: null, intro: kind, painted: false, kind: "paint", seed: (Math.random() * 2 ** 32) >>> 0 };
  c.scene = chooseScene(rng(c.seed), lastScene); lastScene = c.scene;
  return c;
}
let openFirst = null;
function takeHashQuote() {
  const m = location.hash.match(/^#q=(.+)$/);
  if (!m) return false;
  const k = decodeURIComponent(m[1]).replace(/-/g, " ");
  history.replaceState(null, "", location.pathname);
  if (!S.quotes.has(k)) { openFirst = k; return false; }
  openFirst = k; return true;
}
function resetFeed() {
  view.built = true;
  cards.forEach(c => { io.unobserve(c.el); releaseBg(c); });
  feed.innerHTML = ""; cards = []; deck = []; current = 0;
  if (openFirst && getQ(openFirst) && !getQ(openFirst).ex && (S.unlocked || !getQ(openFirst).s)) { deck = [openFirst]; }
  let lead = null;
  if (!S.src) lead = "connect";
  else if (S.mode === "sermons") lead = !S.unlocked ? "locked" : S.sermons.size ? null : (S.serror ? "serror" : "sloading");
  else if (S.mode === "excerpts") lead = S.excerpts.size ? null : (S.xerror ? "xerror" : "xloading");
  else if (!S.quotes.size) lead = S.error ? "error" : "loading";
  if (lead) { const c = introCard(lead); cards.push(c); feed.appendChild(c.el); io.observe(c.el); }
  if (deck.length && deck[0] === openFirst) { openFirst = null; const first = drawId(); const c = makeCard(first); cards.push(c); feed.appendChild(c.el); io.observe(c.el); }
  // the first card on its own first, so it's on screen as soon as possible; topUp adds the rest
  if (lead === "connect") appendCards(5);
  else if (!lead && cards.length < 2) appendCards(2 - cards.length);
  feed.scrollTop = 0;
  updateDock(); schedule();
  const v = view; topT = setTimeout(() => { if (view === v) topUp(); }, 60);
}

/* ---- backgrounds: ready before you get there (1.13.0) ----
   A card near the current one first gets a tiny preview of its picture (.mini: the same scene painted a few dozen
   pixels wide, or the photo's saved thumbnail), so even the fastest swipe never lands on an empty card. The real
   picture follows, up to AHEAD cards ahead: photos are decoded by the browser, painted scenes and paper by
   paint-worker.js. Where workers can't paint (iOS before 16.4), the main thread does it between swipes. */
const SCALE = Math.min(window.devicePixelRatio || 1, 1.5), AHEAD = 5;
const queue = new Set(); let pumpT = 0, jobN = 0;
const painters = { all: [], jobs: new Map(), off: typeof OffscreenCanvas === "undefined" || typeof Worker === "undefined" };
function paintersFailed(why) {
  if (painters.off) return;
  console.warn("painting on the main thread:", why);
  painters.off = true; painters.all.forEach(w => w.terminate()); painters.all = [];
  const cs = [...painters.jobs.values()].map(j => { clearTimeout(j.timer); return j.c; }); painters.jobs.clear();
  cs.forEach(c => { c.painted = false; c.job = 0; queue.add(c); }); pump();
}
function painter() {   // the least busy of two workers
  if (painters.off) return null;
  try {
    while (painters.all.length < 2) {
      const w = new Worker("paint-worker.js"); w.load = 0;
      w.onmessage = e => painted(w, e.data); w.onerror = e => { e.preventDefault && e.preventDefault(); paintersFailed(e.message || "worker error"); };
      painters.all.push(w);
    }
  } catch (e) { paintersFailed(e); return null; }
  return painters.all[0].load <= painters.all[1].load ? painters.all[0] : painters.all[1];
}
function painted(w, d) {
  if (d.fail) { paintersFailed(d.fail); return; }
  w.load--;
  const j = painters.jobs.get(d.id); painters.jobs.delete(d.id);
  if (j) clearTimeout(j.timer);
  if (j && j.c.job === d.id) {
    const cv = document.createElement("canvas"); cv.width = d.bmp.width; cv.height = d.bmp.height;
    cv.getContext("2d").drawImage(d.bmp, 0, 0);
    if (j.c.kind !== "paper") setScrim(j.c, d.lum);
    showBg(j.c, cv);
  }
  d.bmp.close(); pump();
}
const setScrim = (c, lum) => c.el.style.setProperty("--scrim", String(Math.min(.62, Math.max(.22, .18 + lum * .6)).toFixed(2)));
function showBg(c, el) {
  el.classList.add("bg", "fade");
  const m = c.mini; c.bgEl = el; c.job = 0;
  if (m) { m.after(el); c.mini = null; setTimeout(() => m.remove(), 350); } else c.el.prepend(el);
}
function showMini(c) {
  if (c.mini || c.bgEl || c.kind === "paper") return;   // paper cards have a paper-coloured base
  let m;
  if (c.kind === "photo") {
    const p = S.photos.find(x => x.id === c.photo.own); if (!p || !p.th) return;
    m = document.createElement("img"); m.alt = ""; m.src = p.th; c.el.style.setProperty("--scrim", ".44");
  } else {
    m = document.createElement("canvas"); m.width = 44; m.height = Math.round(44 * (window.innerHeight / window.innerWidth || 2));
    try { setScrim(c, paint(m, c.seed, c.scene)); } catch { return; }
  }
  m.className = "bg mini"; c.mini = m; c.el.prepend(m);
}
function ensureBg(c) {
  if (c.painted) return;
  showMini(c);
  c.painted = true;
  const job = c.job = ++jobN;
  if (c.kind === "photo" && c.photo) {
    const p = S.photos.find(x => x.id === c.photo.own);
    if (p && !p.url) { c.painted = false; c.job = 0; return; }   // the photos are still being opened: schedule() runs again after
    const toPaint = () => { if (c.job !== job) return; releaseBg(c); c.kind = "paint"; c.scene = chooseScene(rng(c.seed), ""); ensureBg(c); };
    if (!p) { toPaint(); return; }
    const img = new Image(); img.alt = ""; img.decoding = "async"; img.src = p.url; c.bgEl = img;
    c.el.style.setProperty("--scrim", ".44");
    const show = () => { if (c.job === job) showBg(c, img); };
    // shown once it's decoded, so it never arrives in strips or holds up a swipe
    img.decode ? img.decode().then(show, () => { img.complete && img.naturalWidth ? show() : toPaint(); }) : (img.onload = show, img.onerror = toPaint);
    return;
  }
  const paper = c.kind === "paper", scale = paper ? 1 : SCALE;
  const w = Math.round((c.el.clientWidth || window.innerWidth) * scale), h = Math.round((c.el.clientHeight || window.innerHeight) * scale);
  const wk = painter();
  if (wk) {
    wk.load++;
    // a worker that never answers (twice: the first time may just be the phone waking up) is given up on
    const wait = again => setTimeout(() => { const j = painters.jobs.get(job); if (!j) return; if (again) j.timer = wait(false); else paintersFailed("no answer"); }, 5000);
    painters.jobs.set(job, { c, timer: wait(true) });
    wk.postMessage({ id: job, seed: c.seed, scene: c.scene, w, h, paper });
    return;
  }
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  try { if (paper) paintPaper(cv, c.seed); else setScrim(c, paint(cv, c.seed, c.scene)); } catch (e) { console.error(e); }
  showBg(c, cv);
}
function releaseBg(c) {
  if (c.mini) { c.mini.remove(); c.mini = null; }
  if (c.bgEl) { if (c.bgEl.tagName === "CANVAS") c.bgEl.width = c.bgEl.height = 0; c.bgEl.remove(); }
  c.bgEl = null; c.painted = false; c.job = 0;   // a picture still being painted for it is thrown away when it comes
}
function schedule() {
  cards.forEach((c, i) => {
    const d = i - current;
    if (d >= -2 && d <= AHEAD) { if (!c.painted) { showMini(c); queue.add(c); } }
    else if (d < -4 || d > AHEAD + 3) { queue.delete(c); if (c.painted || c.mini) releaseBg(c); }
  });
  pump();
}
function pump() {
  clearTimeout(pumpT);
  while (queue.size) {
    // the current card first, then the ones ahead, then the ones behind
    const far = c => { const d = cards.indexOf(c) - current; return d < 0 ? .5 - d * 2 : d; };
    const next = [...queue].sort((a, b) => far(a) - far(b))[0], photo = next.kind === "photo";
    if (!cards.includes(next)) { queue.delete(next); continue; }
    if (!photo && !painters.off && painters.all.length && Math.min(...painters.all.map(w => w.load)) >= 1) return;   // carries on when a worker is free
    if (!photo && painters.off) {
      // painting here would stutter a moving swipe
      if (Date.now() - lastScroll < 180) { pumpT = setTimeout(pump, 90); return; }
      queue.delete(next); ensureBg(next); pumpT = setTimeout(pump, 30); return;
    }
    queue.delete(next); ensureBg(next);
  }
}
// keep enough cards ahead for a run of quick swipes; built a few at a time, so no swipe waits for all of them
let topT = 0;
function topUp() {
  clearTimeout(topT);
  const v = view, left = cards.length - 1 - current, panel = hasPanel(cards[current] || {}), n = cards.length;
  if (left >= (panel ? 5 : 8) || !cards.some(c => c.qid)) return;
  // panels are measured to fit their text: with some in hand, that waits until the swipe has settled
  if (panel && left > 2 && Date.now() - lastScroll < 180) { topT = setTimeout(() => { if (view === v) topUp(); }, 90); return; }
  appendCards(panel ? 1 : 2);
  if (cards.length === n) return;
  schedule(); topT = setTimeout(() => { if (view === v) topUp(); }, 25);
}
function onIntersect(v, entries) {
  for (const e of entries) {
    if (!e.isIntersecting || e.intersectionRatio <= .55) continue;
    if (v === view) { const i = cards.findIndex(c => c.el === e.target); if (i >= 0 && i !== current) { current = i; onCurrent(); } }
    else { const i = v.cards.findIndex(c => c.el === e.target); if (i >= 0) v.current = i; }
  }
}
/* Building new cards (sermons especially: their text is measured several times to fit) and painting
   backgrounds is done once a swipe has settled, never in the middle of one, so the slide stays smooth. */
let lastScroll = 0, idleT = null;
function whenSettled(fn) {
  clearTimeout(idleT);
  const wait = 180 - (Date.now() - lastScroll);
  if (wait > 0) idleT = setTimeout(() => whenSettled(fn), wait); else fn();
}
function onCurrent() {
  updateDock();
  const pc = cards[current]; if (pc && pc.qid) store.set("place", { m: view.m, id: pc.qid, at: Date.now() });
  topUp(); schedule();
  whenSettled(() => {
    const cc = cards[current];
    if (cc && hasPanel(cc) && cc.el.querySelector(".s") && Math.abs((cc.fitH || 0) - cc.el.querySelector(".s").clientHeight) > 1) fitSermon(cc);
    topUp();
  });
}
function curQuote() { const c = cards[current]; return c && c.qid ? getQ(c.qid) : null; }
function updateDock() {
  const q = curQuote();
  const dock = $("#dock");
  if (q) dock.removeAttribute("data-off"); else dock.setAttribute("data-off", "");
  const fav = isFav(q);
  $("#btnFav").setAttribute("aria-pressed", String(fav));
  $("#btnFav").setAttribute("aria-label", fav ? "Remove from favorites" : "Add to favorites");
  $("#btnFav").disabled = !q || !!q.ex;
  $("#btnMore").disabled = !q || !!q.ex;
  $("#btnSpeak").disabled = $("#btnAuto").disabled = !q || !!q.ex || !(speech || chosenCloud());
  // moving to another card stops the reading, unless it's keeping going: then it reads the card you moved to.
  // Switching tabs always stops it.
  if (speaking && (!q || q.id !== speaking.id)) {
    const me = speaking;
    if (me.auto && me.moving && Date.now() - me.moving < 1500 && view.m === me.tab) { /* still gliding to the next card */ }
    else if (me.auto && q && !q.ex && view.m === me.tab) {
      clearTimeout(me.next); speech.cancel(); me.id = q.id;
      clearTimeout(handMove);
      handMove = setTimeout(() => whenSettled(() => { const cq = curQuote(); if (speaking === me && cq && cq.id === me.id) speak(cq, true); }), 250);
    } else stopSpeaking();
  }
}
function updateCount() {
  const n = (S.mode === "sermons" ? S.sermons : S.mode === "excerpts" ? S.excerpts : S.quotes).size;
  $("#btnLibrary").setAttribute("aria-label", `Open your library, ${fmt(n)} ${S.mode}`);
}

/* ============ gestures and buttons ============ */
let tapTimer = null, lastTap = 0;
track.addEventListener("click", e => {
  const act = e.target.closest("[data-act]");
  if (act) {
    const a = act.dataset.act;
    if (a === "connect") connect($("#f-connect").value);
    else if (a === "retry") { S.error = ""; resetTabs(["quotes"]); refresh(true); }
    else if (a === "xretry") { S.xerror = ""; resetTabs(["excerpts"]); refreshExcerpts(true); }
    else if (a === "settings") openSettings();
    else if (a === "all") showTab("quotes");
    else if (a === "unlock") askPin(() => showTab("sermons", 0));
    else if (a === "sretry") { S.serror = ""; resetFeed(); refreshSermons(true); }
    return;
  }
  if (e.target.closest("input")) return;
  if (selecting()) return;   // tapping while text is selected (moving the handles) shouldn't hide the buttons
  const now = Date.now();
  if (now - lastTap < 320) {
    clearTimeout(tapTimer); lastTap = 0;
    const q = curQuote(); if (q && !q.ex) { burst(); if (!isFav(q)) toggleFav(q, true); }
    return;
  }
  lastTap = now;
  tapTimer = setTimeout(() => document.body.classList.toggle("bare"), 320);
});
function burst() { const b = $("#burst"); b.classList.remove("go"); void b.offsetWidth; b.classList.add("go"); }
function toggleFav(q, force) {
  if (!q || q.ex) return;
  const f = force ?? !isFav(q);
  if (f) S.favs.add(q.id); else S.favs.delete(q.id);
  saveFavs(); updateDock();
  toast(f ? "Added to favorites" : "Removed from favorites", 1300);
}
const longText = q => `${q.quoted ? `“${q.t}”` : q.t}\n— ${q.a}`;
const quoteText = q => q.notes ? [q.title, q.under, "", q.notes.map(longText).join("\n\n")].join("\n") : q.long ? longText(q) : q.x
  ? [...(q.lead ? [q.lead] : []), q.title === "Chapter Introduction" ? "Chapter Introduction — " + q.chapter : q.title, `${excerptBook(q)} · ${excerptChapter(q)}`, "", ...q.lines.map(l => l.r || l.t)].join("\n")
  : q.s
  ? [q.title, ...q.lines.map(l => (l.r ? `(${l.r}) ` : "") + l.t)].join("\n")
  : `“${q.t}”${q.a ? "\n— " + q.a : ""}`;

/* ============ reading aloud ============
   The speaker button reads the quote, excerpt or sermon on screen with the phone's own voices
   (works offline). Scripture references are read out in full ("Psalm 121, verses 1 to 2").
   Reading stops when you move to another card, switch tabs or leave the app. */
const SAY = { "Ahnsahnghong": "Ahn Sahng-hong" };   // names voices get wrong, as they should be said
const speech = window.speechSynthesis || null;
let speaking = null;   // {id, parts} while reading
function sayRef(r) {
  const ps = typeof parseRefs === "function" ? parseRefs(r) : [];
  if (!ps.length) return r;
  const ord = { 1: "First", 2: "Second", 3: "Third" };
  return ps.map(p => {
    let n = BIBLE_BOOKS[p.b].replace(/^([1-3]) /, (_, d) => ord[d] + " ");
    if (n === "Psalms" && p.c2 === p.c) n = "Psalm";
    if (!p.v) return `${n} ${p.c}` + (p.c2 !== p.c ? ` to ${p.c2}` : "");
    if (p.c2 !== p.c) return `${n} ${p.c}, verse ${p.v}, to chapter ${p.c2}, verse ${p.v2}`;
    if (p.open || p.v2 >= 999) return `${n} ${p.c}, from verse ${p.v}`;
    return `${n} ${p.c}, ` + (p.v2 !== p.v ? `verses ${p.v} to ${p.v2}` : `verse ${p.v}`);
  }).join("; ");
}
function spokenParts(q, max = 220) {
  const parts = [];
  if (q.long) {
    // a letter is read straight through, without the notes' titles
    if (q.title) parts.push(q.title.replace("#", "number "));
    if (q.under) parts.push(q.under);
    for (const l of q.lines) { if (l.r) parts.push(sayRef(l.r) + "."); if (l.t) parts.push(l.t); }
    if (q.book) parts.push(q.book);
  } else if (q.x) {
    if (q.lead) parts.push(q.lead);
    parts.push(q.title === "Chapter Introduction" ? "Chapter Introduction. " + q.chapter : q.title);
    for (const l of q.lines) { if (l.r) parts.push(sayRef(l.r) + "."); if (l.t) parts.push(l.t); }
  } else if (q.s) {
    parts.push(q.title);
    for (const l of q.lines) parts.push((l.r ? sayRef(l.r) + ". " : "") + l.t);
  } else {
    parts.push(q.t);
    if (q.a) parts.push(q.a);
  }
  // short pieces, one or two sentences each: iPhones can stop partway through very long ones
  const out = [];
  for (let p of parts) {
    for (const [k, v] of Object.entries(SAY)) p = p.split(k).join(v);
    // references inside a sentence: "(Mal 3:8–9, 2 Ch 31:4–21)" → "(Malachi 3, verses 8 to 9; Second Chronicles 31, …)"
    p = p.replace(/\(([^()]*\d+\s*:\s*\d[^()]*)\)/g, (m, r) => { const t = sayRef(r); return t === r ? m : "(" + t + ")"; });
    const sentences = p.replace(/\s+/g, " ").trim().match(/[^.!?;:]+[.!?;:]*["”’)]*\s*/g) || [];
    let cur = "";
    for (const s of sentences) {
      if (cur && (cur + s).length > max) { out.push(cur.trim()); cur = ""; }
      cur += s;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.filter(t => /[\p{L}\p{N}]/u.test(t));
}
// a downloaded voice can show its quality only in its ID ("com.apple.voice.premium.en-US.Ava"), not its name
const voiceQuality = v => /premium/i.test(v.name + " " + v.voiceURI) ? "Premium" : /enhanced/i.test(v.name + " " + v.voiceURI) ? "Enhanced" : "";
const NOVELTY = /\b(novelty|eloquence|bells|bad news|bahh|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|fred|junior|ralph|kathy|grandma|grandpa|rocko|shelley|flo|eddy|reed|sandy)\b/i;
function englishVoices() {
  if (!speech) return [];
  const rank = v => ({ Premium: 0, Enhanced: 1 })[voiceQuality(v)] ?? (/^(Ava|Samantha|Zoe|Evan|Nathan|Allison|Susan|Tom|Karen|Daniel|Moira|Serena)\b/.test(v.name) ? 2 : 3);
  return speech.getVoices().filter(v => /^en\b|^en[-_]/i.test(v.lang) && !NOVELTY.test(v.name + " " + v.voiceURI))
    .sort((a, b) => rank(a) - rank(b) || (/en[-_]US/i.test(b.lang) - /en[-_]US/i.test(a.lang)) || a.name.localeCompare(b.name));
}
function voiceLabel(v) {
  const q = voiceQuality(v), base = v.name.replace(/\s*\([^)]*\)/g, "").trim() || v.name;
  return base + (q ? ` (${q})` : "") + (/en[-_]US/i.test(v.lang) ? "" : ` · ${v.lang.replace("_", "-")}`);
}
function pickVoice() {
  const vs = englishVoices(), want = store.get("voice", "");
  return vs.find(v => v.voiceURI === want) || vs[0] || null;
}
/* Reading on after you leave the app: iPhones suspend a web app in the background unless it's playing
   sound, so while reading, a silent sound plays on a loop. That also puts Words of Life on the lock screen
   and in Control Center, where pausing stops the reading. */
let keepAwake = null, boosted = null, silentURL = "";
function silentWav() {
  if (silentURL) return silentURL;
  // one second of silence as a WAV file (8 kHz, 16-bit, mono)
  const n = 8000, buf = new ArrayBuffer(44 + n * 2), d = new DataView(buf);
  const w = (o, s) => [...s].forEach((ch, i) => d.setUint8(o + i, ch.charCodeAt(0)));
  w(0, "RIFF"); d.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 16000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true);
  w(36, "data"); d.setUint32(40, n * 2, true);
  return (silentURL = URL.createObjectURL(new Blob([buf], { type: "audio/wav" })));
}
let ourPause = false;
function newPlayer() {
  const a = new Audio(silentWav()); a.loop = true; a.setAttribute("playsinline", "");
  // for Voice details: when the sound is paused by something other than the app (a call, Siri, another app)
  a.addEventListener("pause", () => { if (!ourPause && speaking && !a.ended) cloudNote("the iPhone paused the sound" + (document.visibilityState === "hidden" ? " (in the background)" : "")); });
  return a;
}
/* The lifeline (1.9.3): while reading (not over music), a second <audio> loops silence the whole time, from the
   tap until reading stops, and is never switched. iOS keeps a web app running in the background only while
   something is playing; the speech player stops for a moment at the end of every piece and card, and that gap
   could let iOS suspend the app before the next piece started. */
document.addEventListener("visibilitychange", () => { if (speaking) cloudNote(document.visibilityState === "hidden" ? "left the app while reading" : "back in the app"); });
let lifeline = null;
function startLifeline() {
  if (mixing()) return;
  lifeline = lifeline || newPlayer();
  if (lifeline.paused) { lifeline.loop = true; const p = lifeline.play(); if (p && p.catch) p.catch(e => cloudNote("background sound refused (" + (e && e.name || e) + ")")); }
}
/* The booster (Over my music only, 1.9.2): the voice goes through Web Audio, a compressor that brings up the
   quieter parts of speech (Web Audio adds its own make-up gain), a little more gain, and a limiter so it never
   crackles, so it stands out over Spotify or Apple Music. Only there, because Web Audio can go quiet when the
   app is in the background, and with Over my music on, reading stops in the background anyway. It's a separate
   <audio>: once an element is routed through Web Audio it can't go back, and the normal player must stay plain. */
let boostCtx = null;
const BOOST_GAIN = 1.6;
function boostPlayer() {
  if (boosted) return boosted;
  const a = newPlayer();
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -30; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
    const gain = ctx.createGain(); gain.gain.value = BOOST_GAIN;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
    comp.connect(gain); gain.connect(lim); lim.connect(ctx.destination);
    ctx.createMediaElementSource(a).connect(comp);   // last, so if Web Audio fails the element still plays as usual
    boostCtx = ctx;
  } catch (e) { console.warn("booster", e); }
  return (boosted = a);
}
// Web Audio starts suspended until a tap; iOS can also suspend it (a call, Siri): wake it before playing
function wakeBooster() { if (boostCtx && boostCtx.state !== "running") try { boostCtx.resume().catch(() => {}); } catch {} }
const player = () => mixing() ? (boostPlayer(), wakeBooster(), boosted) : (keepAwake = keepAwake || newPlayer());
// silence between clips keeps the app awake in the background while the next one is being made
function playSilence() {
  const a = player(); a.onended = null;
  if (a.loop && !a.paused && a.src === silentURL) return;
  a.loop = true; a.src = silentURL; const p = a.play(); if (p && p.catch) p.catch(() => {});
}
let clipEnd = null;
// play one clip of speech; resolves "ended", "stopped", or what went wrong
function playClip(url) {
  stopClip();
  return new Promise(res => {
    const a = player(); clipEnd = res;
    const fin = v => { if (clipEnd === res) { clipEnd = null; a.onerror = null; res(v); } };
    a.onended = () => fin("ended");
    a.onerror = () => fin("couldn't play the sound" + (a.error ? ` (${a.error.code})` : ""));
    a.loop = false; a.src = url;
    const p = a.play(); if (p && p.catch) p.catch(e => fin("couldn't play the sound (" + (e && e.name || e) + ")"));
  });
}
function stopClip() { if (clipEnd) { const r = clipEnd; clipEnd = null; r("stopped"); } }
/* Google's voices (Cloud Text-to-Speech), asked for through the owner's Apps Script ("speak", with the key kept
   there). Chosen in Settings as "google:<voice name>". The speech comes back as MP3 and plays through the same
   <audio> as the silent loop. When it fails (offline, no key, an old script), the iPhone voice reads instead until
   the next tap of a reading button, and the reason shows in Settings. */
// One Google voice only (the owner's choice, 1.8.1): speech is saved per voice and speed, so switching would
// fetch everything again. The speed buttons are gone for the same reason; the stored kw.rate stays as it was.
const GOOGLE_VOICES = [["en-GB-Chirp3-HD-Charon", "Charon", "British man"]];
// any other Google voice, or the built-in voice (1.6.x), becomes that one
{ const v = String(store.get("voice", "")); if (/^kokoro:/.test(v) || (/^google:/.test(v) && !GOOGLE_VOICES.some(g => "google:" + g[0] === v))) store.set("voice", "google:" + GOOGLE_VOICES[0][0]); }
const chosenCloud = () => /^google:/.test(store.get("voice", ""));
const cloudVoice = () => String(store.get("voice", "")).slice(7) || GOOGLE_VOICES[0][0];
let cloudBroken = "", cloudProblem = "", speechReady = false;
const cloudLog = [];   // shown under "Voice details" in Settings
function cloudNote(t) { cloudLog.push(`${new Date().toTimeString().slice(0, 8)} ${t}`); if (cloudLog.length > 30) cloudLog.shift(); drawCloud(); }
function cloudMsg(e) {
  if (e instanceof Error) return e.message;
  if (e && e.code === "script") {
    const m = e.message || "";
    if (m === "unknown action") return "the Apps Script needs updating (paste the new Code.gs and deploy a new version)";
    if (m === "no voice key") return "the voice key isn't in Apps Script yet (Script Properties → TTS_KEY)";
    return m.replace(/^google: /, "Google says: ").replace(/^drive: /, "Google Drive says: ");
  }
  if (e && e.code === "offline") return "you're offline";
  if (e && e.code === "month") return "this month's free amount is used";
  if (e && e.code === "timeout") return "Google took too long";
  return "couldn't reach your Apps Script";
}
function cloudFailed(why, me, q) {
  cloudProblem = why; cloudNote("problem: " + why);
  if (document.visibilityState === "hidden" && speaking === me) {
    const n = (me.tries || 0) + 1;
    if (n <= 3) {
      cloudNote(`in the background: trying this card again in ${n * 5} s`);
      playSilence();
      me.next = setTimeout(() => { if (speaking === me) { cloudTracks.delete(trackKey(q.id)); speak(q, me.auto, n); } }, n * 5000);
      return;
    }
  }
  cloudBroken = why;
  toast(`Google's voice didn't work: ${why}. Reading with the iPhone voice instead.`, 4600);
  if (speaking === me) { if (speech) speak(q, me.auto); else stopSpeaking(); }
}
// asks the script for speech for a few pieces at once (Google makes them side by side); resolves to blob URLs, in order
// speech already heard is kept on the phone (up to 1.2 GB, ~85 hours; the least recently played goes first), so hearing a card
// again is instant, works offline and isn't asked of Google again. Kept by piece: voice + speed + text.
const VOICE_CACHE = "kw-voice", VOICE_CACHE_MAX = 1.2e9;   // ~85 h: room for every quote and excerpt (~750 MB)
async function voiceKey(voice, rate, text) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(voice + "|" + rate + "|" + text)));
  return new URL("voice-cache/" + [...h.slice(0, 16)].map(b => b.toString(16).padStart(2, "0")).join("") + ".mp3", location.href).href;
}
// key -> [last played, bytes]. With everything saved it's most of a megabyte, so it's read once and written at most
// every 1.5 s (and when the app is left)
let vIdx = null, vIdxT = 0;
const voiceIndex = () => vIdx || (vIdx = store.get("voiceIdx", {}));
function writeVoiceIndex() { clearTimeout(vIdxT); vIdxT = 0; if (vIdx) store.set("voiceIdx", vIdx); }
function saveVoiceIndex() { if (document.visibilityState === "hidden") writeVoiceIndex(); else if (!vIdxT) vIdxT = setTimeout(writeVoiceIndex, 1500); }
document.addEventListener("visibilitychange", () => { if (vIdxT && document.visibilityState === "hidden") writeVoiceIndex(); });
window.addEventListener("pagehide", () => { if (vIdxT) writeVoiceIndex(); });
const voiceSaved = () => Object.values(voiceIndex()).reduce((a, v) => a + v[1], 0);
function voiceUsed(keys, sizes) {
  const idx = voiceIndex(), now = Date.now();
  keys.forEach((k, i) => { if (sizes[i] != null) idx[k] = [now, sizes[i]]; else if (idx[k]) idx[k][0] = now; });
  // over the limit: the least recently played go first
  let total = Object.values(idx).reduce((a, v) => a + v[1], 0);
  const gone = [];
  if (total > VOICE_CACHE_MAX) for (const [k, v] of Object.entries(idx).sort((a, b) => a[1][0] - b[1][0])) {
    if (total <= VOICE_CACHE_MAX * .9) break;
    total -= v[1]; delete idx[k]; gone.push(k);
  }
  saveVoiceIndex();
  if (gone.length) caches.open(VOICE_CACHE).then(c => gone.forEach(k => c.delete(k))).catch(() => {});
}
// Characters sent to Google this month (Google bills by the month, Pacific time). Saving everything stops
// at SAVE_MONTH so it stays inside the free 1 million, with room left for everyday reading.
const SAVE_MONTH = 900e3;
const monthNow = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
function monthChars() { const m = store.get("ttsMonth", null); return m && m.m === monthNow() ? m.n : 0; }
function countChars(n) { store.set("ttsMonth", { m: monthNow(), n: monthChars() + n }); }
const postScript = o => callScript({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(o) });
/* ---- Copies in the owner's Google Drive (1.10.0): the script keeps every piece of speech in a private folder,
   so another device gets it from there without using the free characters. Save all has the script keep what it
   makes; speech made while reading is sent there afterwards (driveQ), so reading never waits for it. ---- */
const nameOf = key => (/([0-9a-f]{32})\.mp3$/.exec(key) || [])[1];
const keyOf = name => new URL("voice-cache/" + name + ".mp3", location.href).href;
// the names of the pieces in Drive; {old: true} when the script doesn't know about Drive yet
async function driveList() {
  const names = new Set(); let next = "";
  try {
    do { const j = await postScript({ action: "speechList", next }); j.names.forEach(n => names.add(n)); next = j.next; } while (next);
  } catch (e) { if (e && e.code === "script" && e.message === "unknown action") return { old: true }; throw e; }
  store.set("driveCount", names.size);
  return { names };
}
const toBase64 = blob => new Promise((yes, no) => { const r = new FileReader(); r.onload = () => yes(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
// send up to a few saved pieces to Drive; pieces that turn out not to be on the phone any more leave the index
async function driveKeep(names) {
  const cache = await caches.open(VOICE_CACHE), items = [], lost = [];
  for (const k of names) { const r = await cache.match(keyOf(k)); if (r) items.push({ k, d: await toBase64(await r.blob()) }); else lost.push(k); }
  if (lost.length) { const idx = voiceIndex(); lost.forEach(k => delete idx[keyOf(k)]); saveVoiceIndex(); }
  if (items.length) await postScript({ action: "keepSpeech", items });
  return items.map(x => x.k);
}
let driveTimer = 0, driveBusy = false, driveProblem = "";   // what Drive last said when the script couldn't keep a copy
function driveSoon(add, wait = 8000) {
  if (add.length) store.set("driveQ", [...new Set([...store.get("driveQ", []), ...add])].slice(-3000));
  clearTimeout(driveTimer); driveTimer = setTimeout(driveFlush, wait);
}
async function driveFlush() {
  if (driveBusy || SA.on || !S.src || navigator.onLine === false) return;
  driveBusy = true;
  try {
    for (;;) {
      const some = store.get("driveQ", []).slice(0, 4); if (!some.length || SA.on) break;
      await driveKeep(some);
      store.set("driveQ", store.get("driveQ", []).filter(k => !some.includes(k)));
    }
  } catch (e) { cloudNote("copy to Google Drive waits: " + cloudMsg(e)); }   // stays in the queue: tried again with the next card or opening
  driveBusy = false;
}
setTimeout(() => { if (store.get("driveQ", []).length) driveSoon([], 0); }, 30000);

// save: Save all is asking (the script keeps the copy in Drive, and stops at the month's free amount: {code: "month"})
async function cloudSpeech(texts, voice, rate, save = false) {
  let cache = null, keys = null;
  try { cache = await caches.open(VOICE_CACHE); keys = await Promise.all(texts.map(t => voiceKey(voice, rate, t))); } catch { cache = null; }
  const blobs = new Array(texts.length), sizes = new Array(texts.length); let short = false;
  if (cache) await Promise.all(keys.map(async (k, i) => { try { const r = await cache.match(k); if (r) blobs[i] = await r.blob(); } catch {} }));
  const missing = texts.map((t, i) => i).filter(i => !blobs[i]);
  if (missing.length) {
    if (!S.src) throw new Error("connect your Google Doc first");
    const t0 = performance.now(), ask = missing.map(i => texts[i]);
    // a dropped connection (common when the phone switches network or is in the background) is tried again
    let j;
    for (let tries = 0; ; tries++) {
      try { j = await callScript({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "speak", texts: ask, voice, rate, save, used: { m: monthNow(), n: monthChars() } }) }); break; }
      catch (e) {
        if (tries >= 2 || !e || !["network", "timeout", "offline"].includes(e.code)) throw e;
        cloudNote(`request failed (${e.code}), trying again`);
        await new Promise(r => setTimeout(r, 2000 * (tries + 1)));
      }
    }
    if (!Array.isArray(j.audio) || j.audio.length !== ask.length) throw new Error("no sound came back");
    // the script counts for every device together; one that doesn't yet is counted here
    if (j.month && j.month.m === monthNow()) store.set("ttsMonth", { m: j.month.m, n: Math.max(j.month.n, monthChars()) });
    else if (!j.month) countChars(ask.reduce((a, t) => a + t.length, 0));
    short = j.audio.some(a => !a);
    driveProblem = j.driveError || "";
    if (driveProblem) cloudNote("Google Drive: " + driveProblem);
    else if (Array.isArray(j.kept) && cache) { const send = missing.filter((i, n) => j.audio[n] && !j.kept[n]).map(i => nameOf(keys[i])); if (send.length) driveSoon(send); }
    const fromDrive = Array.isArray(j.kept) && !save ? j.kept.filter(Boolean).length : 0;
    cloudNote(`${ask.length} piece${ask.length === 1 ? "" : "s"}, ${ask.join(" ").length} letters: ${((performance.now() - t0) / 1000).toFixed(1)} s${fromDrive ? ` (${fromDrive} from Drive)` : ""}`);
    missing.forEach((i, n) => {
      if (!j.audio[n]) return;
      const bin = atob(j.audio[n]), a = new Uint8Array(bin.length);
      for (let x = 0; x < bin.length; x++) a[x] = bin.charCodeAt(x);
      blobs[i] = new Blob([a], { type: "audio/mpeg" }); sizes[i] = a.length;
      if (cache) cache.put(keys[i], new Response(blobs[i], { headers: { "Content-Type": "audio/mpeg" } })).catch(() => {});
    });
    // ask the phone to keep saved speech even when it runs low on space
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
  } else cloudNote(`${texts.length} piece${texts.length === 1 ? "" : "s"} saved on this phone`);
  if (cache) voiceUsed(keys, sizes);
  cloudProblem = "";
  if (short) throw { code: "month" };
  return blobs.map(b => URL.createObjectURL(b));
}
const cloudTracks = new Map();   // the speech of a card being read (and, when keeping going, the next one): key -> {k, clips}
const trackKey = id => id + "|" + cloudVoice() + "|" + (Number(store.get("rate", 1)) || 1);
// the pieces Google is asked for: longer than the iPhone voice gets (a paragraph reads with better flow), and the
// first one cut at a comma when it's long, so the voice starts sooner. Saving everything uses the same pieces.
function cloudPieces(q) {
  const parts = spokenParts(q, 450);
  if (parts[0] && parts[0].length > 90) {
    const m = parts[0].slice(25, 110).search(/[,;—–]\s/);
    if (m >= 0) { const at = 25 + m + 1; parts.splice(0, 1, parts[0].slice(0, at).trim(), parts[0].slice(at).trim()); }
  }
  return parts;
}
function trackFor(q) {
  const k = trackKey(q.id); let t = cloudTracks.get(k);
  if (t) return t;
  const voice = cloudVoice(), rate = Number(store.get("rate", 1)) || 1;
  const parts = cloudPieces(q);
  // asked for in batches: the first two pieces on their own (so speech starts soon), then five at a time,
  // two requests in flight at most (so stopping early doesn't ask Google for a whole long excerpt)
  const batches = [];
  for (let i = 0; i < parts.length;) { const n = i === 0 ? 2 : 5; batches.push(parts.slice(i, i + n)); i += n; }
  t = { k, clips: [], dead: false };
  const reqs = [];
  batches.forEach((b, bi) => {
    const after = bi >= 2 ? reqs[bi - 2].catch(() => {}) : Promise.resolve();
    const r = after.then(() => t.dead ? Promise.reject(new Error("dropped")) : cloudSpeech(b, voice, rate));
    r.then(urls => { if (t.dead) urls.forEach(u => URL.revokeObjectURL(u)); }, () => {});
    reqs.push(r);
    b.forEach((_, j) => { const c = r.then(urls => urls[j]); c.then(() => { c.ok = true; }, () => {}); t.clips.push(c); });
  });
  cloudTracks.set(k, t);
  return t;
}
function dropTracks(keep) {
  for (const [k, t] of cloudTracks) if (!keep.includes(k)) {
    cloudTracks.delete(k); t.dead = true;
    t.clips.forEach(pr => pr.then(u => URL.revokeObjectURL(u), () => {}));
  }
}
// the card read after this one, when keeping going (its speech is fetched while this one plays)
function upNext(id) {
  const at = cards.findIndex(c => c.qid === id); if (at < 0) return null;
  if (cards.length - at < 4) appendCards(hasPanel(cards[at]) ? 3 : 6);
  for (let i = at + 1; i < cards.length; i++) { const q = cards[i].qid && getQ(cards[i].qid); if (q && !q.ex) return q; }
  return null;
}
async function readCloud(me, id, q, onPart, done) {
  const alive = () => speaking === me && me.id === id;
  const t = trackFor(q), keep = [t.k];
  const nq = me.auto && upNext(id); if (nq && cloudTracks.has(trackKey(nq.id))) keep.push(trackKey(nq.id));
  dropTracks(keep);
  // when keeping going, the next card's speech is fetched once this one's is in
  Promise.all(t.clips.map(c => c.catch(() => {}))).then(() => { if (alive() && me.auto) { const n = upNext(id); if (n) trackFor(n); } });
  for (let i = 0; i < t.clips.length; i++) {
    if (!alive()) return;
    const pr = t.clips[i];
    if (!pr.ok) playSilence();
    const slow = !pr.ok && i === 0 ? setTimeout(() => { if (alive()) toast("Getting the voice…", 2000); }, 5000) : 0;
    let url;
    try { url = await Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error("Google took too long")), 100e3))]); }
    catch (e) { clearTimeout(slow); if (alive() && !(e instanceof Error && e.message === "dropped")) cloudFailed(cloudMsg(e), me, q); return; }
    clearTimeout(slow);
    if (!alive()) return;
    onPart(i, t.clips.length);
    const how = await playClip(url);
    URL.revokeObjectURL(url);
    if (how === "stopped" || !alive()) return;
    if (how !== "ended") { cloudFailed(how, me, q); return; }
  }
  cloudTracks.delete(t.k);   // (the next card's speech, fetched in the meantime, stays for keep-going)
  done();
}
/* "Over my music" (kw.mix, Settings → Reading aloud): an experiment. Safari's audioSession "ambient" lets the
   reading play over Apple Music or Spotify instead of pausing them. iOS treats ambient sound like a game's: it
   follows the silent switch and stops when the phone locks or the app is left, so background reading needs it off.
   With it on, the lock screen is left to the music app. */
const canMix = "audioSession" in navigator;
const mixing = () => canMix && !!store.get("mix", false);
function setAudioSession() {
  // only when it changes: setting it again mid-reading can make iOS reset the sound
  if (canMix) try { const t = mixing() ? "ambient" : "auto"; if (navigator.audioSession.type !== t) navigator.audioSession.type = t; } catch {}
}
setAudioSession();
function drawMix() {
  $("#mixRow").hidden = !canMix;
  if (!canMix) return;
  const on = mixing();
  $("#mixToggle").textContent = on ? "Turn off" : "Turn on";
  $("#mixNote").textContent = on ? "Music keeps playing; the voice is boosted. Stops if you leave the app, lock or go silent." : "Reading pauses other music.";
}
$("#mixToggle").onclick = () => {
  if (speaking) stopSpeaking();   // the new setting takes effect from the next reading
  store.set("mix", !mixing()); setAudioSession(); drawMix();
};
drawMix();
function startKeepAwake(q) {
  try {
    setAudioSession();
    playSilence(); startLifeline();
    if ("mediaSession" in navigator && !mixing()) {
      const title = (q.x || q.s) && q.title ? q.title : q.t.length > 60 ? q.t.slice(0, 57).trim() + "…" : q.t;
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist: q.long ? q.book || "Words of Life" : q.x ? excerptBook(q) : q.s ? "Sermon" : (q.a || "Words of Life"), album: "Words of Life",
        artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }] });
      navigator.mediaSession.playbackState = "playing";
      for (const act of ["pause", "stop"]) try { navigator.mediaSession.setActionHandler(act, () => stopSpeaking()); } catch {}
    }
  } catch {}
}
function stopKeepAwake() {
  ourPause = true;
  try { if (keepAwake) keepAwake.pause(); if (boosted) boosted.pause(); if (lifeline) lifeline.pause(); } catch {}
  ourPause = false;
  if ("mediaSession" in navigator) try { navigator.mediaSession.playbackState = "none"; navigator.mediaSession.metadata = null; } catch {}
}
/* sleep timer for keep-going reading: the chip above the buttons cycles Off → 15 → 30 → 45 → 60 minutes.
   The choice is remembered and starts counting each time keep-going starts. Checked at the end of each
   reading (not with a timer, which iPhones slow down in the background). */
const SLEEP_STEPS = [0, 15, 30, 45, 60];
let sleepAt = 0, sleepTick = 0, sleepRunning = false;
function startSleep() { const m = Number(store.get("sleep", 0)) || 0; sleepAt = m ? Date.now() + m * 60e3 : 0; }
function drawSleep() {
  const chip = $("#sleepChip"), on = !!(speaking && speaking.auto);
  chip.hidden = !on;
  clearInterval(sleepTick);
  if (!on) return;
  const left = sleepAt - Date.now();
  $("#sleepLabel").textContent = !sleepAt ? "Timer off" : left <= 0 ? "Stopping after this one"
    : left < 60e3 ? "Less than a minute" : `${Math.ceil(left / 60e3)} min left`;
  chip.setAttribute("aria-pressed", String(!!sleepAt));
  sleepTick = setInterval(drawSleep, 15e3);
}
$("#sleepChip").onclick = () => {
  const m = Number(store.get("sleep", 0)) || 0;
  const next = SLEEP_STEPS[(SLEEP_STEPS.indexOf(m) + 1) % SLEEP_STEPS.length] || 0;
  store.set("sleep", next); startSleep(); drawSleep();
};
function stopSpeaking() {
  if (!speaking) return;
  clearTimeout(speaking.next); clearTimeout(handMove);
  speaking = null;
  if (speech) speech.cancel();
  stopClip(); if (cloudTracks.size) dropTracks([]);
  updateSpeak();
}
function updateSpeak() {
  const b = $("#btnSpeak"); const on = !!speaking;
  if (!on) stopKeepAwake();
  const a = $("#btnAuto"), auto = on && speaking.auto;
  // the timer runs from when keep-going starts until it stops (each new card is a new reading, so it's tracked here)
  if (!auto) { sleepAt = 0; sleepRunning = false; }
  else if (!sleepRunning) { startSleep(); sleepRunning = true; }
  drawSleep();
  a.setAttribute("aria-pressed", String(auto));
  a.setAttribute("aria-label", auto ? "Stop reading" : "Read aloud and keep going");
  if ("mediaSession" in navigator) try { navigator.mediaSession.setActionHandler("nexttrack", auto ? () => { clearTimeout(speaking.next); autoNext(); } : null); } catch {}
  b.setAttribute("aria-pressed", String(on && !speaking.auto));   // while keeping going, only that button shows stop (either one stops it)
  b.setAttribute("aria-label", on ? "Stop reading" : "Read aloud");
}
// auto: when this one is done, move to the next card and read that, until stopped
function speak(q, auto, tries = 0) {
  if (!q) return;
  // Google's voice when it's chosen; offline, speech heard before still plays from the phone, and anything new
  // switches to the iPhone voice (cloudFailed)
  let cloud = chosenCloud() && !cloudBroken;
  if (!cloud && !speech) return;
  if (speaking) clearTimeout(speaking.next);
  if (speech) speech.cancel();
  stopClip();
  // iPhones only let the page speak after it has spoken during a tap: a silent word now lets the iPhone voice take over later
  if (cloud && speech && !speechReady) { speechReady = true; try { speech.speak(new SpeechSynthesisUtterance(" ")); } catch {} }
  const parts = spokenParts(q);
  const voice = pickVoice(), rate = Number(store.get("rate", 1)) || 1;
  const id = q.id, me = { id, tab: view.m, auto: !!auto, parts: [], next: 0, tries };
  speaking = me; updateSpeak();
  startKeepAwake(q);   // started by the tap itself, so the iPhone allows it
  const done = () => {
    if (speaking !== me || me.id !== id) return;
    // the sleep timer: once time's up, the one being read is finished and reading stops
    if (me.auto && sleepAt && Date.now() >= sleepAt) { stopSpeaking(); toast("Timer ended. Reading stopped.", 2600); return; }
    if (me.auto) { playSilence(); me.next = setTimeout(() => { if (speaking === me && me.id === id) autoNext(); }, 900); }
    else { speaking = null; updateSpeak(); }
  };
  if (!parts.length) { done(); return; }
  // a long excerpt or sermon scrolls inside its panel as it's read
  const card = cards.find(c => c.qid === id), body = card && card.el.querySelector(".s-body");
  const onPart = (i, n) => {
    if (speaking !== me || me.id !== id || !body || body.scrollHeight <= body.clientHeight + 4) return;
    body.scrollTo({ top: (body.scrollHeight - body.clientHeight) * i / n, behavior: "smooth" });
  };
  if (cloud) { readCloud(me, id, q, onPart, done); return; }
  parts.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t);
    if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = "en-US";
    u.rate = rate;
    u.onstart = () => onPart(i, parts.length);
    if (i === parts.length - 1) u.onend = done;
    u.onerror = e => { if (speaking === me && me.id === id && e.error !== "interrupted" && e.error !== "canceled") { speaking = null; updateSpeak(); } };
    me.parts.push(u);   // kept so iPhones don't drop them before they're spoken
    speech.speak(u);
  });
}
// keep going: scroll to the next card (sermon, excerpt or quote) and read it
function autoNext() {
  const me = speaking; if (!me || !me.auto) return;
  if (view.m !== me.tab) { stopSpeaking(); return; }
  if (cards.length - current < 4) appendCards(hasPanel(cards[current] || {}) ? 3 : 6);
  let i = current + 1;
  while (cards[i] && !(cards[i].qid && getQ(cards[i].qid) && !getQ(cards[i].qid).ex)) i++;
  const c = cards[i]; if (!c) { stopSpeaking(); return; }
  speak(getQ(c.qid), true);
  speaking.moving = Date.now();   // the feed reports the cards it passes on the way: not a swipe by hand
  // while the app is in the background the scroll can't be watched, so the place in the feed is set here
  feed.scrollTo({ top: c.el.offsetTop, behavior: document.visibilityState === "visible" ? "smooth" : "auto" });
  current = i; onCurrent();
}
let handMove = 0;
$("#btnSpeak").onclick = () => {
  if (speaking) { stopSpeaking(); return; }
  cloudBroken = "";
  const q = curQuote(); if (!q || q.ex) return;
  speak(q);
};
$("#btnAuto").onclick = () => {
  if (speaking && speaking.auto) { stopSpeaking(); return; }
  if (speaking) { speaking.auto = true; updateSpeak(); return; }   // already reading this one: keep going after it
  cloudBroken = "";
  const q = curQuote(); if (!q || q.ex) return;
  speak(q, true);
};
function fillVoices() {
  const sel = $("#f-voice"); if (!sel) return;
  const vs = englishVoices(), cur = pickVoice();
  sel.textContent = ""; sel.disabled = false;
  const g = document.createElement("optgroup"); g.label = "Google voice (needs internet)";
  for (const [v, name, who] of GOOGLE_VOICES) g.appendChild(new Option(`${name} · ${who}`, "google:" + v));
  sel.appendChild(g);
  const g2 = document.createElement("optgroup"); g2.label = "iPhone voices";
  if (!vs.length) g2.appendChild(new Option(speech ? "Phone's default voice" : "Not available on this phone", ""));
  for (const v of vs) g2.appendChild(new Option(voiceLabel(v), v.voiceURI));
  sel.appendChild(g2);
  sel.value = chosenCloud() ? store.get("voice", "") : cur ? cur.voiceURI : "";
  drawCloud();
  const rate = String(Number(store.get("rate", 1)) || 1);
  $$("[data-rate]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.rate === rate)));
}
if (speech) speech.addEventListener ? speech.addEventListener("voiceschanged", fillVoices) : (speech.onvoiceschanged = fillVoices);
// how Google's voice is doing, under the voice list
function drawCloud() {
  const n = $("#naturalNote"); if (!n || !$("#sheetSettings").open) return;   // drawn when Settings opens
  const saved = voiceSaved();
  $("#voiceLog").hidden = !chosenCloud() || (!cloudLog.length && !saved);
  $("#voiceLogText").textContent = [`Speech saved on this phone: ${(saved / 1e6).toFixed(1)} MB`,
    `Sent to Google this month: ${Math.round(monthChars() / 1e3)}k of 1,000k free characters`,
    ...(store.get("driveCount", 0) ? [`Copies in your Google Drive: ${store.get("driveCount", 0).toLocaleString("en-US")} pieces`] : []), ...cloudLog].join("\n");
  drawSaveAll(); countSaved();
  n.textContent = !chosenCloud() ? "Google's voice sounds the most natural. It needs the internet."
    : !S.src ? "Connect your Google Doc first: Google's voice comes through your Apps Script."
    : cloudProblem ? `Google's voice had a problem: ${cloudProblem}.`
    : "Google's voice needs the internet. Offline, the iPhone voice reads.";
}
/* ---- Save all: every quote, then every excerpt, saved for offline in the chosen voice and speed ----
   First, speech already on this phone that has no copy in the owner's Google Drive is sent there. Then only the
   pieces not saved yet are asked for, so it picks up where it stopped. Pieces with a copy in Drive are free and
   always fetched; new ones stop for the month at SAVE_MONTH characters. It pauses while the app is in the
   background (iOS suspends it). */
const SA = { on: false, paused: false, stage: "", done: { q: 0, x: 0 }, total: { q: 0, x: 0 }, msg: "", lock: null, counted: "" };
const saveLists = () => ({
  q: [...S.quotes.values()].filter(q => !S.hidden.has(q.id)).sort((a, b) => a.i - b.i),
  x: [...S.excerpts.values()].filter(q => !S.hidden.has(q.id)).sort((a, b) => a.i - b.i),
});
// which pieces of a card aren't saved yet (by the saved-speech index; no audio is read)
async function unsavedPieces(q, voice, rate, idx) {
  const parts = cloudPieces(q), out = [];
  for (const t of parts) { const k = await voiceKey(voice, rate, t); if (!idx[k]) out.push({ t, k }); }
  return out;
}
const SAwait = async () => { while (SA.paused && SA.on) await new Promise(r => setTimeout(r, 500)); };
// one request of Save all: cut off by the app going to the background, it's tried again when it's back
async function saTry(fn) {
  for (let tries = 0; ;) {
    await SAwait(); if (!SA.on) return;
    try { return await fn(); }
    catch (e) {
      const dropped = e && ["network", "timeout", "offline"].includes(e.code);
      if (dropped && (SA.paused || ++tries < 3)) { await new Promise(r => setTimeout(r, 1500)); continue; }
      throw e;
    }
  }
}
// how much is saved already, for the note (worked out when Settings opens)
async function countSaved() {
  if (!chosenCloud() || SA.on) return;
  const voice = cloudVoice(), rate = Number(store.get("rate", 1)) || 1, sig = voice + "|" + rate + "|" + S.quotes.size + "|" + S.excerpts.size;
  if (SA.counted === sig) return;
  SA.counted = sig;
  const L = saveLists(), idx = voiceIndex();
  for (const m of ["q", "x"]) {
    let d = 0;
    for (const q of L[m]) if (!(await unsavedPieces(q, voice, rate, idx)).length) d++;
    SA.done[m] = d; SA.total[m] = L[m].length;
  }
  drawSaveAll();
}
function drawSaveAll() {
  const row = $("#saveAllRow"); if (!row) return;
  row.hidden = !chosenCloud() || !S.src;
  const n = num => num.toLocaleString("en-US");
  const parts = [];
  if (SA.total.q) parts.push(`Quotes ${n(SA.done.q)} of ${n(SA.total.q)}`);
  if (SA.total.x || S.excerpts.size) parts.push(`Excerpts ${n(SA.done.x)} of ${n(SA.total.x || S.excerpts.size)}`);
  $("#saveAllNote").textContent = SA.msg || (parts.length ? parts.join(" · ") : "Every quote and excerpt, for offline");
  const b = $("#saveAll");
  b.textContent = SA.on ? "Stop" : (SA.total.q && SA.done.q === SA.total.q && SA.total.x && SA.done.x === SA.total.x) ? "Check" : "Save all";
}
async function saveAllRun() {
  const voice = cloudVoice(), rate = Number(store.get("rate", 1)) || 1;
  SA.on = SA.busy = true; SA.msg = ""; SA.counted = "";
  try { if (navigator.wakeLock) SA.lock = await navigator.wakeLock.request("screen"); } catch {}
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
  let capped = false, drive = null, driveWhy = "";
  try {
    SA.msg = "Checking your Google Drive…"; drawSaveAll();
    try { const d = await saTry(driveList); if (d && d.old) driveWhy = "old"; else if (d) drive = d.names; }
    catch (e) { if (!e || e.code !== "script") throw e; driveWhy = cloudMsg(e); cloudNote(driveWhy); }
    // speech this phone already has, without a copy in Drive yet
    if (drive) {
      const have = Object.keys(voiceIndex()).map(nameOf).filter(Boolean), send = have.filter(k => !drive.has(k));
      let at = 0, sent = have.length - send.length;   // the count starts at what's in Drive already, so it doesn't look like starting over
      const sender = async () => {
        while (SA.on && !driveWhy && at < send.length) {
          const some = send.slice(at, at += 4);
          SA.msg = `Copying to your Google Drive: ${sent.toLocaleString("en-US")} of ${have.length.toLocaleString("en-US")}`; drawSaveAll();
          // Drive refusing (full, say) doesn't stop the saving on the phone
          try { const kept = await saTry(() => driveKeep(some)); if (kept) { kept.forEach(k => drive.add(k)); sent += some.length; } }
          catch (e) { if (!e || e.code !== "script") throw e; driveWhy = cloudMsg(e); cloudNote(driveWhy); }
        }
      };
      await Promise.all([sender(), sender()]);
      store.set("driveQ", store.get("driveQ", []).filter(k => !drive.has(k)));
    }
    if (SA.on) SA.msg = "";
    for (const m of ["q", "x"]) {
      if (!SA.on) break;
      if (m === "x" && !S.excerpts.size) { SA.msg = "Getting the excerpts…"; drawSaveAll(); await refreshExcerpts(false); SA.msg = ""; }
      const list = saveLists()[m], idx = { ...voiceIndex() };
      SA.total[m] = list.length; SA.done[m] = 0; drawSaveAll();
      // two requests in flight, five pieces each; a card counts as done when all its pieces are in
      let i = 0;
      const worker = async () => {
        while (SA.on && i < list.length) {
          const todo = await unsavedPieces(list[i++], voice, rate, idx);
          const free = drive ? todo.filter(p => drive.has(nameOf(p.k))) : [], make = todo.filter(p => !free.includes(p));
          let missed = false;
          for (const [group, isFree] of [[free, true], [make, false]]) for (let p = 0; p < group.length && SA.on; p += 5) {
            const batch = group.slice(p, p + 5), size = batch.reduce((a, x) => a + x.t.length, 0);
            if (!isFree && (capped || monthChars() + size > SAVE_MONTH)) { capped = missed = true; break; }
            try {
              const urls = await saTry(() => cloudSpeech(batch.map(x => x.t), voice, rate, true));
              if (!urls) return;   // stopped
              urls.forEach(u => URL.revokeObjectURL(u)); batch.forEach(x => { idx[x.k] = 1; if (drive && !driveProblem) drive.add(nameOf(x.k)); });
              if (driveProblem && !driveWhy) driveWhy = "Google Drive says: " + driveProblem;
            } catch (e) { if (e && e.code === "month") { capped = missed = true; break; } throw e; }
          }
          // nothing more to get this month without copies in Drive to fetch
          if (capped && !drive) return;
          if (SA.on && !missed) { SA.done[m]++; if (todo.length || SA.done[m] % 50 === 0) drawSaveAll(); }
        }
      };
      await Promise.all([worker(), worker()]);
      if (capped && !drive) break;
    }
  } catch (e) { SA.on = false; SA.msg = "Stopped: " + cloudMsg(e); cloudNote("save all stopped: " + cloudMsg(e)); }
  const finished = SA.on;
  SA.on = SA.busy = SA.paused = false;
  try { if (SA.lock) SA.lock.release(); } catch {} SA.lock = null;
  if (drive) store.set("driveCount", drive.size);
  if (finished && capped) {
    const d = new Date(); const next = new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("en-US", { month: "long", day: "numeric" });
    SA.msg = `This month's free amount is used. Tap Save all again from ${next} to carry on.`;
    store.set("saveAllWait", monthNow());
  } else if (finished) { SA.msg = ""; store.set("saveAllWait", ""); toast("Every quote and excerpt is saved for offline listening."); }
  if (finished && driveWhy) toast(driveWhy === "old" ? "To keep copies in your Google Drive, update the Apps Script first." : `Not everything was copied to your Google Drive. ${driveWhy.replace(/\.?$/, ".")}`, 6000);
  drawSaveAll(); drawCloud();
}
$("#saveAll").onclick = () => {
  if (SA.on) { SA.on = false; SA.msg = "Stopped. Tap Save all to carry on."; drawSaveAll(); return; }
  if (SA.busy) { toast("Still finishing the last request. Try again in a moment."); return; }
  if (!navigator.onLine) { toast("Saving speech needs the internet."); return; }
  saveAllRun();
};
// iOS suspends the app in the background: pause, and carry on when it's back
document.addEventListener("visibilitychange", () => {
  if (!SA.on) return;
  SA.paused = document.visibilityState === "hidden";
  if (!SA.paused) { try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then(l => { SA.lock = l; }, () => {}); } catch {} }
});
// a new month after saving stopped for the month: a reminder, once
setTimeout(() => {
  const w = store.get("saveAllWait", "");
  if (w && w !== monthNow() && chosenCloud()) { store.set("saveAllWait", ""); toast("A new month: Settings → Reading aloud → Save all carries on saving speech for offline.", 6000); }
}, 4000);

let sampleSeq = 0, sampleTimer = 0;
function playCloudSample() {
  const my = ++sampleSeq;
  cloudSpeech(["This is how your quotes will sound."], cloudVoice(), Number(store.get("rate", 1)) || 1).then(([url]) => {
    if (my !== sampleSeq || speaking) { URL.revokeObjectURL(url); return; }
    playClip(url).then(how => {
      URL.revokeObjectURL(url);
      if (my === sampleSeq && !speaking) stopKeepAwake();
      if (/NotAllowed/.test(how)) toast("Voice chosen. The iPhone held back the sample: tap the speaker on a card to hear it.", 4600);
      else if (how !== "ended" && how !== "stopped") toast(`The sample didn't play (${how}).`, 3600);
    });
  }, e => { if (my === sampleSeq) { cloudProblem = cloudMsg(e); cloudNote("problem: " + cloudProblem); toast(`The sample didn't work: ${cloudProblem}.`, 4600); } });
}
// The voice list's change isn't a tap as far as iOS is concerned, so a sample played from it is refused
// (NotAllowedError). Tapping the list is: starting the player there lets it play the sample later.
let blessed = false;
const blessPlayer = () => {
  if (blessed) return;
  const a = player(); if (!a.paused) { blessed = true; return; }
  a.loop = true; a.src = silentURL;
  const p = a.play();
  if (p && p.then) p.then(() => { blessed = true; if (!speaking && !sampleTimer) a.pause(); }, () => {});
};
for (const ev of ["touchend", "click"]) $("#f-voice").addEventListener(ev, blessPlayer);
$("#f-voice").onchange = e => {
  store.set("voice", e.target.value);
  stopSpeaking(); if (speech) speech.cancel();
  sampleSeq++; clearTimeout(sampleTimer);
  if (chosenCloud()) {
    cloudBroken = ""; cloudProblem = ""; drawCloud();
    playSilence();   // lets the sample play when it arrives
    // iPhones report every voice the picker passes: the sample waits until it settles
    sampleTimer = setTimeout(() => { sampleTimer = 0; playCloudSample(); }, 700);
    return;
  }
  drawCloud();
  // a short sample so you can hear the voice
  const v = pickVoice(); if (!speech || !v) return;
  const u = new SpeechSynthesisUtterance("This is how quotes will sound."); u.voice = v; u.lang = v.lang; u.rate = Number(store.get("rate", 1)) || 1;
  speech.speak(u);
};
$$("[data-rate]").forEach(b => b.onclick = () => { store.set("rate", Number(b.dataset.rate)); fillVoices(); });
$("#btnFav").onclick = () => { const q = curQuote(); if (q && !isFav(q)) burst(); toggleFav(q); };
$("#btnShare").onclick = async () => {
  const c = cards[current]; if (!c || !c.qid) return;
  const q = getQ(c.qid);
  if (!q || !(q.s || q.x)) { sharePicture(c); return; }
  // sermons and excerpts are shared as text
  if (navigator.share) { try { await navigator.share({ text: quoteText(q) }); } catch {} return; }
  copyText(quoteText(q));
};

/* ============ the quote as a picture ============ */
function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
async function photoForCanvas(src) {
  if (src.startsWith("blob:")) return loadImage(src);
  // online photos need a CORS copy to be drawn into a picture
  const r = await fetch(src, { mode: "cors" }); if (!r.ok) throw new Error("photo");
  const url = URL.createObjectURL(await r.blob());
  try { return await loadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}
function drawCover(x, img, W, H) {
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
  x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}
// split the on-screen text into its actual lines, so the picture breaks lines exactly like the screen
function screenLines(el) {
  const node = el.firstChild; if (!node || node.nodeType !== 3) return [];
  const text = node.textContent, lines = [], range = document.createRange();
  let line = null;
  for (const m of text.matchAll(/\S+/g)) {
    range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
    const r = range.getClientRects()[0]; if (!r) continue;
    if (!line || Math.abs(r.top - line.top) > r.height * .5) { line = { words: [], top: r.top, bottom: r.bottom, left: r.left, right: r.right }; lines.push(line); }
    line.words.push(m[0]); line.right = Math.max(line.right, r.right); line.left = Math.min(line.left, r.left); line.bottom = Math.max(line.bottom, r.bottom);
  }
  return lines.map(l => ({ text: l.words.join(" "), mid: (l.top + l.bottom) / 2, center: (l.left + l.right) / 2 }));
}
async function renderPicture(c) {
  const box = c.el.getBoundingClientRect();
  const W = 1080, k = W / box.width, H = Math.round(box.height * k);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  // background: the same photo, or the same painted scene redrawn at full size from its seed
  let done = false;
  if (c.bgEl && c.bgEl.tagName === "IMG") { try { drawCover(x, await photoForCanvas(c.bgEl.src), W, H); done = true; } catch {} }
  if (!done) paint(cv, c.seed, c.scene || chooseScene(rng(c.seed), ""));
  // the same darkening as on screen
  const scrim = parseFloat(getComputedStyle(c.el).getPropertyValue("--scrim")) || .34;
  x.save(); x.translate(W * .5, H * .46); x.scale((1.2 * W) / (.7 * H), 1);
  const rg = x.createRadialGradient(0, 0, 0, 0, 0, .7 * H);
  rg.addColorStop(0, `rgba(0,0,0,${scrim})`); rg.addColorStop(.55, `rgba(0,0,0,${scrim * .55})`); rg.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = rg; x.fillRect(-W, -H, W * 4, H * 2); x.restore();
  const lg = x.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, "rgba(0,0,0,.28)"); lg.addColorStop(.22, "rgba(0,0,0,0)"); lg.addColorStop(.72, "rgba(0,0,0,0)"); lg.addColorStop(1, "rgba(0,0,0,.38)");
  x.fillStyle = lg; x.fillRect(0, 0, W, H);
  // the quote, in the same lettering and line breaks as the screen
  const tx = c.el.querySelector(".q-text"), ts = getComputedStyle(tx);
  const font = `${ts.fontStyle} ${ts.fontWeight} ${parseFloat(ts.fontSize) * k}px ${ts.fontFamily}`;
  try { await document.fonts.load(font); } catch {}
  x.font = font; x.fillStyle = "#f7f2ea"; x.textAlign = "center"; x.textBaseline = "middle";
  x.shadowColor = "rgba(0,0,0,.4)"; x.shadowBlur = 18 * k; x.shadowOffsetY = 2 * k;
  for (const l of screenLines(tx)) x.fillText(l.text, (l.center - box.left) * k, (l.mid - box.top) * k);
  // the author, with the short rules either side
  const au = c.el.querySelector(".q-author");
  if (!au.hidden && au.textContent) {
    const as = getComputedStyle(au), r = au.getBoundingClientRect(), size = parseFloat(as.fontSize) * k;
    x.font = `600 ${size}px ${as.fontFamily}`;
    try { x.letterSpacing = `${size * .16}px`; } catch {}
    const label = au.textContent.toUpperCase(), cy = (r.top + r.height / 2 - box.top) * k, cx = (r.left + r.width / 2 - box.left) * k;
    x.fillText(label, cx, cy);
    const tw = x.measureText(label).width, gap = 12 * k, rule = 18 * k;
    x.shadowBlur = 0; x.shadowOffsetY = 0;
    x.fillStyle = "rgba(247,242,234,.68)";
    x.fillRect(cx - tw / 2 - gap - rule, cy - k / 2, rule, Math.max(1, k));
    x.fillRect(cx + tw / 2 + gap - size * .16, cy - k / 2, rule, Math.max(1, k));
  }
  return new Promise(res => cv.toBlob(res, "image/jpeg", .92));
}
let shotFile = null, shotUrl = "";
async function shareFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return true; }
  return false;
}
async function sharePicture(c) {
  const btn = $("#btnShare"); if (btn.disabled) return;
  btn.disabled = true;
  try {
    const blob = await renderPicture(c);
    const q = getQ(c.qid);
    const name = "words-of-life-" + (q ? norm(q.t).split(" ").slice(0, 5).join("-") : "quote") + ".jpg";
    shotFile = new File([blob], name, { type: "image/jpeg" });
    if (shotUrl) URL.revokeObjectURL(shotUrl);
    shotUrl = URL.createObjectURL(blob);
    try { if (await shareFile(shotFile)) return; }
    catch (e) { if (e && e.name === "AbortError") return; }  // the share sheet was closed
    // the phone wouldn't open the share sheet straight away (or can't share files): show the picture instead
    $("#shotImg").src = shotUrl; openSheet($("#sheetShot"));
  } catch (e) { console.warn("picture", e); toast("Couldn't make the picture. Try again."); }
  finally { btn.disabled = false; }
}
$("#shotShare").onclick = async () => {
  if (!shotFile) return;
  try { if (!(await shareFile(shotFile))) toast("Press and hold the picture to save it."); }
  catch (e) { if (!e || e.name !== "AbortError") toast("Press and hold the picture to save it."); }
};
$("#btnMore").onclick = () => { const q = curQuote(); if (q && !q.ex) openQuote(q); };
$("#btnAdd").onclick = () => openAdd();
$("#btnLibrary").onclick = () => openLibrary();
$("#btnSettings").onclick = () => openSettings();
function updateTabs() {
  $("#modeQuotes").setAttribute("aria-pressed", String(S.mode === "quotes"));
  $("#modeExcerpts").setAttribute("aria-pressed", String(S.mode === "excerpts"));
  $("#modeSermons").setAttribute("aria-pressed", String(S.mode === "sermons"));
  document.body.classList.toggle("unlocked", S.unlocked);
  $("#modeSermons").setAttribute("aria-label", S.unlocked ? "Sermons" : "Sermons, locked");
}
const EASE = "cubic-bezier(.22,.8,.24,1)";
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// put the track at the active tab, offset by dx (while dragging), sliding over ms
// Each feed is one screen wide and sits in place; only while sliding are feeds moved sideways, each on its
// own. At rest the active feed has no transform at all: on iPhone, text inside a scrolling feed that sits in
// a shifted, extra-wide layer wasn't drawn (sermons showed only their paper background).
let settleT;
function placeTrack(dx = 0, ms = 0) {
  const w = track.clientWidth || window.innerWidth, ai = TABS.indexOf(view.m);
  const anim = ms && !reduceMotion();
  clearTimeout(settleT);
  TABS.forEach((m, i) => {
    const el = views[m].el, off = (i - ai) * w + dx;
    const onScreen = Math.abs(off) < w;
    el.style.transition = anim ? `transform ${ms}ms ${EASE}` : "none";
    el.style.transform = off ? `translate3d(${off}px,0,0)` : "none";
    // feeds that can't be seen are hidden; while sliding, keep the ones on their way in or out visible
    if (onScreen || anim) el.style.visibility = "visible";
  });
  const settle = () => TABS.forEach((m, i) => {
    const el = views[m].el;
    el.style.transition = "none";
    el.style.visibility = i === TABS.indexOf(view.m) || (dx && Math.abs((i - TABS.indexOf(view.m)) * w + dx) < w) ? "visible" : "hidden";
  });
  if (anim) settleT = setTimeout(settle, ms + 40); else settle();
}
// build a tab's feed the first time it's needed and make sure its current screen has its background
function prepare(m) {
  withView(m, () => { if (!view.built) resetFeed(); const c = cards[current]; if (c) ensureBg(c); });
}
// switch tabs, keeping each tab's place; slides over ms
function showTab(m, ms = 340) {
  if (m !== view.m) {
    prepare(m);
    saveView(); loadView(views[m]);
    S.mode = m; store.set("mode", m);
    updateTabs(); updateCount();
  } else if (!view.built) resetFeed();
  placeTrack(0, ms);
  updateDock(); schedule(); topUp();
  if (m === "sermons") {
    if (!S.unlocked) askPin(() => showTab("sermons", 0));
    else if (!S.sermons.size) refreshSermons(false);
  }
  if (m === "excerpts" && !S.excerpts.size) refreshExcerpts(false);
}
const setMode = m => showTab(m);
// start a tab's feed over on one quote or sermon (View in feed, notifications)
function openOn(id) {
  const q = getQ(id); if (!q) return;
  const tab = q.s ? "sermons" : q.x && !q.long ? "excerpts" : "quotes";
  openFirst = id;
  showTab(tab, 0);
  resetFeed();
}
$("#modeQuotes").onclick = () => showTab("quotes");
$("#modeExcerpts").onclick = () => showTab("excerpts");
$("#modeSermons").onclick = () => showTab("sermons");

/* swipe sideways to change tabs: the feeds follow your finger, then glide to the next tab or spring back */
let drag = null;
// while text is selected, finger movement adjusts the selection, never swipes between tabs
function selecting() {
  const sel = window.getSelection && window.getSelection();
  return !!sel && sel.rangeCount > 0 && !sel.isCollapsed && track.contains(sel.anchorNode);
}
track.addEventListener("touchstart", e => {
  if (e.touches.length !== 1 || document.querySelector("dialog.sheet[open]") || selecting()) { drag = null; return; }
  const t = e.touches[0];
  drag = { x: t.clientX, y: t.clientY, lastX: t.clientX, lastAt: Date.now(), v: 0, mode: "", top: feed.scrollTop, feed };
}, { passive: true });
// not passive: once a swipe is sideways, the feed must not also scroll up or down
track.addEventListener("touchmove", e => {
  if (!drag || e.touches.length !== 1) return;
  // a long press that starts selecting text, then drags: let the selection have it
  if (selecting()) { if (drag.mode === "x") placeTrack(0, 200); drag = null; return; }
  if (drag.mode === "x" && e.cancelable) e.preventDefault();
  const t = e.touches[0], dx = t.clientX - drag.x, dy = t.clientY - drag.y;
  if (!drag.mode) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    drag.mode = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";   // decide once: sideways or scrolling
    if (drag.mode === "x") {
      if (e.cancelable) e.preventDefault();
      // if the feed crept up or down before the swipe showed it was sideways, put it back
      if (drag.feed.scrollTop !== drag.top) drag.feed.scrollTop = drag.top;
      clearTimeout(tapTimer); lastTap = 0;
      const n = TABS[TABS.indexOf(view.m) + (dx < 0 ? 1 : -1)]; if (n) prepare(n);
    }
  }
  if (drag.mode !== "x") return;
  const now = Date.now();
  drag.v = (t.clientX - drag.lastX) / Math.max(1, now - drag.lastAt); drag.lastX = t.clientX; drag.lastAt = now;
  const next = TABS.indexOf(view.m) + (dx < 0 ? 1 : -1);
  if (next >= 0 && next < TABS.length && !views[TABS[next]].built) prepare(TABS[next]);
  placeTrack(next < 0 || next >= TABS.length ? dx * .28 : dx, 0);   // resists past the first and last tab
}, { passive: false });
function endDrag(cancelled) {
  const d = drag; drag = null;
  if (!d || d.mode !== "x") return;
  const w = track.parentNode.clientWidth || window.innerWidth;
  const dx = d.lastX - d.x, dir = dx < 0 ? 1 : -1, next = TABS.indexOf(view.m) + dir;
  const flick = Math.abs(d.v) > .45 && (d.v < 0) === (dir === 1) && Math.abs(dx) > 24;
  if (cancelled || next < 0 || next >= TABS.length || !(Math.abs(dx) > w * .25 || flick)) { placeTrack(0, 300); return; }
  // glide the rest of the way at about the speed of the swipe
  const ms = Math.round(Math.max(180, Math.min(340, (w - Math.abs(dx)) / Math.max(.9, Math.abs(d.v)))));
  showTab(TABS[next], ms);
}
track.addEventListener("touchend", () => endDrag(false), { passive: true });
track.addEventListener("touchcancel", () => endDrag(true), { passive: true });

/* ============ Sermons: second doc and PIN ============ */
function applySermons(parsed) {
  const before = new Set(S.sermons.keys());
  S.sermons = new Map(parsed.map((p, i) => [p.k, { id: p.k, s: true, title: p.title, topic: p.topic, lines: p.lines, i }]));
  updateCount();
  const sv = views.sermons;
  if (sv.built) {
    const intro = (sv === view ? cards : sv.cards).some(c => c.intro);
    if (!before.size || !S.sermons.size || intro) withView("sermons", resetFeed);
    else withView("sermons", () => mergeIntoFeed(before, S.sermons));
  }
  updateDock();
}
async function loadSermonsCache() {
  try { const d = await idb.getDoc("sermons"); if (d && d.text) { S.sdoc = d; applySermons(parseSermonText(d.text)); } }
  catch (e) { console.warn("sermons cache", e); }
}
async function refreshSermons(manual) {
  if (!S.src || S.sloading) return;
  S.sloading = true; renderSync();
  try {
    const have = (S.sdoc && S.sdoc.hash) || "";
    const url = S.src + (S.src.includes("?") ? "&" : "?") + "doc=sermons&have=" + encodeURIComponent(have);
    const j = await callScript({}, url);
    if (j.unchanged && S.sdoc) { S.sdoc.at = Date.now(); idb.putDoc(S.sdoc).catch(() => {}); if (manual) toast("Sermons are up to date"); }
    else {
      const count = S.sermons.size;
      S.sdoc = { key: "sermons", text: j.text || "", hash: j.hash || "", name: j.name || "", url: j.url || "", at: Date.now() };
      try { await idb.putDoc(S.sdoc); } catch (e) { console.warn("couldn't keep sermons on this phone", e); }
      applySermons(parseSermonText(S.sdoc.text));
      const diff = S.sermons.size - count;
      if (manual) toast(count && diff > 0 ? `${fmt(diff)} new sermon${diff === 1 ? "" : "s"}` : "Sermons are up to date");
    }
    S.serror = ""; S.snone = false;
  } catch (e) {
    console.warn("sermons", e);
    S.snone = e && e.code === "script" && /sermons doc/i.test(e.message || "");
    S.serror = S.snone ? "Your sermons doc isn't connected yet: add its ID to SERMONS_DOC_ID in your Apps Script and deploy a new version." : errText(e).replace(/quotes/g, "sermons");
    if (manual) toast(S.serror, 4500);
  } finally {
    S.sloading = false; renderSync();
    if (!S.sermons.size) resetTabs(["sermons"]);
  }
}

/* ============ Excerpts: subsections of the sermon books (two docs) ============ */
function applyExcerpts(parsed) {
  const before = new Set(S.excerpts.keys());
  S.excerpts = new Map(parsed.map((p, i) => [p.k, { id: p.k, x: true, title: p.title, lead: p.lead, book: p.book, bookN: p.bookN, chapter: p.chapter, chapterN: p.chapterN, lines: p.lines, doc: p.doc, i }]));
  updateCount();
  const xv = views.excerpts;
  if (!xv.built) return;
  const intro = (xv === view ? cards : xv.cards).some(c => c.intro);
  if (!before.size || !S.excerpts.size || intro) withView("excerpts", resetFeed);
  else withView("excerpts", () => mergeIntoFeed(before, S.excerpts));
  updateDock();
}
async function loadExcerptsCache() {
  try { const d = await idb.getDoc("excerpts"); if (d && d.text) { S.xdoc = d; applyExcerpts(parseExcerptText(d.text)); } }
  catch (e) { console.warn("excerpts cache", e); }
}
async function refreshExcerpts(manual) {
  if (!S.src || S.xloading) return;
  S.xloading = true; renderSync();
  try {
    const have = (S.xdoc && S.xdoc.hash) || "";
    const url = S.src + (S.src.includes("?") ? "&" : "?") + "doc=excerpts&have=" + encodeURIComponent(have);
    const j = await callScript({}, url);
    if (j.unchanged && S.xdoc) { S.xdoc.at = Date.now(); idb.putDoc(S.xdoc).catch(() => {}); if (manual) toast("Excerpts are up to date"); }
    else {
      const count = S.excerpts.size;
      S.xdoc = { key: "excerpts", text: j.text || "", hash: j.hash || "", names: j.names || [], urls: j.urls || [], at: Date.now() };
      try { await idb.putDoc(S.xdoc); } catch (e) { console.warn("couldn't keep excerpts on this phone", e); }
      applyExcerpts(parseExcerptText(S.xdoc.text));
      const diff = S.excerpts.size - count;
      if (manual) toast(count && diff > 0 ? `${fmt(diff)} new excerpt${diff === 1 ? "" : "s"}` : "Excerpts are up to date");
    }
    S.xerror = "";
  } catch (e) {
    console.warn("excerpts", e);
    const none = e && e.code === "script" && /excerpts docs/i.test(e.message || "");
    S.xerror = none ? "Your sermon books aren't connected yet: add their IDs to EXCERPT_DOC_IDS in your Apps Script and deploy a new version." : errText(e).replace(/quotes/g, "excerpts");
    if (manual) toast(S.xerror, 4500);
  } finally {
    S.xloading = false; renderSync();
    if (!S.excerpts.size) resetTabs(["excerpts"]);
  }
}

/* PIN: fixed (chosen by the owner) and not changeable in the app. Only its salted SHA-256 fingerprint is
   kept here, not the digits. It keeps Sermons private in the app; it isn't encryption.
   Unlocked until the app goes to the background. */
const PIN_SALT = "kw-sermons", PIN_HASH = "6ec71d32e53fa271cc0a820c2aaf92e9cc1874485d67779d1ff560f15bb701f6", PIN_LENGTH = 6;
async function pinHash(pin) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(PIN_SALT + ":" + pin));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
let pinDigits = "", pinDone = null;
function drawPin() { $$("#pinDots i").forEach((d, i) => d.classList.toggle("on", i < pinDigits.length)); }
function pinWrong(msg) {
  const dots = $("#pinDots"); dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake");
  pinDigits = ""; drawPin(); if (msg) $("#pinNote").textContent = msg;
}
function askPin(onDone) {
  pinDone = onDone; pinDigits = ""; drawPin();
  $("#pinNote").textContent = "Enter your PIN";
  openSheet($("#sheetPin"));
}
async function pinEntered() {
  if (await pinHash(pinDigits) === PIN_HASH) unlockSermons();
  else pinWrong("That's not it. Try again.");
}
function unlockSermons() {
  S.unlocked = true; updateTabs();
  // remembered for good on this phone (tied to the PIN, so changing the PIN in the code asks once more)
  store.set("sermonsOpen", PIN_HASH);
  $("#sheetPin").close();
  // the Sermons feed was showing the lock screen: build the real one
  const sv = views.sermons;
  if (sv.built && (sv === view ? cards : sv.cards).some(c => c.intro)) withView("sermons", resetFeed);
  const done = pinDone; pinDone = null;
  if (done) done();
  if (!S.sermons.size || !S.sdoc || Date.now() - (S.sdoc.at || 0) > 10 * 60e3) refreshSermons(false);
}
$("#pinPad").addEventListener("click", e => {
  const b = e.target.closest("button[data-k]"); if (!b) return;
  if (b.dataset.k === "del") { pinDigits = pinDigits.slice(0, -1); drawPin(); return; }
  if (pinDigits.length >= PIN_LENGTH) return;
  pinDigits += b.dataset.k; drawPin();
  if (pinDigits.length === PIN_LENGTH) setTimeout(pinEntered, 120);
});
$("#sermonRefresh").onclick = () => { if (!S.unlocked) { askPin(() => refreshSermons(true)); return; } refreshSermons(true); };
// the PIN is asked once on each phone; after that Sermons stay open, even after the app is closed
S.unlocked = store.get("sermonsOpen", "") === PIN_HASH;

/* ============ sheets ============ */
/* panels open inside the stage (not as built-in modal dialogs, which iPhones pin to the screen and cut off) */
function openSheet(d) {
  document.body.classList.remove("bare");
  $$("dialog.sheet[open]").forEach(o => { if (o !== d) o.close(); });
  $("#sheetScrim").hidden = false;
  if (!d.open) d.show();
  // opening a panel focuses its first button (often Cancel), which iOS outlines like keyboard focus;
  // focus the panel itself instead, so nothing is highlighted (panels that need typing focus their field after)
  const f = document.activeElement;
  if (f && d.contains(f) && f.matches("button, a")) { d.tabIndex = -1; d.focus({ preventScroll: true }); }
}
$$("dialog.sheet").forEach(d => {
  d.addEventListener("click", e => { if (e.target.closest("[data-close]")) d.close(); });
  d.addEventListener("close", () => {
    if (!document.querySelector("dialog.sheet[open]")) { $("#sheetScrim").hidden = true; if (window.scrollY) window.scrollTo(0, 0); }
  });
});
$("#sheetScrim").addEventListener("click", () => $$("dialog.sheet[open]").forEach(d => d.close()));
document.addEventListener("keydown", e => { if (e.key === "Escape") $$("dialog.sheet[open]").forEach(d => d.close()); });

/* connect */
function connect(v) {
  v = String(v || "").trim();
  if (!validSrc(v)) { toast("Paste the web app link from Apps Script. It starts with https://script.google.com/"); return false; }
  S.src = v; store.set("src", v); S.error = "";
  resetTabs(TABS); refresh(true);
  return true;
}

/* add a quote — written into the Google Doc */
function openAdd() {
  if (!S.src) { toast("Connect your Google Doc first."); return; }
  openSheet($("#sheetAdd"));
  setTimeout(() => $("#f-text").focus(), 60);
}
let adding = false;
async function submitAdd(e) {
  e && e.preventDefault();
  if (adding) return;
  const t = cleanText($("#f-text").value), a = String($("#f-author").value || "").replace(/\s+/g, " ").trim();
  if (!t) { $("#f-text").focus(); toast("Write the quote first."); return; }
  if (S.quotes.has(norm(t))) { toast("That quote is already in your doc."); return; }
  adding = true; const btn = $("#addSubmit"); btn.disabled = true; btn.textContent = "Saving…";
  try {
    await addQuote(t, a);
    $("#f-text").value = ""; $("#f-author").value = "";
    $("#sheetAdd").close();
    const k = norm(t), nxt = cards[current + 1];
    if (S.quotes.has(k) && nxt && nxt.qid && S.mode !== "sermons" && !(getQ(nxt.qid) || {}).s) { deck = deck.filter(id => id !== k); deck.unshift(nxt.qid); nxt.qid = k; fillCard(nxt); toast("Saved to your doc. It's next in your feed.", 2200); }
    else toast("Saved to your Google Doc");
  } catch (err) {
    if (isNetErr(err)) {
      const list = pending(); list.push({ t, a, at: Date.now() }); store.set("pending", list);
      $("#f-text").value = ""; $("#f-author").value = ""; $("#sheetAdd").close();
      toast("No connection right now. It's saved on this phone and will go into your doc when you're back online.", 4200);
    } else toast(errText(err) + " Your quote wasn't saved yet.", 4500);
  } finally { adding = false; btn.disabled = false; btn.textContent = "Save to my Google Doc"; }
}
$("#addForm").addEventListener("submit", submitAdd);
$("#addSave").onclick = submitAdd;

/* one quote */
let viewing = null;
function openQuote(q, fromLibrary) {
  viewing = q;
  $("#qvFeed").hidden = !fromLibrary;
  $("#qvText").textContent = q.s || q.x ? quoteText(q) : q.t;
  $("#qvText").classList.toggle("sermon-view", !!(q.s || q.x));
  $("#qvAuthor").textContent = q.s || q.x ? "" : (q.a || "");
  $("#quoteTitle").textContent = q.s ? "This sermon" : q.x && !q.long ? "This excerpt" : "This quote";
  $("#qvFav").textContent = isFav(q) ? "Unfavorite" : "Favorite";
  const hide = $("#qvHide"); hide.classList.remove("armed"); hide.textContent = S.hidden.has(q.id) ? "Show in my feed again" : "Hide from my feed";
  const url = q.x && !q.long ? (S.xdoc && S.xdoc.urls && S.xdoc.urls[q.doc || 0]) : ((q.s ? S.sdoc : S.doc) || {}).url;
  const docA = $("#qvDoc"); docA.hidden = !url; if (url) docA.href = url;
  openSheet($("#sheetQuote"));
}
$("#qvFav").onclick = () => { toggleFav(viewing); $("#qvFav").textContent = isFav(viewing) ? "Unfavorite" : "Favorite"; };
$("#qvCopy").onclick = () => viewing && copyText(quoteText(viewing));
// start the feed on this quote or sermon; the rest stays random
$("#qvFeed").onclick = () => {
  const q = viewing; if (!q) return;
  $$("dialog.sheet[open]").forEach(d => d.close());
  openOn(q.id);
};
$("#qvHide").onclick = () => {
  const q = viewing; if (!q) return;
  if (S.hidden.has(q.id)) { S.hidden.delete(q.id); saveHidden(); $("#sheetQuote").close(); toast("It'll show in your feed again"); return; }
  const b = $("#qvHide");
  if (!b.classList.contains("armed")) { b.classList.add("armed"); b.textContent = "Tap again to hide it"; return; }
  S.hidden.add(q.id); saveHidden();
  eachView(() => {
    deck = deck.filter(id => id !== q.id);
    cards.forEach((c, i) => { if (c.qid === q.id && i >= current) { const id = drawId(); if (id) { c.qid = id; fillCard(c); } } });
  });
  $("#sheetQuote").close(); updateDock();
  toast("Hidden from your feed on this phone");
};

/* library */
let libFilter = "all", libShown = 80;
function openLibrary() { libShown = 80; $("#f-search").value = ""; renderLibrary(); openSheet($("#sheetLibrary")); }
function renderLibrary() {
  const qs = norm($("#f-search").value);
  const sermons = S.mode === "sermons" && S.unlocked, excerpts = S.mode === "excerpts";
  const word = sermons ? "sermons" : excerpts ? "excerpts" : "quotes";
  $("#libTitle").textContent = sermons ? "Sermons" : excerpts ? "Excerpts" : "Library";
  $("#libNoAuthor").hidden = $("#libLong").hidden = sermons || excerpts;
  if ((sermons || excerpts) && ["noa", "long"].includes(libFilter)) { libFilter = "all"; drawLibFilter(); }
  let list = [...(sermons ? S.sermons : excerpts ? S.excerpts : S.quotes).values()];
  const total = list.length;
  if (libFilter === "fav") list = list.filter(isFav);
  if (libFilter === "noa") list = list.filter(q => !q.a);
  if (libFilter === "long") list = list.filter(q => q.long);   // the longer quotes and Father's letters
  if (qs) list = list.filter(q => norm(q.long ? [q.title, q.under, q.t, q.a, ...q.lines.map(l => l.c || "")].join(" ") : q.x ? [q.book, q.chapter, q.lead, q.title, ...q.lines.map(l => l.r + " " + l.t)].join(" ")
    : q.s ? q.title + " " + q.lines.map(l => l.r + " " + l.t).join(" ") : q.t + " " + q.a).includes(qs));
  $("#libCount").textContent = qs || libFilter !== "all" ? `${fmt(list.length)} of ${fmt(total)} ${word}` : `${fmt(total)} ${word}, in your doc's order`;
  const box = $("#libList"); box.innerHTML = "";
  if (!list.length) box.innerHTML = `<div class="lib-empty">${total ? "Nothing matches that." : `No ${word} yet.`}</div>`;
  const frag = document.createDocumentFragment();
  for (const q of list.slice(0, libShown)) {
    const b = document.createElement("button"); b.className = "lib-row"; b.dataset.id = q.id;
    const t = document.createElement("span"); t.className = "t"; t.textContent = q.x && !q.long ? (q.title === "Chapter Introduction" ? "Chapter Introduction — " + q.chapter : q.title) : q.s || q.notes ? q.title : q.t;
    const a = document.createElement("span"); a.className = "a";
    a.textContent = (q.x && !q.long ? `${q.book} · Chapter ${q.chapterN}` : q.s ? "Sermon" : (q.under || q.a || "No author")) + (S.hidden.has(q.id) ? " · hidden" : "");
    b.append(t, a); if (isFav(q)) b.insertAdjacentHTML("beforeend", HEART);
    frag.appendChild(b);
  }
  box.appendChild(frag);
  const more = $("#libMore"); more.hidden = list.length <= libShown;
  more.textContent = `Show more (${fmt(list.length - libShown)} left)`;
}
let searchT;
$("#f-search").addEventListener("input", () => { clearTimeout(searchT); searchT = setTimeout(() => { libShown = 80; renderLibrary(); }, 150); });
$("#libMore").onclick = () => { libShown += 150; renderLibrary(); };
const LIB_FILTERS = [["#libAll", "all"], ["#libFav", "fav"], ["#libLong", "long"], ["#libNoAuthor", "noa"]];
function drawLibFilter() { LIB_FILTERS.forEach(([s, v]) => $(s).setAttribute("aria-pressed", String(v === libFilter))); }
LIB_FILTERS.forEach(([sel, v]) => $(sel).onclick = () => {
  libFilter = v; drawLibFilter(); libShown = 80; renderLibrary();
});
$("#libList").addEventListener("click", e => {
  const row = e.target.closest(".lib-row"); if (!row) return;
  const q = getQ(row.dataset.id); if (!q) return;
  $("#sheetLibrary").close(); openQuote(q, true);
});

/* ============ hourly notifications ============ */
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64url = s => { const p = "=".repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
let notifBusy = false;
async function currentSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return null;
  return reg.pushManager.getSubscription();
}
function quietHours() { return [Number($("#f-quietFrom").value), Number($("#f-quietTo").value)]; }
async function sendSub(sub) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  await callScript({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "subscribe", sub: sub.toJSON(), tz, quiet: quietHours() }) });
}
async function turnOnNotifications() {
  if (notifBusy) return;
  if (!S.src) { toast("Connect your Google Doc first."); return; }
  if (!pushSupported() || !standalone()) { renderNotif(); toast("Add Words of Life to your Home Screen first, then turn this on from there.", 4000); return; }
  notifBusy = true; renderNotif();
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { toast("Notifications are off for this app. You can allow them in iPhone Settings → Notifications.", 4500); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64url(VAPID_PUBLIC) });
    await sendSub(sub);
    store.set("notif", { on: true, quiet: quietHours() });
    toast("Hourly quotes are on");
  } catch (e) { console.warn("notif", e); toast(e && e.code ? errText(e) : "Couldn't turn on notifications. Try again.", 4000); }
  finally { notifBusy = false; renderNotif(); }
}
async function turnOffNotifications() {
  if (notifBusy) return;
  notifBusy = true; renderNotif();
  try {
    const sub = await currentSub();
    if (sub) {
      try { await callScript({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "unsubscribe", endpoint: sub.endpoint }) }); } catch {}
      await sub.unsubscribe();
    }
    store.set("notif", { on: false, quiet: quietHours() });
    toast("Hourly quotes are off");
  } catch (e) { toast("Couldn't turn them off. Try again."); }
  finally { notifBusy = false; renderNotif(); }
}
async function renderNotif() {
  const st = store.get("notif", { on: false, quiet: [22, 7] });
  const on = !!st.on && pushSupported() && Notification.permission === "granted";
  $("#notifToggle").textContent = notifBusy ? "…" : on ? "Turn off" : "Turn on";
  $("#notifToggle").disabled = notifBusy;
  $("#notifToggle").classList.toggle("primary", !on);
  $("#quietRow").hidden = !on && !(pushSupported() && standalone());
  let t;
  if (!pushSupported() || !standalone()) t = "Works once the app is on your Home Screen (Safari → Share → Add to Home Screen)";
  else if (Notification.permission === "denied") t = "Blocked. Allow them in iPhone Settings → Notifications";
  else if (on) t = "On: a quote at the top of every hour";
  else t = "A quote at the top of every hour";
  $("#notifNote").textContent = t;
}
function fillHours() {
  const st = store.get("notif", { on: false, quiet: [22, 7] });
  const label = h => new Date(2000, 0, 1, h).toLocaleTimeString("en-US", { hour: "numeric" });
  for (const [id, v] of [["#f-quietFrom", st.quiet[0]], ["#f-quietTo", st.quiet[1]]]) {
    const sel = $(id); if (!sel.options.length) for (let h = 0; h < 24; h++) sel.add(new Option(label(h), h));
    sel.value = String(v);
  }
}
$("#notifToggle").onclick = () => (store.get("notif", {}).on && Notification.permission === "granted") ? turnOffNotifications() : turnOnNotifications();
["#f-quietFrom", "#f-quietTo"].forEach(id => $(id).addEventListener("change", async () => {
  const st = store.get("notif", { on: false }); store.set("notif", { ...st, quiet: quietHours() });
  const sub = await currentSub();
  if (st.on && sub) { try { await sendSub(sub); toast("Quiet hours saved"); } catch (e) { toast(errText(e)); } }
}));

/* settings */
function openSettings() { syncSettings(); renderPhotos(); fillHours(); fillVoices(); renderNotif(); openSheet($("#sheetSettings")); renderSync(); drawCloud(); }
function renderSync() {
  if (!$("#sheetSettings").open) return;
  const note = $("#syncNote"), btn = $("#syncNow"), open = $("#openDoc");
  btn.disabled = S.loading || !S.src; btn.classList.toggle("spin", !!S.loading);
  open.hidden = !(S.doc && S.doc.url); if (S.doc && S.doc.url) open.href = S.doc.url;
  if (!$("#f-src").matches(":focus")) $("#f-src").value = S.src || "";
  if (!S.src) { note.textContent = "Not connected yet. Add your connection link below."; $("#srcDetails").open = true; return; }
  let t = S.doc && S.doc.at ? `${fmt(S.quotes.size)} quotes · updated ${ago(S.doc.at)}` : "Connected";
  if (S.error) t += ". " + S.error;
  const p = pending().length; if (p) t += ` · ${fmt(p)} waiting to be added`;
  note.textContent = t;
  // sermons
  let st;
  if (S.sloading) st = "Checking…";
  else if (S.serror) st = S.serror;
  else if (S.sdoc && S.sdoc.at) st = `${fmt(S.sermons.size)} sermons · checked ${ago(S.sdoc.at)}`;
  else st = S.unlocked ? "Load when you open Sermons" : "Open Sermons and enter the PIN once";
  $("#sermonNote").textContent = st;
  let xt;
  if (S.xloading) xt = "Checking…";
  else if (S.xerror) xt = S.xerror;
  else if (S.xdoc && S.xdoc.at && S.excerpts.size) xt = `${fmt(S.excerpts.size)} excerpts · checked ${ago(S.xdoc.at)}`;
  else xt = "Load when you open Excerpts";
  $("#excerptNote").textContent = xt;
  $("#excerptRefresh").disabled = S.xloading || !S.src; $("#excerptRefresh").classList.toggle("spin", !!S.xloading);
  $("#sermonRefresh").disabled = S.sloading || !S.src; $("#sermonRefresh").classList.toggle("spin", !!S.sloading);
}
$("#syncNow").onclick = () => refresh(true);
$("#excerptRefresh").onclick = () => refreshExcerpts(true);
$("#srcSave").onclick = () => { if (connect($("#f-src").value)) { $("#srcDetails").open = false; renderSync(); } };
let showMeasures = false, photoBusy = false;
$("#version").onclick = () => { showMeasures = !showMeasures; syncSettings(); };
function syncSettings() {
  $$("[data-bg]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.bg === S.bg)));
  $$("[data-font]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.font === S.font)));
  const np = S.photos.length;
  const src = np ? `your ${fmt(np)} photo${np === 1 ? "" : "s"}` : "";
  // photos only matter (and only show) when they're used
  $("#photoField").hidden = S.bg === "painted";
  if (!photoBusy) $("#photoNote").textContent = !src ? "Add pictures from your camera roll. Until then you'll see painted scenes."
    : S.bg === "mix" ? "About half your quotes show your photos; the rest get painted scenes. Photos stay on this phone." : "Photos stay on this phone.";
  const hidden = [...S.hidden].filter(k => S.quotes.has(k) || S.sermons.has(k) || S.excerpts.has(k)).length;
  $("#hiddenField").hidden = !hidden;
  $("#hiddenNote").textContent = `${fmt(hidden)} item${hidden === 1 ? "" : "s"} hidden from your feed`;
  // screen measurements (they help when something doesn't fill the screen) show when the version is tapped
  $("#version").textContent = showMeasures ? `Words of Life ${APP_VERSION} · screen ${screen.width}×${screen.height} · page ${window.innerWidth}×${window.innerHeight} · box ${boxHeight()} · stage ${stageH} · top ${probeBox().top}${standaloneMode() ? " · home screen" : ""}` : `Words of Life ${APP_VERSION}`;
}
function rebg(all) {
  eachView(() => cards.forEach((c, i) => { if ((all || view !== views[S.mode] || i !== current) && c.qid && c.kind !== "paper") { releaseBg(c); assignBg(c); } }));
  schedule(); TABS.forEach(m => { if (m !== view.m && views[m].built) prepare(m); });
}
$$("[data-bg]").forEach(b => b.onclick = () => { S.bg = b.dataset.bg; store.set("bg", S.bg); syncSettings(); rebg(); });
$$("[data-font]").forEach(b => b.onclick = () => {
  S.font = b.dataset.font; store.set("font", S.font); syncSettings();
  // a fixed style applies everywhere; Random re-picks every quote except the one on screen
  const active = view;
  eachView(() => cards.forEach((c, i) => { if (c.qid && (S.font !== "random" || view !== active || i !== current)) { c.font = pickFont(); c.el.dataset.font = c.font; } }));
});
$("#unhideAll").onclick = () => { S.hidden.clear(); saveHidden(); syncSettings(); resetTabs(TABS); toast("All quotes are back in your feed"); };

function renderPhotos() {
  const g = $("#photoGrid"); g.innerHTML = "";
  for (const p of S.photos) {
    const d = document.createElement("div"); d.className = "ph";
    d.innerHTML = `<img alt=""><button aria-label="Remove photo">${ICON_X}</button>`;
    d.querySelector("img").src = p.url || p.th;
    d.querySelector("button").onclick = async ev => {
      const b = ev.currentTarget;
      if (!b.classList.contains("armed")) { b.classList.add("armed"); b.setAttribute("aria-label", "Tap again to remove"); setTimeout(() => b.classList.remove("armed"), 3000); return; }
      try { await idb.del(p.id); await loadPhotos(); renderPhotos(); syncSettings(); toast("Photo removed"); } catch { toast("Couldn't remove that photo."); }
    };
    g.appendChild(d);
  }
  const add = document.createElement("label"); add.className = "ph add"; add.setAttribute("aria-label", "Add photos");
  add.innerHTML = ICON_PLUS + '<input type="file" accept="image/*" multiple>';
  add.querySelector("input").onchange = e => uploadPhotos([...e.target.files]);
  g.appendChild(add);
}
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const max = 1800, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
  return await new Promise(r => c.toBlob(r, "image/jpeg", .85));
}
async function uploadPhotos(files) {
  let ok = 0;
  for (const [i, f] of files.entries()) {
    photoBusy = true; $("#photoNote").textContent = `Adding photo ${i + 1} of ${files.length}…`;
    try { await idb.put({ id: "p" + Date.now().toString(36) + rid(4), blob: await shrink(f), c: Date.now() }); ok++; }
    catch (e) { console.warn(e); toast(`Couldn't add ${f.name || "that photo"}.`, 3000); }
  }
  photoBusy = false; syncSettings();
  await loadPhotos(); renderPhotos();
  if (ok && S.bg === "painted") { S.bg = "photos"; store.set("bg", S.bg); }
  syncSettings(); rebg();
  if (ok) toast(`Added ${ok} photo${ok === 1 ? "" : "s"}. Your next quotes will use them.`, 2600);
}

/* ============ boot ============ */
updateTabs();
if (S.doc && S.doc.text) S.quotes = quoteMap(S.doc.text);
if (!takeHashQuote() && !openFirst) {
  // opened again within 15 minutes (or the iPhone reloaded it): back to the same card
  const place = store.get("place", null);
  if (place && Date.now() - place.at < 15 * 60e3 && place.m === S.mode) openFirst = place.id;
}
// photos known from last time (their thumbnails), so the first card can have one straight away
if (S.bg !== "painted") S.photos = store.get("photoThumbs", []).map(t => ({ id: t.id, th: t.th, url: "" }));
const knewPhotos = S.photos.length > 0;
updateCount(); resetFeed(); placeTrack(0, 0);
if (S.mode === "sermons" && !S.unlocked) setTimeout(() => askPin(() => showTab("sermons", 0)), 300);
// the photos themselves are opened after the first screen is built
loadPhotos().then(() => {
  if (knewPhotos) { eachView(schedule); return; }
  // (not known yet: give the first screens a fresh pick once they're in)
  if (!S.photos.length) return;
  // photos added before version 1.0.4 left the style on Painted; switch unless Painted was picked on purpose
  if (S.bg === "painted" && store.get("bg", null) === null) { S.bg = "photos"; store.set("bg", "photos"); }
  if (S.bg !== "painted") rebg(true);
});
refresh(false);
// sermons come from IndexedDB right away; the doc itself is checked when Sermons is unlocked
// (reading these two big docs takes a moment, so a tab that isn't on screen waits until the first card is)
const afterFirst = m => new Promise(r => setTimeout(r, S.mode === m ? 0 : 900));
afterFirst("sermons").then(loadSermonsCache);
// excerpts come from IndexedDB right away; the docs are checked a moment after the quotes
afterFirst("excerpts").then(loadExcerptsCache).then(() => setTimeout(() => refreshExcerpts(false), 2500));
document.fonts && document.fonts.ready.then(() => eachView(() => cards.forEach(c => { if (hasPanel(c)) fitSermon(c); })));

// check the doc again when the app comes back to the foreground after a while
window.addEventListener("hashchange", () => { if (takeHashQuote()) openOn(openFirst); });
navigator.serviceWorker && navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.open) openOn(e.data.open); });
let lastCheck = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - lastCheck > 10 * 60e3) { lastCheck = Date.now(); refresh(false); setTimeout(() => refreshExcerpts(false), 2500); }
});
let rz;
window.addEventListener("resize", () => { placeTrack(0, 0); clearTimeout(rz); rz = setTimeout(() => { cards.forEach(c => { if (c.qid) fillCard(c); if (c.painted || c.mini) releaseBg(c); }); schedule(); }, 250); });
// a long sermon's fade goes away once it's scrolled to the end (scroll events don't bubble, so listen while capturing)
track.addEventListener("scroll", e => {
  if (e.target.classList && e.target.classList.contains("feed")) { lastScroll = Date.now(); return; }
  const b = e.target; if (!b.classList || !b.classList.contains("s-body")) return;
  b.parentElement.classList.toggle("at-end", b.scrollTop + b.clientHeight >= b.scrollHeight - 4);
}, true);
// tapping hides the buttons, which gives a sermon's panel more room: fit it again
if (!sermonSizes) new MutationObserver(() => setTimeout(() => cards.forEach((c, i) => { if (hasPanel(c) && Math.abs(i - current) <= 2) fitSermon(c); }), 260))
  .observe(document.body, { attributes: true, attributeFilter: ["class"] });

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(e => console.warn("sw", e));
  // when a new version takes over, reload: right away if the app just opened, otherwise the next time it comes back
  const openedAt = Date.now(); let pendingReload = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (Date.now() - openedAt < 8000 && !speaking && !SA.on) location.reload(); else pendingReload = true;
  });
  // the app opens from its saved copy (sw.js), so ask for a newer one now and then when it's been open a while
  let asked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (pendingReload && !speaking && !SA.on) { location.reload(); return; }   // never in the middle of reading or saving
    if (Date.now() - asked > 30 * 60e3) { asked = Date.now(); navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); }
  });
}
$("#updateNow").onclick = async () => {
  const b = $("#updateNow"); b.textContent = "Checking…"; b.disabled = true;
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => /^kw-\d/.test(k)).map(k => caches.delete(k)));
  } catch (e) { console.warn("update", e); }
  location.reload();
};
})();
