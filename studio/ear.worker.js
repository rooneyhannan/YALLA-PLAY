// Hears a guitar with the network trained on guitars (ear.js), off the page's
// thread and on the device. Receives {samples} (mono, 16 kHz); answers with
// {loading} (0 … 1, the first time only), {engine}, {progress} and finally
// {notes}. The network's heavy first part runs on the graphics card where that
// works and is faster, else on several of the processor's cores, each a worker
// of this same file that receives {part, frames} and answers with {features}.
// The network is loaded once and kept in the browser's cache.
import { EAR, earNotes, listen, passesTrial, samplesOf, spectra, trialSound, TRIAL } from './ear.js';

const MODELS = new URL('./models/guitar/', import.meta.url);
/** The network's two parts and their sizes in bytes. */
const FILES = { sound: 7794338, sequence: 12971085 };
const TOTAL = FILES.sound + FILES.sequence;
/** Raise when the model changes: the browser then loads it again. */
const CACHE = 'yalla-guitar-1';

let loaded = 0;
/** The bytes of a part, from the cache or else from the site (then cached). */
async function bytesOf(name, loading = () => {}) {
  const url = new URL(`${name}.onnx`, MODELS).href;
  const cache = await caches.open(CACHE).catch(() => null);
  const kept = await cache?.match(url);
  if (kept) { loaded += FILES[name]; return new Uint8Array(await kept.arrayBuffer()); }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Gitarren-Modell nicht gefunden (${response.status})`);
  const chunks = [], reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loading(Math.min(1, (loaded += value.length) / TOTAL));
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

/**
 * A part of the network on the graphics [card] or the processor: run(name, data,
 * width, frames) gives its outputs. The processor has a build of ONNX Runtime
 * of its own: the one for graphics cards takes half a gigabyte in every worker.
 */
async function session(bytes, card) {
  const version = new URL(import.meta.url).search;
  const ort = await import(`./vendor/ort/ort.${card ? 'webgpu' : 'wasm'}.min.mjs${version}`);
  ort.env.wasm.wasmPaths = new URL('./vendor/ort/', import.meta.url).href;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const network = await ort.InferenceSession.create(bytes, { executionProviders: card ? ['webgpu', 'wasm'] : ['wasm'] });
  return (input, data, width, frames) => network.run({ [input]: new ort.Tensor('float32', data, [1, frames, width]) });
}
async function soundPart(bytes, card = false) {
  const run = await session(bytes, card);
  return async (part, frames) => (await run('power', spectra(part, frames), EAR.size / 2 + 1, frames)).features.data;
}
async function sequencePart(bytes) {
  const run = await session(bytes, false);
  return async (features, frames) => {
    const { onset, offset, frame } = await run('features', features, EAR.features, frames);
    return { onset: onset.data, offset: offset.data, frame: frame.data };
  };
}

/** The first part on the graphics card, if there is one, it hears right and it is not slower than the processor. */
async function onGraphicsCard(bytes, sequence) {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) return null;
    const sound = await soundPart(bytes, true);
    const { frames } = TRIAL, part = samplesOf(trialSound(), 0, frames);
    if (!passesTrial(await sequence(await sound(part, frames), frames))) return null; // the first run also prepares it
    const since = performance.now();
    await sound(part, frames);
    return performance.now() - since < 200 ? sound : null;
  } catch {
    return null;
  }
}

/** The first part on several cores: one is left for Basic Pitch, and phones have less memory. */
async function onProcessor(bytes) {
  const cores = navigator.hardwareConcurrency ?? 2, phone = /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);
  const count = typeof Worker === 'undefined' ? 0 : Math.max(1, Math.min(phone ? 2 : 4, cores - 1));
  if (count < 2) return { sound: await soundPart(bytes), count: 1 };
  const free = Array.from({ length: count }, () => new Worker(self.location.href, { type: 'module' })), waiting = [];
  const next = () => {
    if (!free.length || !waiting.length) return;
    const worker = free.pop(), { part, frames, resolve, reject } = waiting.shift();
    worker.onmessage = ({ data }) => {
      free.push(worker);
      if (data.error) reject(new Error(data.error)); else resolve(data.features);
      next();
    };
    worker.onerror = (e) => reject(new Error(e.message || 'Gitarren-Modell konnte nicht starten'));
    worker.postMessage({ part, frames }, [part.buffer]);
  };
  const sound = (part, frames) => new Promise((resolve, reject) => { waiting.push({ part, frames, resolve, reject }); next(); });
  return { sound, count };
}

let own = null; // this worker's first part, as one core of several
self.onmessage = async ({ data }) => {
  try {
    if (data.part) {
      const features = await (await (own ??= bytesOf('sound').then((bytes) => soundPart(bytes))))(data.part, data.frames);
      self.postMessage({ features });
      return;
    }
    const loading = (share) => self.postMessage({ loading: share }), progress = (share) => self.postMessage({ progress: share });
    const bytes = await bytesOf('sound', loading), sequence = await sequencePart(await bytesOf('sequence', loading));
    // A card that takes long to try is no help.
    const card = await Promise.race([onGraphicsCard(bytes, sequence), new Promise((resolve) => setTimeout(resolve, 10_000, null))]);
    let heard = null;
    if (card) {
      self.postMessage({ engine: 'Grafikkarte' });
      heard = await listen({ sound: card, sequence }, data.samples, { progress }).catch(() => null);
    }
    if (!heard) {
      const { sound, count } = await onProcessor(bytes);
      self.postMessage({ engine: `Prozessor, ${count} ${count === 1 ? 'Kern' : 'Kerne'}` });
      heard = await listen({ sound, sequence }, data.samples, { progress });
    }
    self.postMessage({ notes: earNotes(heard) });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
