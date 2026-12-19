/* Words of Life — makes speech with the natural voice (Kokoro, Apache-2.0), away from the page so
   scrolling stays smooth. The library and its runtime are in tts/ (served by this site); the voice model
   (~92 MB) comes from Hugging Face once and is kept on the phone by the library's own cache. */
import { KokoroTTS, env } from "./tts/kokoro.web.js";
env.wasmPaths = new URL("./tts/", import.meta.url).href;

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
let tts = null, loading = null, queue = [], busy = false;

function load() {
  if (!loading) loading = KokoroTTS.from_pretrained(MODEL, {
    dtype: "q8", device: "wasm",
    progress_callback: p => {
      if (p.status === "progress" && /\.onnx$/.test(p.file || "")) self.postMessage({ type: "progress", loaded: p.loaded, total: p.total });
    },
  }).then(t => { tts = t; self.postMessage({ type: "ready" }); return t; })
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
        self.postMessage({ type: "audio", id: job.id, blob: audio.toBlob(), secs, ms: performance.now() - t0 });
      } catch (err) {
        self.postMessage({ type: "error", id: job.id, error: String(err && err.message || err) });
      }
    }
  } finally { busy = false; }
}

self.onmessage = e => {
  const m = e.data || {};
  if (m.type === "load") load().catch(() => {});
  else if (m.type === "make") { queue.push(m); pump(); }
  // drop waiting jobs, except the ones still wanted (the one being made finishes; its result is ignored)
  else if (m.type === "clear") { const keep = new Set(m.keep || []); queue = queue.filter(j => keep.has(j.id)); }
};
