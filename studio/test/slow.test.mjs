import test from 'node:test';
import assert from 'node:assert/strict';
import { slower } from '../slow.js';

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
