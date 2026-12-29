import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFft, resample, regulate, salienceToF0, pitchInput, cutAtRests } from '../voice.js';
import { skyline, beatAt, writeSung } from '../sung.js';

test('FFT of lengths made of 2, 3 and 5 equals the plain DFT', () => {
  for (const n of [8, 15, 60, 7680]) {
    const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + (i % 7) / 7);
    const im = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 0.11));
    const r = Float64Array.from(re), m = Float64Array.from(im);
    makeFft(n)(r, m);
    for (const k of [0, 1, Math.floor(n / 3), n - 1]) {
      let sr = 0, si = 0;
      for (let j = 0; j < n; j++) {
        const a = -2 * Math.PI * j * k / n;
        sr += re[j] * Math.cos(a) - im[j] * Math.sin(a);
        si += re[j] * Math.sin(a) + im[j] * Math.cos(a);
      }
      assert.ok(Math.abs(sr - r[k]) < 1e-6 * n && Math.abs(si - m[k]) < 1e-6 * n, `n ${n} bin ${k}`);
    }
    // and back: the inverse, divided by n
    makeFft(n)(r, m, true);
    assert.ok(Math.abs(r[5] / n - re[5]) < 1e-9 && Math.abs(m[5] / n - im[5]) < 1e-9);
  }
});

test('resampling keeps a tone and its level', () => {
  const x = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / 44100));
  const y = resample(x, 44100, 16000);
  assert.equal(y.length, 16000);
  let err = 0;
  for (let i = 1000; i < 15000; i++) err = Math.max(err, Math.abs(y[i] - Math.sin(2 * Math.PI * 440 * i / 16000)));
  assert.ok(err < 0.01, `error ${err}`);
});

test('boundaries: the likeliest frame of each run, close ones joined, reference kept', () => {
  const logits = new Float32Array(100).fill(-5);
  logits[10] = 2; logits[11] = 4; logits[12] = 2; // a run: 11
  logits[50] = 3; logits[54] = 3; // two close: joined between
  logits[99] = 5; // the last frame: never a boundary
  assert.deepEqual([...regulate(logits, 0.8, 10)].flatMap((v, i) => (v ? [i] : [])), [11, 52]);
  const ref = new Uint8Array(100); ref[80] = 1;
  assert.deepEqual([...regulate(logits, 0.8, 10, { ref, refGap: 5 })].flatMap((v, i) => (v ? [i] : [])), [11, 52, 80]);
});

test('pitch: RMVPE salience to Hz, then to ROSVOT coarse bins', () => {
  const sal = new Float32Array(3 * 360);
  sal[360 + 200] = 0.9; // frame 1: bin 200
  const f0 = salienceToF0(sal, 3);
  assert.equal(f0[0], 0);
  assert.ok(Math.abs(f0[1] - 10 * 2 ** ((200 * 20 + 1997.3794084376191) / 1200)) < 0.01);
  const hz = new Float32Array(200).fill(220);
  hz.fill(0, 100);
  const { pitch, uv } = pitchInput(hz, 300);
  assert.equal(uv[10], 0);
  assert.equal(uv[290], 1);
  assert.equal(pitch[290], 1n);
  const lo = 1127 * Math.log(1 + 50 / 700), hi = 1127 * Math.log(1 + 900 / 700);
  assert.equal(pitch[10], BigInt(Math.floor((1127 * Math.log(1 + 220 / 700) - lo) * 254 / (hi - lo) + 1.5)));
});

test('long voices are cut at a rest', () => {
  const audio = Float32Array.from({ length: 128 * 1000 }, (_, i) => (Math.floor(i / 128) >= 600 && Math.floor(i / 128) < 620 ? 0 : Math.sin(i)));
  const [[a, cut], [again, b]] = cutAtRests(audio, 24000, 128, 800);
  assert.ok(a === 0 && cut === again && b === 1000 && cut >= 600 && cut < 620, `cut at ${cut}`);
  assert.deepEqual(cutAtRests(audio, 24000, 128, 1000), [[0, 1000]]);
});

test('skyline: the highest voice, without overtones', () => {
  const notes = [
    { start: 0, duration: 1, midi: 60, amplitude: 0.8 },
    { start: 0, duration: 1, midi: 72, amplitude: 0.8 }, // overtone
    { start: 0.5, duration: 1, midi: 64, amplitude: 0.8 },
  ];
  assert.deepEqual(skyline(notes).map((n) => n.midi), [60, 64]);
  assert.equal(beatAt([1, 2, 3], 2.5), 1.5);
  assert.equal(beatAt([1, 2, 3], 4), 3);
});

test('a sung line: on the grid, legato, the upper voice of a choir taken', () => {
  const beats = Array.from({ length: 14 }, (_, i) => i * 0.5);
  const sung = [
    { start: 0, end: 0.4, midi: 62 }, { start: 0.5, end: 0.9, midi: 64 },
    { start: 1.0, end: 1.6, midi: 65 }, { start: 2.0, end: 2.9, midi: 62 }, // a gap under a beat: legato
    { start: 4.0, end: 4.9, midi: 57 }, // the lower voice: the choir sings a sixth above
  ];
  const heard = [{ start: 4.0, duration: 0.9, midi: 66, amplitude: 0.9 }, { start: 0, duration: 2, midi: 62, amplitude: 0.5 }];
  const { notes } = writeSung(sung, { heard, beats, bars: 3, beatsPerBar: 4 });
  assert.deepEqual(notes.map((n) => [n.tick, n.midi, n.length]), [[0, 62, 4], [4, 64, 4], [8, 65, 8], [16, 62, 7], [32, 66, 7]]);
});

test('a tune over a backing: the line above the bass, on eighths', async () => {
  const { leadLine } = await import('../sung.js');
  const beats = Array.from({ length: 20 }, (_, i) => i * 0.5);
  const notes = [];
  // the tune: eighths, a little early or late as played
  [62, 59, 60, 62, 59, 60, 62, 63].forEach((midi, k) => notes.push({ start: k * 0.25 + (k % 2 ? 0.03 : -0.02), duration: 0.22, midi, amplitude: 0.7 }));
  // bass and a chord under it, louder
  for (let k = 0; k < 4; k++) notes.push({ start: k * 0.5, duration: 0.45, midi: 43, amplitude: 0.9 }, { start: k * 0.5, duration: 0.3, midi: 50, amplitude: 0.6 });
  const line = leadLine(notes, beats);
  assert.deepEqual(line.map((n) => [n.tick, n.midi]), [[0, 62], [2, 59], [4, 60], [6, 62], [8, 59], [10, 60], [12, 62], [14, 63]]);
});

test('over a backing, a lower note struck under one that rings on takes the line over at once', async () => {
  const { leadLine } = await import('../sung.js');
  const beats = Array.from({ length: 12 }, (_, i) => i * 0.5);
  const n = (start, midi, duration, rise, amplitude = 0.7) => ({ start, midi, duration, amplitude, rise });
  // F#4 rings into the E4 after it; then a G4.
  const tune = [n(0, 67, 0.5, 20), n(0.5, 66, 1.2, 20), n(1, 64, 0.9, 20), n(2, 67, 0.5, 20)];
  assert.deepEqual(leadLine(tune, beats).map((x) => [x.tick, x.midi]), [[0, 67], [4, 66], [8, 64], [16, 67]]);
  // Soft, or not getting louder, it is the backing: the higher one sounds on.
  for (const e of [n(1, 64, 0.6, 20, 0.4), n(1, 64, 0.6, 3)]) {
    assert.deepEqual(leadLine([tune[0], tune[1], e, tune[3]], beats).map((x) => [x.tick, x.midi]), [[0, 67], [4, 66], [16, 67]]);
  }
});
