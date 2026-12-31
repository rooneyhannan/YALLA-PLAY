import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { betterNotes, mendedNotes, EAR, earNotes, listen, passesTrial, samplesOf, spectra, TRIAL, trialSound } from '../ear.js';

const { pitches, lowest, hop, size, rate } = EAR;

test('the spectra show a tone in its bin, frame by frame, with silence around the sound', () => {
  const bin = 64, x = Float32Array.from({ length: 3200 }, (_, i) => Math.sin(2 * Math.PI * bin * i / size));
  const bins = size / 2 + 1, count = 41, power = spectra(samplesOf(x, -10, count), count);
  const peak = (f) => { const row = power.subarray(f * bins, (f + 1) * bins); return row.indexOf(Math.max(...row)); };
  assert.equal(power.length, count * bins);
  assert.equal(Math.max(...power.subarray(0, 3 * bins)), 0, 'before the sound');
  // Frame 20 (sample 1600) lies in the middle: a Hann window lets half the amplitude's half through.
  for (const f of [19, 20, 21]) assert.equal(peak(f), bin);
  assert.ok(Math.abs(Math.sqrt(power[20 * bins + bin]) - size / 4) < 1);
});

test('the sound is heard whole, each frame once, with what is around it, several chunks at once', async () => {
  const { features } = EAR;
  for (const frames of [2300, 760, 90]) {
    const x = new Float32Array((frames - 1) * hop);
    // Each sample tells its frame; the network made up here passes it on.
    for (let f = 0; f < frames - 1; f++) x[f * hop] = f + 1;
    let running = 0, most = 0;
    const sound = async (part, count) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      const out = new Float32Array(count * features);
      for (let f = 0; f < count; f++) out[f * features + 7] = part[f * hop + size / 2];
      // What lies at the ends of a chunk is not heard right.
      for (const f of [0, EAR.around - 1, count - EAR.around, count - 1]) out[f * features + 7] = -1;
      return out;
    };
    const sequence = async (heard, count) => {
      assert.ok(count <= EAR.window);
      const out = new Float32Array(count * pitches);
      for (let f = 0; f < count; f++) out.fill(heard[f * features + 7], f * pitches, (f + 1) * pitches);
      return { onset: out, offset: out, frame: out };
    };
    const shares = [];
    const heard = await listen({ sound, sequence }, x, { progress: (p) => shares.push(p) });
    assert.equal(heard.frames, frames);
    for (let f = 0; f < frames - 1; f++) assert.equal(heard.onset[f * pitches + 40], f + 1);
    if (frames > 700) assert.ok(most > 2);
    assert.equal(shares.at(-1), 1);
  }
});

test('what fails while listening is told', async () => {
  await assert.rejects(listen({ sound: async () => { throw new Error('kaputt'); } }, new Float32Array(16000)), /kaputt/);
});

/** Frames with strokes [[frame, midi, sureness, until]]. */
function framesOf(strokes, frames = 200) {
  const heard = { onset: new Float32Array(frames * pitches), offset: new Float32Array(frames * pitches), frame: new Float32Array(frames * pitches), frames };
  for (const [at, midi, sure, until] of strokes) {
    const p = midi - lowest;
    for (const [off, share] of [[-2, 0.2], [-1, 0.6], [0, 1], [1, 0.6], [2, 0.2]]) heard.onset[(at + off) * pitches + p] = sure * share;
    for (let t = at; t < until; t++) heard.frame[t * pitches + p] = 0.8;
  }
  return heard;
}

test('a note starts where the stroke peaks and lasts as long as it sounds, or until it is struck again', () => {
  const notes = earNotes(framesOf([[20, 64, 0.9, 80], [50, 64, 0.8, 120], [50, 45, 0.3, 150]]));
  assert.deepEqual(notes.map((n) => [n.start, n.duration, n.midi].map((v) => Math.round(v * 100) / 100)), [[0.2, 0.3, 64], [0.5, 1, 45], [0.5, 0.7, 64]]);
});

test('the guitar network is taken where it confirms the other hearing, not over strummed chords or a band', () => {
  const line = (count, from = 0, amplitude = 0.9) => Array.from({ length: count }, (_, i) => ({ start: (from + i) * 0.25, midi: 50 + ((from + i) % 12), amplitude }));
  const old = line(40), more = line(8, 40);
  assert.deepEqual(betterNotes(old, [...old.slice(2), ...more]), [...old.slice(2), ...more], 'mostly the same');
  assert.equal(betterNotes(old, old.slice(0, 28)), null, 'many of the old notes unconfirmed: strummed');
  assert.equal(betterNotes(old, [...old, ...line(40, 40)]), null, 'twice as many: a band');
  assert.equal(betterNotes(old, []), null);
  assert.equal(betterNotes(old, null), null);
  // Half sure: what both heard counts, what only the network heard does not.
  assert.deepEqual(betterNotes(old, [...line(36), ...line(4, 36, 0.35), ...line(8, 40, 0.6)]).length, 40);
  assert.equal(betterNotes(old, [...old, { start: 3, midi: 30, amplitude: 1 }]).length, 40, 'lower than a guitar');
  // Unless it is a hammer-on: quick, and a step away from a note that counts.
  const at = old[20];
  const late = (by, step) => ({ start: at.start + by, midi: at.midi + step, amplitude: 0.6 });
  assert.equal(betterNotes(old, [...old, late(0.06, 2)]).length, 41);
  assert.equal(betterNotes(old, [...old, late(0.06, 5)]).length, 40);
});

test('a graphics card is trusted only when it hears the trial right', () => {
  const onset = new Float32Array(TRIAL.frames * pitches);
  assert.equal(trialSound().length, TRIAL.frames * rate / 100);
  assert.ok(!passesTrial({ onset }));
  for (const [frame, midi, value] of TRIAL.peaks) onset[frame * pitches + midi - lowest] = value + 0.001;
  assert.ok(passesTrial({ onset }));
});

test('the network is there, as large as the worker says', () => {
  const worker = readFileSync(new URL('../ear.worker.js', import.meta.url), 'utf8');
  for (const name of ['sound', 'sequence']) {
    const { length } = readFileSync(new URL(`../models/guitar/${name}.onnx`, import.meta.url));
    assert.match(worker, new RegExp(`${name}: ${length}\\b`));
  }
});

test('strummed chords keep the old notes, put right by the network', () => {
  const chord = (start, amplitude = 0.7) => [40, 47, 52, 55].map((midi) => ({ start, duration: 0.3, midi, amplitude, rise: 20 }));
  const old = [0, 0.5, 1].flatMap((t) => chord(t));
  const quiet = { start: 0.5, duration: 0.3, midi: 62, amplitude: 0.4 };
  const faint = { ...quiet, amplitude: 0.35 };
  const pitches = (notes) => notes?.filter((n) => n.start === 0.5).map((n) => n.midi).sort((a, b) => a - b);
  // Quiet and unheard by the network it goes; heard by both it stays.
  assert.deepEqual(pitches(mendedNotes([...old, quiet], old)), [40, 47, 52, 55]);
  assert.deepEqual(pitches(mendedNotes([...old, quiet], [...old, faint])), [40, 47, 52, 55, 62]);
  // Loud it stays, whether the network hears it or not.
  assert.equal(mendedNotes(old, old.slice(0, 6)).length, 12);
  // Where it is sure, the network's own note comes in, a chord struck again right after too.
  assert.deepEqual(pitches(mendedNotes(old, [...old, { ...quiet, amplitude: 0.65 }])), [40, 47, 52, 55, 62]);
  assert.deepEqual(pitches(mendedNotes(old, [...old, { ...quiet, amplitude: 0.55 }])), [40, 47, 52, 55]);
  // One the network is less sure of counts where Basic Pitch heard it softly at that moment.
  const unsure = { ...quiet, amplitude: 0.35 };
  assert.deepEqual(pitches(mendedNotes(old, [...old, unsure], [{ ...quiet, amplitude: 0.3 }])), [40, 47, 52, 55, 62]);
  assert.deepEqual(pitches(mendedNotes(old, [...old, unsure], [{ ...quiet, start: quiet.start + 0.08 }])), [40, 47, 52, 55]);
  assert.equal(mendedNotes(old, [...old, ...chord(0.58)]).length, 16);
  // Many more notes are chords struck quickly; a band where the old ones are not heard either.
  const more = [0.2, 0.7, 1.2].flatMap((t) => chord(t));
  assert.equal(mendedNotes(old, [...old, ...more]).length, 24);
  assert.equal(mendedNotes(old, [...old.slice(0, 6), ...more]), null);
  assert.equal(mendedNotes(null, old), null, 'picked one by one');
  assert.equal(mendedNotes(old, []), null);
});
