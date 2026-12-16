// Reads a report's raw data (yalla-raw/1) again, without the audio:
//   node studio/test/raw.mjs report.txt
// prints the melody read from the detected notes, one bar a line.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { readMelody } from '../melody.js';
import { noteName } from '../transcribe.js';

/** The raw data of a report: the JSON, or the deflated base64 block after its heading. */
export function unpack(report) {
  const json = report.match(/Rohdaten \(yalla-raw\/1, json\):\s*(\{.*\})/s);
  if (json) return JSON.parse(json[1]);
  const block = report.match(/Rohdaten \(yalla-raw\/1, deflate\+base64\):\s*([A-Za-z0-9+/=\s]+)/);
  if (!block) throw new Error('Keine Rohdaten im Bericht');
  const data = JSON.parse(inflateRawSync(Buffer.from(block[1].replace(/\s/g, ''), 'base64')).toString());
  return {
    ...data,
    occurrences: data.occurrences.map((o) => ({
      ...o, notes: o.notes.map(([start, duration, midi, amplitude]) => ({ start, duration, midi, amplitude })),
    })),
  };
}

if (process.argv[2]) {
  const data = unpack(readFileSync(process.argv[2], 'utf8'));
  const read = readMelody(data.occurrences, { key: data.key, bars: data.bars, beatsPerBar: data.beatsPerBar });
  const bar = 4 * data.beatsPerBar, out = [];
  for (const n of read.notes) (out[Math.floor(n.tick / bar)] ??= []).push(`${n.tick % bar}:${noteName(n.midi)}/${n.length}`);
  console.log(`${read.notes.length} Noten, ${read.bpm.toFixed(1)} BPM`);
  console.log(Array.from(out, (l, i) => `T${i + 1} ${l ? l.join(' ') : '–'}`).join('\n'));
}
