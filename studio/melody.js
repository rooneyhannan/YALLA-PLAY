// Yalla Studio: reads the melody of a song's hook out of everything heard
// in it. A melody is not whatever sounds loudest: it is a line that stays
// in the song's scale, moves mostly by steps (a leap is answered by a step
// back), sits on the beat in a few note values, and repeats its motifs,
// the same or moved to another step of the scale. The reader chooses,
// among the notes heard, the line that is most like that; it adds no note
// that was not heard. Pure functions, no browser APIs.
import { MAQAMS } from './transcribe.js';

const LOW = 48, HIGH = 88; // C3 … E6: where melodies lie

// ---------------------------------------------------------------- beats
// An occurrence's grid is its beats (s): the first is the hook's first
// downbeat. A song's tempo wanders; the grid follows the beats heard.

/** Where [time] lies among [beats], in beats (between them in proportion, beyond them at the nearest pace). */
export function position(beats, time) {
  const last = beats.length - 1;
  if (time <= beats[0]) return (time - beats[0]) / (beats[1] - beats[0]);
  if (time >= beats[last]) return last + (time - beats[last]) / (beats[last] - beats[last - 1]);
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (beats[mid] <= time) lo = mid;
    else hi = mid;
  }
  return lo + (time - beats[lo]) / (beats[lo + 1] - beats[lo]);
}

/** The time at [pos] beats: the inverse of position. */
export function timeAt(beats, pos) {
  const last = beats.length - 1;
  const k = Math.max(0, Math.min(last - 1, Math.floor(pos)));
  return beats[k] + (pos - k) * (beats[k + 1] - beats[k]);
}

/** The beats moved by [shift] beats and played [rate] times as fast: new position = (old − shift) × rate. */
const remap = (beats, shift, rate = 1) => beats.map((_, k) => timeAt(beats, k / rate + shift));

/** An occurrence with its beats: those heard, or a steady tempo from offset and bpm. */
function withBeats(o, count) {
  if (o.beats?.length >= 2) return o;
  return { ...o, beats: Array.from({ length: count + 2 }, (_, k) => o.offset + (k * 60) / o.bpm) };
}

/**
 * What was heard on the grid of the hook, over all its occurrences: per
 * tick and pitch how strongly a note sounds (sustain) and starts there
 * (onset), 0–1, as the share of occurrences that heard it, weighted by
 * loudness. Notes an octave apart sounding together (a string section in
 * octaves, an overtone) count as the louder of the two.
 * occurrences: [{notes: [{start, duration, midi, amplitude}], beats}].
 */
export function evidence(occurrences, { ticks, ticksPerBeat = 4 }) {
  const P = HIGH - LOW + 1;
  const sustain = Array.from({ length: ticks }, () => new Float64Array(P));
  const onset = Array.from({ length: ticks }, () => new Float64Array(P));
  for (const occ of occurrences) {
    const at = (time) => position(occ.beats, time) * ticksPerBeat;
    const loud = occ.notes.map((n) => n.amplitude).sort((a, b) => a - b);
    const typical = loud[Math.floor(loud.length * 0.75)] || 1;
    const s = Array.from({ length: ticks }, () => new Float64Array(P));
    const o = Array.from({ length: ticks }, () => new Float64Array(P));
    for (const n of occ.notes) {
      const m = n.midi;
      if (m < LOW || m > HIGH) continue;
      const from = at(n.start), to = at(n.start + n.duration);
      const a = Math.min(1, n.amplitude / typical);
      // Attacks are heard a little late: towards the earlier tick.
      const first = Math.round(from - 0.15);
      if (first >= 0 && first < ticks) o[first][m - LOW] = Math.max(o[first][m - LOW], a);
      for (let t = Math.max(0, first); t < Math.min(ticks, Math.round(to)); t++) {
        s[t][m - LOW] = Math.max(s[t][m - LOW], a);
      }
    }
    if (occ.posteriors) heard(occ.posteriors, at, s, o, { ticks, P });
    for (let t = 0; t < ticks; t++) {
      for (let p = 0; p < P; p++) {
        sustain[t][p] += s[t][p] / occurrences.length;
        onset[t][p] += o[t][p] / occurrences.length;
      }
    }
  }
  // An onset a tick away in another occurrence still agrees: onsets
  // gather at the tick most occurrences heard them.
  for (let p = 0; p < P; p++) {
    for (let t = 0; t < ticks; t++) {
      const here = onset[t][p], before = onset[t - 1]?.[p] ?? 0, after = onset[t + 1]?.[p] ?? 0;
      if (here > 0 && here >= before && here >= after) onset[t][p] = Math.min(1, here + 0.5 * (before + after));
    }
    for (let t = 0; t < ticks; t++) {
      const here = onset[t][p];
      if ((onset[t - 1]?.[p] ?? 0) > here || (onset[t + 1]?.[p] ?? 0) > here) onset[t][p] = 0;
    }
  }
  // Octaves sounding together (a string section in octaves, or a note and
  // its overtone): the upper is the line unless it is much the quieter.
  for (const grid of [sustain, onset]) {
    for (const row of grid) {
      const copy = Float64Array.from(row);
      for (let p = 0; p < P; p++) {
        const up = copy[p + 12] ?? 0, down = copy[p - 12] ?? 0;
        if (up >= 0.5 * copy[p] && up > 0) row[p] *= 0.4;
        else if (down > 2 * copy[p]) row[p] *= 0.4;
      }
    }
  }
  return { sustain, onset, low: LOW };
}

/** Basic Pitch's frame at [r] in seconds from the start of what it heard. */
export const frameTime = (r) => (r * 256) / 22050 - 0.0103 * Math.floor(r / 172);

/**
 * Basic Pitch's posteriors made smaller: [hop] frames to a row (how likely
 * each pitch sounds on average, starts at most), on [levels] steps, what
 * is below 0.1 silent. Is what the melody is read from and what a report
 * carries, so both read the same.
 */
export function coarse({ sounding, starting, pitches, low }, { hop = 4, levels = 16 } = {}) {
  const frames = sounding.length / pitches, rows = Math.ceil(frames / hop);
  const s = new Uint8Array(rows * pitches), o = new Uint8Array(rows * pitches);
  const step = (v) => (v < 0.1 ? 0 : Math.min(levels - 1, Math.round(v * (levels - 1))));
  for (let r = 0; r < rows; r++) {
    const to = Math.min(frames, r * hop + hop);
    for (let p = 0; p < pitches; p++) {
      let sum = 0, top = 0;
      for (let f = r * hop; f < to; f++) {
        sum += sounding[f * pitches + p];
        top = Math.max(top, starting[f * pitches + p]);
      }
      s[r * pitches + p] = step(sum / (to - r * hop));
      o[r * pitches + p] = step(top);
    }
  }
  return { sounding: s, starting: o, pitches, low, hop, levels };
}

/**
 * Adds what the model heard frame by frame (how likely each pitch sounds
 * and starts) to an occurrence's sustain [s] and onset [o]: notes too short
 * or too quiet to be made notes of still count here.
 * posteriors: coarse ones, with start (s): where what Basic Pitch heard began.
 */
function heard(posteriors, at, s, o, { ticks, P }) {
  const { sounding, starting, pitches, low: first, start, hop, levels } = posteriors;
  const frames = sounding.length / pitches, scale = 1 / (levels - 1);
  const sum = Array.from({ length: ticks }, () => new Float64Array(P));
  const count = new Float64Array(ticks);
  for (let r = 0; r < frames; r++) {
    const time = start + frameTime(r * hop + (hop - 1) / 2);
    const tick = Math.round(at(time) - 0.5);
    if (tick < 0) continue;
    if (tick >= ticks) break;
    count[tick]++;
    for (let i = 0; i < pitches; i++) {
      const p = first + i - LOW;
      if (p < 0 || p >= P) continue;
      sum[tick][p] += sounding[r * pitches + i] * scale;
      const on = starting[r * pitches + i] * scale;
      // Attacks are heard a little late: towards the earlier tick.
      const t = Math.round(at(time) - 0.15);
      if (on > 0.1 && t >= 0 && t < ticks) o[t][p] = Math.max(o[t][p], Math.min(1, on / 0.4));
    }
  }
  for (let t = 0; t < ticks; t++) {
    if (!count[t]) continue;
    for (let p = 0; p < P; p++) {
      const v = sum[t][p] / count[t];
      if (v > 0.1) s[t][p] = Math.max(s[t][p], Math.min(1, v / 0.5));
    }
  }
}

/** How a melody moves from one pitch to the next: steps cost nothing,
 * leaps more the larger they are. */
function moveCost(a, b) {
  const jump = Math.abs(b - a);
  if (jump === 0) return 0.5;
  if (jump <= 2) return 0;
  if (jump <= 4) return 0.12;
  if (jump <= 7) return 0.3;
  if (jump <= 12) return 0.6;
  return 1.5;
}

/** Where in the bar a note may start: on the beat, on the eighth, rarely in between. */
function placeCost(t, ticksPerBeat) {
  const inBeat = t % ticksPerBeat;
  if (inBeat === 0) return 0;
  if (2 * inBeat === ticksPerBeat) return 0.05;
  return 0.2;
}

/** How long notes are: an eighth, a quarter, a dotted quarter, a half … */
function lengthCost(d, ticksPerBeat) {
  const beats = d / ticksPerBeat;
  if ([0.5, 1, 1.5, 2, 3, 4].includes(beats)) return 0;
  if (beats === 0.25 || beats === 0.75) return 0.1;
  return 0.12;
}

/**
 * The melody on the grid: [{tick, midi, length}]. Chooses notes and rests
 * tick by tick (dynamic programming over where each note starts and how
 * long it lasts): a note scores for sounding and starting where it was
 * heard, compared with the strongest pitch at each tick, and pays for
 * leaving the scale, leaping, starting off the beat and an odd length.
 * [shape] is an earlier reading whose motifs a second pass may follow:
 * where the same bar (or the same two bars) comes again, the same rhythm
 * and the same steps (perhaps moved to another degree) are a little more
 * likely.
 */
export function decode(ev, { ticks, ticksPerBeat = 4, beatsPerBar = 4, scale = null, shape = null, maxLength = 16 }) {
  // The register: where the first reading's notes lie, by time.
  let centre = null;
  if (shape?.length) {
    const pitches = shape.flatMap((n) => Array(n.length).fill(n.midi)).sort((a, b) => a - b);
    centre = pitches[Math.floor(pitches.length / 2)];
  }
  const P = ev.sustain[0]?.length ?? 0;
  // Each pitch's sound against the strongest at its tick; where all is
  // quiet against what is usual, nothing counts fully (the melody rests).
  const top = ev.sustain.map((row) => Math.max(1e-6, ...row));
  const usual = [...top].sort((a, b) => a - b)[Math.floor(top.length * 0.6)] ?? 1;
  const inScale = (p) => !scale || scale.has((p + ev.low) % 12);
  // Prefix sums of each pitch's share of the strongest sound, per tick.
  const share = Array.from({ length: P }, (_, p) => {
    const sums = new Float64Array(ticks + 1);
    for (let t = 0; t < ticks; t++) sums[t + 1] = sums[t] + ev.sustain[t][p] / Math.max(top[t], 0.8 * usual);
    return sums;
  });
  const REST = P; // the pitch index of a rest
  const restTick = 0.32;
  const echo = shape ? motifEcho(shape, { ticks, ticksPerBeat, beatsPerBar }) : null;
  // The same pitch struck again: it all but stops for a moment and sounds
  // again (a voice held over a chord struck again does not).
  const struck = (t, p) => {
    if (t < 2) return 0;
    const before = ev.sustain[t - 2][p], gap = ev.sustain[t - 1][p], after = ev.sustain[t][p];
    const edge = Math.min(before, after);
    return gap < 0.3 * edge ? Math.min(1, (edge - gap) / 0.5) : 0;
  };
  const attack = (t, p) => Math.min(1, ev.onset[t][p] / Math.max(0.2, 0.8 * usual));
  const noteScore = (t0, t1, p) => {
    const d = t1 - t0;
    if (p === REST) return restTick * d - 0.05;
    const held = share[p][t1] - share[p][t0];
    const start = attack(t0, p);
    let s = held + 0.8 * start - 0.35 - placeCost(t0, ticksPerBeat) - lengthCost(d, ticksPerBeat);
    if (!inScale(p)) s -= 0.6;
    // The melody keeps to its register: far below it lie bass and chords.
    if (centre != null) s -= 0.08 * d * Math.max(0, Math.abs(p + ev.low - centre) - 7);
    if (echo) s += 0.25 * echo.onset[t0] - 0.15 * echo.quiet[t0];
    return s;
  };
  // best[t][p]: the best melody up to tick t whose last note (pitch p)
  // ends at t; with the pitch of the last sounding note for the steps.
  const best = Array.from({ length: ticks + 1 }, () => new Float64Array(P + 1).fill(-Infinity));
  const from = Array.from({ length: ticks + 1 }, () => new Int32Array(P + 1).fill(-1));
  const lastPitch = Array.from({ length: ticks + 1 }, () => new Int32Array(P + 1).fill(-1));
  best[0][REST] = 0;
  for (let t1 = 1; t1 <= ticks; t1++) {
    for (let d = 1; d <= Math.min(maxLength, t1); d++) {
      const t0 = t1 - d;
      for (let p = 0; p <= P; p++) {
        if (p < P && ev.sustain[t0][p] === 0 && ev.onset[t0][p] === 0) continue;
        const own = noteScore(t0, t1, p);
        for (let q = 0; q <= P; q++) {
          const before = best[t0][q];
          if (before === -Infinity) continue;
          let v = before + own;
          const last = q === REST ? lastPitch[t0][q] : q;
          if (p < P && last >= 0) {
            v -= last === p ? 0.5 * (1 - struck(t0, p)) : moveCost(last, p);
            if (echo?.step[t0] != null && echo.step[t0] === p - last) v += 0.3;
          }
          if (v > best[t1][p]) {
            best[t1][p] = v;
            from[t1][p] = t0 * (P + 1) + q;
            lastPitch[t1][p] = p < P ? p : last;
          }
        }
      }
    }
  }
  let p = 0;
  for (let q = 1; q <= P; q++) if (best[ticks][q] > best[ticks][p]) p = q;
  const out = [];
  for (let t = ticks; t > 0;) {
    const back = from[t][p];
    const t0 = Math.floor(back / (P + 1)), q = back % (P + 1);
    if (p < P) out.push({ tick: t0, midi: p + ev.low, length: t - t0 });
    t = t0;
    p = q;
  }
  return out.reverse();
}

/**
 * What a first reading says about its own motifs: for each tick, whether
 * the bar one, two or four bars away (where it is alike in rhythm) starts a
 * note at the same place (onset), rests there (quiet), and with which step
 * from the note before (step, in semitones: a motif moved to another degree
 * keeps its steps roughly, and the same rhythm).
 */
function motifEcho(shape, { ticks, ticksPerBeat, beatsPerBar }) {
  const bar = ticksPerBeat * beatsPerBar;
  const bars = Math.ceil(ticks / bar);
  const starts = new Map(shape.map((n, i) => [n.tick, { n, before: shape[i - 1] }]));
  const rhythm = (b) => new Set(shape.filter((n) => Math.floor(n.tick / bar) === b).map((n) => n.tick % bar));
  const alike = (a, b) => {
    const x = rhythm(a), y = rhythm(b);
    if (!x.size || !y.size) return false;
    let same = 0;
    for (const t of x) if (y.has(t)) same++;
    return same / Math.max(x.size, y.size) >= 0.6;
  };
  const onset = new Float64Array(ticks), quiet = new Float64Array(ticks), step = new Array(ticks).fill(null);
  for (let b = 0; b < bars; b++) {
    const partners = [1, 2, 4, -1, -2, -4].map((k) => b + k).filter((c) => c >= 0 && c < bars && alike(b, c));
    if (!partners.length) continue;
    for (let i = 0; i < bar && b * bar + i < ticks; i++) {
      const t = b * bar + i;
      let on = 0, steps = new Map();
      for (const c of partners) {
        const other = starts.get(c * bar + i);
        if (!other) continue;
        on++;
        if (other.before) {
          const s = other.n.midi - other.before.midi;
          steps.set(s, (steps.get(s) ?? 0) + 1);
        }
      }
      onset[t] = on / partners.length;
      quiet[t] = on ? 0 : 1;
      let most = 0;
      for (const [s, k] of steps) if (k > most) { most = k; step[t] = s; }
    }
  }
  return { onset, quiet, step };
}

/**
 * Lines the occurrences of a hook up with the first one by their notes: the
 * beat may have been counted half a beat off in one of them, or a little
 * too fast. Tries shifts up to a beat and small changes of tempo and keeps
 * the one under which the same pitches start at the same places. Returns
 * the occurrences with their beats corrected.
 */
export function align(given, { count = 64 } = {}) {
  const occurrences = given.map((o) => withBeats(o, count));
  if (occurrences.length < 2) return occurrences;
  const [ref, ...rest] = occurrences;
  if (rest.length === 0) return occurrences;
  const beats = (o) => o.notes.filter((n) => n.midi >= LOW && n.midi <= HIGH)
    .map((n) => ({ b: position(o.beats, n.start), midi: n.midi, a: n.amplitude }));
  const target = beats(ref);
  const byPitch = new Map();
  for (const e of target) (byPitch.get(e.midi) ?? byPitch.set(e.midi, []).get(e.midi)).push(e);
  const fit = (events, shift, rate) => {
    let s = 0;
    for (const e of events) {
      const b = (e.b - shift) * rate;
      for (const f of byPitch.get(e.midi) ?? []) {
        const d = f.b - b;
        if (d > -0.25 && d < 0.25) s += Math.min(e.a, f.a) * Math.exp(-(d * d) / (2 * 0.06 * 0.06));
      }
    }
    return s;
  };
  return [ref, ...rest.map((o) => {
    const events = beats(o);
    let best = { s: fit(events, 0, 1) * 1.05, shift: 0, rate: 1 }; // as counted, unless clearly worse
    for (let shift = -1; shift <= 1 + 1e-9; shift += 0.125) {
      for (let rate = 0.97; rate <= 1.03 + 1e-9; rate += 0.005) {
        const s = fit(events, shift, rate);
        if (s > best.s) best = { s, shift, rate };
      }
    }
    return best.shift || best.rate !== 1 ? { ...o, beats: remap(o.beats, best.shift, best.rate) } : o;
  })];
}

/** The pitch classes of a maqam on a tonic, with the notes it may add. */
export function scaleOf(key) {
  const m = MAQAMS[key.maqam];
  if (!m) return null;
  return new Set([...m.scale, ...(m.also ?? [])].map((s) => (s + key.tonic) % 12));
}

/**
 * The melody of a hook from all its occurrences: {notes: [{tick, midi,
 * length}] on a grid of [ticksPerBeat] per beat from the hook's first
 * downbeat, offset and bpm: that grid in the first occurrence, put right,
 * evidence: what was heard on that grid, see [evidence]}.
 * occurrences: [{notes, beats (s, from the first downbeat on)} or {notes,
 * offset (s of the first downbeat), bpm}]; key: {tonic, maqam} of the song. Two passes: the second follows the motifs the first
 * found.
 */
export function readMelody(occurrences, { key = null, bars, beatsPerBar = 4, ticksPerBeat = 4 }) {
  const ticks = bars * beatsPerBar * ticksPerBeat;
  let lined = align(occurrences, { count: bars * beatsPerBar });
  const ev = evidence(lined, { ticks, ticksPerBeat });
  const scale = key ? scaleOf(key) : null;
  const read = (e) => {
    const first = decode(e, { ticks, ticksPerBeat, beatsPerBar, scale });
    return decode(e, { ticks, ticksPerBeat, beatsPerBar, scale, shape: first });
  };
  // Counted half a beat off everywhere: the melody read starts its notes
  // between the beats rather than on them. Then the grid moves half a beat.
  const onBeat = (notes) => {
    if (!notes.length) return 0;
    const on = notes.filter((n) => n.tick % ticksPerBeat === 0).length;
    const down = notes.filter((n) => n.tick % (ticksPerBeat * beatsPerBar) === 0).length;
    return (on + 0.5 * down) / notes.length;
  };
  let notes = read(ev), heard = ev;
  let best = { score: onBeat(notes) + 0.15 };
  // (Not over a whole song: its grid follows the beats heard.)
  for (const shift of ticks <= 512 ? [-0.5, 0.5] : []) {
    const moved = lined.map((o) => ({ ...o, beats: remap(o.beats, shift) }));
    const there = evidence(moved, { ticks, ticksPerBeat });
    const other = read(there);
    const score = onBeat(other);
    if (score > best.score) best = { score, notes: other, lined: moved, heard: there };
  }
  if (best.notes) ({ notes, lined, heard } = best);
  // The chart's steady grid: the first occurrence's beats, as a line.
  const beats = lined[0].beats.slice(0, bars * beatsPerBar + 1);
  const n = beats.length, mean = (n - 1) / 2, mt = beats.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  beats.forEach((t, k) => { sxy += (k - mean) * (t - mt); sxx += (k - mean) ** 2; });
  const slope = sxy / sxx;
  return { notes, offset: mt - slope * mean, bpm: 60 / slope, beats: lined[0].beats, evidence: heard };
}
