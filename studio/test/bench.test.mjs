import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare } from '../bench/bench.mjs';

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
