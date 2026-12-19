/* Words of Life — the natural voice for reading aloud (Kokoro). iPhones keep the voices you download in
   Settings away from web apps, so the app brings its own: a one-time download (~115 MB: the model from
   Hugging Face, the runtime from this site), then it works offline. Speech is made in natural-worker.js
   and comes back as short WAV clips that the app plays one after another. */
const NATURAL_VOICES = [
  ["af_heart", "Heart", "American woman"], ["af_bella", "Bella", "American woman"], ["af_nicole", "Nicole", "American woman, soft"],
  ["bf_emma", "Emma", "British woman"], ["am_michael", "Michael", "American man"], ["am_fenrir", "Fenrir", "American man"],
  ["am_puck", "Puck", "American man"], ["bm_george", "George", "British man"],
];
const KWNatural = (() => {
  let lastProblem = "";
  let worker = null, state = "none", loaded = 0, total = 0, error = "", seq = 0, speedLog = [];
  const jobs = new Map(), listeners = new Set();
  const emit = () => listeners.forEach(f => { try { f(); } catch {} });
  const remembered = () => { try { return localStorage.getItem("kw.naturalReady") === "1"; } catch { return false; } };
  function start() {
    if (worker) return;
    try { worker = new Worker("natural-worker.js", { type: "module" }); }
    catch (e) { state = "error"; error = "This phone can't run the natural voice."; emit(); return; }
    worker.onmessage = e => {
      const m = e.data || {};
      if (m.type === "progress") { state = "loading"; loaded = m.loaded || 0; total = m.total || total; emit(); }
      else if (m.type === "ready") {
        state = "ready"; error = "";
        try { localStorage.setItem("kw.naturalReady", "1"); } catch {}
        saveRuntime();
        emit();
      } else if (m.type === "failed") {
        state = "error";
        error = navigator.onLine ? "The natural voice couldn't be downloaded. Try again in a moment." : "The natural voice needs the internet once to download.";
        for (const j of jobs.values()) j.reject(new Error(error));
        jobs.clear(); worker.terminate(); worker = null; emit();
      } else if (m.type === "problem") { lastProblem = m.error; emit();
      } else if (m.type === "audio" || m.type === "error") {
        const j = jobs.get(m.id); if (!j) return;
        jobs.delete(m.id);
        if (m.type === "audio") {
          speedLog.push(m.ms / 1000 / Math.max(.2, m.secs)); if (speedLog.length > 12) speedLog.shift();
          j.resolve({ url: URL.createObjectURL(m.blob), secs: m.secs });
        } else { lastProblem = m.error; j.reject(new Error(m.error)); }
      }
    };
    worker.onerror = e => {
      lastProblem = (e && e.message) || "the voice stopped";
      state = "error"; error = "The natural voice stopped working. Close the app and open it again.";
      for (const j of jobs.values()) j.reject(new Error(error));
      jobs.clear(); try { worker.terminate(); } catch {} worker = null; emit();
    };
    state = remembered() ? "warming" : "loading"; emit();
    worker.postMessage({ type: "load" });
    // ask the phone to keep the downloaded voice even when storage runs low
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
  }
  // the library and its runtime (tts/) are kept by the app's own cache for offline use (sw.js serves them
  // from it); this makes sure they're in it, even if they were loaded before the service worker took over
  function saveRuntime() {
    if (!("caches" in self)) return;
    caches.open("kw-tts").then(c => Promise.all(["kokoro.web.js", "ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"].map(f => {
      const u = new URL("tts/" + f, location.href).href;
      return c.match(u).then(r => r || c.add(u));
    }))).catch(() => {});
  }
  // a clip of speech: resolves to {url, secs}; jobs run in the order they're asked for
  function make(text, voice, speed) {
    start();
    if (!worker) return Promise.reject(new Error(error || "no natural voice"));
    const id = ++seq;
    const p = new Promise((resolve, reject) => jobs.set(id, { resolve, reject }));
    p.jobId = id;
    p.then(() => { p.ok = true; }, () => {});   // marks it ready; also keeps dropped clips from being reported as errors
    worker.postMessage({ type: "make", id, text, voice, speed });
    return p;
  }
  // forget waiting clips except those still wanted
  function clear(keep) {
    const k = new Set(keep || []);
    for (const [id, j] of jobs) if (!k.has(id)) { jobs.delete(id); j.reject(new Error("dropped")); }
    if (worker) worker.postMessage({ type: "clear", keep: [...k] });
  }
  return {
    start, make, clear,
    on: f => listeners.add(f),
    get state() { return state; },
    get progress() { return total ? Math.min(1, loaded / total) : 0; },
    get error() { return error; },
    get problem() { return lastProblem; },
    report(p) { lastProblem = p; emit(); },
    get downloaded() { return remembered(); },
    // seconds of work per second of speech, lately (under 1 keeps up with reading)
    get pace() { return speedLog.length ? speedLog.reduce((a, b) => a + b, 0) / speedLog.length : 0; },
  };
})();
