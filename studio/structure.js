// Yalla Studio: the structure of a melody. A melody is not a row of notes
// but phrases built of motifs: a motif comes again, the same or moved a
// degree up or down, and phrases answer each other. This module finds that
// structure in a melody read from a recording, writes what comes again the
// same way each time, and leaves out what a singer adds around the line
// (turns, slides, short neighbour notes) so the melody is playable.
// Pure functions on notes {tick, midi, length}.

import { MAQAMS } from './transcribe.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The scale of a key as pitch classes in order from the tonic. */
function scaleSteps(key) {
  const m = MAQAMS[key?.maqam] ?? MAQAMS.ajam;
  return m.scale.map((s) => (s + (key?.tonic ?? 0)) % 12);
}

/**
 * Where a pitch lies in the scale, counted in degrees from the tonic's C-1
 * octave: 7 degrees an octave. A note outside the scale lies half way
 * between the degrees around it.
 */
export function degreeOf(midi, key) {
  const steps = scaleSteps(key);
  const tonic = key?.tonic ?? 0;
  const octave = Math.floor((midi - tonic) / 12);
  const pc = (midi - tonic - octave * 12 + 12) % 12; // semitones above the tonic
  const rel = steps.map((s) => (s - tonic + 12) % 12);
  let best = 0;
  for (let i = 0; i < rel.length; i++) if (rel[i] <= pc) best = i;
  return octave * 7 + best + (rel[best] === pc ? 0 : 0.5);
}

/** The pitch of a degree (inverse of degreeOf for whole degrees). */
export function pitchOf(degree, key) {
  const steps = scaleSteps(key);
  const tonic = key?.tonic ?? 0;
  const rel = steps.map((s) => (s - tonic + 12) % 12);
  const whole = Math.floor(degree);
  const octave = Math.floor(whole / 7), i = whole - octave * 7;
  return tonic + octave * 12 + rel[i] + (degree - whole ? 1 : 0);
}

/**
 * The main notes of a sung line: short notes a singer adds around them go.
 * A note shorter than an eighth that does not start on an eighth and lies a
 * step or two from the note before is an ornament (a neighbour note, a turn,
 * a slide into the next note): its time goes to the note before. Notes of
 * the same pitch that meet after that become one. [level] 0 keeps all.
 */
export function simplify(notes, { ticksPerBeat = 4, level = 1 } = {}) {
  if (!level) return notes.map((n) => ({ ...n }));
  const eighth = ticksPerBeat / 2;
  let out = notes.map((n) => ({ ...n }));
  for (let pass = 0; pass < 3; pass++) {
    const kept = [];
    for (const n of out) {
      const before = kept[kept.length - 1];
      const touching = before && before.tick + before.length >= n.tick - (level > 1 ? 1 : 0);
      const short = n.length < eighth || (level > 1 && n.length <= eighth && n.tick % ticksPerBeat !== 0);
      const offGrid = n.tick % eighth !== 0;
      const near = before && Math.abs(n.midi - before.midi) <= 3;
      if (touching && short && (offGrid || level > 1) && near) {
        before.length = n.tick + n.length - before.tick;
        continue;
      }
      if (touching && before.midi === n.midi && before.tick + before.length === n.tick && pass > 0) {
        before.length += n.length;
        continue;
      }
      kept.push(n);
    }
    out = kept;
  }
  return out;
}

/** A stretch of the melody as degrees: [{at (tick in the stretch), degree, length}]. */
function unitOf(notes, from, length, key) {
  return notes.filter((n) => n.tick >= from && n.tick < from + length)
    .map((n) => ({ at: n.tick - from, degree: degreeOf(n.midi, key), length: n.length, midi: n.midi }));
}

/**
 * How alike two stretches are, as the best over moving the second by whole
 * degrees: notes that start at the same place (one tick either way counts
 * half) on the same degree, against the notes of the fuller one. Returns
 * {similarity, shift (degrees b lies above a), rhythm (onsets alone)}.
 */
export function likeness(a, b) {
  if (!a.length || !b.length) return { similarity: 0, shift: 0, rhythm: 0 };
  const most = Math.max(a.length, b.length);
  const at = (x, t) => x.find((n) => n.at === t);
  let together = 0;
  const shifts = new Map();
  for (const n of a) {
    const m = at(b, n.at) ?? at(b, n.at - 1) ?? at(b, n.at + 1);
    if (!m) continue;
    together += m.at === n.at ? 1 : 0.5;
    const s = Math.round(m.degree - n.degree);
    shifts.set(s, (shifts.get(s) ?? 0) + 1);
  }
  let best = { similarity: 0, shift: 0 };
  for (const shift of shifts.keys()) {
    let s = 0;
    for (const n of a) {
      const m = at(b, n.at) ?? at(b, n.at - 1) ?? at(b, n.at + 1);
      if (m && Math.abs(m.degree - n.degree - shift) < 0.25) s += m.at === n.at ? 1 : 0.5;
    }
    if (s > best.similarity * most || (s === best.similarity * most && Math.abs(shift) < Math.abs(best.shift))) {
      best = { similarity: s / most, shift };
    }
  }
  return { ...best, rhythm: together / most };
}

/**
 * The phrases of a melody: the length (2 or 4 bars) and first bar at which
 * stretches come again most, each with the earlier one it repeats (shift in
 * degrees, likeness). A phrase that starts a bar in tells where the hook
 * really begins. Returns {size, offset, units: [{bar, of, shift, similarity}], score}.
 */
export function phrases(notes, { key = null, bars, beatsPerBar = 4, ticksPerBeat = 4 } = {}) {
  const bar = beatsPerBar * ticksPerBeat;
  let best = null;
  for (const size of [4, 2]) {
    if (bars < 2 * size) continue;
    for (let offset = 0; offset < size; offset++) {
      const units = [];
      for (let b = offset; b + size <= bars; b += size) {
        units.push({ bar: b, bars: Array.from({ length: size }, (_, k) => unitOf(notes, (b + k) * bar, bar, key)) });
      }
      if (units.length < 2) continue;
      // Two phrases are alike as their bars are, one by one, moved alike.
      const alike = (x, y) => {
        const each = x.bars.map((a, k) => likeness(a, y.bars[k]));
        const shifts = new Map();
        for (const l of each) if (l.similarity >= 0.4) shifts.set(l.shift, (shifts.get(l.shift) ?? 0) + 1);
        let shift = 0, most = 0;
        for (const [k, v] of shifts) if (v > most) { most = v; shift = k; }
        return { similarity: each.reduce((a, l) => a + l.similarity, 0) / each.length, shift };
      };
      const named = units.map((u, i) => {
        let top = { of: null, shift: 0, similarity: 0 };
        for (let j = 0; j < i; j++) {
          const l = alike(units[j], u);
          if (l.similarity > top.similarity) top = { of: j, shift: l.shift, similarity: l.similarity };
        }
        return { bar: u.bar, ...top };
      });
      // How much comes again, per bar covered; longer phrases a little preferred.
      const repeated = named.filter((u) => u.similarity >= 0.5);
      const score = repeated.reduce((a, u) => a + u.similarity, 0) * size / bars + (size === 4 ? 0.05 : 0);
      if (!best || score > best.score) best = { size, offset, units: named, score };
    }
  }
  return best;
}

/**
 * The structure of a melody of [bars] bars: it is cut into motifs of one or
 * two bars (whichever repeats more), and each motif is named after the first
 * it is like: A, B, … and A+1 for A a degree higher. Where a motif is very
 * like an earlier one, it is written like it ([unify]): the reading of one
 * helps the other, and what comes again looks the same.
 * Returns {size (bars a motif), units: [{bar, label, of, shift, similarity}],
 * notes}.
 */
export function structure(notes, { key = null, bars, beatsPerBar = 4, ticksPerBeat = 4, unify = 0.7 } = {}) {
  const bar = beatsPerBar * ticksPerBeat;
  const cut = (size) => {
    const units = [];
    for (let b = 0; b + size <= bars; b += size) units.push({ bar: b, notes: unitOf(notes, b * bar, size * bar, key) });
    return units;
  };
  // Which motif length the melody repeats: the mean of each unit's best
  // likeness to another, with a little preference for two bars (a phrase
  // half more often than a single bar).
  const score = (units) => {
    if (units.length < 2) return 0;
    let sum = 0;
    for (const u of units) {
      let best = 0;
      for (const v of units) if (v !== u) best = Math.max(best, likeness(u.notes, v.notes).similarity);
      sum += best;
    }
    return sum / units.length;
  };
  const sizes = [1, 2].filter((s) => bars >= 2 * s && bars % s === 0);
  let size = 1, top = -1;
  for (const s of sizes) {
    const v = score(cut(s)) + (s === 2 ? 0.05 : 0);
    if (v > top) { top = v; size = s; }
  }
  const units = cut(size);
  const named = [];
  let letters = 0;
  for (const [i, u] of units.entries()) {
    let best = null;
    for (let j = 0; j < i; j++) {
      if (named[j].of != null) continue; // compare with the first of each motif
      const l = likeness(units[j].notes, u.notes);
      if (l.similarity >= 0.5 && (!best || l.similarity > best.similarity)) best = { of: j, ...l };
    }
    if (best) {
      const base = named[best.of];
      const sign = best.shift > 0 ? `+${best.shift}` : best.shift < 0 ? `${best.shift}` : '';
      named.push({ bar: u.bar, label: base.label + sign, of: best.of, shift: best.shift, similarity: best.similarity });
    } else {
      named.push({ bar: u.bar, label: LETTERS[letters++ % 26], of: null, shift: 0, similarity: 1 });
    }
  }
  // What is very like its motif is written like it: for each note place the
  // motif and its repeats agree on (moved by their shifts), the most of them.
  let out = notes.map((n) => ({ ...n }));
  if (unify < 1) {
    const groups = new Map();
    named.forEach((u, i) => {
      const root = u.of ?? i;
      if (u.of == null || u.similarity >= unify) (groups.get(root) ?? groups.set(root, []).get(root)).push(i);
    });
    const length = size * bar;
    for (const members of groups.values()) {
      if (members.length < 3) continue; // two that differ: no majority
      // Votes per place in the motif: degree (relative to the motif) and length.
      const votes = new Map();
      for (const i of members) {
        for (const n of units[i].notes) {
          const k = `${n.at}:${n.degree - named[i].shift}`;
          const v = votes.get(k) ?? { at: n.at, degree: n.degree - named[i].shift, lengths: [], count: 0 };
          v.count++;
          v.lengths.push(n.length);
          votes.set(k, v);
        }
      }
      const agreed = [...votes.values()].filter((v) => v.count * 2 > members.length)
        .map((v) => ({ at: v.at, degree: v.degree, length: v.lengths.sort((a, b) => a - b)[Math.floor(v.lengths.length / 2)] }))
        .sort((a, b) => a.at - b.at);
      if (!agreed.length) continue;
      for (const i of members) {
        const from = units[i].bar * bar;
        out = out.filter((n) => n.tick < from || n.tick >= from + length);
        for (const [k, v] of agreed.entries()) {
          const next = agreed[k + 1]?.at ?? length;
          out.push({ tick: from + v.at, midi: pitchOf(v.degree + named[i].shift, key), length: Math.min(v.length, next - v.at) });
        }
      }
      out.sort((a, b) => a.tick - b.tick);
    }
  }
  return { size, units: named, notes: out };
}
