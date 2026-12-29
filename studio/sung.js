// The melody of a sung hook, written from the notes ROSVOT read in the voice
// (voice.js) and what Basic Pitch heard in it: put on the beat grid, the
// highest voice where a choir sings in two, sung legato, simplified, in the
// maqam, and read over again for its structure: phrases and rhythms that
// come again are written the same (structure.js).
import { hasBacking, inOnePiece, pluckedLine } from './transcribe.js';
import { simplify, inMaqam, polish, rhythms, structure } from './structure.js';

/** The highest voice of polyphonic notes [{start, duration, midi, amplitude}] (s):
 * overtones (an octave or more over a note sounding with it) and stray blips
 * far above the line go; then at each moment the highest note sounds. [struck]
 * tells of a note whether it was struck anew, or, over or under another one, by
 * itself: struck under one that only rings on, it takes the line over. */
export function skyline(notes, { step = 0.02, minAmp = 0.3, merge = 0.06, struck = null } = {}) {
  const ok = notes.filter((n) => (n.amplitude ?? 1) >= minAmp);
  const overtone = (n) => ok.some((m) => m !== n && (n.midi - m.midi) % 12 === 0 && n.midi - m.midi >= 12 && !struck?.(n, m)
    && m.start < n.start + n.duration && n.start < m.start + m.duration);
  const kept = ok.filter((n) => !overtone(n));
  // the line's register: the median pitch, weighted by duration
  const pitches = kept.flatMap((n) => Array(Math.max(1, Math.round(n.duration / step))).fill(n.midi)).sort((a, b) => a - b);
  const centre = pitches[Math.floor(pitches.length / 2)] ?? 60;
  const voice = kept.filter((n) => n.midi <= centre + 12);
  if (!voice.length) return [];
  const near = 0.1, onTop = struck ? voice.filter((n) => !voice.some((m) => m.midi > n.midi && Math.abs(m.start - n.start) < near)) : [];
  const ends = new Map(voice.map((n) => [n, Math.min(n.start + n.duration, ...onTop.filter((m) => m.midi < n.midi && m.start >= n.start + near && struck(m, n)).map((m) => m.start))]));
  const first = Math.min(...voice.map((n) => n.start)), end = Math.max(...voice.map((n) => n.start + n.duration));
  const out = [];
  for (let k = 0, t = first; t < end; k++, t = first + k * step) {
    let best = null;
    for (const n of voice) if (n.start <= t && t < ends.get(n) && (!best || n.midi > best.midi)) best = n;
    if (!best) continue;
    const last = out[out.length - 1];
    if (last && last.midi === best.midi && (last.of === best || !struck?.(best)) && t - (last.start + last.duration) <= merge) last.duration = t + step - last.start;
    else out.push({ start: t, duration: step, midi: best.midi, of: best });
  }
  return out.filter((n) => n.duration >= 0.08);
}

/** The beat position (fractional) of time [t] on [beats] (s), straight on past both ends. */
export function beatAt(beats, t) {
  if (beats.length < 2) return 0;
  let k = 0;
  while (k + 2 < beats.length && beats[k + 1] <= t) k++;
  return k + (t - beats[k]) / (beats[k + 1] - beats[k]);
}

/**
 * The melody sung: {notes: [{tick, midi, length}] from the hook's first
 * downbeat (beats[0]), groups: what was written alike}.
 * sung: [{start, end, midi}] (s) read by ROSVOT; heard: Basic Pitch's notes
 * in the voice [{start, duration, midi, amplitude}] (s), for the highest
 * voice; beats: the beat times from the hook's first downbeat; evidence:
 * what was heard on the grid (readMelody), to choose between versions.
 */
export function writeSung(sung, { heard = [], beats, key = null, bars, beatsPerBar = 4, ticksPerBeat = 4, evidence = null }) {
  const barTicks = beatsPerBar * ticksPerBeat, size = bars * barTicks;
  const tickOf = (t) => Math.round(beatAt(beats, t) * ticksPerBeat);
  let notes = sung.filter((n) => n.midi > 0).map((n) => {
    const tick = tickOf(n.start);
    return { tick, midi: n.midi, length: Math.max(1, tickOf(n.end) - tick) };
  });
  // Sung in more than one voice: the highest is the melody. Where the
  // highest voice heard lies a few semitones over the note read (not an
  // octave: that is an overtone) most of the note long, it is taken …
  const top = skyline(heard);
  const upper = new Set();
  notes = notes.map((n, i) => {
    const s = sung.filter((m) => m.midi > 0)[i], over = new Map();
    for (const k of top) {
      const o = Math.min(s.end, k.start + k.duration) - Math.max(s.start, k.start);
      if (o > 0) over.set(k.midi, (over.get(k.midi) ?? 0) + o);
    }
    const [p, o] = [...over].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (p != null && p - n.midi >= 3 && (p - n.midi) % 12 !== 0 && o >= 0.35 * (s.end - s.start)) {
      upper.add(i);
      return { ...n, midi: p };
    }
    return n;
  });
  // … and in such a bar a note far under the upper voice is the lower one.
  const lowest = new Map();
  notes.forEach((n, i) => {
    if (!upper.has(i)) return;
    const b = Math.floor(n.tick / barTicks);
    lowest.set(b, Math.min(lowest.get(b) ?? Infinity, n.midi));
  });
  notes = notes.filter((n, i) => {
    const u = lowest.get(Math.floor(n.tick / barTicks));
    return upper.has(i) || u == null || n.midi >= u - 5;
  });
  // On the grid, inside the hook, one note at a time.
  notes = notes.filter((n) => n.tick >= 0 && n.tick < size).sort((a, b) => a.tick - b.tick);
  notes = notes.filter((n, i) => !notes[i + 1] || notes[i + 1].tick !== n.tick);
  for (let i = 0; i < notes.length; i++) {
    const next = notes[i + 1]?.tick ?? size;
    notes[i].length = Math.max(1, Math.min(notes[i].length, next - notes[i].tick));
  }
  // Sung legato: a note lasts until the next one when the gap is under a beat.
  for (let i = 0; i + 1 < notes.length; i++) {
    const gap = notes[i + 1].tick - notes[i].tick - notes[i].length;
    if (gap > 0 && gap < ticksPerBeat) notes[i].length += gap;
  }
  const opts = { key, bars, beatsPerBar, ticksPerBeat };
  notes = simplify(notes, { ticksPerBeat, level: 1, repeats: true });
  if (key) notes = inMaqam(notes, key, { ticksPerBeat });
  const phrases = polish(notes, { ...opts, evidence });
  const locked = phrases.groups.flatMap((g) => g.bars.flatMap((b) => Array.from({ length: g.size }, (_, k) => b + k)));
  const rhythm = rhythms(phrases.notes, { ...opts, evidence, skip: locked });
  const st = structure(rhythm.notes, { ...opts, unify: 1 });
  return { notes: st.notes, phrases: phrases.groups, rhythms: rhythm.groups, units: st.units, size: st.size };
}

/**
 * The tune an instrument plays over a backing (a guitar reel with bass and
 * chords under it): [{tick, midi, length}] on the beat grid from beat
 * [origin] (a beat index, as beatAt counts) in [ticksPerBeat] steps.
 * notes: Basic Pitch's [{start, duration, midi, amplitude}] (s); beats: the
 * song's beat times. The backing lies below: notes under the tune's register
 * (a fifth under where the upper fifth of the notes lies) go, then at each
 * moment the highest note sounds (skyline). Onsets go to the nearest eighth,
 * and to a sixteenth only where two notes would share an eighth.
 * A tune that mostly runs quicker than eighths is written on sixteenths.
 * With [solo], where no backing is heard or it reaches above the tune, the line
 * is what the one instrument plucks (pluckedLine), however far it leaps, on
 * sixteenths.
 */
export function leadLine(notes, beats, { origin = 0, ticksPerBeat = 4, minAmp = 0.35, solo = false } = {}) {
  const plucked = solo ? pluckedLine(notes, { minAmp }) : [];
  const loud = notes.filter((n) => n.amplitude >= minAmp && n.duration >= 0.08).map((n) => n.midi).sort((a, b) => a - b);
  if (!loud.length) return [];
  const floor = loud[Math.floor(loud.length * 0.8)] - 7;
  const upper = notes.filter((n) => n.midi >= floor), top = skyline(upper, { minAmp, merge: 0.03 });
  // A note clearly struck, about as loud as its octave below, is no overtone, and one struck again no longer note.
  const struck = (n, m) => (m ? n.rise >= 6 && n.amplitude >= 0.8 * m.amplitude : n.rise >= 2);
  // The highest notes are the tune where the louder line plays most of them
  // too; many others among them are the backing, reaching above the tune.
  const strange = top.filter((n) => !plucked.some((m) => m.midi === n.midi && Math.abs(m.start - n.start) < 0.06)).length;
  const alone = plucked.length > 0 && (strange > 0.25 * top.length || !hasBacking(notes, plucked, { minAmp }));
  const line = inOnePiece(alone ? plucked : skyline(upper, { minAmp, merge: 0.03, struck }));
  const eighth = ticksPerBeat / 2, sixteenth = ticksPerBeat / 4;
  // Quick runs over a backing need sixteenths as well.
  const quick = line.filter((n, i) => i && beatAt(beats, n.start) - beatAt(beats, line[i - 1].start) < 0.38).length;
  const fine = alone || quick > 0.3 * line.length;
  const out = [];
  for (const n of line) {
    const p = beatAt(beats, n.start) - origin;
    let tick = (fine ? Math.round(p * 4) * sixteenth : Math.round(p * 2) * eighth) || 0;
    const last = out[out.length - 1];
    if (last && tick <= last.tick) {
      tick = Math.round(p * 4) * sixteenth;
      if (tick <= last.tick) continue;
    }
    if (tick < 0) continue;
    const end = Math.round((beatAt(beats, n.start + n.duration) - origin) * 4) * sixteenth;
    out.push({ tick, midi: n.midi, length: Math.max(sixteenth, end - tick) });
  }
  // Played legato: a note lasts to the next one when the gap is under a beat.
  for (let i = 0; i + 1 < out.length; i++) {
    const room = out[i + 1].tick - out[i].tick;
    if (out[i].length > room || room - out[i].length < ticksPerBeat) out[i].length = room;
  }
  return out;
}
