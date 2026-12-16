import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { align, readMelody } from '../melody.js';
import { melodyTrack, quantize } from '../transcribe.js';

// What Basic Pitch heard in each occurrence of the hook of the songs in
// melodies.mjs (strings over qanun, a voice over piano, a synth riff, at
// several tempos), with the grid the analysis found for each, and the
// hook's true melody in sixteenths.
const songs = JSON.parse(readFileSync(new URL('./basic_pitch_hooks.json', import.meta.url))).map((song) => ({
  ...song,
  occurrences: song.occurrences.map((o) => ({
    offset: o.offset, bpm: o.bpm, end: o.end,
    notes: o.notes.map(([start, duration, midi, amplitude]) => ({ start, duration, midi, amplitude })),
  })),
}));

/** How well a melody read matches the truth: a note counts at its tick (±1) and pitch. */
function f1(read, truth) {
  const used = new Set();
  let hit = 0;
  for (const n of truth) {
    const i = read.findIndex((r, j) => !used.has(j) && Math.abs(r.tick - n.t) <= 1 && r.midi === n.midi);
    if (i >= 0) { used.add(i); hit++; }
  }
  const recall = hit / truth.length, precision = read.length ? hit / read.length : 0;
  return recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
}

const read = (song, occurrences = song.occurrences) =>
  readMelody(occurrences, { key: song.key, bars: song.hookBars, beatsPerBar: song.beatsPerBar });

test('the melody is read out of strings, voice and riff over their accompaniment', () => {
  const scores = songs.map((song) => {
    const score = f1(read(song).notes, song.truth);
    assert.ok(score >= 0.85, `${song.name}: F1 ${score.toFixed(2)}`);
    return score;
  });
  const mean = scores.reduce((a, b) => a + b) / scores.length;
  assert.ok(mean >= 0.92, `mean F1 ${mean.toFixed(3)}`);
});

test('far better than the loudest line: about half of whose notes are accompaniment', () => {
  for (const song of songs) {
    const o = song.occurrences[0];
    const beat = 60 / o.bpm;
    const heard = o.notes.filter((n) => n.start >= o.offset - 0.15 * beat && n.start < o.end - 0.15 * beat);
    const before = f1(quantize(melodyTrack(heard), o).map((n) => ({ tick: n.tick, midi: n.midi })), song.truth);
    const now = f1(read(song).notes, song.truth);
    assert.ok(now >= before + 0.05 || now >= 0.99, `${song.name}: ${before.toFixed(2)} → ${now.toFixed(2)}`);
  }
});

test('the repeats agree: all occurrences together read better than one', () => {
  const strings = songs.find((s) => s.name === 'stringsSong');
  const one = f1(read(strings, strings.occurrences.slice(0, 1)).notes, strings.truth);
  const all = f1(read(strings).notes, strings.truth);
  assert.ok(all > one + 0.1, `one ${one.toFixed(2)}, all ${all.toFixed(2)}`);
});

test('an occurrence counted half a beat off is lined up by its notes', () => {
  const song = songs.find((s) => s.name === 'voiceSong');
  const [first, second] = song.occurrences;
  const beat = 60 / second.bpm;
  const off = { ...second, offset: second.offset + beat / 2 };
  const [, lined] = align([first, off]);
  assert.ok(Math.abs(lined.beats[0] - second.offset) < 0.03, `offset ${lined.beats[0]} for ${second.offset}`);
  assert.ok(f1(read(song, [first, off, ...song.occurrences.slice(2)]).notes, song.truth) >= 0.85);
});

test('a grid half a beat off everywhere is put right', () => {
  const song = songs.find((s) => s.name === 'stringsSong');
  const beat = 60 / song.occurrences[0].bpm;
  const off = song.occurrences.map((o) => ({ ...o, offset: o.offset + beat / 2 }));
  const result = read(song, off);
  assert.ok(Math.abs(result.offset - song.occurrences[0].offset) < 0.03, `offset ${result.offset}`);
  assert.ok(f1(result.notes, song.truth) >= 0.9);
});

test('the melody stays in the key and moves mostly by steps', () => {
  for (const song of songs) {
    const notes = read(song).notes;
    const leaps = notes.slice(1).filter((n, i) => Math.abs(n.midi - notes[i].midi) > 7).length;
    assert.ok(leaps <= 2, `${song.name}: ${leaps} leaps over a fifth`);
  }
});

// Sung maqam hooks (maqamSong in melodies.mjs): a voice that changes its
// vowels and its ornaments each time, strings answering, qanun, darbuka, and
// a tempo that breathes; each occurrence with the beats the analysis heard.
const maqam = JSON.parse(readFileSync(new URL('./basic_pitch_maqam.json', import.meta.url))).map((song) => ({
  ...song,
  occurrences: song.occurrences.map((o) => ({
    offset: o.offset, bpm: o.bpm, beats: o.beats,
    notes: o.notes.map(([start, duration, midi, amplitude]) => ({ start, duration, midi, amplitude })),
  })),
}));

test('an ornamented maqam hook over a breathing tempo is read on its beats', () => {
  for (const song of maqam) {
    const onBeats = f1(read(song).notes, song.truth);
    const steady = f1(read(song, song.occurrences.map(({ beats, ...o }) => o)).notes, song.truth);
    assert.ok(onBeats >= 0.95, `${song.name}: F1 ${onBeats.toFixed(2)} on the beats`);
    assert.ok(steady >= 0.9, `${song.name}: F1 ${steady.toFixed(2)} on a steady grid`);
  }
});

// What Basic Pitch heard frame by frame in each occurrence of the maqam
// hooks (coarse, as the Studio keeps it): short and quiet notes that
// never became notes still count.
const posteriors = JSON.parse(gunzipSync(readFileSync(new URL('./posteriors_maqam.json.gz', import.meta.url))));
const hex = (text) => Uint8Array.from(text, (c) => parseInt(c, 16));
const withPosteriors = (song) => song.occurrences.map((o, k) => {
  const p = posteriors[`${song.name}-${k}`];
  return { ...o, posteriors: { ...p, sounding: hex(p.sounding), starting: hex(p.starting) } };
});

test('what the model heard frame by frame reads the melody better than its notes alone', () => {
  let alone = 0, heard = 0;
  for (const song of maqam) {
    const occurrences = withPosteriors(song);
    const all = f1(read(song, occurrences).notes, song.truth);
    assert.ok(all >= 0.95, `${song.name}: F1 ${all.toFixed(2)}`);
    alone += f1(read(song, [song.occurrences[0]]).notes, song.truth);
    heard += f1(read(song, [occurrences[0]]).notes, song.truth);
  }
  assert.ok(heard > alone, `one occurrence: ${heard.toFixed(2)} against ${alone.toFixed(2)}`);
});
