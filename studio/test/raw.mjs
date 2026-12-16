// Reads a report's raw data (yalla-raw/1 or /2) again, without the audio:
//   node studio/test/raw.mjs report.txt
// prints the melody read from the detected notes, one bar a line.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { readMelody } from '../melody.js';
import { noteName } from '../transcribe.js';

/** The raw data of a report: the JSON, or the deflated base64 block after its heading. */
export function unpack(report) {
  const json = report.match(/Rohdaten \(yalla-raw\/\d, json\):\s*(\{.*\})/s);
  if (json) return parsed(JSON.parse(json[1]));
  const block = report.match(/Rohdaten \(yalla-raw\/\d, deflate\+base64\):\s*([A-Za-z0-9+/=\s]+)/);
  if (!block) throw new Error('Keine Rohdaten im Bericht');
  return parsed(JSON.parse(inflateRawSync(Buffer.from(block[1].replace(/\s/g, ''), 'base64')).toString()));
}

const hex = (text) => Uint8Array.from(text, (c) => parseInt(c, 16));

function parsed(data) {
  return {
    ...data,
    occurrences: data.occurrences.map((o) => ({
      ...o, notes: o.notes.map(([start, duration, midi, amplitude]) => ({ start, duration, midi, amplitude })),
      posteriors: o.posteriors && { ...o.posteriors, sounding: hex(o.posteriors.sounding), starting: hex(o.posteriors.starting) },
    })),
  };
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** The melody of a report's section [heading] ("Noten jetzt im Editor", the
 * owner's correction, or "Melodie gelesen"): [{tick, midi, length}]. */
export function melodyOf(report, heading = 'Noten jetzt im Editor', ticksPerBar = 16) {
  const at = report.indexOf(heading);
  if (at < 0) return null;
  const notes = [];
  for (const line of report.slice(at).split('\n').slice(1)) {
    const bar = line.match(/^\s*T(\d+)\s+(.*)$/);
    if (!bar) break;
    for (const [, t, name, octave, length] of bar[2].matchAll(/(\d+):([A-G]#?)(-?\d)\/(\d+)/g)) {
      notes.push({ tick: (bar[1] - 1) * ticksPerBar + +t, midi: NAMES.indexOf(name) + 12 * (+octave + 1), length: +length });
    }
  }
  return notes;
}

/** How well [read] matches [truth]: F1 over notes at the same pitch, starting within [slack] ticks. */
export function f1(read, truth, slack = 1) {
  const used = new Set();
  let hit = 0;
  for (const n of truth) {
    const i = read.findIndex((r, j) => !used.has(j) && Math.abs(r.tick - n.tick) <= slack && r.midi === n.midi);
    if (i >= 0) { used.add(i); hit++; }
  }
  const recall = hit / truth.length, precision = read.length ? hit / read.length : 0;
  return recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
}

if (process.argv[2]) {
  const data = unpack(readFileSync(process.argv[2], 'utf8'));
  const read = readMelody(data.occurrences, { key: data.key, bars: data.bars, beatsPerBar: data.beatsPerBar });
  const bar = 4 * data.beatsPerBar, out = [];
  for (const n of read.notes) (out[Math.floor(n.tick / bar)] ??= []).push(`${n.tick % bar}:${noteName(n.midi)}/${n.length}`);
  console.log(`${read.notes.length} Noten, ${read.bpm.toFixed(1)} BPM`);
  console.log(Array.from(out, (l, i) => `T${i + 1} ${l ? l.join(' ') : '–'}`).join('\n'));
  const truth = melodyOf(readFileSync(process.argv[2], 'utf8'));
  if (truth) console.log(`F1 gegen die Noten im Editor: ${f1(read.notes, truth, 0).toFixed(3)} genau, ${f1(read.notes, truth).toFixed(3)} ±1`);
}
