import test from 'node:test';
import assert from 'node:assert/strict';
import { slower } from '../slow.js';
import { agreeing } from '../transcribe.js';

const RATE = 22050;
/** How strongly [hz] sounds in [x] from [from] to [to] s. */
const level = (x, hz, from, to) => {
  let c = 0, s = 0;
  const a = Math.round(from * RATE), b = Math.round(to * RATE);
  for (let i = a; i < b; i++) { c += x[i] * Math.cos(2 * Math.PI * hz * i / RATE); s += x[i] * Math.sin(2 * Math.PI * hz * i / RATE); }
  return 2 * Math.hypot(c, s) / (b - a);
};

test('slower: twice as long, the same pitches, each note at twice its time', () => {
  // A held low A with an E, then a G starting at 0.5 s.
  const x = Float32Array.from({ length: RATE }, (_, i) => {
    const t = i / RATE;
    return 0.3 * Math.sin(2 * Math.PI * 110 * t) + (t < 0.5 ? 0.3 * Math.sin(2 * Math.PI * 329.63 * t) : 0.3 * Math.sin(2 * Math.PI * 392 * t));
  });
  const y = slower(x, 2);
  assert.equal(y.length, 2 * x.length);
  for (const [hz, from, to] of [[110, 0.2, 0.8], [329.63, 0.2, 0.8], [110, 1.2, 1.8], [392, 1.2, 1.8]]) {
    assert.ok(Math.abs(level(y, hz, from, to) - 0.3) < 0.06, `${hz} Hz at ${from} s: ${level(y, hz, from, to)}`);
  }
  for (const [hz, from, to] of [[392, 0.2, 0.8], [329.63, 1.2, 1.8], [55, 0.2, 0.8], [220, 1.2, 1.8]]) {
    assert.ok(level(y, hz, from, to) < 0.03, `no ${hz} Hz at ${from} s: ${level(y, hz, from, to)}`);
  }
});

test('two hearings: the slow one\'s times, the normal one\'s pitches', () => {
  const n = (start, duration, midi, amplitude) => ({ start, duration, midi, amplitude });
  const normal = [n(1.05, 0.4, 62, 0.5), n(2, 0.3, 64, 0.5), n(3, 0.3, 65, 0.3)];
  const slow = [
    n(1, 0.2, 62, 0.4), n(1.2, 0.2, 62, 0.4), // struck twice, heard as one before
    n(1.1, 0.3, 68, 0.45), // the backing, not confirmed
    n(1.6, 0.07, 67, 0.7), // too short for the normal hearing, but clear
    n(3, 0.3, 65, 0.4), // the normal hearing was not sure either
  ];
  assert.deepEqual(agreeing(slow, normal).map((x) => [x.start, x.midi]), [[1, 62], [1.2, 62], [1.6, 67], [2, 64]]);
});
