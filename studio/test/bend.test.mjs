import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bendable, bendCurve, bendOf, bendsWritten, bendText, bendsHeard, findBends, withBends } from '../bend.js';
import { compareBends, written } from '../bench/bench.mjs';
import { fromJson, hz, toJson } from '../transcribe.js';
import { gp5 } from '../guitarpro.js';
import { readGpif, songFromScore } from '../gpread.js';

const RATE = 22050;
/** A string plucked at each [{start, midi, seconds, pull(t): semitones}]. */
function play(notes, seconds) {
  const out = new Float32Array(seconds * RATE);
  for (const { start, midi, seconds: length, pull = () => 0 } of notes) {
    let phase = 0;
    for (let i = 0; i < length * RATE; i++) {
      const t = i / RATE;
      phase += (2 * Math.PI * hz(midi + pull(t))) / RATE;
      let v = 0;
      for (let k = 1; k <= 8; k++) v += Math.sin(k * phase) / k * Math.exp(-t * (1 + k / 2));
      out[Math.round(start * RATE) + i] += 0.2 * v * Math.min(1, t / 0.003) * Math.min(1, (length - t) / 0.01);
    }
  }
  return out;
}
const note = (start, midi, duration, attack = 20) => ({ start, midi, duration, amplitude: 0.9, attack });
/** From 0 to 1 between [from] and [to] s. */
const slide = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)));
const found = (notes, sound) => findBends(notes, sound, RATE).map((x) => [x.midi, x.b, x.bend]);

test('a string pulled up is a bend, by how far it goes', () => {
  for (const b of [1, 2]) {
    const sound = play([{ start: 0.2, midi: 64, seconds: 0.8, pull: (t) => b * slide(t, 0.1, 0.25) }], 1.2);
    assert.deepEqual(found([note(0.2, 64, 0.8)], sound), [[64, b, 'up']]);
  }
});

test('pulled up and back, and struck pulled and let down', () => {
  const back = play([{ start: 0.2, midi: 64, seconds: 1, pull: (t) => 2 * (slide(t, 0.1, 0.25) - slide(t, 0.5, 0.65)) }], 1.4);
  assert.deepEqual(found([note(0.2, 64, 1)], back), [[64, 2, 'release']]);
  const down = play([{ start: 0.2, midi: 64, seconds: 1, pull: (t) => 2 * (1 - slide(t, 0.2, 0.4)) }], 1.4);
  assert.deepEqual(found([note(0.2, 66, 1)], down), [[64, 2, 'down']]);
});

test('a tune is bent over a bass, a chord is not', () => {
  const tune = { start: 0.2, midi: 74, seconds: 0.8, pull: (t) => 2 * slide(t, 0.06, 0.16) };
  const over = (midi) => found([note(0.2, 74, 0.8), note(0.2, midi, 0.8)], play([tune, { start: 0.2, midi, seconds: 0.8 }], 1.2));
  assert.deepEqual(over(45), [[74, 2, 'up']]);
  assert.deepEqual(over(67), []);
});

test('a bend only the guitar network hears belongs to the note written', () => {
  const sound = play([{ start: 0.2, midi: 64, seconds: 0.8, pull: (t) => 2 * slide(t, 0.1, 0.25) }], 1.2);
  // The next note written comes before the pull is over.
  const ear = [note(0.21, 64, 0.8)], bends = bendsHeard([note(0.2, 64, 0.1), note(0.3, 64, 0.5)], ear, sound, RATE);
  assert.deepEqual(bends.map((x) => [x.midi, x.b, x.bend]), [[64, 2, 'up']]);
  assert.deepEqual(bendsHeard([note(0.6, 60, 0.2)], ear, sound, RATE), []);
});

test('a hammer-on, a slide over the frets, a vibrato and a still note are none', () => {
  const pulls = [(t) => (t > 0.3 ? 2 : 0), (t) => Math.floor(3 * slide(t, 0.2, 0.44)), (t) => 0.3 * Math.sin(2 * Math.PI * 5 * t), () => 0];
  for (const pull of pulls) assert.deepEqual(found([note(0.2, 64, 0.8)], play([{ start: 0.2, midi: 64, seconds: 0.8, pull }], 1.2)), []);
});

test('what was heard on the way belongs to the bent note, a note struck anew does not', () => {
  const bends = [{ start: 1, heard: 64, midi: 64, b: 2, bend: 'up', end: 2 }];
  const notes = [note(0, 62, 0.5), note(1, 64, 0.2), note(1.2, 66, 0.7, 0), note(1.6, 66, 0.3), note(2, 60, 0.5)];
  const out = withBends(notes, bends);
  assert.deepEqual(out.map((n) => [n.start, n.midi, n.b ?? 0]), [[0, 62, 0], [1, 64, 2], [1.6, 66, 0], [2, 60, 0]]);
  assert.ok(Math.abs(out[1].duration - 0.9) < 1e-9);
  // Heard only where it arrives: written where it is fretted.
  assert.deepEqual(withBends([note(1, 66, 0.5)], [{ ...bends[0], heard: 66 }]).map((n) => [n.midi, n.b]), [[64, 2]]);
});

test('the written tab bends the note of that pitch, never an open string', () => {
  const tab = [{ t: 0, s: 1, f: 3, d: 4 }, { t: 4, s: 2, f: 5, d: 4 }];
  const heard = [{ start: 1.05, midi: 64, b: 2, bend: 'up' }];
  assert.deepEqual(bendsWritten(tab, heard, (t) => t / 4).map((n) => n.b ?? null), [null, 2]);
  // Two semitones higher, the bend goes along; at another time or pitch it is dropped.
  assert.equal(bendsWritten([{ t: 4, s: 2, f: 7, d: 4 }], heard, (t) => t / 4, { transpose: 2 })[0].b, 2);
  assert.equal(bendsWritten(tab, heard, (t) => t)[1].b, undefined);
  assert.deepEqual(bendable({ t: 0, s: 1, f: 0, d: 4, b: 2 }), { t: 0, s: 2, f: 5, d: 4, b: 2, bend: 'up' });
  assert.equal(bendable({ t: 0, s: 6, f: 0, d: 4, b: 2 }).b, null);
});

test('bends are written as tabs do, in whole tones', () => {
  assert.deepEqual([0.5, 1, 1.5, 2, 2.5, 3, 4].map(bendText), ['¼', '½', '¾', '1', '1¼', '1½', '2']);
  assert.deepEqual([0.3, 1, 5, null].map(bendOf), [null, 1, null, null]);
  for (const bend of ['up', 'release', 'down']) for (const seconds of [0.1, 0.5, 2]) {
    const curve = bendCurve({ b: 2, bend }, seconds);
    assert.equal(curve.at(-1)[0], seconds);
    curve.forEach(([t], i) => assert.ok(i === 0 || t >= curve[i - 1][0]));
  }
});

test('a song keeps its bends in the file', () => {
  const meta = { id: 'x', title: 'X', bpm: 90 };
  const notes = [{ t: 0, s: 3, f: 7, d: 4, b: 2, bend: 'up' }, { t: 4, s: 3, f: 7, d: 4, b: 1, bend: 'release' }, { t: 8, s: 3, f: 5, d: 4, b: null, bend: null }];
  const text = toJson(meta, notes);
  assert.deepEqual(fromJson(text).notes, [{ t: 0, s: 3, f: 7, d: 4, b: 2 }, { t: 4, s: 3, f: 7, d: 4, b: 1, bend: 'release' }, { t: 8, s: 3, f: 5, d: 4 }]);
  for (const wrong of ['"b": 5', '"b": 0.3', '"b": 1, "bend": "x"']) assert.throws(() => fromJson(text.replace('"b": 2', wrong)), /Bending/);
  assert.throws(() => fromJson(text.replace('"f": 7', '"f": 0')), /Bending/);
});

test('a .gp5 file holds the bend', () => {
  const meta = { title: 'X', bpm: 90 }, plain = [{ t: 0, s: 3, f: 7, d: 4 }];
  const without = gp5(meta, plain), bent = gp5(meta, [{ ...plain[0], b: 2, bend: 'up' }]);
  // Two flag bytes, kind, size, count and three points of nine bytes.
  assert.equal(bent.length - without.length, 2 + 1 + 4 + 4 + 3 * 9);
});

test('a .gp file\'s bends are read', () => {
  const property = (name, value) => `<Property name="Bend${name}Value"><Float>${value}</Float></Property>`;
  const noteXml = (id, [origin, middle, end]) => `<Note id="${id}"><Properties><Property name="String"><String>3</String></Property><Property name="Fret"><Fret>7</Fret></Property><Property name="Bended"><Enable/></Property>${property('Origin', origin)}${property('Middle', middle)}${property('Destination', end)}</Properties></Note>`;
  const bends = [[0, 100, 100], [0, 50, 0], [100, 50, 0]];
  const score = readGpif(`<GPIF><Score><Title>X</Title></Score><MasterTrack/><Tracks><Track id="0"><Name>G</Name><Properties><Property name="Tuning"><Pitches>40 45 50 55 59 64</Pitches></Property></Properties></Track></Tracks>
    <MasterBars><MasterBar><Time>4/4</Time><Bars>0</Bars></MasterBar></MasterBars><Bars><Bar id="0"><Voices>0</Voices></Bar></Bars><Voices><Voice id="0"><Beats>0 1 2</Beats></Voice></Voices>
    <Beats>${[0, 1, 2].map((i) => `<Beat id="${i}"><Rhythm ref="0"/><Notes>${i}</Notes></Beat>`).join('')}</Beats><Notes>${bends.map((b, i) => noteXml(i, b)).join('')}</Notes>
    <Rhythms><Rhythm id="0"><NoteValue>Quarter</NoteValue></Rhythm></Rhythms></GPIF>`);
  assert.deepEqual(songFromScore(score, 0).notes.map((n) => [n.s, n.f, n.b, n.bend]), [[3, 7, 2, 'up'], [3, 7, 1, 'release'], [3, 7, 2, 'down']]);
});

test('the bench counts bends of the right notes', () => {
  assert.deepEqual(compareBends([[0, 62, 3, 2], [1, 62, 3, 1], [2, 60, 3]], [{ start: 0, midi: 62, b: 2 }, { start: 1, midi: 62, b: 2 }, { start: 2, midi: 60, b: 0 }]), { all: 2, right: 1, extra: 1 });
  const row = (start, midi, attack) => [start, 0.4, midi, 0.9, attack, 20];
  const piece = { heard: [row(0, 60, 20), row(0.5, 62, 20), row(0.7, 64, 0), row(1, 60, 20)], bends: [{ start: 0.5, heard: 62, midi: 62, b: 2, bend: 'up', end: 1 }] };
  assert.deepEqual(written(piece, 'single').map((n) => [n.midi, n.b]), [[60, 0], [62, 2], [60, 0]]);
});
