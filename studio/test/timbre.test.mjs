import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gripTab, withoutGhosts } from '../fingerstyle.js';
import { withOwn, withStrings } from '../timbre.js';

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

test('a classical guitar is told by its nylon strings', () => {
  // A3 in the second fret of the g string, B3, C4 and E4 on the open or first fret of the next ones.
  const notes = [[57, 3, -12.8 + 2 / 6], [59, 2, -13.8], [60, 2, -13.8 + 1 / 6], [64, 1, -14.6], [57, 3, -12.8 + 2 / 6], [59, 2, -13.8]]
    .map(([midi, string, stiff], i) => ({ start: 0.1 + 0.6 * i, midi, string, stiff }));
  const heard = withStrings(notes.map(({ start, midi }) => ({ start, midi })), plucked(notes, 4), RATE);
  const tab = gripTab(heard.map(({ midi, strings }, i) => ({ tick: 4 * i, midi, length: 4, amplitude: 1, strings })));
  assert.deepEqual(tab.map((n) => n.s), notes.map((n) => n.string));
  const off = (set) => heard.reduce((sum, n, i) => sum + n.strings[set][notes[i].string - 1], 0);
  assert.ok(off(2) < off(0) && off(2) < off(1));
});

test('the tab follows the sound where the hand could play a pitch in two places', () => {
  const told = (string) => [Array.from({ length: 6 }, (_, s) => (s + 1 === string ? 0 : 2))];
  const grid = (strings) => [55, 59, 64, 59, 55, 59, 64, 59].map((midi, i) => ({ tick: 2 * i, midi, length: 2, amplitude: 1, ...(strings ? { strings: told(strings[midi]) } : {}) }));
  assert.deepEqual([...new Set(gripTab(grid()).map((n) => `${n.s}/${n.f}`))], ['3/0', '2/0', '1/0']);
  assert.deepEqual([...new Set(gripTab(grid({ 55: 5, 59: 4, 64: 3 })).map((n) => `${n.s}/${n.f}`))], ['5/10', '4/9', '3/9']);
});

test('a note heard whose own overtones do not sound was not played', () => {
  // E4 struck; E3 heard under it, whose even overtones are the E4's; then E3 struck for real.
  const sound = plucked([{ start: 0.3, midi: 64, stiff: -16 }, { start: 1, midi: 52, stiff: -14 }], 2);
  const note = (start, midi) => ({ start, midi, duration: 0.4, amplitude: 0.7, rise: 20 });
  const [high, below, low] = withOwn([note(0.3, 64), note(0.3, 52), note(1, 52)], sound, RATE);
  assert.ok(below.own.over < 5 && low.own.over > 15 && low.own.rise > 15);
  // All of the E4's overtones belong to the E3 heard as well.
  assert.equal(high.own, undefined);
  const on = Array.from({ length: 9 }, (_, k) => note(k * 0.5, 60 + (k % 3)));
  const ghost = { ...note(1.25, 50), rise: 10, own: { rise: -3, over: 10 } };
  assert.equal(withoutGhosts([...on, ghost]).length, on.length);
  assert.equal(withoutGhosts([...on, { ...ghost, own: { rise: 12, over: 10 } }]).length, on.length + 1);
  // Loud and clearly struck it was played: in real recordings its own overtones are then only covered.
  assert.equal(withoutGhosts([...on, { ...ghost, rise: 20 }]).length, on.length + 1);
  assert.equal(withoutGhosts([...on, { ...ghost, rise: 20, amplitude: 0.5 }]).length, on.length);
});
