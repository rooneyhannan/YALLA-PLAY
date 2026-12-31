import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeFeatures, analyzeSong, frameFeatures, gridOf, report, tempoOf } from '../analysis.js';
import { riffSong, stringsSong, voiceSong } from './melodies.mjs';
import { hijazSong, popSong, waltz } from './synth.mjs';

/** How far the bars found lie from the true bar lines, at most (s). */
const barError = (analysis, truth) =>
  Math.max(...analysis.bars.map((b) => Math.min(...truth.downbeats.map((d) => Math.abs(d - b.start)))));

/** Checks what the analysis of a made-up song found against its truth. */
function check(analysis, truth, maqam) {
  assert.ok(Math.abs(analysis.bpm - truth.bpm) / truth.bpm < 0.01, `tempo ${analysis.bpm}, not ${truth.bpm}`);
  assert.equal(analysis.beatsPerBar, truth.beatsPerBar);
  assert.ok(barError(analysis, truth) < 0.05, `bar lines off by ${barError(analysis, truth)} s`);
  assert.equal(analysis.key.tonic, truth.tonic, `key ${analysis.key.name}`);
  assert.equal(analysis.key.maqam, maqam, `key ${analysis.key.name}`);
  const [hook] = analysis.hooks;
  assert.equal(hook.bars, truth.hookBars, `hook of ${hook.bars} bars`);
  assert.deepEqual(hook.occurrences, truth.hookStarts);
  assert.ok(truth.hookStarts.includes(hook.pick));
  assert.ok(Math.abs(hook.start - truth.downbeats[hook.pick]) < 0.05);
}

test('a pop song: tempo, 4/4, bar lines, D minor and the chorus as the hook', async () => {
  const song = popSong();
  const analysis = await analyzeSong(song.samples, song.rate);
  check(analysis, song.truth, 'nahawand');
  // The verse comes back too: the second suggestion.
  assert.deepEqual(analysis.hooks[1].occurrences, song.truth.starts.verse);
});

test('the analysis holds over tempos and keys', async () => {
  for (const [bpm, shift] of [[88, 3], [118, -5], [132, 1]]) {
    const song = popSong({ bpm, shift, seed: bpm });
    check(await analyzeSong(song.samples, song.rate), song.truth, 'nahawand');
  }
});

test('a waltz: 3/4 and G major', async () => {
  for (const [bpm, shift] of [[138, 0], [96, -2]]) {
    const song = waltz({ bpm, shift, seed: bpm });
    check(await analyzeSong(song.samples, song.rate), song.truth, 'ajam');
  }
});

test('an Arabic song over maqsum: Hijaz, and its lazma as the hook', async () => {
  for (const [bpm, shift] of [[112, 0], [92, 5], [126, 0]]) {
    const song = hijazSong({ bpm, shift, seed: bpm });
    check(await analyzeSong(song.samples, song.rate), song.truth, 'hijaz');
  }
});

test('a slow song heard in eighths is set right with half the tempo', async () => {
  const song = popSong({ bpm: 72, seed: 72 });
  const features = await frameFeatures(song.samples, song.rate);
  const heard = analyzeFeatures(features);
  if (Math.abs(heard.bpm - 72) > 1) assert.ok(Math.abs(heard.bpm - 144) < 2, `tempo ${heard.bpm}`);
  check(analyzeFeatures(features, { tempo: heard.bpm > 100 ? heard.bpm / 2 : heard.bpm }), song.truth, 'nahawand');
});

test('the grid of the hook: its tempo and its first downbeat', async () => {
  const song = popSong();
  const analysis = await analyzeSong(song.samples, song.rate);
  const hook = analysis.hooks[0];
  const grid = gridOf(analysis, hook.pick, hook.bars);
  assert.ok(Math.abs(grid.bpm - 100) < 0.5, `bpm ${grid.bpm}`);
  assert.ok(Math.abs(grid.offset - song.truth.downbeats[hook.pick]) < 0.03, `offset ${grid.offset}`);
});

test('the report names what was found', async () => {
  const song = waltz();
  const analysis = await analyzeSong(song.samples, song.rate);
  const text = report(analysis, { file: 'walzer.mp3', version: 'test', chosen: 0, heard: 120, notes: 40 });
  assert.match(text, /walzer\.mp3/);
  assert.match(text, /Tempo 138 BPM/);
  assert.match(text, /3\/4/);
  assert.match(text, /Tonart G Ajam/);
  assert.match(text, /1\. Takt (9|25|33)–(16|32|40) .* 3× im Lied .*← gewählt/);
  assert.match(text, /120 Töne gehört · Melodie 40 Noten/);
});

test('the hook where verse and chorus end alike: it begins on a line of four bars', async () => {
  for (const song of [stringsSong({ bpm: 84, seed: 3 }), voiceSong({ bpm: 92, seed: 5 }), riffSong()]) {
    const analysis = await analyzeSong(song.samples, song.rate);
    assert.deepEqual(analysis.hooks[0].occurrences, song.truth.hookStarts);
    assert.equal(analysis.hooks[0].bars, song.truth.hookBars);
  }
});

test('strumming that accents every third stroke keeps its tempo', () => {
  const frame = 0.0116;
  // Eight strokes, louder on 1, 4 and 7; [strokes] to the beat.
  const strummed = (bpm, strokes) => {
    const onset = new Float32Array(Math.round(20 / frame));
    for (let k = 0, t = 0; t < onset.length - 1; k++, t = Math.round((k * 60) / bpm / strokes / frame)) {
      onset[t] += k % 8 % 3 ? 0.3 : 3;
      onset[t + 1] += k % 8 % 3 ? 0.15 : 1.5;
    }
    return tempoOf(onset, frame);
  };
  assert.ok(Math.abs(strummed(90, 4) - 90) < 1, 'not 120');
  assert.ok(Math.abs(strummed(142, 2) - 142) < 1.5, 'not 95');
});

test('the tempo whose eighths the strokes lie on wins over one they only cross', () => {
  const frame = 0.0116, onset = new Float32Array(Math.round(20 / frame)), strokes = '3101101311311110';
  for (let k = 0, t = 0; t < onset.length - 1; k++, t = Math.round((k * 60) / 131 / 2 / frame)) {
    onset[t] += Number(strokes[k % 16]);
    onset[t + 1] += Number(strokes[k % 16]) / 2;
  }
  assert.ok(Math.abs(tempoOf(onset, frame) - 131) < 1.5, 'not 87');
});
