/* Words of Life — makes speech with the natural voice (Kokoro, Apache-2.0), away from the page so
   scrolling stays smooth. The library and its runtime are in tts/ (served by this site); the voice model
   (~92 MB) comes from Hugging Face once and is kept on the phone by the library's own cache. */
// tts/kokoro-1.2.1-mt.web.js is kokoro-js 1.2.1's kokoro.web.js with one change: the voice engine uses up to 4
// threads (cores) instead of half the cores, when the app is cross-origin isolated (sw.js). Measured: 4 threads
// made speech ~1.8× faster than 1, 2 threads ~1.4×.
// iPhones (Safari) can't loop over a stream with "for await", which the library does when it unpacks its
// pronunciation dictionary ("undefined is not a function"); this teaches streams how, before the library loads
if (typeof ReadableStream !== "undefined" && !ReadableStream.prototype[Symbol.asyncIterator]) {
  ReadableStream.prototype[Symbol.asyncIterator] = async function* () {
    const reader = this.getReader();
    try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } }
    finally { reader.releaseLock(); }
  };
}
// loaded after the fix above (a plain import would run first)
let KokoroTTS = null;
const lib = import("./tts/kokoro-1.2.1-mt.web.js").then(m => {
  m.env.wasmPaths = new URL("./tts/", import.meta.url).href;
  KokoroTTS = m.KokoroTTS;
});

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
let tts = null, loading = null, queue = [], busy = false;

// 16-bit PCM WAV: the library's own WAV is 32-bit float, which iPhones don't play
function wav16(samples, rate) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0, o = 44; i < n; i++, o += 2) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: "audio/wav" });
}

function load() {
  if (!loading) loading = lib.then(() => KokoroTTS.from_pretrained(MODEL, {
    dtype: "q8", device: "wasm",
    progress_callback: p => {
      if (p.status === "progress" && /\.onnx$/.test(p.file || "")) self.postMessage({ type: "progress", loaded: p.loaded, total: p.total });
    },
  })).then(t => { tts = t; self.postMessage({ type: "ready", threads: self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1, isolated: !!self.crossOriginIsolated }); return t; })
    .catch(err => { loading = null; self.postMessage({ type: "failed", error: String(err && err.message || err) }); throw err; });
  return loading;
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      try {
        await load();
        const t0 = performance.now();
        const audio = await tts.generate(job.text, { voice: job.voice, speed: job.speed });
        const secs = audio.audio.length / audio.sampling_rate;
        self.postMessage({ type: "audio", id: job.id, blob: wav16(audio.audio, audio.sampling_rate), secs, ms: performance.now() - t0 });
      } catch (err) {
        self.postMessage({ type: "error", id: job.id, error: String(err && err.message || err) });
      }
    }
  } finally { busy = false; }
}

// anything that goes wrong in here is reported, so the app can say what happened
self.addEventListener("unhandledrejection", e => self.postMessage({ type: "problem", error: String(e.reason && e.reason.message || e.reason) }));
self.onmessage = e => {
  const m = e.data || {};
  if (m.type === "load") load().catch(() => {});
  else if (m.type === "make") { queue.push(m); pump(); }
  // drop waiting jobs, except the ones still wanted (the one being made finishes; its result is ignored)
  else if (m.type === "clear") { const keep = new Set(m.keep || []); queue = queue.filter(j => keep.has(j.id)); }
};
