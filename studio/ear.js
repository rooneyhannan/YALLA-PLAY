// The Studio's second ear: a network trained on guitar recordings (guitar-gaps,
// see models/guitar/NOTICE.md) that hears a guitar alone more exactly than Basic
// Pitch does. This file is all around the network: the sound into spectra, the
// frames it answers with into notes, and when its notes are the better ones.
import { makeFft } from './voice.js';

/**
 * Sound at 16 kHz, a frame every 10 ms. The network has two parts: the first
 * hears each frame with [around] frames on both sides (heavy, so [chunk]
 * frames at a time), the second follows what it heard over [window] frames,
 * of which the [edge] on both sides only leads in and out.
 */
export const EAR = Object.freeze({ rate: 16000, hop: 160, size: 2048, around: 8, chunk: 240, features: 3072, window: 1000, edge: 120, pitches: 88, lowest: 21 });

/** The samples of [count] frames of [x] from frame [from] on, frame i centred on sample i · hop; silence around the sound. */
export function samplesOf(x, from, count) {
  const { size, hop } = EAR, start = from * hop - size / 2, part = new Float32Array((count - 1) * hop + size);
  const first = Math.max(0, start), last = Math.min(x.length, start + part.length);
  if (last > first) part.set(x.subarray(first, last), first - start);
  return part;
}

/** The power spectra of the [count] frames in [part] (samplesOf). */
export function spectra(part, count) {
  const { size, hop } = EAR, bins = size / 2 + 1;
  const out = new Float32Array(count * bins);
  const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const fft = makeFft(size), re = new Float64Array(size), im = new Float64Array(size);
  // Two frames in one transform, the second as the imaginary part.
  for (let f = 0; f < count; f += 2) {
    const a = f * hop, b = a + hop, two = f + 1 < count;
    for (let i = 0; i < size; i++) {
      re[i] = part[a + i] * hann[i];
      im[i] = two ? part[b + i] * hann[i] : 0;
    }
    fft(re, im);
    for (let k = 0; k < bins; k++) {
      const m = (size - k) % size;
      const ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2, br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
      out[f * bins + k] = ar * ar + ai * ai;
      if (two) out[(f + 1) * bins + k] = br * br + bi * bi;
    }
  }
  return out;
}

/**
 * Hears all of [x] (mono, 16 kHz): [sound](samples, frames) is the network's
 * first part, called for several chunks at once, and gives frames × 3072
 * features; [sequence](features, frames) the second, which gives {onset, offset,
 * frame}, frames × 88 each. Answers the same for the whole sound, with {frames}.
 */
export async function listen({ sound, sequence }, x, { progress = () => {} } = {}) {
  const { hop, around, chunk, features, window, edge, pitches } = EAR, step = window - 2 * edge;
  const frames = Math.floor(x.length / hop) + 1;
  const all = { onset: new Float32Array(frames * pitches), offset: new Float32Array(frames * pitches), frame: new Float32Array(frames * pitches), frames };
  // The chunks heard and not yet done with: the k-th starts at frame k · chunk - edge.
  const chunks = new Map(), count = Math.ceil((frames + 2 * edge) / chunk);
  let done = 0;
  const hear = (k) => {
    if (k < count && !chunks.has(k)) {
      const heard = sound(samplesOf(x, k * chunk - edge - around, chunk + 2 * around), chunk + 2 * around)
        .then((all) => { progress(++done / count); return all.subarray(around * features, (around + chunk) * features); });
      heard.catch(() => {}); // told where it is awaited
      chunks.set(k, heard);
    }
    return chunks.get(k);
  };
  for (let at = 0; at < frames; at += step) {
    const length = Math.min(step, frames - at) + 2 * edge; // from frame at - edge on
    const first = Math.floor(at / chunk), last = Math.floor((at + length - 1) / chunk);
    for (let k = first; k <= last + Math.ceil(step / chunk); k++) hear(k); // and the next window's meanwhile
    const heard = new Float32Array(length * features);
    for (let k = first; k <= last; k++) {
      const from = k * chunk - at, part = await hear(k);
      heard.set(part.subarray(Math.max(0, -from) * features, Math.min(chunk, length - from) * features), Math.max(0, from) * features);
    }
    const said = await sequence(heard, length), kept = length - 2 * edge;
    for (const key of ['onset', 'offset', 'frame']) all[key].set(said[key].subarray(edge * pitches, (edge + kept) * pitches), at * pitches);
    for (const k of chunks.keys()) if ((k + 1) * chunk <= at + step) chunks.delete(k);
  }
  return all;
}

/** Two notes made up (A3, then E4), 64 frames, to try a graphics card with, and what the network says to them. */
export const TRIAL = Object.freeze({ frames: 64, notes: [[0.1, 220], [0.25, 329.63]], peaks: [[25, 64, 0.692], [24, 64, 0.653], [10, 57, 0.6]] });
export function trialSound() {
  const x = new Float32Array(TRIAL.frames * EAR.hop);
  for (let i = 0; i < x.length; i++) {
    for (const [start, hz] of TRIAL.notes) {
      const t = i / EAR.rate, w = 2 * Math.PI * hz * t;
      if (t > start) x[i] += 0.3 * Math.exp(-3 * (t - start)) * (Math.sin(w) + Math.sin(2 * w) / 2 + Math.sin(3 * w) / 4);
    }
  }
  return x;
}
export const passesTrial = ({ onset }) => TRIAL.peaks.every(([frame, midi, value]) => Math.abs(onset[frame * EAR.pitches + midi - EAR.lowest] - value) < 0.02);

/**
 * The notes in the frames heard: one where the likelihood that a pitch is
 * struck peaks over [least], as long as it sounds. {start, duration} in s,
 * {amplitude} how sure the stroke is.
 */
export function earNotes({ onset, offset, frame, frames }, { least = 0.1, ends = 0.3, sounds = 0.1 } = {}) {
  const { pitches, lowest, hop, rate } = EAR, second = rate / hop, notes = [];
  for (let p = 0; p < pitches; p++) {
    const on = (t) => onset[t * pitches + p], off = (t) => offset[t * pitches + p];
    const peaks = [];
    for (let t = 2; t < frames - 2; t++) {
      if (on(t) > least && on(t) >= on(t - 1) && on(t) > on(t + 1) && on(t - 1) >= on(t - 2) && on(t + 1) >= on(t + 2)) peaks.push(t);
    }
    peaks.forEach((t, i) => {
      // The peak lies between the frames, by how high its neighbours are.
      const a = on(t - 1), b = on(t), c = on(t + 1);
      const shift = Math.max(-0.5, Math.min(0.5, (c - a) / Math.max(1e-6, b - Math.min(a, c)) / 2));
      const next = peaks[i + 1] ?? frames;
      let end = t + 1;
      while (end < next && frame[end * pitches + p] >= sounds &&
        !(end > t + 3 && off(end) > ends && off(end) >= off(end - 1) && off(end) >= (end + 1 < frames ? off(end + 1) : 0))) end++;
      notes.push({ start: Math.max(0, (t + shift) / second), duration: (end - t) / second, midi: p + lowest, amplitude: b });
    });
  }
  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

/**
 * How sure a stroke must be to count, measured on tabs of real players (see
 * bench/): [sure] by itself; less when the other hearing has it too, more when
 * only the guitar network does, for most of those are not in the tabs. Hammered
 * on or pulled off, a note is [quick]: Basic Pitch misses it, so the guitar
 * network is believed sooner, next to a note a step away that counts.
 */
const SURE = { sure: 0.45, both: 0.3, alone: 0.7, quick: 0.45 };

/** Whether [list] has the pitch of [n] struck when it is; the share of the notes [of] one list that are not in the other. */
const has = (list, n, within = 0.09) => list.some((m) => m.midi === n.midi && Math.abs(m.start - n.start) < within);
const share = (of, by) => of.filter((n) => !has(by, n)).length / (of.length || 1);
const playableOf = (ear) => (ear ?? []).filter((n) => n.midi >= 40 && n.midi <= 88);

/**
 * The guitar network's [ear] notes to write in place of the [old] ones the
 * Studio reads out of Basic Pitch's, or null where the old ones are better.
 * Where a guitar plays alone the two mostly agree, and then the network is
 * right more often. Where chords are strummed fast it misses many of them, and
 * the old notes stay [unconfirmed]; where a band plays along it hears the band
 * too, and has many [more].
 */
export function betterNotes(old, ear, { unconfirmed = 0.2, more = 0.4 } = {}) {
  const playable = playableOf(ear), sure = playable.filter((n) => n.amplitude >= SURE.sure);
  if (!sure.length || share(old, sure) >= unconfirmed || share(sure, old) >= more) return null;
  const taken = new Set(playable.filter((n) => n.amplitude >= (has(old, n) ? SURE.both : SURE.alone)));
  const quick = (n) => [...taken].some((m) => {
    const apart = Math.abs(m.start - n.start), step = Math.abs(m.midi - n.midi);
    return step > 0 && step <= 2 && apart > 0.025 && apart < 0.12;
  });
  const slurred = playable.filter((n) => !taken.has(n) && n.amplitude >= SURE.quick && quick(n));
  return playable.filter((n) => taken.has(n) || slurred.includes(n));
}

/**
 * The [old] notes of strummed chords, where the guitar network misses too many
 * to be taken itself, put right by its [ear] notes: a quiet one it does not
 * hear at all goes, one it is [sure] of comes in, also soon after the same
 * note, struck again, and one it is less sure of where Basic Pitch heard it too,
 * however softly ([soft], all it heard). Null where it hears many [more] and leaves many of the old
 * ones [unconfirmed], a band; many more alone are chords struck quickly.
 */
export function mendedNotes(old, ear, soft = [], { more = 0.4, unconfirmed = 0.4, quiet = 0.5, sure: own = 0.6 } = {}) {
  if (!old) return null;
  const playable = playableOf(ear), sure = playable.filter((n) => n.amplitude >= SURE.sure);
  const heard = playable.filter((n) => n.amplitude >= SURE.both);
  if (!sure.length || (share(sure, old) >= more && share(old, heard) >= unconfirmed)) return null;
  return [...old.filter((n) => n.amplitude >= quiet || has(heard, n)),
    ...playable.filter((n) => (n.amplitude >= own || (n.amplitude >= SURE.both && has(soft, n, 0.04))) && !has(old, n, 0.06))].sort((a, b) => a.start - b.start);
}
