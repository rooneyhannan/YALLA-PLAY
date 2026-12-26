import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, compareChords } from '../bench/bench.mjs';

test('the measurement pairs notes by pitch, order and time', () => {
  const ref = [[0, 60], [0.5, 62], [1, 62], [1.5, 64]];
  const line = (...notes) => notes.map(([start, midi]) => ({ start, midi }));
  assert.deepEqual(compare(ref, line([0.05, 60], [0.5, 62], [1.1, 62], [1.5, 64])), { right: 4, missing: [], extra: [] });
  // A double note written once, and a wrong pitch.
  assert.deepEqual(compare(ref, line([0, 60], [0.5, 62], [1.5, 65])), { right: 2, missing: [2, 3], extra: [2] });
  // The right pitch at the wrong time is not right.
  assert.equal(compare(ref, line([0, 60], [3, 62])).right, 1);
  // Without times only the order counts.
  assert.equal(compare(ref.map(([, m]) => [null, m]), line([9, 60], [10, 62], [11, 62], [12, 64])).right, 4);
});

test('notes struck together are paired whatever their order', () => {
  const line = [[0.02, 64], [0.02, 40], [0.5, 59], [0.5, 60]].map(([start, midi], i) => ({ start, midi, string: [1, 6, 3, 2][i] }));
  assert.deepEqual(compareChords([[0, 40, 6], [0.01, 64, 2], [0.5, 59, 3], [0.9, 59, 3]], line), { right: 3, missing: [3], extra: [3], strings: 2 });
});
