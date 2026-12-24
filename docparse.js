/* DOCPARSE:BEGIN */
const DOC_CUTOFF = /^\s*longer quotes (?:and|&) father.?s handwritten notes/i;
const OPENQ = /^["“”„«‘']/;
const INVIS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
function cleanText(t) {
  return String(t || "").replace(INVIS, "").split("\n").map(l => l.replace(/[ \t ]+/g, " ").trim()).filter(Boolean).join("\n")
    .replace(/^["“”„«]+|["“”»]+$/g, "").trim();
}
const AUTHOR_NAMES = { "father": "Father Ahnsahnghong", "mother": "Heavenly Mother", "k ellen": "Elderess Ellen", "kwansanim ellen": "Elderess Ellen" };
function cleanAuthor(a) {
  const c = String(a || "").replace(INVIS, "").replace(/\s+/g, " ").trim().replace(/^[-–—―~•*]+\s*/, "").replace(/[,;]+$/, "").trim();
  return AUTHOR_NAMES[c.toLowerCase()] || c;
}
const norm = t => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/* Reads the Google Doc's plain text: quotes in quotation marks, each followed by a "- Author" line.
   Everything from the "Longer Quotes and Father's Handwritten Notes and Letters" heading down is left to
   parseLongQuotes (so hourly notifications, which use only this, never send a letter). */
function parseDocText(raw) {
  let lines = String(raw || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\u000b/g, "\n").split("\n");
  const cut = lines.findIndex(l => DOC_CUTOFF.test(l));
  if (cut >= 0) lines = lines.slice(0, cut);
  const start = lines.findIndex(l => OPENQ.test(l.trim()));
  if (start > 0) lines = lines.slice(start);
  const dash = /^[-–—―]+\s*/;
  const out = [];
  let buf = [], authors = [];
  const emit = () => {
    if (!buf.length) { buf = []; authors = []; return; }
    const author = cleanAuthor(authors.join(", "));
    // several fully-quoted lines in one block are separate quotes; only the last one has its author line
    const whole = buf.length > 1 && buf.every(l => OPENQ.test(l) && /["”’]\s*$/.test(l));
    if (whole) buf.forEach((l, i) => out.push({ t: cleanText(l), a: i === buf.length - 1 ? author : "" }));
    else out.push({ t: cleanText(buf.join("\n")), a: author });
    buf = []; authors = [];
  };
  for (const l of lines) {
    const s = l.trim();
    if (!s) continue;
    if (dash.test(s) && (buf.length || authors.length)) { authors.push(s.replace(dash, "")); continue; }
    if (authors.length) emit();
    buf.push(s);
  }
  emit();
  const seen = new Set(), res = [];
  let dupes = 0;
  for (const q of out) { const k = norm(q.t); if (!k) continue; if (seen.has(k)) { dupes++; continue; } seen.add(k); res.push({ ...q, k }); }
  res.dupes = dupes;
  return res;
}
/* The part under "Longer Quotes and Father's Handwritten Notes and Letters": shown on the excerpts' reading panel.
   Each is a quote of one or more paragraphs with its "- Source" line under it:
     - From Christ Ahnsahnghong’s handwritten notes, “How to Meet God”   → source + title
     - Father’s letter on June 19, 1978                                  → title
     - Father                                                            → just the author
   "–Father’s Letter #7: “Open this just before returning home at last.”–" starts a letter: what follows, up to the next
   one, belongs to it, and each letter is one entry with its notes in the doc's order (notes: [...]). A "- Heading:" line above unquoted lines is that block's title (it ends at a blank line). */
const LONG_LETTER = /^[-–—\s]*(Father.?s Letter #\s?\d+)\s*:?\s*(.*)$/i;
function parseLongQuotes(raw) {
  const all = String(raw || "").replace(/\r\n?/g, "\n").replace(/\u000b/g, "\n").split("\n").map(l => l.replace(INVIS, "").replace(/[ \t\u00a0]+/g, " ").trim());
  const cut = all.findIndex(l => DOC_CUTOFF.test(l));
  if (cut < 0) return [];
  const out = [], seen = new Set();
  let buf = [], from = "", head = "", letter = null;
  // the outer quotation marks go, unless they only close partway through ("…word”. “None but…")
  const unquote = t => {
    const s = t.replace(/^[“"]/, "").replace(/[”"]$/, "").trim();
    let d = 0; for (const ch of s) { if (ch === "“") d++; else if (ch === "”" && --d < 0) return t; }
    return s;
  };
  const emit = () => {
    if (buf.length) {
      const whole = buf.join("\n"), text = head ? whole : unquote(whole), a = head || cleanAuthor(from).replace(/^from\s+/i, "");
      // “title” at the end of the source line (some lack a closing mark, or have a note such as "(Newer Translation)" after it)
      const m = !head && a.match(/^(.+?),?\s*“([^“]+?)[”"]?\.?\s*(\([^()]*\))?$/), bare = !head && Object.values(AUTHOR_NAMES).includes(a);
      const k = norm(text);
      if (k && (letter || !seen.has(k))) {   // a letter keeps every one of its notes
        seen.add(k);
        (letter ? letter.notes : out).push({
          k, t: text, a, quoted: !head && text !== whole,
          source: m ? m[1] + (m[3] ? " " + m[3] : "") : bare ? a : "", title: m ? m[2].replace(/\.$/, "").trim() : bare ? "" : a,
          lines: text.split("\n").map(l => { const r = l.match(/^\(([^()]*\d+:\d[^()]*)\)\s*(.+)$/); return r ? { r: r[1], t: r[2] } : { r: "", t: l }; })
        });
      }
    }
    buf = []; from = ""; head = "";
  };
  for (const l of all.slice(cut + 1)) {
    if (!l) { if (from || (head && buf.length)) emit(); continue; }
    const m = !buf.length && l.match(LONG_LETTER);
    if (m) { emit(); letter = { title: m[1], about: m[2].replace(/^[-–—“"\s]+|[-–—”"\s]+$/g, ""), notes: [] }; out.push(letter); continue; }
    if (/^[-–—―]\s*/.test(l)) {
      const s = l.replace(/^[-–—―]+\s*/, "");
      if (buf.length) from = from ? from + " " + s : s;
      else if (/:$/.test(s)) head = s.replace(/:$/, "");
      continue;
    }
    if (from) emit();
    buf.push(l);
  }
  emit();
  return out.filter(x => !x.notes || x.notes.length).map(x => {
    if (!x.notes) return x;
    // the source most of its notes share goes on top ("Christ Ahnsahnghong’s handwritten notes"); under each note is its
    // title, with its own source when that's a different one ("… · recorded sermon")
    const count = {}; for (const n of x.notes) count[n.source] = (count[n.source] || 0) + 1;
    const source = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || "";
    const own = s => { const t = s.startsWith(source) ? s.slice(source.length) : s.replace(/^\S+ \S+[’']s /, ""); return t.replace(/[()]/g, "").trim().toLowerCase(); };
    return { ...x, k: norm(x.title), source, a: source, t: x.notes.map(n => n.t).join("\n"),
      lines: x.notes.flatMap(n => [...n.lines, { r: "", t: "", c: [n.title || n.a, n.source === source ? "" : own(n.source)].filter(Boolean).join(" · ") }]) };
  });
}
/* Sermons doc: outlines, each starting with a title line that ends in a label with a dash,
   e.g. "Lord, to Whom Shall We Go? (1-19)", "Faith Is Salvation (Transcription-237)",
   "Double Salvation (Sermon Collection 1-6)". Scripture references like "(Mt 10:40–42)" contain a colon,
   so they never count as titles. Topic headings ("Prayer and the Spiritual Life") sit right above a title. */
const SERMON_TITLE = /^([^(\[].*?)\s*\(([^():]*?-[^():]*)\)\s*([?.!]?)$/;
function sermonTitle(l) {
  const m = l.match(SERMON_TITLE);
  if (!m || !/\d|preface/i.test(m[2])) return null;
  return { title: (m[1] + m[3]).trim(), label: m[2].trim() };
}
function isTopicHeading(l) {
  if (l.length > 60 || l.startsWith("(") || /[.:;!?)\]]$/.test(l)) return false;
  const words = l.replace(/,/g, "").split(/\s+/);
  const small = /^(and|the|of|in|for|with|by|to|a|an|on|or|at)$/;
  if (!words.every((w, i) => (i > 0 && small.test(w)) || /^[A-Z]/.test(w))) return false;
  return / and /.test(l) || words.length <= 3;
}
function parseSermonText(raw) {
  const lines = String(raw || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\u000b/g, "\n").split("\n")
    .map(l => l.replace(INVIS, "").replace(/[ \t ]+/g, " ").trim()).filter(Boolean);
  const out = [], seen = new Map();
  let cur = null, topic = "";
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], t = sermonTitle(l);
    if (t) {
      let k = "s " + norm(l);
      const n = (seen.get(k) || 0) + 1; seen.set(k, n);
      if (n > 1) k += " " + n;
      cur = { k, title: t.title, label: t.label, topic, lines: [] };
      out.push(cur);
      continue;
    }
    if (i + 1 < lines.length && sermonTitle(lines[i + 1]) && isTopicHeading(l)) { topic = l; continue; }
    if (!cur) continue;
    // "(Isa 14:24–27) Jehovah has purposed it" → reference + text
    const m = l.match(/^\(([^()]*\d+:\d[^()]*)\)\s*(.*)$/);
    cur.lines.push(m ? { r: m[1], t: m[2] } : { r: "", t: l });
  }
  return out;
}
/* Excerpts docs (sermon books): the Apps Script marks the docs' headings — "# " book (Heading 1),
   "## " chapter (Heading 2), "### " subsection (Heading 3) — and sends the paragraphs between them.
   Each subsection becomes one excerpt that knows its book and chapter. Scripture references
   sit on lines of their own ("Ps 121:1-2"). Chapters with no subsections ("(No link available)") are skipped. */
// "Ps 121:1-2", "Lk 3: 21-23", "Hos 6:1-3, NASB" (a translation may follow)
const EXCERPT_REF = /^(?:[1-3]\s?)?[A-Z][a-z]{0,5}\.?\s\d+(?::\s?\d+)?(?:[-–]\d+(?::\d+)?)?(?:[,;]\s?\d+(?::\d+)?(?:[-–]\d+(?::\d+)?)?)*(?:,?\s[A-Z]{2,6})?\s*$/;
function parseExcerptText(raw) {
  const lines = String(raw || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\u000b/g, "\n").split("\n")
    .map(l => l.replace(INVIS, "").replace(/[ \t ]+/g, " ").trim()).filter(Boolean);
  const out = [], seen = new Map();
  let book = { n: "", title: "" }, chapter = { n: "", title: "" }, cur = null, doc = 0, lead = "";
  const split = (t, re) => { const m = t.match(re); return m ? { n: m[1], title: m[2].trim() } : { n: "", title: t }; };
  for (const l of lines) {
    if (/^@@doc \d+$/.test(l)) { doc = Number(l.slice(6)); cur = null; continue; }   // the script marks each doc's start
    if (l.startsWith("### ")) {
      // a subsection heading with no text of its own, directly above another one, is that one's lead-in
      // (e.g. "“Forty more days and Nineveh will be overturned”" above "The preaching of Jonah…")
      lead = cur && !cur.lines.length ? (cur.lead ? cur.lead + " " : "") + cur.title : "";
      let title = l.slice(4).trim();
      // "God Helps Introduction" → "Chapter Introduction" (the chapter is already named above it)
      if (/\bintroduction$/i.test(title) && chapter.title && title.toLowerCase().startsWith(chapter.title.toLowerCase())) title = "Chapter Introduction";
      let k = "x " + norm(book.n + " " + chapter.n + " " + l.slice(4));
      const n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n > 1) k += " " + n;
      cur = { k, book: book.title, bookN: book.n, chapter: chapter.title, chapterN: chapter.n, title, lead, lines: [], doc };
      out.push(cur);
      continue;
    }
    if (l.startsWith("## ")) { chapter = split(l.slice(3).trim(), /^chapter\s+(\d+)\.?\s*(.*)$/i); cur = null; continue; }
    if (l.startsWith("# ")) { book = split(l.slice(2).trim(), /^(\d+)\.?\s+(.*)$/); chapter = { n: "", title: "" }; cur = null; continue; }
    if (!cur || /^\(no link available\)$/i.test(l)) continue;
    cur.lines.push(EXCERPT_REF.test(l) && l.length < 40 ? { r: l, t: "" } : { r: "", t: l });
  }
  return out.filter(x => x.lines.some(l => l.t));
}
/* DOCPARSE:END */
if (typeof module !== "undefined") module.exports = { parseDocText, parseLongQuotes, parseSermonText, parseExcerptText, norm, cleanText, cleanAuthor };
