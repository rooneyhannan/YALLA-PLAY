import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chordsBetween, fingerstyle, finestGrid, gripChart, gripFingers, gripTab, inRhythm, loudnessOf, pickedOver, severalAtOnce, pickedSingly, strokes, strummedNotes, thinned, withFaint, withoutGhosts } from '../fingerstyle.js';
import { gp5 } from '../guitarpro.js';
import { fromJson, midiOf, pluckedLine, toJson, withoutEchoes, withRises } from '../transcribe.js';

const n = (start, midi, amplitude = 0.7, duration = 0.4) => ({ start, duration, midi, amplitude });
const beats = Array.from({ length: 12 }, (_, k) => k * 0.5);
const pitches = (tab, t) => tab.filter((x) => x.t === t).map((x) => midiOf(x.s, x.f)).sort((a, b) => a - b);

test('notes struck together stay together, each on its own string', () => {
  // Bass and tune, then a broken E minor, then an open chord.
  const heard = [n(0.01, 40), n(0.03, 76), n(0.26, 55), n(0.5, 59), n(0.76, 64), n(1.0, 40), n(1.01, 47), n(1.02, 52), n(1.03, 55), n(1.03, 59), n(1.04, 64)];
  const tab = gripTab(fingerstyle(heard, beats));
  assert.deepEqual(pitches(tab, 0), [40, 76]);
  assert.deepEqual([2, 4, 6].map((t) => pitches(tab, t)), [[55], [59], [64]]);
  assert.deepEqual(pitches(tab, 8), [40, 47, 52, 55, 59, 64]);
  assert.deepEqual(tab.filter((x) => x.t === 8).map((x) => [x.s, x.f]), [[1, 0], [2, 0], [3, 0], [4, 2], [5, 2], [6, 0]]);
  for (const t of new Set(tab.map((x) => x.t))) {
    const at = tab.filter((x) => x.t === t);
    assert.equal(new Set(at.map((x) => x.s)).size, at.length);
    const frets = at.filter((x) => x.f).map((x) => x.f);
    if (frets.length) assert.ok(Math.max(...frets) - Math.min(...frets) < 4);
  }
  assert.equal(severalAtOnce(tab), true);
});

test('overtones, faint notes and a string ringing on are no strokes', () => {
  const heard = [n(0, 40, 0.9, 1.5), n(0.01, 52, 0.4), n(0.5, 40, 0.5), n(0.5, 64, 0.7), n(0.7, 60, 0.2)];
  assert.deepEqual(strokes(heard).map((x) => x.midi), [40, 64]);
});

test('what no hand can hold loses an inner note, not the bass or the top', () => {
  // Three pitches that only the lowest string has within reach of each other.
  const tab = gripTab([{ tick: 0, midi: 41, length: 4, amplitude: 0.8 }, { tick: 0, midi: 42, length: 4, amplitude: 0.5 }, { tick: 0, midi: 60, length: 4, amplitude: 0.8 }]);
  assert.deepEqual(pitches(tab, 0), [41, 60]);
});

test('one finger per note, the index alone may lie across a fret', () => {
  // E major, then an F barre.
  const open = [[1, 0], [2, 0], [3, 1], [4, 2], [5, 2], [6, 0]].map(([s, f]) => ({ t: 0, s, f }));
  assert.deepEqual(gripFingers(open), [0, 0, 1, 3, 2, 0]);
  const barre = [[1, 1], [2, 1], [3, 2], [4, 3], [5, 3], [6, 1]].map(([s, f]) => ({ t: 0, s, f }));
  assert.deepEqual(gripFingers(barre), [1, 1, 2, 4, 3, 1]);
});

test('made easier and moved, and kept by the song file and Guitar Pro', () => {
  const grid = fingerstyle([n(0, 40), n(0, 52, 0.6), n(0, 55, 0.8), n(0, 64), n(0.5, 59)], beats);
  assert.deepEqual(thinned(grid, 1).map((x) => x.midi), [40, 55, 64, 59]);
  assert.deepEqual(thinned(grid, 2).map((x) => x.midi), [40, 64, 59]);
  const tab = gripChart(grid, { transpose: 2 });
  assert.deepEqual(pitches(tab, 0), [42, 54, 57, 66]);
  const meta = { id: 'x', title: 'X', artist: '', bpm: 120, ticksPerBeat: 4, beatsPerBar: 3 };
  assert.equal(fromJson(toJson(meta, tab)).notes.length, tab.length);
  assert.ok(gp5(meta, tab, []).length > 500);
});

test('a string ringing on beside a stroke is not struck again', () => {
  // E2 struck once and ringing, B4 over it, then both struck.
  const rate = 22050, samples = new Float32Array(rate * 3);
  for (const [at, midi] of [[0.5, 40], [1, 71], [1.8, 40], [1.8, 71]]) {
    for (let i = Math.round(at * rate); i < samples.length; i++) {
      const t = i / rate - at;
      for (let h = 1; h <= 4; h++) samples[i] += (0.1 / h) * Math.exp(-0.8 * t) * Math.sin(2 * Math.PI * h * 440 * 2 ** ((midi - 69) / 12) * t);
    }
  }
  const heard = withRises([n(0.5, 40, 0.7, 0.5), n(1, 40, 0.7, 0.8), n(1, 71, 0.7, 0.8), n(1.8, 40), n(1.8, 71)], samples, rate);
  assert.ok(heard[1].rise < 2 && heard[2].rise > 10);
  const kept = strokes(heard);
  assert.deepEqual(kept.map((x) => [x.start, x.midi]), [[0.5, 40], [1, 71], [1.8, 40], [1.8, 71]]);
  // The bass lasts on instead.
  assert.ok(Math.abs(kept[0].duration - 1.3) < 1e-9);
  // Without the sound measured, nothing is taken away.
  assert.equal(strokes(heard.map(({ rise, ...x }) => x)).length, 5);
});

test('a tune above the fifteenth fret stays', () => {
  assert.deepEqual(gripTab(fingerstyle([n(0, 81)], beats)).map((x) => [x.s, x.f]), [[1, 17]]);
});

test('a melody goes without what neither gets louder nor is plucked', () => {
  const notes = [{ rise: 0, attack: 2 }, { rise: 0, attack: 9 }, { rise: 6, attack: 2 }, { attack: 2 }, {}];
  assert.deepEqual(withoutEchoes(notes), notes.slice(1));
});

test('an octave stirred by the note above and a ringing beside a stroke go', () => {
  const heard = [{ ...n(0, 60), rise: 5 }, { ...n(0.01, 72), rise: 20 }, { ...n(0.5, 40, 0.7, 0.4), rise: 30 }, { ...n(1, 64), rise: 22 }, { ...n(1.12, 40), rise: 0 }, { ...n(2, 55), rise: 0 }, { ...n(2.5, 64), rise: 20 }];
  assert.deepEqual(strokes(heard).map((x) => x.midi), [72, 40, 64, 55, 64]);
});

test('the tune on top is louder than what lies under it', () => {
  const loud = loudnessOf([{ t: 0, s: 1, f: 12 }, { t: 0, s: 6, f: 0 }, { t: 4, s: 1, f: 7 }, { t: 12, s: 1, f: 7 }]);
  assert.deepEqual(loud.map((x) => +x.toFixed(2)), [1, 0.3, 0.8, 1]);
  assert.deepEqual(loudnessOf([{ t: 0, s: 1, f: 12 }, { t: 4, s: 6, f: 0 }]), [1, 1]);
});

test('a soft stroke an octave over a ringing string stays, the last chord ringing out goes', () => {
  const heard = [{ ...n(0, 50, 0.8, 1.4), rise: 30 }, { ...n(0.9, 62, 0.4), rise: 12 }, { ...n(1.5, 64), rise: 20 }, { ...n(2.1, 52), rise: 1 }];
  assert.deepEqual(strokes(heard).map((x) => x.midi), [50, 62, 64]);
  // Struck together, or not rising, it is an overtone.
  assert.deepEqual(strokes([heard[0], { ...heard[1], rise: 1 }, heard[2]]).map((x) => x.midi), [50, 64]);
  assert.deepEqual(strokes([heard[0], { ...heard[1], start: 0.02 }, heard[2]]).map((x) => x.midi), [50, 64]);
});

test('in a piece on the beats, what swells between them was not struck', () => {
  const on = Array.from({ length: 9 }, (_, k) => ({ ...n(k * 0.5, k % 3 === 1 ? 64 : 57 + (k % 2)), rise: 20 }));
  const swell = { ...n(0.65, 57, 0.7, 0.5), rise: 3 }, struck = { ...n(1.25, 64), rise: 15 }, beside = { ...n(2.02, 41), rise: 3 }, bass = { ...n(1.5, 41, 0.7, 0.5), rise: 30 };
  const all = [...on, swell, struck, beside, bass].sort((a, b) => a.start - b.start);
  const kept = inRhythm(all, beats);
  assert.deepEqual(all.filter((x) => !kept.some((o) => o.start === x.start && o.midi === x.midi)), [swell, beside]);
  // The notes they belong to last on.
  assert.ok(Math.abs(kept[0].duration - 1.15) < 1e-9);
  // A freer rhythm stays as it is.
  const free = all.map((x, i) => ({ ...x, start: x.start + (i % 3) * 0.08 }));
  assert.equal(inRhythm(free, beats).length, all.length);
});

test('overtones between the bass and the louder tune go, the same notes in a full chord stay', () => {
  const on = Array.from({ length: 9 }, (_, k) => ({ ...n(k * 0.5, k % 3 === 1 ? 64 : 57 + (k % 2)), rise: 20 }));
  const bass = { ...n(4.5, 43, 0.6, 1), rise: 20 }, tune = { ...n(4.5, 62, 0.8), rise: 20 }, inner = { ...n(4.52, 55, 0.5), rise: 20 };
  const kept = (...more) => withoutGhosts([...on, ...more]).filter((x) => x.start >= 4.5).map((x) => x.midi);
  assert.deepEqual(kept(bass, tune, inner), [43, 62]);
  assert.deepEqual(kept(bass, tune, inner, { ...n(4.52, 59), rise: 20 }, { ...n(4.52, 50), rise: 20 }), [43, 62, 55, 59, 50]);
});

test('the hand stays: a riff moves up its strings, a high chord goes without open ones', () => {
  const grid = (...strokes) => strokes.flatMap((midis, i) => midis.map((midi) => ({ tick: i * 4, midi, length: 4, amplitude: 1 })));
  const at = (tab) => tab.map((x) => `${x.t / 4}:${x.s}/${x.f}`);
  // F2 and A3 to G2 and B3: on the same strings, though B3 is open next to them.
  assert.deepEqual(at(gripTab(grid([41, 57], [43, 59], [41, 57], [43, 59]))), ['0:3/2', '0:6/1', '1:3/4', '1:6/3', '2:3/2', '2:6/1', '3:3/4', '3:6/3']);
  // Picked in the fifth position, E4 is fretted, not open, and the open bass stays.
  assert.deepEqual(at(gripTab(grid([45, 72], [64], [60], [72], [64], [60]))), ['0:1/8', '0:5/0', '1:2/5', '2:3/5', '3:1/8', '4:2/5', '5:3/5']);
});

test('beside a picked string its lower octave and one still ringing go; strummed chords stay whole', () => {
  const on = Array.from({ length: 9 }, (_, k) => ({ ...n(k * 0.5, 64 + (k % 3)), rise: 20 }));
  const below = { ...n(1, 54, 0.4), rise: 18 }, bass = { ...n(1.5, 45, 0.8, 0.6), rise: 22 }, ringing = { ...n(2, 45, 0.8, 0.8), rise: 5 };
  const kept = withoutGhosts([...on, below, bass, ringing].sort((a, b) => a.start - b.start));
  assert.deepEqual(kept.filter((x) => x.midi < 60).map((x) => [x.midi, x.start]), [[45, 1.5]]);
  assert.ok(Math.abs(kept.find((x) => x.midi === 45).duration - 1.3) < 1e-9);
  const chords = on.flatMap((x) => [x, { ...x, midi: x.midi - 12, amplitude: 0.4 }]);
  assert.equal(pickedSingly(on), true);
  assert.equal(pickedSingly(chords), false);
  assert.equal(withoutGhosts(chords).length, chords.length);
});

test('a picked string too faint for the first hearing fills the gap in even strokes, where it rises or is loud', () => {
  const on = Array.from({ length: 12 }, (_, k) => ({ ...n(k * 0.25, 64 + (k % 3)), rise: 20 })).filter((_, k) => k !== 4 && k !== 8);
  const faint = [{ ...n(1.01, 62, 0.32), rise: 21 }, { ...n(1.02, 55, 0.45), rise: 8 }, { ...n(2.01, 52, 0.6), rise: -2 }, { ...n(1.6, 50, 0.7), rise: 20 }];
  assert.deepEqual(withFaint(on, faint).filter((x) => x.midi < 64).map((x) => [x.midi, x.start]), [[62, 1]]);
  const chords = on.flatMap((x) => [x, { ...x, midi: x.midi - 12 }]);
  assert.equal(withFaint(chords, faint).length, chords.length);
});

test('the strings of a chord picked one by one are read as several; a melody and a band are not', () => {
  const beats = Array.from({ length: 12 }, (_, k) => k * 0.5), over = (notes) => pickedOver(notes, beats, pluckedLine(notes));
  const picked = Array.from({ length: 20 }, (_, k) => ({ ...n(k * 0.25, [43, 50, 55, 59][k % 4], 0.8, 0.24), rise: 20 }));
  // Heard anew with every stroke, a string that only rings on.
  const ringing = picked.slice(1).map((x, k) => ({ ...n(x.start, picked[k].midi, 0.7, 0.24), rise: 0 }));
  const all = (...notes) => notes.flat().sort((a, b) => a.start - b.start);
  assert.equal(over(all(picked, ringing)), true);
  assert.equal(over(picked), false);
  const bass = picked.map((x) => ({ ...n(x.start, 40, 0.8, 0.24), rise: 20 }));
  const chord = picked.map((x) => ({ ...n(x.start, 64, 0.8, 0.24), rise: 20 }));
  assert.equal(over(all(picked, bass, chord)), false);
});

test('a string heard a moment before its own pluck is written once', () => {
  const on = Array.from({ length: 9 }, (_, k) => ({ ...n(k * 0.5, 64 + (k % 3)), rise: 20 }));
  const early = { ...n(0.9, 66, 0.4), rise: 20 };
  assert.equal(withoutGhosts([on[0], early, ...on.slice(1)]).length, on.length);
});

test('in a gap a string counts that rises in the overtones only it has, but not the one picked just before', () => {
  const on = Array.from({ length: 12 }, (_, k) => ({ ...n(k * 0.25, 64 + (k % 3)), rise: 20 })).filter((_, k) => k !== 4 && k !== 8);
  const own = { rise: 15, over: 12 };
  const faint = [{ ...n(1, 55, 0.4), rise: 0, own }, { ...n(1, 50, 0.45), rise: 0, own: { rise: 2, over: 12 } }, { ...n(2, 65, 0.6), rise: 5, own }];
  assert.deepEqual(withFaint(on, faint).filter((x) => !on.includes(x)).map((x) => [x.midi, x.start]), [[55, 1]]);
});

test('whole chords between the notes of a melody are one guitar, pairs under it are not', () => {
  const beats = Array.from({ length: 40 }, (_, k) => k * 0.5), up = (x) => ({ ...x, rise: 20 });
  const melody = (from) => [71, 69, 71].map((midi, k) => up(n(from + 0.5 + k * 0.25, midi)));
  const bars = Array.from({ length: 5 }, (_, k) => k * 2);
  assert.equal(chordsBetween(bars.flatMap((t) => [...[45, 52, 57, 60].map((midi) => up(n(t, midi))), ...melody(t)]), beats), true);
  assert.equal(chordsBetween(bars.flatMap((t) => melody(t).flatMap((x) => [x, up(n(x.start, x.midi - 16))])), beats), false);
  assert.equal(chordsBetween(bars.flatMap(melody), beats), false);
});

test('a string hidden under a struck chord counts when it gets louder by itself, one ringing on does not', () => {
  const chords = Array.from({ length: 8 }, (_, k) => [45, 52, 57].map((midi) => ({ ...n(k * 0.5, midi), rise: 20 }))).flat();
  const faint = [{ ...n(1.01, 60, 0.4), rise: 12, own: { rise: 9, over: 12 } }, { ...n(1.5, 60, 0.4), rise: 12, own: { rise: -2, over: 12 } },
    { ...n(2, 64, 0.4), rise: 15 }, { ...n(2.5, 64, 0.4), rise: 3 }, { ...n(2.75, 60, 0.6), rise: 20 }];
  assert.deepEqual(withFaint(chords, faint).filter((x) => !chords.includes(x)).map((x) => [x.midi, x.start]), [[60, 1], [64, 2]]);
});

test('a chord struck again lends the inner strings one stroke lacks, not the outer ones nor those of another chord', () => {
  const chord = (t, pitches) => pitches.map((midi) => ({ ...n(t, midi), rise: 20 }));
  const struck = [...chord(0, [45, 52, 57, 60, 64]), ...chord(0.5, [45, 52, 64]), ...chord(1, [52, 57, 60]), ...chord(1.5, [45, 53, 64]), ...chord(4, [45, 52, 64])];
  const faint = [{ ...n(9, 45, 0.3), rise: 0 }];
  assert.deepEqual(withFaint(struck, faint).filter((x) => !struck.some((o) => o.midi === x.midi && o.start === x.start)).map((x) => [x.midi, x.start]), [[57, 0.5], [60, 0.5]]);
});

test('picking or chords goes by the strokes of a single string, and a chord struck slowly is still one', () => {
  const at = (t, pitches, apart = 0) => pitches.map((midi, k) => ({ ...n(t + k * apart, midi), rise: 20 }));
  // Three of five strokes alone, the others power chords: chords, though there are fewer than 1.45 notes a stroke.
  const riff = Array.from({ length: 20 }, (_, k) => at(k * 0.25, k % 5 < 3 ? [40 + (k % 3)] : [45, 52])).flat();
  assert.equal(pickedSingly(riff), false);
  const beats = Array.from({ length: 17 }, (_, k) => k * 0.5);
  const tune = (apart) => Array.from({ length: 16 }, (_, k) => (k % 4 ? at(k * 0.5, [67 + (k % 4)]) : at(k * 0.5, [45, 52, 57, 60], apart))).flat();
  assert.equal(chordsBetween(tune(0), beats), true);
  assert.equal(chordsBetween(tune(0.022), beats), true);
});

test('a string heard twice in one stroke is written once, a tremolo stays', () => {
  const on = Array.from({ length: 9 }, (_, k) => ({ ...n(k * 0.5, 64 + (k % 3)), rise: 20 }));
  const twice = [{ ...n(4.5, 71, 0.6), rise: 12 }, { ...n(4.59, 71, 0.7), rise: 25 }];
  assert.deepEqual(withoutGhosts([...on, ...twice]).filter((x) => x.midi === 71).map((x) => x.start), [4.59]);
  assert.equal(withoutGhosts([...on, twice[0], { ...twice[1], start: 4.7 }]).length, on.length + 2);
  // The bass, then three times the same string.
  const tremolo = Array.from({ length: 24 }, (_, k) => (k % 4 ? { ...n(k * 0.11, 76, 0.7, 0.1), rise: 20 } : { ...n(k * 0.11, 45 + (k % 3), 0.7, 0.4), rise: 20 }));
  assert.equal(withoutGhosts(tremolo).length, tremolo.length);
});

test('a hammer-on quicker than sixteenths gets steps of its own', () => {
  // Snow: eighth, eighth, then on, hammered and pulled off within one.
  const slow = [n(0, 51), n(0.125, 54), n(0.25, 51), n(0.375, 54), n(0.5, 51), n(0.625, 54)];
  const options = { clean: false };
  assert.equal(finestGrid(slow, beats, options).ticksPerBeat, 4);
  const { grid, ticksPerBeat } = finestGrid([...slow, n(0.415, 56), n(1, 47)], beats, options);
  assert.equal(ticksPerBeat, 8);
  assert.deepEqual(grid.map((x) => [x.tick, x.midi]), [[0, 51], [2, 54], [4, 51], [6, 54], [7, 56], [8, 51], [10, 54], [16, 47]]);
  // A chord swept slowly is no hammer-on.
  assert.equal(finestGrid([n(0, 40), n(0.02, 47), n(0.04, 52), n(0.06, 56)], beats, options).ticksPerBeat, 4);
});

test('chords struck quickly are strummed, though few notes are left of them', () => {
  // Every other time only one string gets louder, as in a picked tab.
  const single = Array.from({ length: 20 }, (_, k) => ({ ...n(k * 0.25, 52 + (k % 3)), rise: 20 }));
  const chords = single.flatMap((x) => [0, 5, 9].map((up) => ({ ...x, midi: x.midi + up })));
  assert.equal(strummedNotes(single, beats, null, single), null, 'the network hears single notes too');
  assert.equal(strummedNotes(single, beats, null, chords).length, 20);
  assert.ok(strummedNotes(chords, beats, null, chords));
});
