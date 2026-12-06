/* Words of Life — tap a scripture reference on a sermon or excerpt to read the verses in a bubble.
   The text is the Berean Standard Bible (public domain), in bible/bsb.json, downloaded once and kept
   on the phone for offline use. Each bubble also links to the NIV on Bible Gateway. */

/* ---------- reading references: "Mt 10:40–42", "Isa 10:20–22, Ro 9:27–28, 11:5–8", "2 Th 2:3, 7–14", "Lk 6:12–" ---------- */
const BIBLE_BOOKS = ["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel",
  "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah", "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes",
  "Song of Songs", "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah",
  "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans",
  "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians",
  "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"];
// short forms, written without spaces or dots ("1 Co" → "1co"); the full names are added below
const BOOK_ABBR = ("ge gen gn|ex exo exod|lev le lv|nu num nm|dt deut de|jos josh|jdg judg jg|ru rut|1sa 1sam 1sm|2sa 2sam 2sm|" +
  "1ki 1kgs 1kg 1kin|2ki 2kgs 2kg 2kin|1ch 1chr 1chron|2ch 2chr 2chron|ezr|ne neh|est esth|jb|ps psa psalm pss|pr pro prov prv|" +
  "ecc eccl ec qoh|ss song sos sng songofsolomon|isa is|jer je|la lam|eze ezek ezk|da dan dn|hos ho|jl joe|am|ob obad|jnh jon|" +
  "mic mi|na nah|hab|zep zeph|hag hg|zec zech|mal|mt matt mat|mk mar mrk|lk lu luk|jn jh joh jhn|ac act|ro rom rm|" +
  "1co 1cor|2co 2cor|gal ga|eph|php phil pp|col|1th 1thess 1thes|2th 2thess 2thes|1ti 1tim|2ti 2tim|tit|phm philem phlm|heb|" +
  "jas jam jm|1pe 1pet 1pt|2pe 2pet 2pt|1jn 1jo 1jh|2jn 2jo 2jh|3jn 3jo 3jh|jud|rev re rv revelations").split("|");
// the book codes YouVersion uses in its links ("HAG.1.4-9")
const USFM = ("GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL " +
  "AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE " +
  "2PE 1JN 2JN 3JN JUD REV").split(" ");
const BOOK_INDEX = (() => {
  const m = {};
  BIBLE_BOOKS.forEach((n, i) => { m[n.toLowerCase().replace(/[\s.]/g, "")] = i; BOOK_ABBR[i].split(" ").forEach(a => { m[a] = i; }); });
  m.psalms = 18;
  return m;
})();
function bookOf(s) {
  // "II Kings" → "2kings", "1 Co." → "1co"
  const k = String(s || "").toLowerCase().replace(/^(i{1,3})\s+/, (_, r) => String(r.length)).replace(/[\s.]/g, "");
  return k in BOOK_INDEX ? BOOK_INDEX[k] : -1;
}
const REF_PART = /^(?:((?:[1-3]|i{1,3})\s*[a-z]+\.?|[a-z]+\.?(?:\s(?:of\s)?[a-z]+)*)\s*)?(\d+)(?:\s*:\s*(\d+))?(?:\s*[-–—]\s*(?:(\d+)\s*:\s*)?(\d+)?)?\s*(ff?\.?)?$/i;
/* "Isa 10:20–22, Ro 9:27–28, 11:5–8" → [{b:22, c:10, v:20, c2:10, v2:22}, …]; v=0 means whole chapters;
   open: true for "Lk 6:12–" (and the verses after it) */
function parseRefs(raw, startBook = -1) {
  let s = String(raw || "").replace(/\[[^\]]*\]/g, " ").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/,?\s+(?:[A-Z]{2,6}|niv|kjv|nasb|esv)\.?$/, "")   // a translation at the end ("Hos 6:1-3, NASB")
    .replace(/[-–—]\s*end\b/gi, "–999")                           // "Gal 4:21–end": to the end of the chapter
    .replace(/[-–—]\s*\d+\s*(?=[-–—])/g, "");                     // "Gal 4:22–26–31" → "4:22–31"
  const out = [];
  let b = startBook, c = 0, hadVerse = false;
  for (let part of s.split(/[;,]|\band\b/)) {
    part = part.trim().replace(/^(?:and|compare|cf\.?|see(?: also)?|refer to|also)\s+/i, "").replace(/[.]$/, "").trim();
    if (!part) continue;
    const m = part.match(REF_PART);
    if (!m) continue;
    if (m[1]) { const nb = bookOf(m[1]); if (nb < 0) continue; b = nb; hadVerse = false; }
    if (b < 0) continue;
    const n1 = +m[2], n2 = m[3] ? +m[3] : 0, n3 = m[4] ? +m[4] : 0, n4 = m[5] ? +m[5] : 0;
    const open = /[-–—]\s*$/.test(part) || !!m[6];
    let p;
    if (m[3]) {   // chapter:verse, maybe –verse, –chapter:verse or open
      c = n1; hadVerse = true;
      p = { b, c, v: n2, c2: n3 || c, v2: n4 || n2, open: open && !n4 };
    } else if (hadVerse && !m[1]) {   // ", 7–14" after "2:3" are more verses in the same chapter
      p = { b, c, v: n1, c2: n3 || c, v2: n4 || n1, open: open && !n4 };
      if (n3) c = n3;
    } else {   // whole chapters: "Ps 23", "Ge 1–2"
      c = n1; hadVerse = false;
      p = { b, c, v: 0, c2: n4 || n1, v2: 0, open: false };
    }
    if (p.c2 < p.c || (p.c2 === p.c && p.v2 && p.v2 < p.v)) p.c2 = p.c, p.v2 = p.v;
    out.push(p);
  }
  return out;
}
function refLabel(p) {
  const n = BIBLE_BOOKS[p.b];
  if (!p.v) return n + " " + p.c + (p.c2 !== p.c ? "–" + p.c2 : "");
  if (p.open || p.v2 >= 999) return `${n} ${p.c}:${p.v}–`;
  if (p.c2 !== p.c) return `${n} ${p.c}:${p.v}–${p.c2}:${p.v2}`;
  return `${n} ${p.c}:${p.v}` + (p.v2 !== p.v ? "–" + p.v2 : "");
}
const OPEN_VERSES = 12;   // "Lk 6:12–" shows up to this many verses
// the verses of one passage: [{c, v, t}]; empty if the book doesn't have that chapter or verse
function versesOf(bible, p) {
  const book = bible.b[p.b]; if (!book) return [];
  const out = [];
  for (let c = Math.max(1, p.c); c <= p.c2 && c <= book.length; c++) {
    const ch = book[c - 1];
    const from = p.v && c === p.c ? p.v : 1;
    let to = p.v && c === p.c2 ? (p.open ? Math.min(ch.length, p.v + OPEN_VERSES - 1) : p.v2) : ch.length;
    for (let v = from; v <= Math.min(to, ch.length); v++) out.push({ c, v, t: ch[v - 1] });
  }
  return out;
}

/* the passages to show for a reference; when it points past the end of a book or chapter and the doc has a
   translator's note with the right one ("Pr 47:8–9 [Translator's note: probably Ge 47:8–9]"), the note's is used */
function passagesFor(raw, bible) {
  const main = parseRefs(raw);
  const note = String(raw || "").match(/\[\s*translator.s note:\s*(?:probably\s+)?([^\]]+)\]/i);
  if (!bible || !note || !main.length || main.every(p => versesOf(bible, p).length)) return main;
  const alt = parseRefs(note[1], main[0].b);
  return alt.length && alt.every(p => versesOf(bible, p).length) ? alt : main;
}

/* a passage as YouVersion writes it: "HAG.1.4-9", "PSA.23"; a passage running into the next chapter opens its first chapter */
function usfmRef(p, vs) {
  const base = USFM[p.b] + "." + p.c;
  if (!p.v || p.c2 !== p.c) return base;
  const last = p.open || p.v2 >= 999 ? (vs && vs.length ? vs[vs.length - 1].v : p.v) : p.v2;
  return base + "." + p.v + (last > p.v ? "-" + last : "");
}

if (typeof module !== "undefined") module.exports = { parseRefs, passagesFor, refLabel, versesOf, bookOf, usfmRef, BIBLE_BOOKS };

/* ---------- the bubble ---------- */
if (typeof document !== "undefined") (() => {
  const BIBLE_URL = "bible/bsb.json";
  let bible = null, loading = null;
  function loadBible() {
    if (bible) return Promise.resolve(bible);
    if (!loading) loading = fetch(BIBLE_URL).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(j => (bible = j)).finally(() => { loading = null; });
    return loading;
  }
  // download the Bible once in the background, so verses can be read with no internet later
  setTimeout(async () => {
    try {
      if (!navigator.onLine || !("caches" in window)) return;
      if (await caches.match(BIBLE_URL)) return;
      await fetch(BIBLE_URL).then(r => r.blob());
    } catch {}
  }, 20000);

  const stage = document.getElementById("stage"), track = document.getElementById("track");
  // while text is selected, a tap adjusts the selection instead of opening verses
  const selecting = () => { const s = window.getSelection && window.getSelection(); return !!s && s.rangeCount > 0 && !s.isCollapsed && track.contains(s.anchorNode); };
  const bub = document.createElement("div");
  bub.className = "verse-bubble"; bub.hidden = true; bub.setAttribute("role", "dialog"); bub.setAttribute("aria-label", "Bible verses");
  bub.innerHTML = '<div class="vb-arrow"></div><div class="vb-body"></div><div class="vb-foot"><span>Berean Standard Bible</span><a class="vb-niv">Read in NIV ↗</a></div>';
  stage.appendChild(bub);
  const body = bub.querySelector(".vb-body");
  let openRef = null, swallow = false;

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  // the heading for the verses actually shown ("Luke 6:12–" → "Luke 6:12–23")
  function shownLabel(p, vs) {
    if (!vs.length || !p.v) return refLabel(p);
    const a = vs[0], z = vs[vs.length - 1];
    return `${BIBLE_BOOKS[p.b]} ${a.c}:${a.v}` + (z === a ? "" : "–" + (z.c !== a.c ? z.c + ":" : "") + z.v);
  }
  /* "Read in NIV" opens the passage (the first one, when a reference has several) in the YouVersion Bible app,
     in the NIV (YouVersion's version 111). If the app doesn't open, bible.com shows the same passage in the NIV. */
  const niv = bub.querySelector(".vb-niv");
  let nivWeb = "";
  function setLink(p, vs) {
    const ref = usfmRef(p, vs);
    niv.href = "youversion://bible?reference=" + ref + "&version_id=111";
    nivWeb = "https://www.bible.com/bible/111/" + ref + ".NIV";
  }
  niv.addEventListener("click", () => {
    const web = nivWeb;
    setTimeout(() => {
      if (document.visibilityState !== "visible") return;   // the app opened
      const w = window.open(web, "_blank", "noopener");
      if (!w) niv.href = web;   // if that was blocked, the next tap opens bible.com
    }, 1500);
  });
  function render(passages) {
    body.textContent = "";
    const labels = [];
    for (const p of passages) {
      const vs = versesOf(bible, p), label = shownLabel(p, vs);
      if (!labels.length) setLink(p, vs);
      labels.push(label);
      body.appendChild(el("div", "vb-ref", label));
      if (!vs.length) { body.appendChild(el("p", "vb-note", `There's no ${label.replace(/–$/, "")} in the Bible, so this reference may have a typo in the doc.`)); continue; }
      const para = el("p", "vb-text");
      let lastC = vs[0].c;
      vs.forEach((x, i) => {
        if (x.c !== lastC) { para.appendChild(el("sup", "vb-ch", x.c + ":")); lastC = x.c; }
        if (vs.length > 1 || p.v === 0) para.appendChild(el("sup", "vb-n", String(x.v)));
        para.appendChild(document.createTextNode(x.t + (i < vs.length - 1 ? " " : "")));
      });
      body.appendChild(para);
    }
  }
  function place(ref) {
    const sr = stage.getBoundingClientRect(), rr = ref.getBoundingClientRect();
    const W = sr.width, H = sr.height, w = Math.min(W - 24, 400);
    bub.style.width = w + "px";
    const cx = rr.left - sr.left + rr.width / 2;
    const left = Math.max(12, Math.min(W - w - 12, cx - w / 2));
    bub.style.left = left + "px";
    bub.querySelector(".vb-arrow").style.left = Math.max(18, Math.min(w - 18, cx - left)) + "px";
    const below = H - (rr.bottom - sr.top) - 24, above = rr.top - sr.top - 24;
    const down = below >= Math.min(260, above) || below >= above;
    const room = Math.max(140, (down ? below : above) - 10);
    body.style.maxHeight = Math.min(room - 44, H * .5) + "px";
    bub.classList.toggle("up", !down);
    if (down) { bub.style.top = (rr.bottom - sr.top + 10) + "px"; bub.style.bottom = ""; }
    else { bub.style.bottom = (H - (rr.top - sr.top) + 10) + "px"; bub.style.top = ""; }
  }
  async function show(ref) {
    let passages = passagesFor(ref.textContent, bible);
    if (!passages.length) return;
    if (openRef) openRef.classList.remove("on");
    openRef = ref; ref.classList.add("on");
    setLink(passages[0]);
    body.scrollTop = 0;
    if (bible) render(passages);
    else { body.textContent = ""; body.appendChild(el("p", "vb-note", "Opening the Bible…")); }
    bub.hidden = false; place(ref);
    requestAnimationFrame(() => bub.classList.add("in"));
    if (bible) return;
    try { await loadBible(); }
    catch {
      if (openRef !== ref) return;
      body.textContent = "";
      body.appendChild(el("p", "vb-note", navigator.onLine ? "Couldn't open the Bible text. Try again in a moment."
        : "The Bible text isn't on this phone yet. Open the app once with internet and it will be saved for offline reading."));
      place(ref); return;
    }
    if (openRef === ref) { render(passagesFor(ref.textContent, bible)); place(ref); }
  }
  function hide() {
    if (bub.hidden) return;
    bub.classList.remove("in"); bub.hidden = true;
    if (openRef) openRef.classList.remove("on");
    openRef = null;
  }
  // a tap on a reference opens its verses (and doesn't hide the buttons or count toward a double-tap favorite)
  track.addEventListener("click", e => {
    const ref = e.target.closest && e.target.closest(".s-line .ref");
    if (!ref || selecting()) return;
    e.stopPropagation();
    if (openRef === ref) hide(); else show(ref);
  }, true);
  // while the bubble is open, a tap anywhere else only closes it
  document.addEventListener("pointerdown", e => {
    if (bub.hidden || bub.contains(e.target) || (e.target.closest && e.target.closest(".s-line .ref"))) return;
    hide(); swallow = true; setTimeout(() => { swallow = false; }, 600);
  }, true);
  document.addEventListener("click", e => { if (swallow && !bub.contains(e.target)) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  // scrolling the feed or a long sermon, swiping tabs, or leaving the app closes it
  track.addEventListener("scroll", () => hide(), true);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") hide(); });
  window.addEventListener("resize", () => { if (openRef && openRef.isConnected) place(openRef); else hide(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
})();
