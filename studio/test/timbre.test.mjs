import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gripTab } from '../fingerstyle.js';
import { withStrings } from '../timbre.js';

const RATE = 22050;
/** Plucks [{start, midi, stiff: log2 B}] as sound: overtones where a string this stiff has them. */
function plucked(notes, seconds) {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (const { start, midi, stiff } of notes) {
    const pitch = 440 * 2 ** ((midi - 69) / 12);
    for (let k = 1; k * pitch < 7000; k++) {
      const f = k * pitch * Math.sqrt(1 + 2 ** stiff * k * k);
      for (let i = 0; i < 0.45 * RATE; i++) out[Math.round(start * RATE) + i] += (0.1 / k) * Math.exp((-3 * i) / RATE) * Math.sin((2 * Math.PI * f * i) / RATE);
    }
  }
  return out;
}

test('the string a note was played on shows in its overtones', () => {
  // E4 open on the first string, in the fifth fret of the second, in the fourteenth of the fourth.
  const notes = [{ start: 0.1, midi: 64, stiff: -16.2 }, { start: 0.7, midi: 64, stiff: -14.4 + 5 / 6 }, { start: 1.3, midi: 64, stiff: -14.5 + 14 / 6 }];
  const heard = withStrings(notes.map(({ start, midi }) => ({ start, midi })), plucked(notes, 2), RATE);
  assert.deepEqual(heard.map((n) => n.strings[0].indexOf(Math.min(...n.strings[0].filter((x) => x != null))) + 1), [1, 2, 4]);
  // E4 lies below nothing but the sixth string's twentieth fret and more.
  assert.equal(heard[0].strings[0][5], null);
  // Too short to tell by: left as it is.
  assert.equal(withStrings([{ start: 1.99, midi: 64 }], plucked([], 2), RATE)[0].strings, undefined);
});

test('the tab follows the sound where the hand could play a pitch in two places', () => {
  const told = (string) => [Array.from({ length: 6 }, (_, s) => (s + 1 === string ? 0 : 2))];
  const grid = (strings) => [55, 59, 64, 59, 55, 59, 64, 59].map((midi, i) => ({ tick: 2 * i, midi, length: 2, amplitude: 1, ...(strings ? { strings: told(strings[midi]) } : {}) }));
  assert.deepEqual([...new Set(gripTab(grid()).map((n) => `${n.s}/${n.f}`))], ['3/0', '2/0', '1/0']);
  assert.deepEqual([...new Set(gripTab(grid({ 55: 5, 59: 4, 64: 3 })).map((n) => `${n.s}/${n.f}`))], ['5/10', '4/9', '3/9']);
});
