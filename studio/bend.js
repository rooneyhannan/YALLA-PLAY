// Bent strings: a note whose pitch glides up a semitone or more while it
// sounds. A hammer-on, a slide over the frets or the next note jumps from
// pitch to pitch; a string pulled aside passes everything between. Pure
// functions, so they run under `node --test`.
import { PLUCK_DB, midiOf, positions } from './transcribe.js';
import { makeFft } from './voice.js';

/** How a note may be bent: up and held, up and back down, or bent before it is struck and let down. */
export const BENDS = Object.freeze({ up: 'ziehen', release: 'ziehen und zurück', down: 'gezogen anschlagen, zurück' });
/** The furthest a string is bent, in semitones, and the smallest bend a tab writes. */
export const FURTHEST = 4, FINEST = 0.5;
/** The bend [b] of a note, checked: a multiple of a quarter tone, or null. */
export const bendOf = (b) => (Number.isFinite(b) && b >= FINEST && b <= FURTHEST && Number.isInteger(b / FINEST) ? b : null);
/** How a tab writes a bend of [b] semitones, in whole tones: ¼, ½, 1, 1½ … */
export const bendText = (b) => `${Math.floor(b / 2) || ''}${['', '¼', '½', '¾'][(b % 2) * 2]}`;

const HOP = 0.01, SIZE = 2048, WINDOW = 0.055, STEP = 0.1, OVERTONES = 7;

/**
 * The pitch (MIDI, in tenths) every 10 ms from [from] to [to] s, between [low]
 * and [high]: where the overtones are loudest, changing as little as it can.
 */
export function pitchTrack(samples, rate, from, to, low, high, fft = makeFft(SIZE)) {
  const frames = Math.max(0, Math.floor((to - from) / HOP)), steps = Math.round((high - low) / STEP) + 1;
  const count = Math.round(WINDOW * rate), re = new Float64Array(SIZE), im = new Float64Array(SIZE), size = new Float64Array(SIZE / 2);
  const bins = Float64Array.from({ length: steps }, (_, s) => (440 * 2 ** ((low + s * STEP - 69) / 12) * SIZE) / rate);
  let cost = new Float64Array(steps);
  const back = [];
  for (let t = 0; t < frames; t++) {
    const at = Math.round((from + t * HOP) * rate - count / 2);
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < count; i++) re[i] = (samples[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count));
    fft(re, im);
    for (let k = 0; k < SIZE / 2; k++) size[k] = Math.sqrt(Math.hypot(re[k], im[k]));
    const loud = Float64Array.from({ length: steps }, (_, s) => {
      const bin = bins[s];
      let sum = 0;
      for (let h = 1; h <= OVERTONES && h * bin < SIZE / 2 - 1; h++) {
        const k = Math.floor(h * bin), part = h * bin - k;
        sum += (size[k] * (1 - part) + size[k + 1] * part) / Math.sqrt(h);
      }
      return sum;
    });
    const top = Math.max(...loud, 1e-9);
    // Each tenth of a semitone costs the same, near or far: a jump stays one.
    const come = new Int16Array(steps), next = Float64Array.from(cost);
    for (let s = 0; s < steps; s++) come[s] = s;
    for (let s = 1; s < steps; s++) if (next[s - 1] + 0.02 < next[s]) { next[s] = next[s - 1] + 0.02; come[s] = come[s - 1]; }
    for (let s = steps - 2; s >= 0; s--) if (next[s + 1] + 0.02 < next[s]) { next[s] = next[s + 1] + 0.02; come[s] = come[s + 1]; }
    back.push(come);
    cost = next.map((c, s) => c + 1 - loud[s] / top);
  }
  if (!frames) return [];
  let s = cost.indexOf(Math.min(...cost));
  const out = new Array(frames);
  for (let t = frames - 1; t >= 0; t--) {
    out[t] = low + s * STEP;
    s = back[t][s];
  }
  return out;
}

const middle = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/**
 * Where the [track] glides from one pitch to another at least most of a
 * semitone away: [{from, to (frames), low, high (pitches), up}], in order.
 */
export function glides(track, { least = 0.75, hold = 3, slow = 6 } = {}) {
  const out = [];
  for (let i = 0; i + 1 < track.length;) {
    const up = Math.sign(track[i + 1] - track[i]);
    if (!up) { i++; continue; }
    // On while it moves the same way, resting no longer than three frames.
    let j = i + 1, rest = 0;
    for (let k = j; k + 1 < track.length && rest < 3; k++) {
      const step = up * (track[k + 1] - track[k]);
      if (step < -0.05) break;
      if (step > 0.05) { j = k + 1; rest = 0; } else rest++;
    }
    const a = track[i], b = track[j], way = Math.abs(b - a);
    if (way >= least) {
      const between = track.slice(i, j + 1).filter((x) => Math.abs(x - a) > 0.2 * way && Math.abs(x - b) > 0.2 * way);
      let jump = 0;
      for (let k = i; k < j; k++) jump = Math.max(jump, Math.abs(track[k + 1] - track[k]));
      const stays = (x) => x >= 0 && x < track.length && Math.abs(track[x] - b) < 0.35;
      const held = Array.from({ length: hold }, (_, k) => j + k).every(stays);
      // Over the frets it would rest on every semitone between.
      const inside = way < 1.5 ? [] : track.slice(i, j + 1).filter((x) => Math.min(Math.abs(x - a), Math.abs(x - b)) > 0.6);
      const onFrets = inside.filter((x) => Math.abs(x - a - Math.round(x - a)) < 0.15).length;
      // A finger lifted off lets the pitch sink quickly too: letting a bend down takes longer.
      if (between.length >= (up > 0 && way < 2.5 ? 3 : slow) && jump <= Math.max(0.35, 0.4 * way) && held && !(inside.length >= 4 && onFrets > 0.6 * inside.length)) {
        out.push({ from: i, to: j, low: Math.min(a, b), high: Math.max(a, b), up: up > 0 });
      }
    }
    i = j;
  }
  return out;
}

/**
 * The bent notes among [notes] as heard ({start, duration, midi, attack …}):
 * [{start, heard (its midi), midi (the pitch fretted), b (the semitones it is
 * pulled up), bend (one of [BENDS]), end}].
 */
export function findBends(notes, samples, rate, { lowest = 50, below = 12 } = {}) {
  const fft = makeFft(SIZE), sorted = [...notes].sort((a, b) => a.start - b.start), out = [];
  let busy = -Infinity;
  const struck = (m) => m.attack >= PLUCK_DB;
  sorted.forEach((n, i) => {
    if (n.midi < lowest || (n.start < busy && !struck(n))) return;
    // In a chord nobody bends, and what rings with it hides the pitch; the tune over a bass may.
    if (sorted.some((m) => m !== n && Math.abs(m.start - n.start) < 0.04 && Math.abs(m.midi - n.midi) > 3 && n.midi - m.midi < below)) return;
    const next = sorted.slice(i + 1).find((m) => m.start > n.start + 0.05 && (struck(m) || m.midi === n.midi || Math.abs(m.midi - n.midi) > 3));
    const end = Math.min(next?.start ?? Infinity, n.start + Math.max(n.duration, 0.25) + 0.4, samples.length / rate);
    if (end - n.start < 0.12) return;
    const track = pitchTrack(samples, rate, n.start + 0.02, end - 0.02, n.midi - 3.4, n.midi + 3.4, fft);
    const found = glides(track), first = found[0];
    if (!first) return;
    const b = Math.round(first.high - first.low), from = first.up ? first.low : first.high;
    // The note heard is where the glide starts or ends, and it rests there before.
    if (b > 3 || Math.min(Math.abs(n.midi - first.low), Math.abs(n.midi - first.high)) > 0.6 || Math.abs(middle(track.slice(0, Math.max(1, first.from))) - from) > 0.4) return;
    const back = first.up && found.some((g) => !g.up && g.from >= first.to && Math.abs(g.low - first.low) < 0.6);
    out.push({ start: n.start, heard: n.midi, midi: Math.round(first.low - 0.1), b, bend: first.up ? (back ? 'release' : 'up') : 'down', end });
    busy = end;
  });
  return out;
}

/**
 * As [findBends], heard by two ears: what the guitar network's notes [ear] show
 * counts for the [notes] written too, for it hears a quick bend's first pitch.
 */
export function bendsHeard(notes, ear, samples, rate, options) {
  const own = findBends(notes, samples, rate, options);
  const more = findBends(ear ?? [], samples, rate, options).filter((x) => notes.some((n) => n.midi === x.heard && Math.abs(n.start - x.start) < 0.05));
  return [...more, ...own.filter((x) => !more.some((y) => x.start < y.end && y.start < x.end))].sort((a, b) => a.start - b.start);
}

/**
 * [notes] with the [bends] found among them: the bent note at the pitch
 * fretted, with {b, bend}. What was heard as notes of their own on the way up
 * or back belongs to it, unless struck anew. Its sound no longer says its string.
 */
export function withBends(notes, bends) {
  const gone = new Set(), bent = new Map();
  for (const x of bends) {
    const n = notes.find((m) => m.midi === x.heard && Math.abs(m.start - x.start) < 0.05);
    if (!n) continue;
    let until = n.start + n.duration;
    for (const m of notes) {
      if (m === n || m.start < n.start || m.start >= x.end || m.attack >= PLUCK_DB || m.midi < x.midi || m.midi > x.midi + x.b) continue;
      gone.add(m);
      until = Math.max(until, m.start + m.duration);
    }
    bent.set(n, { ...n, midi: x.midi, duration: Math.min(until, x.end) - n.start, strings: undefined, b: x.b, bend: x.bend });
  }
  return notes.filter((n) => !gone.has(n)).map((n) => bent.get(n) ?? n);
}

/** [note] of a tab with its bend checked: an open string cannot be bent, so it goes to a fretted one, or loses it. */
export function bendable(note, taken = () => false) {
  if (note.b == null) return note;
  const b = bendOf(note.b), bend = note.bend in BENDS ? note.bend : 'up';
  if (!b) return { ...note, b: null, bend: null };
  if (note.f > 0) return { ...note, b, bend };
  const other = positions(midiOf(note.s, note.f)).filter((p) => p.f > 0 && !taken(p.s)).sort((x, y) => x.f - y.f)[0];
  return other ? { ...note, ...other, b, bend } : { ...note, b: null, bend: null };
}

/**
 * The [written] tab with the bends of the notes [heard] (withBends): each on
 * the written note of its pitch, moved by [transpose], nearest in time.
 * [secondsAt]: when a tick sounds.
 */
export function bendsWritten(written, heard, secondsAt, { transpose = 0, within = 0.2 } = {}) {
  const out = [...written];
  for (const h of heard) {
    if (h.b == null) continue;
    let best = -1, off = within;
    out.forEach((n, i) => {
      const d = Math.abs(secondsAt(n.t) - h.start);
      if (d < off && (midiOf(n.s, n.f) - h.midi - transpose) % 12 === 0) { best = i; off = d; }
    });
    if (best < 0) continue;
    const n = out[best];
    out[best] = bendable({ ...n, b: h.b, bend: h.bend }, (s) => out.some((m) => m !== n && m.s === s && m.t < n.t + n.d && m.t + m.d > n.t));
  }
  return out;
}

/** How far the string is pulled during a bent note of [seconds]: [[time, semitones]], straight lines between. */
export function bendCurve({ b, bend }, seconds) {
  const t = Math.min(0.15, seconds / 4);
  if (bend === 'down') return [[0, b], [t, b], [2 * t, 0], [seconds, 0]];
  if (bend === 'release') return [[0, 0], [t, b], [Math.max(2 * t, seconds / 2), b], [Math.max(3 * t, seconds / 2 + t), 0], [seconds, 0]];
  return [[0, 0], [t, b], [seconds, b]];
}
