// Takes the singing voice out of a piece of a song and reads the notes sung,
// off the page's thread and on the device (voice.js). Receives {left, right}
// at 44.1 kHz; answers with progress messages ({stage, progress}) and finally
// {notes: [{start, end, midi}] (s), voice: the voice at 22 050 Hz}.
// The models are loaded once and kept in the browser's cache.
import { separate, singNotes, resample, MDX, ROSVOT } from './voice.js';

const MODELS = new URL('./models/voice/', import.meta.url);
/** The models, their sizes in bytes and parts (files over 50 MB are cut in two). */
const FILES = {
  vocals: { size: 33449837 },
  rmvpe: { size: 91953382, parts: 2 },
  mel: { size: 1140497 },
  rwbd: { size: 25308078 },
  rosvot: { size: 28490821 },
  pitch: { size: 1945973 },
};
/** Raise when a model changes: the browser then loads them again. */
const CACHE = 'yalla-voice-1';
const TOTAL = Object.values(FILES).reduce((s, f) => s + f.size, 0);

let loaded = 0;
const say = (message) => self.postMessage(message);

/** A model's bytes, from the cache or else from the site (then cached). */
async function bytesOf(name) {
  const { parts = 1 } = FILES[name];
  const cache = await caches.open(CACHE).catch(() => null);
  const chunks = [];
  for (let k = 0; k < parts; k++) {
    const url = new URL(parts > 1 ? `${name}.onnx.${k}` : `${name}.onnx`, MODELS).href;
    let response = await cache?.match(url);
    if (!response) {
      response = await fetch(url);
      if (!response.ok) throw new Error(`Modell ${name} nicht gefunden (${response.status})`);
      await cache?.put(url, response.clone()).catch(() => {});
    }
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      say({ stage: 'load', progress: Math.min(1, loaded / TOTAL), megabytes: Math.round(TOTAL / 1e6) });
    }
  }
  const all = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return all;
}

self.onmessage = async ({ data: { left, right } }) => {
  try {
    const version = new URL(import.meta.url).search;
    const ort = await import(`./vendor/ort/ort.webgpu.min.mjs${version}`);
    ort.env.wasm.wasmPaths = new URL('./vendor/ort/', import.meta.url).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency ?? 1) : 1;
    // The graphics card where the browser offers it (much faster), else WebAssembly.
    let providers = ['wasm'];
    try {
      if (navigator.gpu && (await navigator.gpu.requestAdapter())) providers = ['webgpu', 'wasm'];
    } catch { /* no WebGPU */ }
    const open = async (name, eps = providers) => {
      const bytes = await bytesOf(name);
      try {
        return await ort.InferenceSession.create(bytes, { executionProviders: eps });
      } catch (error) {
        if (eps.length === 1) throw error;
        return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
      }
    };
    say({ engine: providers[0] === 'webgpu' ? 'Grafikkarte (WebGPU)' : 'WebAssembly' });
    const pause = (stage) => async (progress) => { say({ stage, progress }); };

    // 1. The voice out of the mix.
    const mdx = await open('vocals');
    let voice;
    try {
      voice = await separate(ort, mdx, [left, right], { pause: pause('separate') });
    } catch (error) {
      if (providers[0] !== 'webgpu') throw error;
      // Some graphics cards cannot run it: once more on WebAssembly.
      providers = ['wasm'];
      say({ engine: 'WebAssembly' });
      voice = await separate(ort, await ort.InferenceSession.create(await bytesOf('vocals'), { executionProviders: providers }), [left, right], { pause: pause('separate') });
    }
    await mdx.release?.();

    // 2. The notes sung (ROSVOT on WebAssembly: small, and exact there).
    const sessions = {};
    for (const name of ['rmvpe', 'mel', 'rwbd', 'rosvot', 'pitch']) sessions[name] = await open(name, ['wasm']);
    const notes = await singNotes(ort, sessions, resample(voice, MDX.rate, ROSVOT.rate), resample(voice, MDX.rate, 16000), { pause: pause('notes') });
    for (const s of Object.values(sessions)) await s.release?.();
    const out = resample(voice, MDX.rate, 22050);
    self.postMessage({ notes, voice: out }, [out.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
