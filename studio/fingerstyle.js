// Several strings at once: a guitar playing its bass, chords and tune
// together. Every note heard stays, on the beat grid, on strings one hand can
// reach.
import { midiOf, positions as anywhere } from './transcribe.js';
import { beatAt } from './sung.js';

/** Semitones from a string's note to its overtones. */
const OVERTONES = [12, 19, 24, 28, 31, 34, 36];
/** What a hand spans, in frets, first to last. */
const SPAN = 4;
/** Such pieces play their tune higher than a melody alone is written. */
const HIGHEST = 19;
const positions = (midi) => anywhere(midi, HIGHEST);

/** How loud [hz] sounds in [count] samples from [from]. */
function loudness(samples, from, count, hz, rate) {
  const w = (2 * Math.PI * hz) / rate, c = 2 * Math.cos(w);
  let a = 0, b = 0;
  for (let i = 0; i < count; i++) {
    const v = (samples[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count));
    const next = v + c * a - b;
    b = a;
    a = next;
  }
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) / count;
}

/**
 * The notes with their {rise}: by how many dB the pitch itself gets louder
 * where the note starts, over its first four overtones. A string struck
 * again rises; one ringing on under another string's stroke does not.
 */
export function withRises(notes, samples, rate) {
  const count = Math.round(0.08 * rate), gap = 0.02;
  const middle = (a) => (a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : 0);
  return notes.map((n) => {
    const pitch = 440 * 2 ** ((n.midi - 69) / 12);
    // The detector may place a start some 50 ms off.
    const rises = [-0.05, -0.025, 0, 0.025, 0.05].map((off) => {
      const start = n.start + off, all = [];
      for (let h = 1; h <= 4 && pitch * h < 5000; h++) {
        const after = loudness(samples, Math.round((start + gap) * rate), count, pitch * h, rate);
        const before = loudness(samples, Math.round((start - gap) * rate) - count, count, pitch * h, rate);
        all.push(20 * Math.log10((after + 2e-5) / (before + 2e-5)));
      }
      return middle(all.sort((a, b) => a - b));
    });
    return { ...n, rise: Math.max(...rises) };
  });
}

/** The least {rise} of a string struck again, in dB. */
const STRUCK_AGAIN = 2;

/**
 * Without the strings that only ring on beside a stroke, heard as struck with
 * it: their note before lasts on instead. A stroke in which nothing rises
 * stays: it is mostly the same grip struck again softly.
 */
function withoutRinging(notes) {
  const before = (n) => notes.filter((o) => o.midi === n.midi && o.start < n.start && n.start < o.start + o.duration + 0.3).at(-1);
  const rings = new Map(notes.filter((n) => n.rise < STRUCK_AGAIN && before(n)).map((n) => [n, before(n)]));
  const lasts = new Map();
  const kept = [];
  for (let i = 0; i < notes.length;) {
    let j = i + 1;
    while (j < notes.length && notes[j].start - notes[i].start < 0.05) j++;
    const stroke = notes.slice(i, j), fresh = stroke.filter((n) => !rings.has(n));
    i = j;
    kept.push(...(fresh.length ? fresh : stroke));
    if (!fresh.length) continue;
    for (const n of stroke.filter((m) => rings.has(m))) {
      let first = rings.get(n);
      while (lasts.has(first) && lasts.get(first).into) first = lasts.get(first).into;
      lasts.set(n, { into: first });
      lasts.set(first, { end: Math.max(lasts.get(first)?.end ?? 0, n.start + n.duration) });
    }
  }
  return kept.map((n) => {
    const end = lasts.get(n)?.end;
    return end ? { ...n, duration: Math.max(n.duration, end - n.start) } : n;
  });
}

/**
 * The strokes in Basic Pitch's notes [{start, duration, midi, amplitude}] (s):
 * without the quiet, the overtones far under their note's loudness, and a
 * string ringing on, heard anew: quieter, or not rising (withRises).
 */
export function strokes(notes, { minAmp = 0.35 } = {}) {
  const ok = notes.filter((n) => n.amplitude >= minAmp && n.duration >= 0.08 && positions(n.midi).length)
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
  return withoutRinging(ok.filter((n) => !ok.some((o) => o !== n && (
    (o.midi === n.midi && o.start < n.start && n.start < o.start + o.duration + 0.05 && n.amplitude < 0.75 * o.amplitude) ||
    (OVERTONES.includes(n.midi - o.midi) && o.start <= n.start + 0.05 && o.start + o.duration > n.start && n.amplitude < 0.6 * o.amplitude)))));
}

/**
 * [{tick, midi, length, amplitude}] on the beat grid from beat [origin] in
 * [ticksPerBeat] steps: notes struck together share a tick, on an eighth, or
 * on a sixteenth where they lie clearly off it or two strokes would share one.
 */
export function fingerstyle(notes, beats, { origin = 0, ticksPerBeat = 4, clean = true } = {}) {
  const struck = clean ? strokes(notes) : [...notes].sort((a, b) => a.start - b.start);
  const step = ticksPerBeat / 4;
  const at = (t) => Math.round((beatAt(beats, t) - origin) * 4) * step || 0;
  const out = [];
  let last = -1;
  for (let i = 0; i < struck.length;) {
    // One stroke: what starts within 50 ms, at the time most of it does.
    let j = i + 1;
    while (j < struck.length && struck[j].start - struck[i].start < 0.05) j++;
    const group = struck.slice(i, j);
    const p = (beatAt(beats, group[group.length >> 1].start) - origin) * 2;
    let tick = Math.abs(p - Math.round(p)) < 0.34 ? Math.round(p) * 2 * step || 0 : at(group[group.length >> 1].start);
    if (tick <= last) tick = Math.max(last, at(group[group.length >> 1].start));
    last = tick;
    i = j;
    if (tick < 0) continue;
    for (const n of group) {
      const same = out.find((o) => o.tick === tick && o.midi === n.midi);
      const length = Math.max(step, at(n.start + n.duration) - tick);
      if (same) Object.assign(same, { length: Math.max(same.length, length), amplitude: Math.max(same.amplitude, n.amplitude ?? 1) });
      else out.push({ tick, midi: n.midi, length, amplitude: n.amplitude ?? 1 });
    }
  }
  return out.sort((a, b) => a.tick - b.tick || a.midi - b.midi);
}

/** The notes of each stroke, first to last. */
function groupsOf(notes, key) {
  const groups = new Map();
  for (const n of notes) groups.set(n[key], [...(groups.get(n[key]) ?? []), n]);
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g);
}

/** Easier to play: 1 keeps three notes of a stroke (bass, top, loudest between), 2 the bass and the top. */
export function thinned(grid, level = 0) {
  if (level <= 0) return grid;
  return groupsOf(grid, 'tick').flatMap((g) => {
    const sorted = [...g].sort((a, b) => a.midi - b.midi);
    if (sorted.length <= 2) return sorted;
    const between = sorted.slice(1, -1).sort((a, b) => b.amplitude - a.amplitude);
    return [sorted[0], ...(level === 1 ? between.slice(0, 1) : []), sorted[sorted.length - 1]];
  });
}

/** Every way to hold a stroke's pitches: each on a string of its own, within a hand's span. */
function grips(midis) {
  let found = [{ at: [], used: 0, low: Infinity, high: 0 }];
  for (const m of midis) {
    const next = [];
    for (const g of found) {
      for (const p of positions(m)) {
        if (g.used & (1 << p.s)) continue;
        const low = p.f ? Math.min(g.low, p.f) : g.low, high = Math.max(g.high, p.f);
        if (high && high - low >= SPAN) continue;
        next.push({ at: [...g.at, p], used: g.used | (1 << p.s), low, high });
      }
    }
    found = next;
  }
  // Fretted notes on different frets need a finger each; one fret can be barred.
  return found.map((g) => {
    const frets = g.at.filter((p) => p.f).map((p) => p.f);
    // Low on the neck, with open strings, as such pieces are mostly played.
    const cost = g.at.reduce((sum, p) => sum + 0.05 * p.f + (p.f > 12 ? 0.5 : 0), 0) + (frets.length ? 0.15 * (g.high - g.low) : 0) +
      (frets.length > 4 ? 0.5 * (frets.length - 4) : 0);
    return { ...g, cost };
  }).sort((a, b) => a.cost - b.cost).slice(0, 60);
}

/**
 * The tab of a grid: [{t, s, f, d, finger}]. Each stroke is held as the hand
 * reaches it best from the one before, without cutting off strings that still
 * ring. What no hand can hold loses its quietest inner note.
 */
export function gripTab(grid) {
  const strokes = groupsOf(grid, 'tick').map((g) => {
    let notes = [...g].sort((a, b) => a.midi - b.midi), ways = grips(notes.map((n) => n.midi));
    while (!ways.length && notes.length > 1) {
      const inner = notes.length > 2 ? notes.slice(1, -1) : notes.slice(0, 1);
      const quietest = inner.reduce((a, b) => ((b.amplitude ?? 1) < (a.amplitude ?? 1) ? b : a));
      notes = notes.filter((n) => n !== quietest);
      ways = grips(notes.map((n) => n.midi));
    }
    return { notes, ways };
  }).filter((x) => x.ways.length);
  if (!strokes.length) return [];
  let cost = strokes[0].ways.map((w) => w.cost);
  const back = [];
  for (let i = 1; i < strokes.length; i++) {
    const before = strokes[i - 1], now = strokes[i], from = [];
    const tick = now.notes[0].tick;
    const next = now.ways.map((w) => {
      let best = Infinity, arg = 0;
      before.ways.forEach((v, j) => {
        let move = 0;
        if (w.high && v.high) move += 0.25 * Math.max(0, Math.max(w.high, v.high) - Math.min(w.low, v.low) - SPAN + 1) + 0.05 * Math.abs(w.low - v.low);
        v.at.forEach((p, k) => {
          const n = before.notes[k];
          const again = now.notes.findIndex((m) => m.midi === n.midi);
          if (again >= 0) move += w.at[again].s === p.s ? 0 : 0.4;
          else if (n.tick + n.length > tick && w.used & (1 << p.s)) move += 0.3;
        });
        if (cost[j] + move < best) { best = cost[j] + move; arg = j; }
      });
      from.push(arg);
      return best + w.cost;
    });
    back.push(from);
    cost = next;
  }
  let j = cost.indexOf(Math.min(...cost));
  const out = [];
  for (let i = strokes.length - 1; i >= 0; i--) {
    strokes[i].notes.forEach((n, k) => out.push({ t: n.tick, s: strokes[i].ways[j].at[k].s, f: strokes[i].ways[j].at[k].f, d: n.length }));
    if (i > 0) j = back[i - 1][j];
  }
  out.sort((a, b) => a.t - b.t || a.s - b.s);
  // A string sounds one note at a time.
  out.forEach((n) => {
    const next = out.find((m) => m.t > n.t && m.s === n.s);
    if (next) n.d = Math.min(n.d, next.t - n.t);
  });
  const fingers = gripFingers(out);
  return out.map((n, i) => ({ ...n, finger: fingers[i] }));
}

/** Whether notes [{t}] have two struck at once. */
export function severalAtOnce(notes) {
  return new Set(notes.map((n) => n.t)).size < notes.length;
}

/**
 * Fingers (0 open … 4) for notes [{t, s, f}] struck together or alone: one
 * finger per fret from the hand's position, which stays while it reaches;
 * no finger twice in a stroke, but for the index laid across a fret.
 */
export function gripFingers(notes) {
  const out = new Array(notes.length).fill(0);
  let hand = null;
  for (const g of groupsOf(notes.map((n, i) => ({ ...n, i })), 't')) {
    const held = g.filter((n) => n.f > 0).sort((a, b) => a.f - b.f || b.s - a.s);
    if (!held.length) continue;
    const low = held[0].f, high = held[held.length - 1].f;
    if (hand === null || low < hand || high > hand + SPAN - 1) hand = low;
    // Too many for a finger each: the index lies across the lowest fret.
    const barred = held.length > 4 && held.filter((n) => n.f === low).length > 1;
    if (barred) hand = low;
    let last = 0;
    held.forEach((n, k) => {
      const left = held.length - k - 1;
      let finger = Math.max(n.f - hand + 1, last + 1);
      if (barred && n.f === low) finger = 1;
      else if (!barred) finger = Math.min(finger, 4 - left);
      out[n.i] = Math.max(1, Math.min(4, finger));
      last = out[n.i];
    });
  }
  return out;
}

/** The chart of a grid from [fingerstyle], easier by [simplify] and [transpose]d, as chartNotes gives a melody's. */
export function gripChart(grid, { simplify = 0, transpose = 0 } = {}) {
  const inReach = (midi) => {
    while (midi < midiOf(6, 0)) midi += 12;
    while (midi > midiOf(1, HIGHEST)) midi -= 12;
    return midi;
  };
  const moved = [];
  for (const n of thinned(grid, simplify)) {
    const midi = inReach(n.midi + transpose);
    if (!moved.some((m) => m.tick === n.tick && m.midi === midi)) moved.push({ ...n, midi });
  }
  return gripTab(moved);
}
