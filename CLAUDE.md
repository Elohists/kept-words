# Words of Life (repository: kept-words) — notes for Claude

The app is called **Words of Life** (renamed from Kept Words). The repository, web address `/kept-words/`, storage keys (`kw.*`) and cache names keep the old name on purpose: changing them would wipe what's saved on the phone.

Read README.md first for the architecture and the owner's setup.

## Rules that must hold
- **Never commit quotes, the Apps Script web app URL, the doc ID, or the VAPID private key.** The repository is public (GitHub Pages). Private values live on the phone (localStorage `kw.src`) or in repository secrets (`SCRIPT_URL`, `VAPID_PRIVATE_KEY`).
- **The cutoff:** nothing from the heading "Longer Quotes and Father's Handwritten Notes and Letters" down may appear in the app. It's cut in `apps-script/Code.gs` (before anything leaves Google) and again in `docparse.js`.
- **Author names are replaced for display** in `docparse.js` (`AUTHOR_NAMES`): Father → Father Ahnsahnghong, Mother → Heavenly Mother, K Ellen and Kwansanim Ellen → Elderess Ellen. Exact matches only. Quotes with no author line show no attribution. The doc itself is never changed.
- **The doc's format:** each quote is a line in quotation marks, followed by a line starting with "- " for the author. Several fully quoted lines in one block are separate quotes; only the last gets the author line. Lyrics that run over two lines are one quote, and their line breaks are kept.
- Quote identity is `norm(text)` (lowercase letters and digits). Favorites and hidden quotes are stored by that key on the phone.
- No quote numbers are shown in the app.
- The doc is newest first: the app's + button inserts new quotes at the top of the doc, above the first quote and below the "Words of Life" title (`doPost` in `apps-script/Code.gs`).

## The quotes doc's title
- The script keeps the title in the form "1,795 Quotes || 20261120" (`updateTitle_` in `apps-script/Code.gs`): the count is every line in the **whole** doc (letters section included) that starts with a quotation mark — that's how the owner counts, and it matched exactly — and the date (yyyyMMdd, script time zone) is the day the text last changed. It runs on every doGet (each app open and the hourly job) and after the + button adds a quote. Titles in any other format are left alone.

## Sermons
- A second doc of ~915 sermon outlines, read by `sermons_()` in `apps-script/Code.gs` (`?doc=sermons&have=<md5>`; answers `unchanged` when the phone's copy matches). Its ID goes in `SERMONS_DOC_ID` in the owner's Apps Script only, never in this repo.
- `parseSermonText` in `docparse.js`: a title is a line ending in a label with a dash and a digit or "Preface" — "(1-19)", "(Transcription-237)", "(Sermon Collection 1-6)". Scripture refs like "(Mt 10:40–42)" have a colon and never count. Topic headings ("Prayer and the Spiritual Life") sit right above a title.
- **The codes in brackets are never shown in the app**; they stay in the doc. **Topics aren't shown either** (the parser still reads them).
- Sermons always sit on a papyrus / parchment / old-paper background (`paintPaper` in `painter.js`), in dark ink with red scripture tags, whatever the quotes' background setting.
- Sermon cards size their text to fit the panel (`fitSermon`, 11.5–17.5 px); ~4% of very long ones scroll inside the panel. No tap-to-expand.
- Tabs: Quotes · Excerpts · Sermons (Excerpts replaced the Favorites tab; a stored "fav" tab opens Excerpts), by tapping the top bar or swiping sideways. **Each tab has its own feed** (`views` in `app.js`: cards, shuffle deck, current place) in `#track`; switching tabs never resets a tab. **Each feed is one screen wide and sits in place; only while sliding are the active and neighbouring feeds moved, each with its own transform, and at rest the active feed has no transform.** Don't put the feeds on one wide shifted strip: on iPhone the text inside them wasn't drawn (sermons showed only paper). The globals `feed / cards / deck / current / io` are the *active* tab's — use `showTab(m)` to switch, `withView(m, fn)` / `eachView(fn)` / `resetTabs([...])` to act on other tabs. The drag follows the finger (`placeTrack`), commits past 25% of the width or on a flick, and resists past the ends. Favorites (hearts) live in the library's Favorites filter on each tab.
- **The Sermons PIN is fixed by the owner and can't be set, changed or reset in the app.** It is 6 digits. Only its salted SHA-256 fingerprint is in `app.js` (`PIN_HASH`, with `PIN_LENGTH`); to change it, compute `sha256("kw-sermons:" + pin)`, and match the dots in `index.html` to the length. It's asked **once per phone, ever** (the owner's choice): a correct PIN stores `kw.sermonsOpen` = `PIN_HASH` in localStorage, so a new phone or re-adding the app asks once, and changing the PIN asks once more. There's no timed lock and no app-switcher cover any more. It's a privacy screen, not encryption — the repo is public, so a short PIN's fingerprint can be worked out by anyone determined.
- The library's item panel has **View in feed**, which restarts the feed on that quote or sermon (switching tabs if needed).
- Hourly notifications are quotes only. Title = the author ("A word for you" when there's none), body = the quote (`push` in `sw.js`). Never an empty title: iOS shows the app name there, right above its own "from Words of Life" line, which can't be removed. Sermons are shared as text, not pictures.

## Excerpts
- Subsections of the owner's sermon books, from two docs (books 1–4 and 5–7), read by `excerpts_()` in `apps-script/Code.gs` (`?doc=excerpts&have=<md5>`). The docs' IDs go in `EXCERPT_DOC_IDS` in the owner's Apps Script only, never in this repo.
- The script marks headings: `# ` book (Heading 1, "5. Come to the Spirit and the Bride"), `## ` chapter (Heading 2, "Chapter 1. God Helps"), `### ` subsection (Heading 3), and `@@doc N` where each doc starts. `parseExcerptText` in `docparse.js` makes one excerpt per subsection (~1,298), skipping chapters with "(No link available)". "God Helps Introduction" shows as "Chapter Introduction" (in the library and shared text: "Chapter Introduction — God Helps"). Scripture references are lines of their own ("Ps 121:1-2", "Hos 6:1-3, NASB").
- Cards show the book's name **without its number** and "Chapter N · title" above the subsection title. A Heading 3 with no text directly above another subsection (two in Book 4, Chapter 16) is shown as that subsection's italic lead-in, so all 1,300 headings appear on 1,298 cards. Cards sit on a dark reading panel (80% opaque, so the wallpaper still shows a little) over the quotes' backgrounds (painted or own photos). Text fits 12.5–17 px; ~41% (long prose) scroll inside the panel. Shared as text.

## Verse bubbles
- Tapping a scripture reference (`.s-line .ref`) on a sermon or excerpt card opens a bubble with the verses (`bible.js`). Text: Berean Standard Bible (public domain) in `bible/bsb.json` (`{t, b: [book][chapter][verse-1]}`, 66 books in the usual order), plus a "Read in NIV" link that opens the first passage in the YouVersion Bible app (`youversion://bible?reference=HAG.1.4-9&version_id=111`, `usfmRef`), falling back to bible.com/bible/111/… if the app doesn't open within 1.5 s. The NIV can't be bundled or shown in the bubble: it's copyrighted and the repo and site are public. The owner chose this.
- `parseRefs` reads the docs' forms: "Isa 10:20–22, Ro 9:27–28, 11:5–8", "2 Th 2:3, 7–14", "Lk 6:12–" (shows up to 12 verses), "Gal 4:21–end", "Ps 23", "Hos 6:1-3, NASB", "Rev 13:18; compare Da 12:10". A ref with a "[Translator's note: probably …]" uses the note's passage when the ref itself doesn't exist. 7,114 of the 7,124 distinct refs in the docs resolve; the rest are typos in the docs and say so.
- The service worker keeps `bible/bsb.json` in its own cache (`kw-bible`, cache-first, kept through version bumps); if the text ever changes, give the file a new name. The app downloads it in the background 20 s after opening if it isn't saved yet.
- app.js is one closed function, so bible.js finds `#track` itself. It listens in the capture phase so a tap on a ref doesn't hide the buttons or count toward double-tap favorite; while the bubble is open, a tap elsewhere only closes it. The bubble lives in `#stage` (absolute, not fixed).

## Reading aloud
- The dock's speaker button (`#btnSpeak`) reads the card on screen with the phone's own voices (`speechSynthesis`, works offline): quotes (text, then author), excerpts (lead-in, title, body) and sermons (title, lines). Scripture refs, on their own lines or in parentheses inside a sentence, are read in full via `parseRefs` from `bible.js` ("First Chronicles 13, verses 6 to 14"). `SAY` fixes names voices get wrong (Ahnsahnghong → "Ahn Sahng-hong").
- Text is split into pieces of one or two sentences (≤ ~220 chars) because iPhones can stop partway through long utterances; the utterances are kept in an array so they aren't dropped.
- **Keep going** (`#btnAuto`): reads the card, waits 0.9 s, scrolls to the next card and reads it (`autoNext`, which sets `current` itself so it also works while the app is in the background), until either button, a tab switch or the lock screen's pause stops it; the lock screen's next-track skips ahead. Swiping by hand while it's on reads the card you land on. **Sleep timer:** while keep-going is on, a moon chip above the dock (`#sleepChip`) cycles Off / 15 / 30 / 45 / 60 min (`kw.sleep`, remembered; counts from when keep-going starts). It's checked when each reading ends (iOS slows timers in the background), so it finishes the card in progress, then stops. Long excerpts and sermons scroll inside their panel as they're read (by fraction of pieces read).
- Reading stops when the card on screen changes (in `updateDock`) or on a tab switch. It goes on when the owner leaves the app: while reading, a silent WAV loops in an `<audio>` (started in the tap) so iOS keeps the web app running, and Media Session puts it on the lock screen / Control Center, where pause or stop ends the reading (`startKeepAwake` / `stopKeepAwake`). Not verified on an iPhone yet. Settings → Reading aloud: voice (English voices, Premium/Enhanced first; `kw.voice`) and speed (`kw.rate` 0.85 / 1 / 1.15); picking a voice plays a short sample.

## The full-screen layout (iPhone)
- Tested on an iPhone 16 Pro Max Home Screen app (lab/ screen test): with the see-through status bar
  (`black-translucent`), anything `position: fixed` (and built-in modal `<dialog>`s) is clipped 62 pt
  (the status bar height) above the bottom; `innerHeight` is 894 on a 956 pt screen. Content in the
  page's normal flow does paint to the bottom.
- So the whole app lives in `#stage` (absolute, height `--stage-h` = the real screen height when the page
  starts under the status bar), and sheets are opened with `dialog.show()` inside the stage with our own
  `#sheetScrim`. Don't reintroduce `position: fixed` or `showModal()` for anything that must reach the bottom.
- iOS remembers the status bar style from when the app was added to the Home Screen; changing the meta tag
  only affects new installs.

## Making a change
- `docparse.js` is shared by the app (browser) and `scripts/notify.cjs` (Node). Keep it plain JS that works in both.
- **Bump `VERSION` in `sw.js` (and `APP_VERSION` in `app.js`) on every change to app files**, or phones keep serving the old copy.
- If `apps-script/Code.gs` changes, the owner has to paste it into Apps Script and deploy a new version (README step 1). Say so clearly; nothing else updates it.
- Painted backgrounds are drawn by `painter.js` from a seed (8 scene types). Photos are only the owner's own (IndexedDB). Online photos were removed: the random photo service can't be limited to nature.
- Test by serving the folder (`python3 -m http.server`) and faking the script in Playwright with `page.route('https://script.google.com/**', …)`, answering `{ok, name, url, text}`.
