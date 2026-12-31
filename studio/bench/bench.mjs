// Measures the melody recognition on recordings whose right notes are known:
//   node studio/bench/bench.mjs <folder> [--misses] [--save file] [--against file]
// Each <folder>/*.json is one piece: {id, backing, beats, first, beatsPerBar,
// normal, slow: [[start, duration, midi, amplitude, attack, rise?, strings?, own?]] as Basic Pitch
// heard them (rise: withRises, strings: withStrings, own: [rise, over] of withOwn), ref: [[start or null, midi, string?, bend?]], from?, to?}, with polyphonic: true
// for several strings at once (every start known then), and {heard} in place of
// {normal, slow} for what the Studio's page holds, {faint} its finer hearing (withFaint),
// {ear} what the guitar network heard (ear.js; amplitude: how sure), {bends} the bent strings the page found
// (findBends of bend.js; a right note's midi is the pitch fretted, its bend the semitones it is pulled). The pieces are not in
// this repository: the recordings belong to others.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agreeing, midiOf, noteName, pickMelody, pluckedLine, withoutEchoes, detectTempo, quantize } from '../transcribe.js';
import { leadLine } from '../sung.js';
import { fingerstyle, finestGrid, gripTab, struckNotes, strummedNotes } from '../fingerstyle.js';
import { betterNotes, mendedNotes } from '../ear.js';
import { withBends } from '../bend.js';

const notesOf = (rows) => rows.map(([start, duration, midi, amplitude, attack, rise, strings, own]) => ({ start, duration, midi, amplitude, attack, rise, strings, own: own && { rise: own[0], over: own[1] } }));

/** The melody the Studio writes in a mode, as [{start, midi}]. */
export function written(piece, mode) {
  // {heard}: already agreed upon, as the Studio's page holds it.
  let heard = piece.heard ? notesOf(piece.heard) : agreeing(notesOf(piece.slow), notesOf(piece.normal));
  const faint = piece.faint && notesOf(piece.faint);
  // The guitar network's notes, where the Studio takes them.
  const better = piece.ear && betterNotes(mode === 'fingerstyle' ? struckNotes(heard, piece.beats, faint) : pluckedLine(withoutEchoes(heard)), notesOf(piece.ear));
  if (better) heard = better;
  if (piece.bends) heard = withBends(heard, piece.bends);
  const bends = heard.filter((n) => n.b);
  const bent = (line) => line.map((n) => ({ ...n, b: bends.find((x) => x.midi === n.midi && Math.abs(x.start - n.start) < 0.2)?.b ?? 0 }));
  if (mode === 'single') {
    // What the grid of the editor leaves of the line, at the times it was heard.
    const quick = !!better, line = pickMelody(better ? heard : withoutEchoes(heard), 'single', { quick });
    return bent(quantize(line, { ...detectTempo(line), ticksPerBeat: quick ? 8 : 4, quick }));
  }
  const { beats, beatsPerBar } = piece;
  const origin = Math.max(0, beats.findIndex((b) => b >= piece.first - 0.05)) - beatsPerBar;
  const beat = beats[1] - beats[0];
  const at = (p) => (p < 0 ? beats[0] + p * beat : p >= beats.length - 1 ? beats.at(-1) + (p - beats.length + 1) * beat
    : beats[Math.floor(p)] + (p % 1) * (beats[Math.floor(p) + 1] - beats[Math.floor(p)]));
  if (mode === 'fingerstyle') {
    const mended = !better && piece.ear && mendedNotes(strummedNotes(heard, beats, faint, notesOf(piece.ear)), notesOf(piece.ear), [...heard, ...faint ?? []]);
    const { grid, ticksPerBeat } = better ? finestGrid(heard, beats, { origin, clean: false })
      : { grid: fingerstyle(mended || heard, beats, { origin, faint, clean: !mended }), ticksPerBeat: 4 };
    return bent(gripTab(grid).map((n) => ({ start: at(origin + n.t / ticksPerBeat), midi: midiOf(n.s, n.f), string: n.s })));
  }
  return bent(leadLine(withoutEchoes(heard), beats, { origin, solo: true }).map((n) => ({ start: at(origin + n.tick / 4), midi: n.midi })));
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

/**
 * As [compare], for notes struck together: each right note takes the nearest
 * written one of its pitch. [strings]: how many of them lie on the right one.
 */
export function compareChords(ref, line, slack = 0.15) {
  const free = new Set(line.keys()), missing = [];
  let strings = 0;
  ref.forEach(([start, midi, string], i) => {
    let best = -1;
    for (const j of free) {
      const off = Math.abs(line[j].start - start);
      if (line[j].midi === midi && off <= slack && (best < 0 || off < Math.abs(line[best].start - start))) best = j;
    }
    if (best < 0) { missing.push(i); return; }
    free.delete(best);
    if (string && line[best].string === string) strings++;
  });
  return { right: ref.length - missing.length, missing, extra: [...free], strings };
}

/** Of the right notes [ref] that are bent, how many the [line] bends as far, and how many it bends that are not: {all, right, extra}. */
export function compareBends(ref, line, slack = 0.15) {
  const free = new Set(line.filter((n) => n.b)), bent = ref.filter((r) => r[3]);
  let right = 0;
  for (const [start, midi, , b] of bent) {
    const n = [...free].find((x) => x.midi === midi && x.b === b && (start == null || Math.abs(x.start - start) <= slack));
    if (n) { free.delete(n); right++; }
  }
  return { all: bent.length, right, extra: free.size };
}

const option = (name) => { const k = process.argv.indexOf(name); return k > 0 ? process.argv[k + 1] : null; };

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const folder = process.argv[2];
  const before = option('--against') ? JSON.parse(readFileSync(option('--against'), 'utf8')) : {};
  const scores = {};
  for (const [mode, title] of [['lead', 'Melodie mit Begleitung'], ['single', 'Ein Instrument'], ['fingerstyle', 'Fingerstyle']]) {
    console.log(title);
    const shares = [];
    let sum = 0, count = 0;
    for (const file of readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) {
      const piece = JSON.parse(readFileSync(join(folder, file), 'utf8'));
      if ((mode === 'fingerstyle') !== !!piece.polyphonic) continue;
      // One instrument alone is not asked of a piece with a backing.
      if (mode === 'single' && piece.backing) continue;
      const line = written(piece, mode).filter((n) => n.start >= (piece.from ?? -Infinity) && n.start < (piece.to ?? Infinity));
      const { right, missing, extra, strings } = (piece.polyphonic ? compareChords : compare)(piece.ref, line);
      const f = (200 * right) / (piece.ref.length + line.length), key = `${mode} ${piece.id}`;
      scores[key] = Math.round(f * 10) / 10;
      const change = key in before ? scores[key] - before[key] : 0;
      sum += f; count++;
      let onString = '';
      if (piece.polyphonic && piece.ref[0].length > 2 && right) {
        const share = scores[`strings ${piece.id}`] = Math.round((1000 * strings) / right) / 10, was = before[`strings ${piece.id}`] ?? share;
        shares.push(share);
        onString = `  strings ${share.toFixed(1)}${share === was ? '' : ` (${share > was ? '+' : ''}${(share - was).toFixed(1)})`}`;
      }
      const bends = compareBends(piece.ref, line);
      if (bends.all) scores[`bends ${mode} ${piece.id}`] = Math.round((1000 * bends.right) / bends.all) / 10;
      if (bends.all || bends.extra) onString += `  bends ${bends.right}/${bends.all}, ${bends.extra} extra`;
      console.log(`  ${piece.id.padEnd(32)} ${String(right).padStart(3)}/${piece.ref.length} right, ${String(extra.length).padStart(2)} extra  ${f.toFixed(1)}${change ? ` (${change > 0 ? '+' : ''}${change.toFixed(1)}${change < 0 ? ' WORSE' : ''})` : ''}${onString}`);
      if (process.argv.includes('--misses')) {
        const time = (t) => (t == null ? '?' : t.toFixed(2));
        console.log(`      missing ${missing.map((k) => `${noteName(piece.ref[k][1])}@${time(piece.ref[k][0])}`).join(' ') || '–'}\n      extra   ${extra.map((k) => `${noteName(line[k].midi)}@${time(line[k].start)}`).join(' ') || '–'}`);
      }
    }
    if (count) console.log(`  mean ${(sum / count).toFixed(1)}${shares.length ? `, strings ${(shares.reduce((a, b) => a + b) / shares.length).toFixed(1)}` : ''}`);
  }
  if (option('--save')) writeFileSync(option('--save'), JSON.stringify(scores, null, 1));
}
