// Measures the melody recognition on recordings whose right notes are known:
//   node studio/bench/bench.mjs <folder> [--misses] [--save file] [--against file]
// Each <folder>/*.json is one piece: {id, backing, beats, first, beatsPerBar,
// normal, slow: [[start, duration, midi, amplitude, attack]] as Basic Pitch
// heard them, ref: [[start or null, midi]], from?, to?}. The pieces are not in
// this repository: the recordings belong to others.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agreeing, noteName, pickMelody } from '../transcribe.js';
import { leadLine } from '../sung.js';

const notesOf = (rows) => rows.map(([start, duration, midi, amplitude, attack]) => ({ start, duration, midi, amplitude, attack }));

/** The melody the Studio writes in a mode, as [{start, midi}]. */
export function written(piece, mode) {
  const heard = agreeing(notesOf(piece.slow), notesOf(piece.normal));
  if (mode === 'single') return pickMelody(heard);
  const { beats, beatsPerBar } = piece;
  const origin = Math.max(0, beats.findIndex((b) => b >= piece.first - 0.05)) - beatsPerBar;
  const beat = beats[1] - beats[0];
  const at = (p) => (p < 0 ? beats[0] + p * beat : p >= beats.length - 1 ? beats.at(-1) + (p - beats.length + 1) * beat
    : beats[Math.floor(p)] + (p % 1) * (beats[Math.floor(p) + 1] - beats[Math.floor(p)]));
  return leadLine(heard, beats, { origin, solo: true }).map((n) => ({ start: at(origin + n.tick / 4), midi: n.midi }));
}

/**
 * Pairs the right notes with the written ones, in order and by pitch, and
 * within [slack] seconds where the right notes have times: {right, missing
 * and extra}. A pitch wrong counts as one missing and one extra.
 */
export function compare(ref, line, slack = 0.15) {
  const fits = (r, n) => r[1] === n.midi && (r[0] == null || Math.abs(r[0] - n.start) <= slack);
  const best = Array.from({ length: ref.length + 1 }, () => new Uint16Array(line.length + 1));
  for (let i = ref.length - 1; i >= 0; i--) for (let j = line.length - 1; j >= 0; j--) {
    best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], fits(ref[i], line[j]) ? best[i + 1][j + 1] + 1 : 0);
  }
  const missing = [], extra = [];
  let i = 0, j = 0;
  while (i < ref.length || j < line.length) {
    if (i < ref.length && j < line.length && fits(ref[i], line[j]) && best[i][j] === best[i + 1][j + 1] + 1) { i++; j++; }
    else if (j >= line.length || (i < ref.length && best[i + 1][j] === best[i][j])) missing.push(i++);
    else extra.push(j++);
  }
  return { right: best[0][0], missing, extra };
}

const option = (name) => { const k = process.argv.indexOf(name); return k > 0 ? process.argv[k + 1] : null; };

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const folder = process.argv[2];
  const before = option('--against') ? JSON.parse(readFileSync(option('--against'), 'utf8')) : {};
  const scores = {};
  for (const mode of ['lead', 'single']) {
    console.log(mode === 'lead' ? 'Melodie mit Begleitung' : 'Ein Instrument');
    let sum = 0, count = 0;
    for (const file of readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) {
      const piece = JSON.parse(readFileSync(join(folder, file), 'utf8'));
      // One instrument alone is not asked of a piece with a backing.
      if (mode === 'single' && piece.backing) continue;
      const line = written(piece, mode).filter((n) => n.start >= (piece.from ?? -Infinity) && n.start < (piece.to ?? Infinity));
      const { right, missing, extra } = compare(piece.ref, line);
      const f = (200 * right) / (piece.ref.length + line.length), key = `${mode} ${piece.id}`;
      scores[key] = Math.round(f * 10) / 10;
      const change = key in before ? scores[key] - before[key] : 0;
      sum += f; count++;
      console.log(`  ${piece.id.padEnd(32)} ${String(right).padStart(3)}/${piece.ref.length} right, ${String(extra.length).padStart(2)} extra  ${f.toFixed(1)}${change ? ` (${change > 0 ? '+' : ''}${change.toFixed(1)}${change < 0 ? ' WORSE' : ''})` : ''}`);
      if (process.argv.includes('--misses')) {
        const time = (t) => (t == null ? '?' : t.toFixed(2));
        console.log(`      missing ${missing.map((k) => `${noteName(piece.ref[k][1])}@${time(piece.ref[k][0])}`).join(' ') || '–'}\n      extra   ${extra.map((k) => `${noteName(line[k].midi)}@${time(line[k].start)}`).join(' ') || '–'}`);
      }
    }
    console.log(`  mean ${(sum / count).toFixed(1)}`);
  }
  if (option('--save')) writeFileSync(option('--save'), JSON.stringify(scores, null, 1));
}
