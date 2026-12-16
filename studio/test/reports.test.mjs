import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readMelody } from '../melody.js';
import { f1, melodyOf, unpack } from './raw.mjs';

// Reports sent back from real songs: what Basic Pitch heard in each
// occurrence of the hook (no audio), and the melody as the owner corrected
// it in the editor. [floor] is how well the reader did when the report
// came in, or since: it must not get worse.
const FLOORS = { 'maaol.txt': 0.76 };

for (const name of readdirSync(new URL('./reports/', import.meta.url))) {
  test(`the melody of ${name} is read as corrected`, () => {
    const text = readFileSync(new URL(`./reports/${name}`, import.meta.url), 'utf8');
    const data = unpack(text), truth = melodyOf(text);
    const read = readMelody(data.occurrences, { key: data.key, bars: data.bars, beatsPerBar: data.beatsPerBar });
    const score = f1(read.notes, truth, 0);
    assert.ok(score >= (FLOORS[name] ?? 0.5), `${name}: F1 ${score.toFixed(3)}`);
  });
}
