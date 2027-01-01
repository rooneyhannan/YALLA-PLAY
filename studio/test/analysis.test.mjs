import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeFeatures, analyzeSong, findMetre, frameFeatures, gridOf, onTheBeat, report, tempoOf, trackBeats } from '../analysis.js';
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

test('the beats do not slip onto the off-beats of a syncopated guitar', () => {
  // 32 beats; in the middle eight only the off-beats are struck.
  const period = 50, onset = new Float32Array(32 * period + 60);
  for (let b = 0; b < 32; b++) onset[20 + b * period + (b >= 12 && b < 20 ? period / 2 : 0)] = 4;
  const off = (tightness) => trackBeats(onset, period, { tightness }).filter((t) => Math.abs(((t - 20) / period) % 1 - 0.5) < 0.2).length;
  assert.equal(off(800), 0);
  assert.ok(off(100) > 4);
});

test('beats counted on the off-beats move to where the bass changes', () => {
  const period = 40, count = 16, n = (count + 1) * period;
  const features = { n, frame: 0.0116, chroma: new Float32Array(n * 12), bass: new Float32Array(n * 12), bassFlux: new Float32Array(n), energy: new Float32Array(n) };
  // A new bass note and chord on every beat, from frame 20 on.
  for (let t = 20; t < n; t++) {
    const beat = Math.floor((t - 20) / period), into = (t - 20) % period;
    features.bass[t * 12 + ((beat * 5) % 12)] = 1;
    features.chroma[t * 12 + ((beat * 5 + 4) % 12)] = 1;
    features.energy[t] = Math.exp(-into / 15);
    if (!into) features.bassFlux[t] = 5;
  }
  const on = Array.from({ length: count }, (_, b) => 20 + b * period), off = on.map((t) => t + period / 2);
  assert.deepEqual(onTheBeat(on, features, period), on);
  assert.deepEqual(onTheBeat(off, features, period).slice(0, count), on);
});

test('the tempo is measured finely enough to follow over a whole piece', () => {
  // Two minutes of eighths: a quarter BPM off would be half a beat at the end.
  const frame = 0.0116, heard = (bpm) => {
    const onset = new Float32Array(Math.round(120 / frame));
    for (let k = 0; k * 30 / bpm < 119; k++) onset[Math.round(k * 30 / bpm / frame)] = k % 2 ? 2 : 4;
    return tempoOf(onset, frame);
  };
  for (const bpm of [97.3, 113.6, 131]) assert.ok(Math.abs(heard(bpm) - bpm) < 0.1, `${bpm}: ${heard(bpm)}`);
});

test('a swing tells the beats from its late off-beats', () => {
  const period = 48, count = 24, n = (count + 2) * period;
  const features = { n, frame: 0.0116, chroma: new Float32Array(n * 12).fill(1), bass: new Float32Array(n * 12).fill(1), bassFlux: new Float32Array(n), energy: new Float32Array(n).fill(1) };
  const on = Array.from({ length: count }, (_, b) => 40 + b * period), late = on.map((t) => t + 32);
  // The off-beats two thirds into the beat, struck as hard as the beats.
  const pulse = new Float32Array(n);
  for (const t of [...on, ...late]) pulse[t] = 4;
  // On the off-beats the bass is even struck a little harder: only the swing tells.
  for (const t of on) features.bassFlux[t] = 4;
  for (const t of late) features.bassFlux[t] = 4.4;
  assert.deepEqual(onTheBeat(on, features, period, pulse), on);
  const moved = onTheBeat(late, features, period, pulse);
  assert.ok(on.slice(1).every((t) => moved.some((m) => Math.abs(m - t) <= 1)), 'onto the beats, not halfway');
});

test('a slight leaning to threes is chance, not a waltz', () => {
  // Strokes of uneven strength, every third a little harder by chance; or a real waltz, its chords changing with the bar.
  const metre = (from, waltz) => {
    let seed = from * 7919;
    return findMetre(Array.from({ length: 48 }, (_, i) => {
      seed = (seed * 16807) % 2147483647;
      const chroma = new Array(12).fill(0);
      chroma[(waltz ? Math.floor(i / 3) : seed >> 8) % 2 ? 7 : 0] = 1;
      return { chroma, hit: seed / 2147483647 + (i % 3 ? 0 : waltz ? 1 : 0.3) };
    })).beatsPerBar;
  };
  const threes = (waltz) => Array.from({ length: 100 }, (_, k) => metre(k + 1, waltz)).filter((m) => m === 3).length;
  assert.ok(threes(false) <= 5, `${threes(false)} of 100`);
  assert.equal(threes(true), 100);
});
