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

/** A pitch rising less than this, in dB, was not struck; a clear stroke rises by [CLEAR]. */
const STRUCK_AGAIN = 2, CLEAR = 5;

/**
 * Without what only rings while another string is struck: a pitch that does
 * not rise beside a stroke, within 0.18 s of a clear one or after the last
 * one (the final chord ringing out), and the octave
 * below a note, stirred by it, that rises far less. The same pitch before it
 * lasts on instead. A stroke in which nothing rises, far from any other,
 * stays: it is mostly the same grip struck again softly.
 */
function withoutRinging(notes) {
  const before = (n) => notes.filter((o) => o.midi === n.midi && o.start < n.start && n.start < o.start + o.duration + 0.3).at(-1);
  const near = (n, o, within) => o !== n && Math.abs(o.start - n.start) < within;
  const still = (n) => n.rise < STRUCK_AGAIN;
  const clear = notes.filter((n) => n.rise >= CLEAR), end = clear.at(-1)?.start ?? Infinity;
  const lasts = new Map(), kept = [];
  for (const n of notes) {
    const first = before(n);
    const rings = (still(n) && (n.start > end || clear.some((o) => near(n, o, 0.18)) || notes.some((o) => first && near(n, o, 0.05) && !(still(o) && before(o))))) ||
      notes.some((o) => o.midi - n.midi === 12 && near(n, o, 0.06) && n.rise < 0.35 * o.rise);
    if (!rings) { kept.push(n); continue; }
    if (!first) continue;
    // The note it belongs to may itself be one ringing on.
    const own = lasts.get(first)?.into ?? first;
    lasts.set(n, { into: own });
    lasts.set(own, { end: Math.max(lasts.get(own)?.end ?? 0, n.start + n.duration) });
  }
  return kept.map((n) => {
    const end = lasts.get(n)?.end;
    return end ? { ...n, duration: Math.max(n.duration, end - n.start) } : n;
  });
}

/**
 * The strokes in Basic Pitch's notes [{start, duration, midi, amplitude}] (s):
 * without the quiet, the overtones far under their note's loudness, and a
 * string ringing on, heard anew: quieter, or not rising (withRises). A pitch
 * that rises by itself is a stroke, though it is an overtone of a string
 * struck earlier.
 */
export function strokes(notes, { minAmp = 0.35 } = {}) {
  // What clearly rises may be fainter.
  const least = (n) => minAmp - (n.rise >= 20 ? 0.1 : n.rise >= 10 ? 0.05 : 0);
  const ok = notes.filter((n) => n.amplitude >= least(n) && n.duration >= 0.08 && positions(n.midi).length)
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
  const alone = (n) => n.rise >= 8 && !ok.some((o) => o !== n && Math.abs(o.start - n.start) < 0.15 &&
    (o.midi === n.midi || OVERTONES.includes(Math.abs(n.midi - o.midi))));
  return withoutRinging(ok.filter((n) => !ok.some((o) => o !== n && (
    (o.midi === n.midi && o.start < n.start && n.start < o.start + o.duration + 0.05 && n.amplitude < 0.75 * o.amplitude) ||
    (OVERTONES.includes(n.midi - o.midi) && o.start <= n.start + 0.05 && o.start + o.duration > n.start && n.amplitude < 0.6 * o.amplitude && !alone(n))))));
}

/**
 * Without strings swelling as they ring, by the piece's own rhythm: where
 * nearly every clear stroke lies on the [beats] (or on their halves), what
 * rises little between them was not struck. A piece on the beats is picked
 * slowly and rings long, so there a pitch heard before that rises little
 * beside a clear stroke goes too. A freer rhythm is left as it is.
 */
export function inRhythm(notes, beats) {
  const clear = notes.filter((n) => n.rise >= 12);
  if (clear.length < 8 || beats.length < 2) return notes;
  const on = (n, per) => {
    const p = beatAt(beats, n.start) * per;
    return Math.abs(p - Math.round(p)) / per < 0.13;
  };
  const share = (per) => clear.filter((n) => on(n, per)).length / clear.length;
  const slow = share(1) >= 0.85, per = slow ? 1 : share(2) >= 0.9 ? 2 : 0;
  if (!per) return notes;
  const heard = (n) => notes.some((o) => o.midi === n.midi && o.start < n.start && n.start < o.start + o.duration + 0.3);
  const beside = (n) => notes.some((o) => o !== n && Math.abs(o.start - n.start) < 0.18 && n.rise < 0.2 * o.rise);
  const kept = [];
  for (const n of notes) {
    if (!((n.rise < 5 && !on(n, per)) || (slow && heard(n) && beside(n)))) { kept.push({ ...n }); continue; }
    // The note before lasts on.
    const last = kept.findLast((o) => o.midi === n.midi);
    if (last && n.start < last.start + last.duration + 0.3) last.duration = Math.max(last.duration, n.start + n.duration - last.start);
  }
  return kept;
}

/**
 * Whether the strings are picked one by one, not struck as chords: in most
 * strokes a single one clearly rises. The pieces measured have that in at most
 * 0.58 (chords) or at least 0.73 (picking) of their strokes.
 */
export function pickedSingly(notes) {
  const clear = notes.filter((n) => n.rise >= 12).sort((a, b) => a.start - b.start), strokes = [];
  let first = -Infinity;
  for (const { start } of clear) if (start - first > 0.06) { strokes.push(1); first = start; } else strokes[strokes.length - 1]++;
  return clear.length >= 8 && strokes.filter((k) => k === 1).length > 0.65 * strokes.length;
}

/**
 * Of strings picked one by one, without what sounds along with the one
 * picked: the octave below it, softer or rising less (or no more, where
 * it rang before); anything well below or
 * above it and clearly softer; a string still ringing; and overtones, mostly an octave too low, between a lower string and a
 * louder note above; and what shows in none of its own overtones (withOwn).
 * What is loud and clearly struck stays, and so do strummed chords, which have
 * such notes themselves.
 */
export function withoutGhosts(notes) {
  if (!pickedSingly(notes)) return notes;
  const ghost = (n) => {
    const near = notes.filter((o) => o !== n && Math.abs(o.start - n.start) < 0.1);
    // A full chord amid the picking.
    if (near.length >= 4) return false;
    // Loud, and getting clearly louder: that is struck, whatever sounds along with it.
    if (n.amplitude >= 0.6 && n.rise >= 15) return false;
    if (n.own && (n.own.rise < 0 || n.own.over < 0)) return true;
    if (near.some((o) => o.midi - n.midi === 12 && (n.amplitude < 0.75 * o.amplitude || n.rise < 0.7 * o.rise))) return true;
    const beside = notes.filter((o) => Math.abs(o.start - n.start) < 0.13);
    if (beside.some((o) => (o.midi - n.midi >= 5 && n.amplitude < 0.7 * o.amplitude) || (n.midi - o.midi >= 5 && n.amplitude < 0.65 * o.amplitude))) return true;
    const rings = notes.some((o) => o.midi === n.midi && o.start < n.start - 0.05 && n.start < o.start + o.duration + 0.3);
    if (rings && near.some((o) => o.midi - n.midi === 12 && n.rise < o.rise)) return true;
    // Its own pluck, heard a moment before it sounds.
    if (notes.some((o) => o.midi === n.midi && o.start > n.start && o.start < n.start + 0.17 && o.amplitude > 1.3 * n.amplitude)) return true;
    if (rings && (n.rise < 2 || (n.rise < 10 && near.some((o) => n.rise < 0.3 * o.rise)))) return true;
    return notes.some((o) => o.midi > n.midi && Math.abs(o.start - n.start) < 0.15 && n.amplitude < 0.9 * o.amplitude) &&
      notes.some((o) => n.midi - o.midi >= 7 && [0, 4, 7].includes((n.midi - o.midi) % 12) && o.start < n.start + 0.05 && n.start < o.start + o.duration);
  };
  const kept = [];
  for (const n of notes) {
    if (!ghost(n)) { kept.push({ ...n }); continue; }
    // The note before lasts on.
    const last = kept.findLast((o) => o.midi === n.midi);
    if (last && n.start < last.start + last.duration + 0.3) last.duration = Math.max(last.duration, n.start + n.duration - last.start);
  }
  return heardOnce(kept);
}

/**
 * [notes] with each stroke once: a pitch heard twice within [apart] (s), the
 * finger set on the string and then its pluck, is one note, where it rises
 * more. More than two so close (within [series]) are a tremolo and stay.
 */
function heardOnce(notes, { apart = 0.12, series = 0.15 } = {}) {
  const now = new Map(notes.map((n) => [n, n]));
  for (const line of groupsOf(notes, 'midi')) {
    const gap = (i) => (i > 0 && i < line.length ? line[i].start - line[i - 1].start : Infinity);
    for (let i = 1; i < line.length; i++) {
      if (!(gap(i) < apart && gap(i - 1) >= series && gap(i + 1) >= series)) continue;
      const a = line[i - 1], b = line[i], [best, other] = a.rise > b.rise ? [a, b] : [b, a];
      now.delete(other);
      now.set(best, { ...best, amplitude: Math.max(a.amplitude, b.amplitude), duration: Math.max(a.start + a.duration, b.start + b.duration) - best.start });
    }
  }
  return [...now.values()];
}

/**
 * [notes] and what of the [faint] ones was struck together with at least
 * [least] of them: a string hidden under the chord, that gets louder all the
 * same and stands out in the overtones only it has (withOwn), or, sharing
 * them all, clearly gets louder.
 */
function withChordTones(notes, faint, { width = 0.05, least = 1 } = {}) {
  const out = [...notes], apart = (a, b) => Math.abs(a.start - b.start);
  const struck = (n) => n.amplitude >= 0.35 && (n.own ? n.rise >= 5 && n.own.rise >= 5 && n.own.over >= 8 : n.rise >= 10);
  for (const n of faint.filter((x) => positions(x.midi).length && struck(x)).sort((a, b) => b.rise - a.rise)) {
    const beside = notes.filter((o) => apart(o, n) < width).sort((a, b) => apart(a, n) - apart(b, n));
    if (beside.length < least || out.some((o) => o.midi === n.midi && apart(o, n) < 0.12)) continue;
    out.push({ ...n, start: beside[0].start });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * [notes] of struck chords, with the inner strings missing in one stroke that
 * another within [reach] seconds has, where that one has all this one has
 * too: the hand goes over the strings between the lowest and the highest.
 */
function withInnerStrings(notes, reach = 2) {
  const strokes = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    if (strokes.length && n.start - strokes.at(-1)[0].start < 0.07) strokes.at(-1).push(n); else strokes.push([n]);
  }
  const has = (stroke, midi) => stroke.some((n) => n.midi === midi);
  return strokes.flatMap((stroke) => {
    const [{ start }] = stroke, pitches = stroke.map((n) => n.midi), low = Math.min(...pitches), high = Math.max(...pitches);
    const inner = strokes.filter((o) => o !== stroke && stroke.length > 1 && Math.abs(o[0].start - start) <= reach && pitches.every((m) => has(o, m)))
      .sort((a, b) => Math.abs(a[0].start - start) - Math.abs(b[0].start - start)).flat()
      .filter((n) => n.midi > low && n.midi < high && !pitches.some((m) => Math.abs(m - n.midi) < 3));
    return [...stroke, ...inner.filter((n, i) => inner.findIndex((o) => o.midi === n.midi) === i).map((n) => ({ ...n, start }))];
  }).sort((a, b) => a.start - b.start);
}

/**
 * [struck] with the hidden strings of its chords (withChordTones; amid picking
 * only of whole chords, otherwise withInnerStrings too) and,
 * of strings picked one by one in even strokes, with what was picked where one
 * or two strokes are left out: of [faint], all that finer ears heard (the
 * recognition with lower thresholds), the note that rises clearly there, if
 * only in the overtones it alone has (withOwn), or is loud and does not fade.
 * What was picked just before mostly rings on: it is not taken.
 */
export function withFaint(struck, faint) {
  if (!faint?.length) return struck;
  const picked = pickedSingly(struck), notes = withChordTones(struck, faint, picked ? { width: 0.07, least: 3 } : {});
  if (!picked) return withInnerStrings(notes);
  const starts = [];
  for (const { start } of [...notes].sort((a, b) => a.start - b.start)) if (!starts.length || start - starts.at(-1) > 0.06) starts.push(start);
  const steps = starts.slice(1).map((t, i) => t - starts[i]), step = [...steps].sort((a, b) => a - b)[steps.length >> 1];
  const sure = faint.filter((n) => positions(n.midi).length && ((n.rise >= 12 && n.amplitude >= 0.3) || (n.rise >= 1 && n.amplitude >= 0.5) ||
    (n.own?.rise >= 8 && n.own.over >= 8 && n.amplitude >= 0.35)));
  const weight = (n) => n.amplitude + 0.04 * Math.min(n.rise, 20);
  const found = [];
  steps.forEach((gap, i) => {
    const count = Math.round(gap / step);
    if (count < 2 || count > 3 || Math.abs(gap / step - count) > 0.3) return;
    const before = notes.filter((n) => Math.abs(n.start - starts[i]) < 0.08).map((n) => n.midi);
    for (let k = 1; k < count; k++) {
      const start = starts[i] + (gap * k) / count;
      const there = sure.filter((n) => Math.abs(n.start - start) <= 0.2 * step && !before.includes(n.midi)).sort((a, b) => weight(b) - weight(a));
      if (there.length) found.push({ ...there[0], start });
    }
  });
  return [...notes, ...found].sort((a, b) => a.start - b.start);
}

/** Notes sorted by start as strokes: those struck [within] seconds of the first together. */
const together = (notes, within = 0.05) => notes.reduce((out, n) => {
  if (out.length && n.start - out.at(-1)[0].start < within) out.at(-1).push(n);
  else out.push([n]);
  return out;
}, []);

/**
 * Whether what was heard on the [beats] is one guitar picking the strings of
 * a chord one by one, each ringing on under the next: hardly ever two struck
 * at once (as a band does, or strummed chords), but far more sounding than
 * the best single [line] through it (pluckedLine), or many strokes that line
 * leaves out. Such a piece is read with several strings, not as a melody.
 */
export function pickedOver(notes, beats, line) {
  if (line.length < 8) return false;
  const struck = withoutGhosts(inRhythm(strokes(notes), beats)), count = together(struck).length;
  if (struck.length > 1.18 * count) return false;
  return notes.filter((n) => n.amplitude >= 0.35).length >= 1.75 * line.length || count > 1.15 * line.length;
}

/**
 * Whether what was heard on the [beats] is one guitar playing a melody and,
 * between its notes, whole chords: three or more strings struck at once, more
 * often than two (a band behind a melody strikes under its notes). A hand
 * takes up to 75 ms over the strings of a chord.
 */
export function chordsBetween(notes, beats) {
  const struck = together(inRhythm(strokes(notes), beats).filter((n) => n.rise >= 10), 0.075).map((group) => new Set(group.map((n) => n.midi)).size);
  const pairs = struck.filter((n) => n === 2).length, chords = struck.filter((n) => n > 2).length;
  return chords >= 4 && chords >= 0.1 * struck.length && chords > pairs;
}

/** The notes really struck, of all that Basic Pitch heard. */
export const struckNotes = (notes, beats, faint = null) => withFaint(withoutGhosts(inRhythm(strokes(notes), beats)), faint);

/**
 * The same to be put right by the guitar network (mendedNotes): of strummed
 * chords all strokes, for what cleans a picked tab takes real notes from them.
 * Null where strings are picked one by one, by the network's [ear] too: chords
 * struck quickly lose so many notes that they look picked.
 */
export function strummedNotes(notes, beats, faint = null, ear = []) {
  if (pickedSingly(struckNotes(notes, beats, faint))) {
    const groups = together(ear.filter((n) => n.amplitude >= 0.45).sort((a, b) => a.start - b.start), 0.06);
    if (!groups.length || groups.filter((g) => g.length === 1).length > 0.3 * groups.length) return null;
  }
  return withFaint(strokes(notes), faint);
}

/**
 * [{tick, midi, length, amplitude}] on the beat grid from beat [origin] in
 * [ticksPerBeat] steps: notes struck together share a tick, on an eighth, or
 * on a sixteenth where they lie clearly off it or two strokes would share one.
 */
export function fingerstyle(notes, beats, { origin = 0, ticksPerBeat = 4, clean = true, faint = null } = {}) {
  const struck = clean ? struckNotes(notes, beats, faint) : [...notes].sort((a, b) => a.start - b.start);
  const step = ticksPerBeat / 4;
  const at = (t) => Math.round((beatAt(beats, t) - origin) * 4) * step || 0;
  const out = [];
  let last = -1, before = [];
  for (let i = 0; i < struck.length;) {
    // One stroke: what starts within 50 ms, at the time most of it does.
    let j = i + 1;
    while (j < struck.length && struck[j].start - struck[i].start < 0.05 &&
      !(step > 1 && struck.slice(i, j).some((m) => quick(m, struck[j])))) j++;
    const group = struck.slice(i, j);
    const p = (beatAt(beats, group[group.length >> 1].start) - origin) * 2;
    let tick = Math.abs(p - Math.round(p)) < 0.34 ? Math.round(p) * 2 * step || 0 : at(group[group.length >> 1].start);
    if (tick <= last) tick = Math.max(last, at(group[group.length >> 1].start));
    if (step > 1 && tick === last && before.some((m) => group.some((n) => quick(m, n)))) tick++;
    before = group;
    last = tick;
    i = j;
    if (tick < 0) continue;
    for (const n of group) {
      const same = out.find((o) => o.tick === tick && o.midi === n.midi);
      const length = Math.max(step, at(n.start + n.duration) - tick);
      if (same) Object.assign(same, { length: Math.max(same.length, length), amplitude: Math.max(same.amplitude, n.amplitude ?? 1), strings: same.strings ?? n.strings });
      else out.push({ tick, midi: n.midi, length, amplitude: n.amplitude ?? 1, ...(n.strings ? { strings: n.strings } : {}) });
    }
  }
  return out.sort((a, b) => a.tick - b.tick || a.midi - b.midi);
}

/**
 * [m] hammered on or pulled off to [n]: a step away and too late to be struck
 * together with it.
 */
const quick = (m, n) => n.start - m.start >= 0.025 && n.midi !== m.midi && Math.abs(n.midi - m.midi) <= 2;

/**
 * {grid, ticksPerBeat}: the notes as [fingerstyle] puts them on sixteenths, or
 * on thirty-seconds where hammer-ons and pull-offs run quicker than that.
 */
export function finestGrid(notes, beats, options = {}) {
  const grid = fingerstyle(notes, beats, { ...options, ticksPerBeat: 8 });
  if (grid.some((n) => n.tick % 2)) return { grid, ticksPerBeat: 8 };
  return { grid: fingerstyle(notes, beats, { ...options, ticksPerBeat: 4 }), ticksPerBeat: 4 };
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

/**
 * What moving and stretching the left hand costs, measured on tabs of real
 * players (see bench/): where chords are struck, and where strings are picked
 * one by one. Picking, the hand keeps its place and reaches a fret further,
 * and the open bass strings are free to use.
 */
const CHORDS = { fret: 0.02, span: 0.6, open: 1.2, openHigh: 0.3, bass: 1, stretch: 2, same: 1.5, ring: 0.8, step: 0.4, shift: 0.05, move: 0.1 };
const PICKED = { fret: 0, span: 0.6, open: 1.5, openHigh: 0.1, bass: 0, stretch: 0.1, same: 0.5, ring: 0.6, step: 0.2, shift: 0.5, move: 0.05 };

/** What a string costs that the sound speaks against (withStrings), and at most. */
const SOUND = { weight: 1.5, most: 1.5 };

/** Every way to hold a stroke's notes: each on a string of its own, within a hand's span. */
function grips(notes, hand) {
  let found = [{ at: [], used: 0, low: Infinity, high: 0, sound: 0 }];
  for (const { midi, strings } of notes) {
    const next = [];
    for (const g of found) {
      for (const p of positions(midi)) {
        if (g.used & (1 << p.s)) continue;
        const low = p.f ? Math.min(g.low, p.f) : g.low, high = Math.max(g.high, p.f);
        if (high && high - low >= SPAN) continue;
        next.push({ at: [...g.at, p], used: g.used | (1 << p.s), low, high, sound: g.sound + SOUND.weight * Math.min(SOUND.most, strings?.[p.s - 1] ?? 0) });
      }
    }
    found = next;
  }
  // Fretted notes on different frets need a finger each; one fret can be barred.
  return found.map((g) => {
    const frets = g.at.filter((p) => p.f).map((p) => p.f);
    const cost = g.sound + g.at.reduce((sum, p) => sum + hand.fret * p.f + (p.f > 12 ? 1 : 0), 0) + (frets.length ? hand.span * (g.high - g.low) : 0) +
      (frets.length > 4 ? 0.5 * (frets.length - 4) : 0);
    return { ...g, cost };
  }).sort((a, b) => a.cost - b.cost).slice(0, 60);
}

/**
 * The places [{way, hand, cost}] the hand (its first finger's fret) can be at
 * for the [ways] to hold a stroke. High on the neck it leaves the open strings
 * alone; with nothing fretted it may be anywhere.
 */
function places(ways, cost) {
  return ways.flatMap((way, w) => {
    const open = way.at.filter((p) => !p.f).reduce((sum, p) => sum + (p.s >= 5 ? cost.bass : 1), 0), from = way.high ? Math.max(1, way.high - SPAN + 1) : 1, to = way.high ? way.low : 13;
    return Array.from({ length: to - from + 1 }, (_, i) => from + i).map((hand) => ({
      way: w, hand,
      cost: way.cost + (hand > 1 ? open * (cost.open + cost.openHigh * Math.min(hand, 7)) : 0) + (way.high ? cost.stretch * (way.low - hand) : 0),
    }));
  });
}

/**
 * The tab of a grid: [{t, s, f, d, finger}]. The hand stays where it is while
 * it reaches, a pitch stays on its string, a step from it too, and strings
 * that still ring are not cut off. What no hand can hold loses its quietest
 * inner note.
 */
export function gripTab(grid) {
  // Read once for each set of strings it may have been played on (withStrings).
  const sets = grid.find((n) => n.strings)?.strings.length ?? 1;
  const tabs = Array.from({ length: sets }, (_, k) => tabOf(grid.map((n) => ({ ...n, strings: n.strings?.[k] }))));
  return tabs.reduce((a, b) => (b.cost < a.cost ? b : a)).tab;
}

function tabOf(grid) {
  const hand = grid.length < 1.55 * new Set(grid.map((n) => n.tick)).size ? PICKED : CHORDS;
  const strokes = groupsOf(grid, 'tick').map((g) => {
    let notes = [...g].sort((a, b) => a.midi - b.midi), ways = grips(notes, hand);
    while (!ways.length && notes.length > 1) {
      const inner = notes.length > 2 ? notes.slice(1, -1) : notes.slice(0, 1);
      const quietest = inner.reduce((a, b) => ((b.amplitude ?? 1) < (a.amplitude ?? 1) ? b : a));
      notes = notes.filter((n) => n !== quietest);
      ways = grips(notes, hand);
    }
    return { notes, ways, places: places(ways, hand) };
  }).filter((x) => x.ways.length);
  if (!strokes.length) return { tab: [], cost: 0 };
  let cost = strokes[0].places.map((p) => p.cost);
  const back = [];
  for (let i = 1; i < strokes.length; i++) {
    const before = strokes[i - 1], now = strokes[i], from = [], tick = now.notes[0].tick;
    // From one grip to the next, by their strings.
    const change = now.ways.map((w) => before.ways.map((v) => v.at.reduce((sum, p, k) => {
      const n = before.notes[k], again = now.notes.findIndex((m) => m.midi === n.midi);
      const step = now.notes.findIndex((m) => m.midi !== n.midi && Math.abs(m.midi - n.midi) <= 2);
      return sum + (again >= 0 ? (w.at[again].s === p.s ? 0 : hand.same) : n.tick + n.length >= tick && w.used & (1 << p.s) ? hand.ring : 0) +
        (step >= 0 && w.at[step].s !== p.s ? hand.step : 0);
    }, 0)));
    cost = now.places.map((p) => {
      let best = Infinity, arg = 0;
      before.places.forEach((q, j) => {
        const c = cost[j] + change[p.way][q.way] + (p.hand === q.hand ? 0 : hand.shift + hand.move * Math.abs(p.hand - q.hand));
        if (c < best) { best = c; arg = j; }
      });
      from.push(arg);
      return best + p.cost;
    });
    back.push(from);
  }
  const least = Math.min(...cost);
  let j = cost.indexOf(least);
  const out = [];
  for (let i = strokes.length - 1; i >= 0; i--) {
    const { at } = strokes[i].ways[strokes[i].places[j].way];
    strokes[i].notes.forEach((n, k) => out.push({ t: n.tick, s: at[k].s, f: at[k].f, d: n.length }));
    if (i > 0) j = back[i - 1][j];
  }
  out.sort((a, b) => a.t - b.t || a.s - b.s);
  // A string sounds one note at a time.
  out.forEach((n) => {
    const next = out.find((m) => m.t > n.t && m.s === n.s);
    if (next) n.d = Math.min(n.d, next.t - n.t);
  });
  const fingers = gripFingers(out);
  return { tab: out.map((n, i) => ({ ...n, finger: fingers[i] })), cost: least };
}

/** Whether notes [{t}] have two struck at once. */
export function severalAtOnce(notes) {
  return new Set(notes.map((n) => n.t)).size < notes.length;
}

/**
 * How loud each note [{t, s, f}] plays, 0 … 1: with several strings at once
 * the tune on top stands out, and the further a note lies under the highest
 * one within a beat, the softer it is. The app does the same
 * (lib/features/game/data/arrangement.dart).
 */
export function loudnessOf(notes, ticksPerBeat = 4) {
  if (!severalAtOnce(notes)) return notes.map(() => 1);
  return notes.map((n) => {
    const top = Math.max(...notes.filter((o) => Math.abs(o.t - n.t) <= ticksPerBeat).map((o) => midiOf(o.s, o.f)));
    return Math.max(0.3, 1 - 0.04 * (top - midiOf(n.s, n.f)));
  });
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
