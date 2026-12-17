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
 * the same pitch that meet after that become one, unless [repeats] (notes
 * read one per syllable: the same pitch sung again is the melody's rhythm).
 * [level] 0 keeps all.
 */
export function simplify(notes, { ticksPerBeat = 4, level = 1, repeats = false } = {}) {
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
      if (!repeats && touching && before.midi === n.midi && before.tick + before.length === n.tick && pass > 0) {
        before.length += n.length;
        continue;
      }
      kept.push(n);
    }
    out = kept;
  }
  return out;
}

/**
 * The melody in its maqam: a note outside the scale (a slide, a quarter tone
 * between two frets, a note the singer bends) is moved to the scale tone
 * next to it: the one the next note lies on (a slide into it), else the one
 * the note before lies on, else the one nearer the notes around it. A note
 * the maqam adds only on the way up (Nahawand's raised seventh) stays where
 * the next note is a semitone above it. A short note that lands on the pitch
 * of the note next to it joins that note.
 */
export function inMaqam(notes, key, { ticksPerBeat = 4 } = {}) {
  if (!key || !MAQAMS[key.maqam]) return notes.map((n) => ({ ...n }));
  const m = MAQAMS[key.maqam];
  const rel = (midi) => ((midi - key.tonic) % 12 + 12) % 12;
  const inScale = (midi) => m.scale.includes(rel(midi));
  const out = [];
  for (const [i, n] of notes.entries()) {
    const before = out[out.length - 1], next = notes[i + 1];
    let midi = n.midi;
    const leading = m.also?.includes(rel(midi)) && next && next.midi === midi + 1;
    if (!inScale(midi) && !leading) {
      let down = midi - 1, up = midi + 1;
      while (!inScale(down)) down--;
      while (!inScale(up)) up++;
      const near = [next?.midi, before?.midi].find((p) => p === down || p === up);
      if (near != null) midi = near;
      else {
        const around = [before?.midi, next?.midi].filter((p) => p != null);
        const centre = around.length ? around.reduce((a, b) => a + b, 0) / around.length : midi;
        midi = Math.abs(down - centre) <= Math.abs(up - centre) ? down : up;
      }
    }
    const short = n.length < ticksPerBeat;
    if (midi !== n.midi && short && before && before.midi === midi && before.tick + before.length >= n.tick) {
      before.length = n.tick + n.length - before.tick;
      continue;
    }
    out.push({ ...n, midi });
  }
  // A short moved note that met the next note's pitch joins it.
  for (let i = out.length - 2; i >= 0; i--) {
    const a = out[i], b = out[i + 1];
    const moved = notes.find((n) => n.tick === a.tick)?.midi !== a.midi;
    if (moved && a.length < ticksPerBeat && a.midi === b.midi && a.tick + a.length >= b.tick) {
      a.length = b.tick + b.length - a.tick;
      out.splice(i + 1, 1);
    }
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
 * [evidence] is what was heard on the grid (readMelody's evidence): with it
 * a motif the reading missed notes of, or got a note wrong in, is written as
 * its repeat was, moved to its degree, as long as what was heard there does
 * not speak against it ([tolerance] per bar).
 * Returns {size (bars a motif), units: [{bar, label, of, shift, similarity}],
 * notes}.
 */
export function structure(notes, { key = null, bars, beatsPerBar = 4, ticksPerBeat = 4, unify = 0.7, evidence = null, tolerance = 0.3 } = {}) {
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
  // What is very like its motif is written like it. With what was heard
  // ([evidence]) each motif's versions are ranked by how well they fit all
  // its places (moved by their shifts), and each place takes the first that
  // fits it about as well as its own reading: notes one reading missed come
  // in from another, and a place heard differently keeps its variation.
  // Without, the notes most of three or more agree on.
  let out = notes.map((n) => ({ ...n }));
  const length = size * bar;
  const groups = new Map();
  named.forEach((u, i) => {
    const root = u.of ?? i;
    if (u.of == null || u.similarity >= unify) (groups.get(root) ?? groups.set(root, []).get(root)).push(i);
  });
  const place = (version, i) => version.map((v) => ({
    tick: units[i].bar * bar + v.at, midi: pitchOf(v.degree + named[i].shift, key), length: v.length,
  }));
  const fit = evidence ? fitter(evidence) : null;
  const written = new Map();
  for (const members of groups.values()) {
    if (members.length < 2 || unify >= 1) continue;
    if (fit) {
      const at = (version, i) => fit(place(version, i), units[i].bar * bar, length);
      const versions = members.map((j) => relative(units[j].notes, named[j].shift))
        .map((version) => ({ version, total: members.reduce((a, i) => a + at(version, i), 0) }))
        .sort((a, b) => b.total - a.total);
      for (const i of members) {
        const own = at(relative(units[i].notes, named[i].shift), i);
        const chosen = versions.find((v) => at(v.version, i) >= own - tolerance * size);
        if (chosen) written.set(i, chosen.version);
      }
    } else if (members.length >= 3) {
      const agreed = majority(members.map((i) => relative(units[i].notes, named[i].shift)), length);
      if (agreed.length) for (const i of members) written.set(i, agreed);
    }
  }
  for (const [i, version] of written) {
    const from = units[i].bar * bar;
    out = out.filter((n) => n.tick < from || n.tick >= from + length).concat(place(version, i));
  }
  out.sort((a, b) => a.tick - b.tick);
  return { size, units: named, notes: out };
}

/** A motif's notes as degrees from where its first instance lies. */
function relative(notes, shift) {
  return notes.map((n) => ({ at: n.at, degree: n.degree - shift, length: n.length }));
}

/** The notes most of several versions of a motif agree on, in degrees. */
function majority(versions, length) {
  const votes = new Map();
  for (const version of versions) {
    for (const n of version) {
      const k = `${n.at}:${n.degree}`;
      const v = votes.get(k) ?? { at: n.at, degree: n.degree, lengths: [], count: 0 };
      v.count++;
      v.lengths.push(n.length);
      votes.set(k, v);
    }
  }
  const agreed = [...votes.values()].filter((v) => v.count * 2 > versions.length)
    .map((v) => ({ at: v.at, degree: v.degree, length: v.lengths.sort((a, b) => a - b)[Math.floor(v.lengths.length / 2)] }))
    .sort((a, b) => a.at - b.at);
  return agreed.map((v, k) => ({ ...v, length: Math.min(v.length, (agreed[k + 1]?.at ?? length) - v.at) }));
}

/**
 * How well notes fit what was heard from tick [from] for [length] ticks: a
 * note gains for each tick its pitch sounds (against the strongest there)
 * and for being heard to start, and loses where it is not heard; a rest
 * loses where something clearly sounds.
 */
export function fitter(ev, { ticksPerBeat = 4 } = {}) {
  const top = ev.sustain.map((row) => Math.max(1e-6, ...row));
  const usual = [...top].sort((a, b) => a - b)[Math.floor(top.length * 0.6)] ?? 1;
  const P = ev.sustain[0]?.length ?? 0;
  return (notes, from, length) => {
    const at = new Map();
    for (const n of notes) for (let t = n.tick; t < n.tick + n.length; t++) at.set(t, n);
    let score = 0;
    for (let t = from; t < Math.min(from + length, ev.sustain.length); t++) {
      const norm = Math.max(top[t], 0.8 * usual);
      const n = at.get(t);
      if (!n) { score -= 0.3 * Math.max(0, top[t] / norm - 0.4); continue; }
      const p = n.midi - ev.low;
      const heard = p >= 0 && p < P ? ev.sustain[t][p] / norm : 0;
      score += heard - 0.35;
      if (t === n.tick && p >= 0 && p < P) score += 0.3 * Math.min(1, ev.onset[t][p] / 0.4);
    }
    return score;
  };
}


/**
 * How much notes sound like a melody in [key], apart from what was heard:
 * they stay in the maqam, move mostly by steps, start on the beats rather
 * than on stray sixteenths, are not a row of slivers, and a phrase comes to
 * rest on the tonic (or its fifth or third) at its end ([closing]).
 */
export function melodyScore(notes, key, { ticksPerBeat = 4, closing = false } = {}) {
  if (!notes.length) return 0;
  const m = key && MAQAMS[key.maqam];
  const rel = (midi) => ((midi - (key?.tonic ?? 0)) % 12 + 12) % 12;
  let score = 0;
  for (const [i, n] of notes.entries()) {
    if (m && !m.scale.includes(rel(n.midi)) && !m.also?.includes(rel(n.midi))) score -= 0.5;
    if (n.tick % ticksPerBeat === 0) score += 0.1;
    else if (n.tick % (ticksPerBeat / 2) !== 0) score -= 0.05;
    if (n.length < 2) score -= 0.1;
    const before = notes[i - 1];
    if (before) score -= 0.1 * Math.max(0, Math.abs(n.midi - before.midi) - 5);
  }
  if (closing && key) {
    const last = rel(notes[notes.length - 1].midi);
    score += last === 0 ? 0.6 : last === 7 ? 0.3 : (last === 3 || last === 4) ? 0.2 : 0;
  }
  return score;
}

/**
 * The melody read over: what sounds alike was most likely the same and was
 * only heard differently, so it is written the same. Stretches of four, then
 * two, then one bar (starting at any bar) that are alike, moved by whole
 * degrees (a few, or an octave) or not, by at least [similar] (per length:
 * a whole phrase may differ more than one bar) make a group; of the group's
 * versions the one that fits all its places best wins (what was heard there,
 * [evidence], and how much it sounds like a melody, see melodyScore) and is
 * written in every place, moved to its degree. A bar written once is not
 * written again by a shorter group.
 * Returns {notes, groups: [{size, bars, shifts, from (bar of the chosen version)}]}.
 */
export function polish(notes, { key, bars, beatsPerBar = 4, ticksPerBeat = 4, evidence = null, similar = { 4: 0.45, 2: 0.5, 1: 0.6 }, sizes = [4, 2, 1] } = {}) {
  const bar = beatsPerBar * ticksPerBeat;
  const fit = evidence ? fitter(evidence) : null;
  let out = notes.map((n) => ({ ...n })).sort((a, b) => a.tick - b.tick);
  const locked = new Set();
  const groups = [];
  for (const size of sizes) {
    if (bars < 2 * size) continue;
    const span = size * bar;
    const unit = (b) => unitOf(out, b * bar, span, key);
    const free = (b) => { for (let k = b; k < b + size; k++) if (locked.has(k)) return false; return true; };
    const pairs = [];
    for (let i = 0; i + size <= bars; i++) {
      if (!free(i)) continue;
      const a = unit(i);
      if (a.length < 3) continue;
      for (let j = i + size; j + size <= bars; j++) {
        if (!free(j)) continue;
        const b = unit(j);
        if (b.length < 3) continue;
        const l = likeness(a, b);
        // A sequence moves a few degrees, or an octave.
        const moved = Math.abs(l.shift) <= 3 || Math.abs(l.shift) === 7;
        if (moved && l.similarity >= (typeof similar === 'number' ? similar : similar[size])) pairs.push({ i, j, ...l });
      }
    }
    pairs.sort((x, y) => y.similarity - x.similarity);
    const taken = new Set(); // bars inside a group of this size
    const own = new Map(); // start bar -> its group
    const overlaps = (b) => { for (let k = b; k < b + size; k++) if (taken.has(k)) return true; return false; };
    const add = (g, b, shift) => { g.members.push({ bar: b, shift }); own.set(b, g); for (let k = b; k < b + size; k++) taken.add(k); };
    for (const p of pairs) {
      const gi = own.get(p.i), gj = own.get(p.j);
      if (gi && gj) continue;
      if (gi && !overlaps(p.j)) add(gi, p.j, gi.members.find((m) => m.bar === p.i).shift + p.shift);
      else if (gj && !overlaps(p.i)) add(gj, p.i, gj.members.find((m) => m.bar === p.j).shift - p.shift);
      else if (!gi && !gj && !overlaps(p.i) && !overlaps(p.j)) {
        const g = { members: [] };
        groups.push(g);
        add(g, p.i, 0);
        add(g, p.j, p.shift);
        g.size = size;
      }
    }
    for (const g of groups.filter((x) => x.size === size)) {
      const place = (version, m) => version.map((v) => ({
        tick: m.bar * bar + v.at, midi: pitchOf(v.degree + m.shift, key), length: Math.min(v.length, span - v.at),
      }));
      const versions = g.members.map((m) => ({ from: m.bar, version: relative(unit(m.bar), m.shift) }));
      const worth = (version) => g.members.reduce((sum, m) => {
        const placed = place(version, m);
        return sum + (fit ? fit(placed, m.bar * bar, span) : 0) + melodyScore(placed, key, { ticksPerBeat, closing: size > 1 });
      }, 0);
      const best = versions.map((v) => ({ ...v, worth: worth(v.version) })).sort((x, y) => y.worth - x.worth)[0];
      for (const m of g.members) {
        out = out.filter((n) => n.tick < m.bar * bar || n.tick >= m.bar * bar + span).concat(place(best.version, m));
        for (let k = m.bar; k < m.bar + size; k++) locked.add(k);
      }
      out.sort((a, b) => a.tick - b.tick);
      g.from = best.from;
    }
  }
  return {
    notes: out,
    groups: groups.map((g) => ({ size: g.size, bars: g.members.map((m) => m.bar), shifts: g.members.map((m) => m.shift), from: g.from })),
  };
}

/** A bar's rhythm: its notes' onsets (ticks into the bar) and lengths. */
function rhythmOf(notes, from, length) {
  return notes.filter((n) => n.tick >= from && n.tick < from + length)
    .map((n) => ({ at: n.tick - from, length: Math.min(n.length, from + length - n.tick) }));
}

/** How alike two rhythms are: onsets at the same place (one tick off counts half), against the fuller. */
export function rhythmLikeness(a, b) {
  if (!a.length || !b.length) return 0;
  const one = (x, y) => {
    let s = 0;
    for (const p of x) {
      if (y.some((q) => q.at === p.at)) s += 1;
      else if (y.some((q) => Math.abs(q.at - p.at) === 1)) s += 0.5;
    }
    return s / Math.max(x.length, y.length);
  };
  return Math.min(one(a, b), one(b, a));
}

/**
 * The rhythms of a melody made consistent: a rhythm (quarter, quarter, four
 * eighths, …) comes again with other notes. Bars whose rhythms are alike by
 * at least [similar] make a group; the rhythm that suits all of them best
 * (what was heard, and how much it sounds like a melody) is given to each,
 * with each bar's own notes: at each onset of the rhythm the note the bar
 * had there (or nearest), unless what was heard there speaks clearly against
 * it ([tolerance]). Bars in [skip] (already written by polish) stay.
 * Returns {notes, groups: [{bars, from}]}.
 */
export function rhythms(notes, { key, bars, beatsPerBar = 4, ticksPerBeat = 4, evidence = null, similar = 0.65, skip = [], tolerance = 0.5 } = {}) {
  const bar = beatsPerBar * ticksPerBeat;
  const fit = evidence ? fitter(evidence) : null;
  let out = notes.map((n) => ({ ...n })).sort((a, b) => a.tick - b.tick);
  const skipped = new Set(skip);
  const bars0 = Array.from({ length: bars }, (_, b) => b).filter((b) => !skipped.has(b));
  const rh = new Map(bars0.map((b) => [b, rhythmOf(out, b * bar, bar)]));
  // Groups: each bar joins the group whose first bar it is most like.
  const groups = [];
  for (const b of bars0) {
    const r = rh.get(b);
    if (r.length < 3) continue;
    let best = null;
    for (const g of groups) {
      const l = rhythmLikeness(rh.get(g.bars[0]), r);
      if (l >= similar && (!best || l > best.l)) best = { g, l };
    }
    if (best) best.g.bars.push(b); else groups.push({ bars: [b] });
  }
  // A bar's notes on a rhythm: at each onset the note sounding there, else the nearest.
  const onto = (rhythm, b) => {
    const own = out.filter((n) => n.tick >= b * bar - bar && n.tick < b * bar + bar);
    return rhythm.map((x) => {
      const t = b * bar + x.at;
      const sounding = own.filter((n) => n.tick <= t && t < n.tick + n.length).pop();
      const near = sounding ?? own.filter((n) => n.tick >= b * bar).sort((p, q) => Math.abs(p.tick - t) - Math.abs(q.tick - t))[0];
      return near ? { tick: t, midi: near.midi, length: x.length } : null;
    }).filter(Boolean);
  };
  const result = [];
  for (const g of groups) {
    if (g.bars.length < 2) continue;
    const worth = (rhythm) => g.bars.reduce((sum, b) => {
      const placed = onto(rhythm, b);
      return sum + (fit ? fit(placed, b * bar, bar) : 0) + melodyScore(placed, key, { ticksPerBeat });
    }, 0);
    const best = g.bars.map((b) => ({ from: b, rhythm: rh.get(b), worth: worth(rh.get(b)) })).sort((x, y) => y.worth - x.worth)[0];
    // A bar keeps its own rhythm where what was heard there clearly speaks against the other.
    const written = g.bars.map((b) => ({ b, placed: onto(best.rhythm, b) }))
      .filter(({ b, placed }) => !fit || fit(placed, b * bar, bar) >= fit(onto(rh.get(b), b), b * bar, bar) - tolerance);
    for (const { b, placed } of written) {
      out = out.filter((n) => n.tick < b * bar || n.tick >= (b + 1) * bar).concat(placed);
    }
    out.sort((a, b) => a.tick - b.tick);
    result.push({ bars: written.map((w) => w.b), from: best.from });
  }
  return { notes: out, groups: result };
}
