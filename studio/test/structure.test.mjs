import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readMelody } from '../melody.js';
import { degreeOf, inMaqam, melodyScore, pitchOf, polish, rhythms, simplify, structure } from '../structure.js';
import { f1, melodyOf, unpack } from './raw.mjs';

const C_NAHAWAND = { tonic: 0, maqam: 'nahawand' };
const n = (tick, midi, length) => ({ tick, midi, length });

/** What was heard of [notes] on a grid of [ticks]: as clearly as [level]. */
function heard(notes, ticks, { level = 0.8, low = 48, pitches = 41 } = {}) {
  const sustain = Array.from({ length: ticks }, () => new Float64Array(pitches));
  const onset = Array.from({ length: ticks }, () => new Float64Array(pitches));
  for (const x of notes) {
    const v = x.level ?? level;
    for (let t = x.tick; t < x.tick + x.length; t++) sustain[t][x.midi - low] = v;
    onset[x.tick][x.midi - low] = v;
  }
  return { sustain, onset, low };
}

test('degrees of a maqam and back', () => {
  for (const midi of [60, 62, 63, 65, 67, 68, 70, 72, 55]) {
    assert.equal(pitchOf(degreeOf(midi, C_NAHAWAND), C_NAHAWAND), midi);
  }
  assert.equal(degreeOf(62, C_NAHAWAND) - degreeOf(60, C_NAHAWAND), 1);
  assert.equal(degreeOf(61, C_NAHAWAND) % 1, 0.5); // C# lies between C and D
});

test('a short neighbour note between the eighths is an ornament', () => {
  const sung = [n(0, 62, 3), n(3, 63, 1), n(4, 62, 4)];
  assert.deepEqual(simplify(sung), [n(0, 62, 8)]);
  // On the eighth it is a note of the melody.
  assert.equal(simplify([n(0, 62, 2), n(2, 63, 2), n(4, 62, 4)]).length, 3);
  // Read one note per syllable, the same pitch sung again stays two notes.
  const syllables = [n(0, 62, 2), n(2, 62, 2), n(4, 62, 4)];
  assert.equal(simplify(syllables).length, 1);
  assert.equal(simplify(syllables, { repeats: true }).length, 3);
});

test('notes outside the maqam move to the scale', () => {
  // A slide C# into D becomes D (and joins it); a stray F# between G and F
  // takes one of its neighbours.
  assert.deepEqual(inMaqam([n(0, 60, 4), n(4, 61, 1), n(5, 62, 3)], C_NAHAWAND), [n(0, 60, 4), n(4, 62, 4)]);
  const stray = inMaqam([n(0, 67, 4), n(4, 66, 4), n(8, 65, 4)], C_NAHAWAND);
  assert.ok([65, 67].includes(stray[1]?.midi ?? stray[0].midi));
  assert.ok(stray.every((x) => [0, 2, 3, 5, 7, 8, 10].includes(x.midi % 12)));
  // Nahawand's raised seventh stays on the way up to the tonic, not elsewhere.
  assert.equal(inMaqam([n(0, 71, 4), n(4, 72, 4)], C_NAHAWAND)[0].midi, 71);
  assert.equal(inMaqam([n(0, 71, 4), n(4, 70, 4)], C_NAHAWAND)[0].midi, 70);
});

// A motif of one bar, then the same a degree lower, then a bar of its own.
const motif = [n(0, 67, 4), n(4, 68, 2), n(6, 67, 2), n(8, 65, 4), n(12, 63, 4)];
const lower = motif.map((x) => n(x.tick + 16, pitchOf(degreeOf(x.midi, C_NAHAWAND) - 1, C_NAHAWAND), x.length));
const other = [n(32, 60, 8), n(40, 62, 8)];

test('a motif moved a degree down is found as such', () => {
  const st = structure([...motif, ...lower, ...other], { key: C_NAHAWAND, bars: 3, unify: 1 });
  assert.equal(st.size, 1);
  assert.deepEqual(st.units.map((u) => u.label), ['A', 'A-1', 'B']);
});

test('a note the reading missed comes in from the motif heard again', () => {
  const truth = [...motif, ...lower, ...other];
  const ev = heard(truth, 48);
  const missed = truth.filter((x) => x.tick !== 24); // the third note of the repeat
  const st = structure(missed, { key: C_NAHAWAND, bars: 3, evidence: ev });
  assert.deepEqual(st.notes, truth);
});

test('a repeat heard differently keeps its variation', () => {
  // The repeat ends on another note, clearly heard: it is not written over.
  const varied = [...motif, ...lower.slice(0, 4), n(28, 67, 4), ...other];
  const st = structure(varied, { key: C_NAHAWAND, bars: 3, evidence: heard(varied, 48) });
  assert.ok(st.notes.some((x) => x.tick === 28 && x.midi === 67));
});

test('the motifs of maaol.txt are not written worse than read', () => {
  const text = readFileSync(new URL('./reports/maaol.txt', import.meta.url), 'utf8');
  const data = unpack(text), truth = melodyOf(text);
  const opts = { key: data.key, bars: data.bars, beatsPerBar: data.beatsPerBar };
  const read = readMelody(data.occurrences, opts);
  const st = structure(read.notes, { ...opts, evidence: read.evidence, unify: 0.6 });
  assert.ok(f1(st.notes, truth, 0) >= f1(read.notes, truth, 0) - 1e-9);
});

test('a phrase heard twice, once with mistakes, is written the same twice', () => {
  // Two bars, then the same two bars with a wrong note and a missed one.
  const phrase = [n(0, 60, 4), n(4, 62, 4), n(8, 63, 4), n(12, 65, 4), n(16, 67, 8), n(24, 65, 4), n(28, 63, 4)];
  const again = phrase.map((x) => ({ ...x, tick: x.tick + 32 }));
  const misheard = again.filter((x) => x.tick !== 44).map((x) => (x.tick === 40 ? { ...x, midi: 64 } : x));
  const truth = [...phrase, ...again];
  const { notes, groups } = polish(inMaqam([...phrase, ...misheard], C_NAHAWAND), { key: C_NAHAWAND, bars: 4, evidence: heard(truth, 64) });
  assert.deepEqual(notes, truth);
  assert.deepEqual(groups[0].bars, [0, 2]);
});

test('without what was heard, the version that sounds more like a melody wins', () => {
  // The same bar twice; one reading has a stray sixteenth and a leap.
  const clean = [n(0, 67, 4), n(4, 65, 4), n(8, 63, 4), n(12, 60, 4)];
  const odd = [n(16, 67, 4), n(20, 65, 3), n(23, 75, 1), n(24, 63, 4), n(28, 60, 4)];
  assert.ok(melodyScore(clean, C_NAHAWAND, { closing: true }) > melodyScore(odd, C_NAHAWAND, { closing: true }));
  const { notes } = polish([...clean, ...odd], { key: C_NAHAWAND, bars: 2 });
  assert.deepEqual(notes.filter((x) => x.tick >= 16).map((x) => x.midi), [67, 65, 63, 60]);
});

test('a rhythm comes again with other notes and is written the same', () => {
  // Quarter, quarter, four eighths: three bars with other notes, one heard
  // with its eighths a sixteenth off.
  const pattern = [0, 4, 8, 10, 12, 14];
  const lengths = [4, 4, 2, 2, 2, 2];
  const bar = (b, pitches, at = pattern) => at.map((t, k) => n(b * 16 + t, pitches[k], lengths[k]));
  const melody = [
    ...bar(0, [60, 62, 63, 62, 60, 58]),
    ...bar(1, [63, 65, 67, 65, 63, 62]),
    ...bar(2, [67, 65, 63, 65, 67, 68], [0, 4, 9, 10, 12, 15]),
  ];
  const { notes, groups } = rhythms(melody, { key: C_NAHAWAND, bars: 3 });
  assert.equal(groups[0].bars.length, 3);
  const third = notes.filter((x) => x.tick >= 32).map((x) => x.tick - 32);
  assert.deepEqual(third, pattern);
  // Its notes stay its own.
  assert.deepEqual(notes.filter((x) => x.tick >= 32).map((x) => x.midi), [67, 65, 63, 65, 67, 68]);
});
