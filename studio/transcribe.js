// Yalla Studio: from detected notes to a playable guitar chart.
// Pure functions, no browser APIs, so they run under `node --test` too.

/** Open strings, 1 = high E … 6 = low E, as MIDI notes. */
export const OPEN_STRINGS = [64, 59, 55, 50, 45, 40];
export const MAX_FRET = 15;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const midiOf = (s, f) => OPEN_STRINGS[s - 1] + f;
export const noteName = (midi) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Keeps the melody from detected notes ({start, duration, midi, amplitude}):
 * drops what a guitar cannot play, overtones and ringing tails, and of notes
 * starting together keeps the highest, which carries the tune.
 */
export function melodyOf(notes, { together = 0.06 } = {}) {
  const sorted = mergeGlitches(withoutNoise(notes)).sort((a, b) => a.start - b.start);
  const clusters = [];
  for (const n of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && n.start - last[0].start <= together) last.push(n);
    else clusters.push([n]);
  }
  const melody = [];
  for (const cluster of clusters) {
    // Overtones: an octave, octave and fifth or two octaves over a note
    // that starts with them.
    const real = cluster.filter(
      (n) => !cluster.some((o) => o !== n && [12, 19, 24, 28, 31].includes(n.midi - o.midi)),
    );
    const previous = melody[melody.length - 1];
    // A string still ringing from the note before, heard again next to the
    // new note: the new one is the melody.
    const fresh = real.filter((n) => !(previous && n.midi === previous.midi &&
      n.start < previous.start + previous.duration + 0.1));
    const choice = fresh.length ? fresh : real.length ? real : cluster;
    const top = choice.reduce((a, b) => (b.midi > a.midi ? b : a));
    // The same note again without a pluck to be heard: the string ringing
    // on, swelling as strings do. It lengthens the note.
    if (previous && top.midi === previous.midi && top.attack != null && top.attack < PLUCK_DB) {
      previous.duration = Math.max(previous.duration, top.start + top.duration - previous.start);
      continue;
    }
    // A string still ringing, heard as a new note of the same pitch.
    const tail = previous && previous.midi === top.midi &&
      top.start < previous.start + previous.duration &&
      top.amplitude < previous.amplitude * 0.9;
    if (!tail) melody.push(top);
  }
  return withoutBoom(melody);
}

/**
 * How sharply the sound rises where a note starts, in dB: the loudest 15 ms
 * against the 50 ms before, at the sharpest moment near the start (the
 * detector may place it up to 80 ms late). Measured on the change from
 * sample to sample, where a pluck is loud and a string ringing is quiet.
 * A pluck rises by 7 dB or more; a string swelling as it rings, or a
 * phone turning its volume up, by 3 dB or less.
 */
export function onsetEnergy(samples, rate) {
  const hop = Math.round(rate * 0.005);
  const energy = new Float32Array(Math.floor(samples.length / hop));
  for (let f = 0; f < energy.length; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      const d = samples[i] - 0.97 * (i ? samples[i - 1] : 0);
      sum += d * d;
    }
    energy[f] = sum / hop + 1e-10;
  }
  return { energy, frame: 0.005 };
}
export const PLUCK_DB = 5;
export function withAttacks(notes, { energy, frame }) {
  return notes.map((n) => {
    const at = Math.round(n.start / frame);
    let attack = -Infinity;
    for (let j = Math.max(12, at - 16); j <= at + 8 && j + 3 <= energy.length; j++) {
      let before = 0;
      for (let k = j - 12; k < j - 2; k++) before += energy[k];
      const after = Math.max(energy[j], energy[j + 1], energy[j + 2]);
      attack = Math.max(attack, 10 * Math.log10(after / (before / 10)));
    }
    return { ...n, attack: Number.isFinite(attack) ? Math.round(attack * 10) / 10 : null };
  });
}

/**
 * One list of notes from two hearings of a recording: [slow], heard at half
 * speed, times notes more exactly and catches short ones, but also hears much
 * that is not there (overtones, the backing's chords); [normal] is surer of
 * its pitches. A slow note counts when the normal hearing has the same pitch
 * sounding then ([sure] or louder), or when it is very clear itself. What
 * only the normal hearing has is kept from [sure] on.
 */
export function agreeing(slow, normal, { sure = 0.35, clear = 0.6 } = {}) {
  const together = (a, b) => a.midi === b.midi && a.start < b.start + b.duration && b.start < a.start + a.duration;
  const loud = normal.filter((n) => n.amplitude >= sure);
  return [
    ...slow.filter((n) => n.amplitude >= clear || loud.some((m) => together(n, m))),
    ...loud.filter((m) => !slow.some((n) => together(n, m))),
  ].sort((a, b) => a.start - b.start || b.midi - a.midi);
}

/** Detected notes without what a guitar cannot play, its body booming, noise and hum. */
function withoutNoise(notes) {
  const lowest = OPEN_STRINGS[5], highest = OPEN_STRINGS[0] + MAX_FRET + 5;
  const playable = notes.filter((n) => n.midi >= lowest && n.midi <= highest && n.duration > 0.04);
  // The body booming after each pluck goes first: it can be louder than
  // the notes and would make them look like noise.
  const body = bodyPitch(playable);
  const voiced = playable.filter((n) => !boom(n, playable) &&
    !(body != null && Math.abs(n.midi - body) <= 1 && withPluck(n, playable, 0.35)));
  // Room noise, hum and sympathetic strings come out much quieter than
  // the notes played.
  const typical = median(voiced.map((n) => n.amplitude));
  return voiced.filter((n) => n.amplitude >= 0.68 * typical);
}

/** Overtones by semitones over the note they belong to. */
const OVERTONES = [12, 19, 24, 28, 31, 34, 36];

/**
 * [notes] with each pluck that was heard as two in one: a beginning too short
 * for a note of its own and, right where it ends, the same pitch going on
 * without a stronger attack.
 */
export function inOnePiece(notes) {
  const goesOn = (a, b) => a.midi === b.midi && a.duration <= 0.12 && b.start > a.start &&
    Math.abs(a.start + a.duration - b.start) <= 0.03 && (b.attack ?? 0) <= (a.attack ?? 0);
  const rests = new Set(), out = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    if (rests.has(n)) continue;
    const rest = notes.find((o) => goesOn(n, o));
    if (rest) rests.add(rest);
    out.push(rest ? { ...n, duration: rest.start + rest.duration - n.start, amplitude: Math.max(n.amplitude, rest.amplitude) } : n);
  }
  return out;
}

/**
 * The line one instrument plucks, from detected notes ({start, duration,
 * midi, amplitude}): what is struck counts, not what sounds, since strings
 * ring on under and over the next notes. Overtones clearly quieter than their
 * note go, and a note again right away, much quieter: the string ringing on; then the best path through the strokes, at most one per
 * [together] seconds: loud and high notes gain, leaps over a tone cost.
 */
export function pluckedLine(notes, { together = 0.09, minAmp = 0.35 } = {}) {
  const ok = notes.filter((n) => !notes.some((o) => o.midi === n.midi && o.start < n.start &&
    n.start < o.start + o.duration + 0.05 && n.amplitude < 0.75 * o.amplitude) &&
    n.amplitude >= minAmp && n.duration >= 0.05 &&
    n.midi >= OPEN_STRINGS[5] && n.midi <= OPEN_STRINGS[0] + MAX_FRET);
  // A pitch sounding on, heard anew just as another about as loud is struck:
  // the other is the stroke. Its octave, struck while it rings, is heard much
  // quieter, since the two share their overtones.
  const goesOn = (n) => ok.some((o) => o.midi === n.midi && o.start < n.start && Math.abs(o.start + o.duration - n.start) < 0.03);
  const ringing = new Set(ok.filter((n) => goesOn(n) && ok.some((o) => {
    const apart = Math.abs(o.start - n.start);
    return o.midi !== n.midi && !goesOn(o) && ((Math.abs(o.midi - n.midi) <= 12 && apart < 0.08 && o.amplitude >= 0.9 * n.amplitude) ||
      (o.midi - n.midi === 12 && apart < 0.15 && o.amplitude >= 0.5 * n.amplitude));
  })));
  const struck = ok.filter((n) => !ringing.has(n) && !ok.some((o) => OVERTONES.includes(n.midi - o.midi) && !ringing.has(o) &&
    o.start <= n.start + 0.05 && o.start + o.duration > n.start && n.amplitude < o.amplitude - 0.15))
    .sort((a, b) => a.start - b.start);
  // Per note: the best path ending there, and the note before on it.
  const paths = [];
  let end = -1, far = -1, next = 0;
  struck.forEach((n, i) => {
    const gain = n.amplitude - 0.3 + 0.02 * (n.midi - 60);
    // After a long rest the line goes on from the best one before it.
    for (; n.start - struck[next].start >= 4; next++) if (far < 0 || paths[next].value > paths[far].value) far = next;
    paths[i] = { value: gain + Math.max(0, paths[far]?.value ?? 0), before: paths[far]?.value > 0 ? far : -1 };
    for (let j = i - 1; j >= 0 && n.start - struck[j].start < 4; j--) {
      if (n.start - struck[j].start < together) continue;
      const value = paths[j].value + gain - 0.01 * Math.max(0, Math.abs(n.midi - struck[j].midi) - 2);
      if (value > paths[i].value) paths[i] = { value, before: j };
    }
    if (end < 0 || paths[i].value > paths[end].value) end = i;
  });
  const line = [];
  for (let i = end; i >= 0; i = paths[i].before) line.unshift(struck[i]);
  return line;
}

/**
 * Whether a backing (bass, chords) plays under [line]: then many loud notes
 * lie a sixth or more under it. Measured per note of the line: 1.2 in a reel
 * with backing, under 0.1 with one guitar alone.
 */
export function hasBacking(notes, line, { minAmp = 0.35 } = {}) {
  const own = new Set(line);
  let k = 0, under = 0;
  for (const n of notes.filter((x) => x.amplitude >= minAmp && x.duration >= 0.08 && !own.has(x)).sort((a, b) => a.start - b.start)) {
    while (k + 1 < line.length && line[k + 1].start <= n.start + 0.1) k++;
    if (line[k] && line[k].midi - n.midi >= 9) under++;
  }
  return under > 0.5 * line.length;
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/**
 * The guitar body booming (around A2), heard by a microphone as a low note
 * starting just after the pluck of a much higher one.
 */
const boom = (n, heard, { below = 9, after = 0.03, within = 0.2 } = {}) => heard.some((o) =>
  o.midi >= n.midi + below && n.start - o.start >= after && n.start - o.start < within);

/** A low note heard with or just after the pluck of a much higher one. */
const withPluck = (n, heard, within = 0.2) => heard.some((o) =>
  o.midi >= n.midi + 9 && n.start - o.start > -0.03 && n.start - o.start < within);

/**
 * The pitch the guitar body booms at, if a microphone heard it: the same low
 * note (give or take a semitone) with the plucks of many higher notes,
 * whichever note was played.
 */
export function bodyPitch(notes) {
  const counts = new Map();
  for (const n of notes) if (withPluck(n, notes)) counts.set(n.midi, (counts.get(n.midi) ?? 0) + 1);
  let pitch = null, most = 0;
  for (const m of counts.keys()) {
    const around = (counts.get(m - 1) ?? 0) + counts.get(m) + (counts.get(m + 1) ?? 0);
    if (around > most || (around === most && counts.get(m) > counts.get(pitch))) { most = around; pitch = m; }
  }
  return most >= 4 && most >= 0.15 * notes.length ? pitch : null;
}

/**
 * Drops low notes nobody played that are left beside one voice: open bass
 * strings ringing along, the detector hearing a note an octave low. They
 * lie far under the tune around them and are no louder than it; a low note
 * played on purpose is struck firmly.
 */
function withoutBoom(melody, { below = 9, window = 4 } = {}) {
  return melody.filter((n) => {
    const near = melody.filter((o) => o !== n && Math.abs(o.start - n.start) < window);
    if (near.length < 3 || n.midi > median(near.map((o) => o.midi)) - below) return true;
    return n.amplitude > 1.1 * median(near.map((o) => o.amplitude));
  });
}

/**
 * The melody of a whole song, with accompaniment and bass around it: the
 * one line through the detected notes that is loud, sits high, moves in
 * small steps and does not start under a melody note still ringing — a
 * best path (dynamic programming) over all notes, one note at a time.
 */
export function melodyTrack(notes, { gap = 0.08, window = 4 } = {}) {
  const lowest = OPEN_STRINGS[5], highest = OPEN_STRINGS[0] + MAX_FRET + 5;
  const playable = notes.filter((n) => n.midi >= lowest && n.midi <= highest && n.duration > 0.04);
  const loud = median(playable.map((n) => n.amplitude));
  const all = mergeGlitches(playable.filter((n) => n.amplitude >= 0.5 * loud))
    .sort((a, b) => a.start - b.start || b.midi - a.midi);
  if (!all.length) return [];
  // The melody's register: from a fourth below where the upper part of
  // the notes lies; notes far below it are likely bass and chords.
  const pitches = all.map((n) => n.midi).sort((a, b) => a - b);
  const floor = pitches[Math.floor(pitches.length * 0.75)] - 5;
  // Notes starting together with each note.
  const together = all.map((n, i) => {
    const out = [];
    for (let j = i - 1; j >= 0 && all[j].start > n.start - 0.06; j--) out.push(j);
    for (let j = i + 1; j < all.length && all[j].start < n.start + 0.06; j++) out.push(j);
    return out;
  });
  const overtone = (i, louder) => together[i].some((j) =>
    [12, 19, 24, 28].includes(all[i].midi - all[j].midi) && all[j].amplitude > all[i].amplitude * louder);
  const salience = all.map((n, i) => {
    const height = (n.midi - floor) / 12;
    const place = height < 0 ? Math.max(-1.2, height) * 0.9 : Math.min(0.5, height) * 0.2;
    // The tune is mostly the top voice; overtones above it do not count.
    const top = !together[i].some((j) => all[j].midi > n.midi && !overtone(j, 1));
    return n.amplitude / loud - 0.85 + place + 0.1 * Math.min(1, n.duration / 0.4) +
      (top ? 0.15 : 0) - (overtone(i, 1.5) ? 0.4 : 0);
  });
  const step = (a, b) => {
    const jump = Math.abs(b.midi - a.midi);
    let cost = 0.01 * jump + (jump > 9 ? 0.1 : 0) + (jump > 12 ? 0.3 : 0);
    // Struck while the melody note before still rings, and well below it:
    // accompaniment.
    if (b.start < a.start + a.duration - 0.05 && b.midi < a.midi - 4) cost += 0.35;
    // The same pitch again while it still rings: the string ringing on.
    if (b.midi === a.midi && b.start < a.start + a.duration && b.amplitude < a.amplitude * 0.9) cost += 0.5;
    return cost;
  };
  const best = new Array(all.length), from = new Array(all.length);
  let doneBest = 0, doneArg = -1, done = 0; // best path among notes outside the window
  for (let i = 0; i < all.length; i++) {
    const b = all[i];
    while (done < i && all[done].start < b.start - window) {
      if (best[done] > doneBest) { doneBest = best[done]; doneArg = done; }
      done++;
    }
    let value = doneBest, arg = doneArg;
    for (let j = done; j < i; j++) {
      if (all[j].start > b.start - gap) break;
      const v = best[j] - step(all[j], b);
      if (v > value) { value = v; arg = j; }
    }
    best[i] = salience[i] + value;
    from[i] = arg;
  }
  let i = best.indexOf(Math.max(...best));
  const melody = [];
  for (; i >= 0; i = from[i]) melody.push(all[i]);
  melody.reverse();
  // Accompaniment the path took in the melody's rests lies far below the
  // tune around it.
  return melody.filter((n) => {
    const around = melody.filter((o) => o !== n && Math.abs(o.start - n.start) < window).map((o) => o.midi);
    return around.length < 3 || n.midi > median(around) - 10;
  });
}

/**
 * A pluck often starts a little off pitch and settles a moment later; the
 * detector then hears a short note and the real one right after. Those
 * become one note, starting with the pluck. The first is quieter: two notes
 * about as loud are two notes, played fast.
 */
function mergeGlitches(notes) {
  const sorted = notes.map((n) => ({ ...n })).sort((a, b) => a.start - b.start);
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i];
    const next = sorted.slice(i + 1).find((m) => m.start > n.start + 0.03 && m.start - n.start < 0.25 &&
      Math.abs(m.midi - n.midi) <= 1 && m.duration > n.duration && n.amplitude < 0.8 * m.amplitude);
    if (n.duration < 0.2 && next) {
      next.duration += next.start - n.start;
      next.start = n.start;
      next.amplitude = Math.max(next.amplitude, n.amplitude);
      continue;
    }
    out.push(n);
  }
  return out;
}

/**
 * Finds the tempo: for every tempo from 50 to 200 BPM, how well all note
 * starts sit on its grid of eighth notes (weighted by loudness, as a
 * circular mean, so stray notes and a player's small wobbles count little).
 * The slowest tempo that fits about as well as the best is taken, since
 * every faster multiple fits too; then it is folded into 70–140 BPM.
 * A tempo [heard] in the sound itself (tempoOf) is taken instead where the
 * notes sit on its eighths or sixteenths about as well.
 * Returns {bpm, offset}: the time of the first note, on the grid.
 */
export function detectTempo(melody, { ticksPerBeat = 4, heard = null } = {}) {
  const starts = melody.map((n) => n.start);
  if (starts.length < 3) return { bpm: 90, offset: starts[0] ?? 0 };
  const weights = melody.map((n) => n.amplitude ?? 1);
  const total = weights.reduce((a, b) => a + b);
  const fit = (bpm, parts = 2) => {
    const grid = 60 / bpm / parts;
    let re = 0, im = 0;
    starts.forEach((t, i) => {
      const angle = (2 * Math.PI * t) / grid;
      re += weights[i] * Math.cos(angle);
      im += weights[i] * Math.sin(angle);
    });
    return Math.hypot(re, im) / total;
  };
  const scores = [];
  for (let bpm = 50; bpm <= 200; bpm += 0.25) scores.push({ bpm, score: fit(bpm) });
  const best = Math.max(...scores.map((s) => s.score));
  // Local peaks close to the best; the slowest of them.
  const peaks = scores.filter((s, i) =>
    s.score >= 0.85 * best &&
    (i === 0 || s.score >= scores[i - 1].score) &&
    (i === scores.length - 1 || s.score >= scores[i + 1].score));
  let bpm = peaks[0].bpm;
  while (bpm < 70) bpm *= 2;
  while (bpm > 140) bpm /= 2;
  if (heard && Math.abs(heard / bpm - 1) > 0.04) {
    // Within 2 % of each: neither is exact yet.
    const closest = (near) => {
      let best = { bpm: near, score: 0 };
      for (let b = near * 0.98; b <= near * 1.02; b *= 1.0007) {
        const score = Math.max(fit(b), fit(b, 4));
        if (score > best.score) best = { bpm: b, score };
      }
      return best;
    };
    const other = closest(heard);
    if (other.score >= 0.9 * closest(bpm).score) bpm = other.bpm;
  }
  const beat = 60 / bpm;

  // Fit grid and start note by note (least squares over the notes so far),
  // each placed with the grid found before it: a small error in the first
  // guess cannot add up over the song. Notes far off the grid (a late
  // detection, a grace note) are left out of the fit.
  let tick = beat / ticksPerBeat, offset = starts[0];
  const xs = [0], ys = [starts[0]];
  for (let i = 1; i < starts.length; i++) {
    const k = Math.round((starts[i] - offset) / tick);
    if (Math.abs(starts[i] - offset - k * tick) > 0.3 * tick && xs.length >= 4) continue;
    xs.push(k);
    ys.push(starts[i]);
    const n = xs.length;
    const mk = xs.reduce((a, b) => a + b) / n, mt = ys.reduce((a, b) => a + b) / n;
    let sxy = 0, sxx = 0;
    xs.forEach((x, j) => { sxy += (x - mk) * (ys[j] - mt); sxx += (x - mk) ** 2; });
    if (sxx > 0 && n >= 4) {
      tick = sxy / sxx;
      offset = mt - tick * mk;
    }
  }
  // Then all notes again on the grid found, a few times over.
  for (let round = 0; round < 3; round++) {
    const fx = [], fy = [];
    starts.forEach((t) => {
      const k = Math.round((t - offset) / tick);
      if (Math.abs(t - offset - k * tick) <= 0.25 * tick) { fx.push(k); fy.push(t); }
    });
    const n = fx.length;
    if (n < 4) break;
    const mk = fx.reduce((a, b) => a + b) / n, mt = fy.reduce((a, b) => a + b) / n;
    let sxy = 0, sxx = 0;
    fx.forEach((x, j) => { sxy += (x - mk) * (fy[j] - mt); sxx += (x - mk) ** 2; });
    if (sxx > 0) { tick = sxy / sxx; offset = mt - tick * mk; }
  }
  // With many notes off the grid (a busy recording) the fit can drift; the
  // tempo that best fits all notes at once then wins.
  let fine = bpm, fineScore = -1;
  for (let b = bpm - 1.5; b <= bpm + 1.5; b += 0.05) {
    const score = fit(b);
    if (score > fineScore) { fineScore = score; fine = b; }
  }
  const fitted = 60 / (tick * ticksPerBeat);
  if (fit(fitted) < fineScore - 0.05) {
    tick = 60 / fine / ticksPerBeat;
    // The grid's phase: the circular mean of the starts.
    let re = 0, im = 0;
    starts.forEach((t, i) => {
      re += weights[i] * Math.cos((2 * Math.PI * t) / tick);
      im += weights[i] * Math.sin((2 * Math.PI * t) / tick);
    });
    offset = (Math.atan2(im, re) / (2 * Math.PI)) * tick;
  }
  // The first note starts the song: the grid's origin is moved onto it.
  const first = Math.round((starts[0] - offset) / tick);
  offset += first * tick;
  return { bpm: Math.round((60 / (tick * ticksPerBeat)) * 10) / 10, offset };
}

/**
 * Puts the melody on the tick grid: {tick, length} per note, lengths
 * reaching the next note unless it starts much later. [quick]: on sixteenths
 * all the same, but two notes sharing one stand a finer step apart.
 */
export function quantize(melody, { bpm, offset, ticksPerBeat = 4, quick = false }) {
  const tick = 60 / bpm / ticksPerBeat, step = quick ? ticksPerBeat / 4 : 1;
  const out = [];
  for (const n of melody) {
    // Attacks are heard a little late rather than early: round towards the
    // earlier step a bit more readily.
    let t = Math.max(0, Math.round((n.start - offset) / tick / step - 0.12) * step);
    const last = out[out.length - 1];
    // The one nearer to it stands on the sixteenth, the other a step before or after.
    if (step > 1 && last && last.midi !== n.midi && last.tick >= t && last.tick < t + step) {
      const off = (m) => Math.abs(m.start - offset - t * tick);
      if (off(n) < off(last) && t > 0 && last.tick === t && (out[out.length - 2]?.tick ?? -1) < t - 1) last.tick = t - 1;
      else t = last.tick + 1;
    }
    const note = { tick: t, start: n.start, midi: n.midi, length: Math.max(1, Math.round(n.duration / tick)), amplitude: n.amplitude, duration: n.duration };
    // One note per step: a grace note just before the note it leads to
    // gives way to it.
    if (last && last.tick === t) {
      if (n.duration > last.duration * 1.5) out[out.length - 1] = note;
      continue;
    }
    out.push(note);
  }
  for (let i = 0; i < out.length - 1; i++) {
    const room = out[i + 1].tick - out[i].tick;
    // Guitar notes ring on: close small gaps, keep real rests.
    out[i].length = room - out[i].length <= 2 * ticksPerBeat ? room : Math.min(out[i].length, room);
  }
  return out;
}

/** How loud [hz] sounds in [count] samples from [from]. */
export function loudness(samples, from, count, hz, rate) {
  const w = (2 * Math.PI * hz) / rate, c = 2 * Math.cos(w);
  let a = 0, b = 0;
  for (let i = 0; i < count; i++) {
    const v = (samples[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count));
    const next = v + c * a - b;
    b = a;
    a = next;
  }
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) / count;
}

/**
 * The notes with their {rise}: by how many dB the pitch itself gets louder
 * where the note starts, over its first four overtones. A string struck
 * again rises; one ringing on under another string's stroke does not.
 */
export function withRises(notes, samples, rate) {
  const count = Math.round(0.08 * rate), gap = 0.02;
  const middle = (a) => (a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : 0);
  return notes.map((n) => {
    const pitch = 440 * 2 ** ((n.midi - 69) / 12);
    // The detector may place a start some 50 ms off.
    const rises = [-0.05, -0.025, 0, 0.025, 0.05].map((off) => {
      const start = n.start + off, all = [];
      for (let h = 1; h <= 4 && pitch * h < 5000; h++) {
        const after = loudness(samples, Math.round((start + gap) * rate), count, pitch * h, rate);
        const before = loudness(samples, Math.round((start - gap) * rate) - count, count, pitch * h, rate);
        all.push(20 * Math.log10((after + 2e-5) / (before + 2e-5)));
      }
      return middle(all.sort((a, b) => a - b));
    });
    return { ...n, rise: Math.max(...rises) };
  });
}

/**
 * Without what neither gets louder where it starts nor is plucked there
 * (withRises, withAttacks): a string or the backing ringing on, for a melody.
 */
export function withoutEchoes(notes) {
  return notes.filter((n) => !(n.rise < 1 && n.attack < PLUCK_DB));
}

/** Every string and fret, up to [highest], that plays [midi]. */
export function positions(midi, highest = MAX_FRET) {
  const out = [];
  for (let s = 1; s <= 6; s++) {
    const f = midi - OPEN_STRINGS[s - 1];
    if (f >= 0 && f <= highest) out.push({ s, f });
  }
  return out;
}

/**
 * Chooses string and fret for every pitch so the hand moves least:
 * a shortest path over all positions (Viterbi). Open strings are free
 * for the hand; high frets and big string skips cost a little.
 */
export function assignTab(midis) {
  const options = midis.map((m) => {
    const p = positions(m);
    // Out of range: transpose into it by octaves.
    return p.length ? p : positions(m < OPEN_STRINGS[5] ? m + 12 * Math.ceil((OPEN_STRINGS[5] - m) / 12) : m - 12 * Math.ceil((m - OPEN_STRINGS[0] - MAX_FRET) / 12));
  });
  const own = (o) => 0.04 * o.f + (o.f > 12 ? 0.5 : 0);
  const move = (a, b) => {
    if (a.f === 0 || b.f === 0) return 0.3 * Math.abs(a.s - b.s) / 2;
    const reach = Math.abs(a.f - b.f);
    return (reach <= 3 ? reach * 0.2 : 1 + reach * 0.4) + 0.15 * Math.abs(a.s - b.s);
  };
  let cost = options[0].map(own);
  const back = [];
  for (let i = 1; i < options.length; i++) {
    const next = [], from = [];
    for (const b of options[i]) {
      let best = Infinity, arg = 0;
      options[i - 1].forEach((a, j) => {
        const c = cost[j] + move(a, b);
        if (c < best) { best = c; arg = j; }
      });
      next.push(best + own(b));
      from.push(arg);
    }
    back.push(from);
    cost = next;
  }
  let j = cost.indexOf(Math.min(...cost));
  const out = new Array(options.length);
  for (let i = options.length - 1; i >= 0; i--) {
    out[i] = options[i][j];
    if (i > 0) j = back[i - 1][j];
  }
  return out;
}

/** What one shift costs: more than every other preference of a song together. */
const SHIFT_COST = 1e6;
/** A shift with the pinky counts as two and a half shifts: it is only taken
 * where every other way needs at least three shifts instead. */
const PINKY_SHIFT_COST = 2.5e6;
/** Which finger slides at a shift, after the count: 1, else 3, else 2. */
const SLIDE_COST = [0, 0, 60, 30];
/** Per fret the hand moves at a shift: short slides, not jumps. */
const FRET_COST = 10;
/** A shift straight after another one. */
const AGAIN_COST = 5;
/** Moving a note to another string, so that the tab changes only for a reason. */
const RETAB_COST = 0.1;
/** Per note and fret of the hand's position: lower positions. */
const POSITION_COST = 0.05;

/**
 * One finger per fret, as in the app: the hand sits with the index at fret
 * p and fingers 1–4 over frets p … p+3. Rooney's rules, in this order:
 * 1. Every shift (position change) is made with the same finger: the finger
 *    that plays the note before it slides to the next note. So the hand
 *    moves exactly as far as the melody.
 * 2. As few shifts as possible.
 * 3. The sliding finger is the index (1), else the ring finger (3), else the
 *    middle finger (2). The pinky (4) only when nothing else works: a pinky
 *    shift counts as two and a half shifts.
 * After that: short slides rather than jumps, not straight after another
 * shift, lower positions; a note changes its string only for one of these.
 * Notes on open strings leave the hand where it is.
 *
 * [options] holds, for every note, the {s, f, cost} it can be played with;
 * returns the chosen {s, f, finger} per note.
 */
function fingerPath(options) {
  // A state is the hand's position p, the finger k of the last fretted note
  // and whether it just shifted: key (p * 5 + k) * 2 + shifted; -1 before
  // the first fretted note.
  let cost = new Map([[-1, 0]]);
  const back = [];
  for (const choices of options) {
    const next = new Map(), from = new Map();
    const put = (key, c, how) => {
      if (!(c < (next.get(key) ?? Infinity))) return;
      next.set(key, c);
      from.set(key, how);
    };
    for (const [key, c] of cost) {
      choices.forEach((o, j) => {
        if (o.f === 0) return put(key, c + o.cost, { key, j, finger: 0 });
        for (let k = 1; k <= 4; k++) {
          const p = o.f - k + 1;
          if (p < 1) break;
          const own = c + o.cost + p * POSITION_COST;
          const to = (p * 5 + k) * 2;
          if (key < 0) { put(to, own, { key, j, finger: k }); continue; }
          const q = Math.floor(key / 10), last = Math.floor(key / 2) % 5, shifted = key % 2;
          if (p === q) { put(to, own, { key, j, finger: k }); continue; }
          // Rule 1: the same finger slides along.
          if (k !== last) continue;
          const shift = (k === 4 ? PINKY_SHIFT_COST : SHIFT_COST + SLIDE_COST[k]) + FRET_COST * Math.abs(p - q) + (shifted ? AGAIN_COST : 0);
          put(to + 1, own + shift, { key, j, finger: k });
        }
      });
    }
    back.push(from);
    cost = next;
  }
  let key = null;
  for (const [k, c] of cost) if (key === null || c < cost.get(key)) key = k;
  const out = new Array(options.length);
  for (let i = options.length - 1; i >= 0; i--) {
    const how = back[i].get(key);
    out[i] = { s: options[i][how.j].s, f: options[i][how.j].f, finger: how.finger };
    key = how.key;
  }
  return out;
}

/**
 * The finger for every fret of a melody whose tab stays as it is, by the
 * rules of fingerPath. The app has the same rule (assignFingers in
 * lib/features/game/data/fingering.dart).
 */
export function assignFingers(frets) {
  return fingerPath(frets.map((f) => [{ s: 0, f, cost: 0 }])).map((n) => n.finger);
}

/**
 * String, fret and finger for every note {s, f}: as assignFingers, but a note
 * may move to another string with the same pitch when that saves a shift or
 * a pinky shift or makes the shifts shorter (G: 1st string 3rd fret or 2nd
 * string 8th fret). Notes with a tick {t} struck together keep their strings.
 */
export function fingerTab(notes) {
  // Notes struck together (a chord in the tune) keep their strings.
  const together = new Set();
  notes.forEach((n, i) => { if (n.t != null && notes.some((m, j) => j !== i && m.t === n.t)) together.add(i); });
  return fingerPath(notes.map((n, i) => {
    const own = [{ s: n.s, f: n.f, cost: 0 }];
    if (together.has(i)) return own;
    for (const o of positions(midiOf(n.s, n.f))) if (o.s !== n.s) own.push({ ...o, cost: RETAB_COST });
    return own;
  }));
}

/**
 * The melody by recognition mode: 'single' for one voice alone (a guitar
 * playing the tune), 'song' for a tune within accompaniment, 'all' keeps
 * every note. [quick]: heard so well that notes 45 ms apart are two, not one.
 */
export function pickMelody(detected, mode = 'single', { quick = false } = {}) {
  if (mode === 'song') return melodyTrack(detected);
  if (mode === 'all') return [...detected].sort((a, b) => a.start - b.start);
  // A path through the strokes; quiet recordings, too faint for it, the older way.
  const line = pluckedLine(mergeGlitches(withoutNoise(detected)), quick ? { together: 0.045 } : {});
  // The same note again without a pluck to be heard is the string ringing on,
  // where the notes around it have one (five of the six nearest). In dense
  // music no pluck stands out: there it says nothing.
  const changes = line.filter((n, i) => n.attack != null && line[i - 1]?.midi !== n.midi);
  const plucksHeard = (n) => [...changes].sort((a, b) => Math.abs(a.start - n.start) - Math.abs(b.start - n.start))
    .slice(0, 6).filter((o) => o.attack < PLUCK_DB).length <= 1;
  const struck = [];
  for (const n of line) {
    const last = struck[struck.length - 1];
    if (last?.midi === n.midi && n.attack != null && n.attack < PLUCK_DB && plucksHeard(n)) {
      last.duration = Math.max(last.duration, n.start + n.duration - last.start);
    } else struck.push({ ...n });
  }
  const older = melodyOf(detected);
  return struck.length >= 0.5 * older.length ? struck : older;
}

/**
 * Makes a gridded melody ({tick, midi, length}) easier to play.
 * Level 1 drops ornaments: a lone note of one step that leads straight
 * into a longer note close by (a grace note), leaving runs alone. Level 2 also drops every note followed within less than an eighth, a note
 * jumping away and straight back (more than a fifth both ways), and plays
 * repeated notes as one long note. The note before takes up the time.
 */
export function simplify(grid, level = 0, { ticksPerBeat = 4 } = {}) {
  let out = grid.map((n) => ({ ...n }));
  if (level <= 0 || out.length < 2) return out;
  const step = Math.max(1, Math.round(ticksPerBeat / 4));
  const drop = (keep) => {
    const kept = [];
    out.forEach((n, i) => {
      if (keep(n, i, kept[kept.length - 1])) kept.push(n);
      else if (kept.length) {
        const before = kept[kept.length - 1];
        // The note before rings on through the dropped one.
        if (before.tick + before.length >= n.tick) before.length = n.tick + n.length - before.tick;
      }
    });
    out = kept;
  };
  drop((n, i, before) => {
    const next = out[i + 1];
    const ornament = n.length <= step && next && next.tick - n.tick <= step && next.length >= 2 * n.length &&
      Math.abs(next.midi - n.midi) <= 3 && !(before && before.length <= step);
    return !ornament;
  });
  if (level >= 2) {
    const eighth = Math.max(1, Math.round(ticksPerBeat / 2));
    drop((n, i) => i === 0 || i === out.length - 1 || out[i + 1].tick - n.tick >= eighth);
    drop((n, i, before) => {
      const next = out[i + 1];
      return !(before && next && Math.abs(n.midi - before.midi) > 7 && Math.abs(n.midi - next.midi) > 7 &&
        Math.abs(next.midi - before.midi) <= 7);
    });
    drop((n, i, before) => !(before && before.midi === n.midi && before.tick + before.length >= n.tick));
  }
  return out;
}

const LOW = OPEN_STRINGS[5], HIGH = OPEN_STRINGS[0] + MAX_FRET;

/**
 * Shifts by [semitones], then moves any note the guitar cannot play by
 * octaves into its range.
 */
export function transpose(grid, semitones = 0) {
  return grid.map((n) => {
    let midi = n.midi + semitones;
    while (midi < LOW) midi += 12;
    while (midi > HIGH) midi -= 12;
    return { ...n, midi };
  });
}

/**
 * The whole way from detected notes to chart notes {t, s, f, d, finger}:
 * mode as in pickMelody, simplify level 0–2, transpose in semitones;
 * [melody], a melody already read on the grid, is taken for mode 'song'.
 */
export function chartNotes(detected, { bpm, offset, ticksPerBeat = 4, mode = 'single', simplify: level = 0, transpose: shift = 0, melody: read = null, quick = false }) {
  // A melody read already on the grid (melody.js) stands for 'song'.
  const gridded = read && mode === 'song' ? read.map((n) => ({ ...n })) : quantize(pickMelody(detected, mode, { quick }), { bpm, offset, ticksPerBeat, quick });
  const grid = transpose(simplify(gridded, level, { ticksPerBeat }), shift);
  if (!grid.length) return [];
  const tab = fingerTab(assignTab(grid.map((n) => n.midi)));
  return grid.map((n, i) => ({ t: n.tick, s: tab[i].s, f: tab[i].f, d: n.length, finger: tab[i].finger }));
}

// ---------------------------------------------------------------- chords

/** Chord types by suffix; the same table is in the app's chord_symbol.dart. */
export const CHORD_QUALITIES = {
  '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  6: [0, 4, 7, 9], m6: [0, 3, 7, 9], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7],
  sus4: [0, 5, 7], add9: [0, 4, 7, 14], 9: [0, 4, 7, 10, 14], 5: [0, 7],
};
export const ROOT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitchOf = (letter, accidental) => (LETTERS[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) + 12) % 12;

/** Reads `Dm`, `A7`, `C/E` … into {root, quality, intervals, bass}, or null. */
export function parseChord(name) {
  const m = /^([A-G])([#b]?)([a-z0-9]*)(?:\/([A-G])([#b]?))?$/.exec((name ?? '').trim());
  if (!m || !Object.hasOwn(CHORD_QUALITIES, m[3])) return null;
  const root = pitchOf(m[1], m[2]);
  const bass = m[4] ? pitchOf(m[4], m[5]) : null;
  return { root, quality: m[3], intervals: CHORD_QUALITIES[m[3]], bass: bass === root ? null : bass };
}

/** The name of a chord from its parts. */
export const chordName = (root, quality, bass = null) =>
  ROOT_NAMES[root] + quality + (bass == null || bass === root ? '' : '/' + ROOT_NAMES[bass]);

/** A chord name moved by [semitones]: `Dm` +2 → `Em`, `C/E` −1 → `B/Eb`. */
export function transposeChord(name, semitones) {
  const c = parseChord(name);
  if (!c) return name;
  const move = (pc) => (((pc + semitones) % 12) + 12) % 12;
  return chordName(move(c.root), c.quality, c.bass == null ? null : move(c.bass));
}

/** The pitch classes of a chord. */
export const chordTones = (c) => [...new Set(c.intervals.map((i) => (c.root + i) % 12))];

const KEY_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KEY_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * The key of chart notes ({t, s, f, d}) by the Krumhansl profiles: {tonic, minor},
 * tonic as pitch class 0 = C … 11 = B. As in the app, the last note counts
 * twice: melodies come to rest on their tonic.
 */
export function findKey(notes) {
  const weight = new Array(12).fill(0);
  for (const n of notes) weight[midiOf(n.s, n.f) % 12] += n.d;
  if (notes.length && notes.every((n) => n.t != null)) {
    const last = notes.reduce((a, b) => (b.t + b.d > a.t + a.d ? b : a));
    weight[midiOf(last.s, last.f) % 12] += last.d;
  }
  let key = { tonic: 0, minor: false }, bestKey = -Infinity;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const profile = minor ? KEY_MINOR : KEY_MAJOR;
      let s = 0;
      for (let p = 0; p < 12; p++) s += weight[p] * profile[(p - tonic + 12) % 12];
      if (s > bestKey) { bestKey = s; key = { tonic, minor }; }
    }
  }
  return key;
}

/**
 * The maqamat a fretted guitar can play: their scales in semitones from the
 * tonic. Maqamat with quarter tones (Rast, Bayati, Saba, Sikah) cannot sound
 * on frets; a guitar plays them bent or as their nearest relative here
 * (Bayati as Kurd or Nahawand, Rast as Ajam), and so they are found as that.
 * Nahawand may raise its seventh going up to the tonic, as in harmonic minor.
 */
export const MAQAMS = {
  ajam: { name: 'Ajam', scale: [0, 2, 4, 5, 7, 9, 11], minor: false },
  nahawand: { name: 'Nahawand', scale: [0, 2, 3, 5, 7, 8, 10], also: [11], minor: true },
  kurd: { name: 'Kurd', scale: [0, 1, 3, 5, 7, 8, 10], minor: true },
  hijaz: { name: 'Hijaz', scale: [0, 1, 4, 5, 7, 8, 10], minor: false },
};

/**
 * The maqam of chart notes ({t, s, f, d}): {tonic, maqam, name}, tonic as
 * pitch class 0 = C … 11 = B, maqam a key of [MAQAMS], name as in `D Nahawand`.
 * The scale that holds the melody wins, notes outside it count against it;
 * of scales with the same notes (C Ajam, A Nahawand, E Kurd) the one whose
 * tonic the melody stays on and comes to rest on: an Arabic melody ends on
 * its tonic (qarar).
 */
export function findMaqam(notes, { ticksPerBeat = 4, beatsPerBar = 4 } = {}) {
  const weight = new Array(12).fill(0);
  for (const n of notes) weight[midiOf(n.s, n.f) % 12] += n.d;
  const total = weight.reduce((a, b) => a + b, 0);
  // The note the melody comes to rest on: the longest of its last bar, the
  // later one of equal length, so that a short stray note
  // heard at the end does not decide.
  let final = null;
  if (notes.length && notes.every((n) => n.t != null)) {
    const end = Math.max(...notes.map((n) => n.t + n.d));
    const rest = notes.filter((n) => n.t + n.d > end - ticksPerBeat * beatsPerBar)
      .reduce((a, b) => (b.d > a.d || (b.d === a.d && b.t > a.t) ? b : a));
    final = midiOf(rest.s, rest.f) % 12;
  }
  let best = { tonic: 0, maqam: 'ajam' }, bestScore = -Infinity;
  for (const [maqam, m] of Object.entries(MAQAMS)) {
    for (let tonic = 0; tonic < 12; tonic++) {
      let s = 0;
      for (let p = 0; p < 12; p++) {
        const step = (p - tonic + 12) % 12;
        if (m.scale.includes(step)) s += weight[p];
        else if (!m.also?.includes(step)) s -= 2 * weight[p];
      }
      s += 0.5 * weight[tonic] + 0.25 * weight[(tonic + 7) % 12];
      if (tonic === final) s += 0.2 * total;
      if (s > bestScore) { bestScore = s; best = { tonic, maqam }; }
    }
  }
  return { ...best, name: ROOT_NAMES[best.tonic] + ' ' + MAQAMS[best.maqam].name };
}

/**
 * Suggests chords for a melody: its maqam by [findMaqam], then per bar the
 * triad of the maqam's scale that holds most of the melody, staying on the
 * chord before when that fits as well. Triads without a perfect fifth are
 * left out; Nahawand also gets its major dominant (A in D Nahawand). Same
 * chords in a row become one. Returns [{t, d, name}].
 */
export function suggestChords(notes, { ticksPerBeat = 4, beatsPerBar = 4 } = {}) {
  if (!notes.length) return [];
  const pc = (n) => midiOf(n.s, n.f) % 12;
  const found = findMaqam(notes, { ticksPerBeat, beatsPerBar });
  const maqam = MAQAMS[found.maqam];
  const scale = maqam.scale;
  const candidates = [];
  for (let d = 0; d < 7; d++) {
    if ((scale[(d + 4) % 7] - scale[d] + 12) % 12 !== 7) continue; // no diminished or augmented
    candidates.push({ root: (found.tonic + scale[d]) % 12, minor: (scale[(d + 2) % 7] - scale[d] + 12) % 12 === 3 });
  }
  if (maqam.also?.includes(11)) candidates.push({ root: (found.tonic + 7) % 12, minor: false });
  const tones = (c) => [c.root, (c.root + (c.minor ? 3 : 4)) % 12, (c.root + 7) % 12];
  const bar = ticksPerBeat * beatsPerBar;
  const end = Math.max(...notes.map((n) => n.t + n.d));
  const chords = [];
  let previous = { root: found.tonic, minor: maqam.minor };
  for (let from = 0; from < end; from += bar) {
    const w = new Array(12).fill(0);
    for (const n of notes) {
      const overlap = Math.min(from + bar, n.t + n.d) - Math.max(from, n.t);
      if (overlap > 0) w[pc(n)] += overlap;
    }
    const total = w.reduce((a, b) => a + b);
    if (total > 0) {
      const score = (c) => {
        const t = tones(c);
        let s = 0;
        for (let p = 0; p < 12; p++) s += t.includes(p) ? w[p] : -0.5 * w[p];
        if (c.root === previous.root && c.minor === previous.minor) s += 0.15 * total;
        if (c.root === found.tonic) s += 0.05 * total;
        return s;
      };
      previous = candidates.reduce((a, b) => (score(b) > score(a) ? b : a));
    }
    const name = chordName(previous.root, previous.minor ? 'm' : '');
    const last = chords[chords.length - 1];
    if (last && last.name === name) last.d += bar;
    else chords.push({ t: from, d: bar, name });
  }
  return chords;
}

/** How the app's backing can play a song, the `backing` object of a
 * `yalla-song/1` file: which guitars, which Arabic rhythm the strumming and
 * the darbuka follow, and whether the darbuka plays. The first of each is
 * the default. */
export const BACKING_GUITARS = {
  both: 'Strumming + Arpeggio', strum: 'Nur Strumming', arpeggio: 'Nur Arpeggio', off: 'Keine Gitarren',
};
export const BACKING_RHYTHMS = {
  auto: 'Passend zum Takt (4/4 Maqsum, 10/8 Sama’i)', maqsum: 'Maqsum', baladi: 'Baladi', saidi: 'Saidi', wahda: 'Wahda', samai: 'Sama’i (10/8)',
};
export const DEFAULT_BACKING = Object.freeze({ guitar: 'both', rhythm: 'auto', darbuka: true });

/** A song's backing with every field filled in; throws on an unknown one. */
export function backingOf(raw) {
  if (raw == null) return { ...DEFAULT_BACKING };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Ungültige Begleitung: ' + JSON.stringify(raw));
  const backing = { ...DEFAULT_BACKING, ...raw };
  if (!(backing.guitar in BACKING_GUITARS) || !(backing.rhythm in BACKING_RHYTHMS) || typeof backing.darbuka !== 'boolean') {
    throw new Error('Ungültige Begleitung: ' + JSON.stringify(raw));
  }
  return { guitar: backing.guitar, rhythm: backing.rhythm, darbuka: backing.darbuka };
}

/** A chart in the app's `yalla-song/1` format, one note per line. */
export function toJson(meta, notes, chords = [], backing = null) {
  const head = {
    format: 'yalla-song/1',
    id: meta.id,
    title: meta.title,
    artist: meta.artist ?? '',
    bpm: meta.bpm,
    ticksPerBeat: meta.ticksPerBeat ?? 4,
    beatsPerBar: meta.beatsPerBar ?? 4,
    ...(meta.maqam ? { maqam: meta.maqam } : {}),
  };
  const lines = [...notes]
    .sort((a, b) => a.t - b.t)
    .map((n) => '    ' + JSON.stringify({ t: n.t, s: n.s, f: n.f, d: n.d, ...(n.finger == null ? {} : { finger: n.finger }), ...(n.b ? { b: n.b, ...(n.bend && n.bend !== 'up' ? { bend: n.bend } : {}) } : {}) }).replaceAll(',', ', ').replaceAll(':', ': '));
  // The backing on one line, as the song files have it.
  const top = JSON.stringify(head, null, 2).slice(0, -2) +
    (backing ? ',\n  "backing": ' + JSON.stringify(backingOf(backing)).replaceAll(',', ', ').replaceAll('":', '": ') : '') + '\n}';
  const chordLines = [...chords]
    .sort((a, b) => a.t - b.t)
    .map((c) => '    ' + JSON.stringify({ t: c.t, d: c.d, name: c.name }).replaceAll(',', ', ').replaceAll('":', '": '));
  return top.slice(0, -2) + ',\n  "notes": [\n' + lines.join(',\n') + '\n  ]' +
    (chordLines.length ? ',\n  "chords": [\n' + chordLines.join(',\n') + '\n  ]' : '') + '\n}\n';
}

/** Reads a `yalla-song/1` file back for editing; throws on a broken one. */
export function fromJson(text) {
  const data = JSON.parse(text);
  if (data.format !== 'yalla-song/1') throw new Error('Keine yalla-song/1 Datei');
  if (!Array.isArray(data.notes) || !data.notes.length) throw new Error('Die Datei enthält keine Noten');
  for (const n of data.notes) {
    if (!(n.s >= 1 && n.s <= 6 && n.f >= 0 && n.f <= 24 && n.d >= 1 && n.t >= 0)) {
      throw new Error('Ungültige Note: ' + JSON.stringify(n));
    }
    if (n.b != null && !(n.f > 0 && n.b >= 0.5 && n.b <= 4 && Number.isInteger(n.b * 2) && ['up', 'release', 'down'].includes(n.bend ?? 'up'))) {
      throw new Error('Ungültiges Bending: ' + JSON.stringify(n));
    }
  }
  for (const c of data.chords ?? []) {
    if (!parseChord(c.name) || !(c.d >= 1 && c.t >= 0)) throw new Error('Ungültiger Akkord: ' + JSON.stringify(c));
  }
  backingOf(data.backing);
  return data;
}

/** The ids of the songs the app ships with (`assets/songs/<id>.json`), read
 * from the web build's asset manifest `AssetManifest.bin.json`: a JSON
 * string holding the binary manifest in base64, in which each asset's path
 * stands as plain text. */
export function appSongIds(manifestJson) {
  const text = atob(JSON.parse(manifestJson));
  const ids = new Set();
  for (const m of text.matchAll(/assets\/songs\/([A-Za-z0-9_-]+)\.json/g)) ids.add(m[1]);
  return [...ids].sort();
}

/** A file name from a title: lower case letters, digits and dashes. */
export function slug(title) {
  const s = title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return s || 'song';
}

// ---------------------------------------------------------------- ways in

/**
 * The ways into the Studio that the app's „Song hinzufügen“ links to, as
 * `?start=<name>` (the same names as `StudioStart` in
 * lib/features/song_library/data/studio_link.dart): what each opens, and
 * whether the Studio can do it yet. A way that is not ready is known, so a
 * link to it says so instead of being ignored.
 */
export const START_WAYS = Object.freeze({
  record: { ready: true, label: 'Aufnehmen' },
  audio: { ready: true, label: 'Audiodatei öffnen', input: 'open-audio' },
  gp: { ready: true, label: 'Guitar-Pro-Datei öffnen', input: 'open-gp' },
  json: { ready: true, label: 'Yalla-Song öffnen', input: 'open-json' },
  youtube: { ready: true, label: 'YouTube-Link' },
  instagram: { ready: true, label: 'Instagram-Link' },
  score: { ready: false, label: 'Noten (MusicXML/PDF)' },
});

/**
 * The way in that the page's query ([search], as `location.search`) asks
 * for: `{name, ...START_WAYS[name]}`, or null when it asks for none or for
 * one the Studio does not know.
 */
export function startOf(search) {
  const name = new URLSearchParams(search ?? '').get('start')?.trim().toLowerCase();
  return name && Object.hasOwn(START_WAYS, name) ? { name, ...START_WAYS[name] } : null;
}

/** Where the Studio's back button and the button after saving lead: the app's song page. */
export const SONG_PAGE = '../?tab=songs';

/**
 * The app's songs from the Studio ([list], as stored) with [song] put in:
 * a song with its id is replaced, and the song comes last, where the app
 * looks for the latest, which it shows first under „Meine Songs“.
 */
export function withSong(list, song) {
  const others = (Array.isArray(list) ? list : []).filter((s) => s?.id !== song.id);
  return [...others, song];
}

// ---------------------------------------------------------------- YouTube

/** The helper (server/ in this repository, on Render.com), which gives the sound of a YouTube video or an Instagram reel. */
export const AUDIO_SERVER = 'https://yalla-youtube.onrender.com';

/**
 * The transcriber (transcriber/ in this repository): MuScriptor on a Hugging
 * Face Space, which hears notes much more exactly than Basic Pitch but runs
 * on a server. It costs its owner money, so it takes recordings only with the
 * access code. `?transcriber=` names another one (one's own computer, no code).
 */
export const TRANSCRIBER = 'https://rooneyhannan-azef.hf.space';

/** The transcriber to use: the page's `?transcriber=…`, else TRANSCRIBER; '' for none. */
export function transcriberUrl(search = '') {
  const asked = new URLSearchParams(search ?? '').get('transcriber');
  return (/^https?:\/\/[^\s]+$/.test(asked ?? '') ? asked : TRANSCRIBER).replace(/\/+$/, '');
}

/** [samples] (float, -1…1) as 16-bit little-endian PCM bytes, as the transcriber takes them. */
export function pcm16(samples) {
  const out = new DataView(new ArrayBuffer(samples.length * 2));
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    out.setInt16(2 * i, Math.round(v * 32767), true);
  }
  return out.buffer;
}

/**
 * The transcriber's notes as the Studio reads notes ({start, duration, midi,
 * amplitude}): drums and bass go, they are no melody; [from] (s) is added.
 */
export function transcribedNotes(notes, { from = 0 } = {}) {
  return (notes ?? [])
    .filter((n) => !/drum|bass|percussion/i.test(n.instrument ?? '') && n.midi >= 21 && n.midi <= 108 && n.duration > 0)
    .map((n) => ({ start: n.start + from, duration: n.duration, midi: n.midi, amplitude: 0.8, instrument: n.instrument }))
    .sort((a, b) => a.start - b.start || b.midi - a.midi);
}

/**
 * Where the sound of video [id] is fetched (a YouTube id, or with [site]
 * 'instagram' a reel's shortcode): from [server], or the server the page's
 * query names with `?server=` (to try a helper running elsewhere, such as
 * on this computer), or AUDIO_SERVER.
 */
export function audioUrl(id, { search = '', server = null, site = 'youtube' } = {}) {
  const asked = new URLSearchParams(search ?? '').get('server');
  const base = (server ?? (/^https?:\/\/[^\s]+$/.test(asked ?? '') ? asked : AUDIO_SERVER)).replace(/\/+$/, '');
  if (site === 'instagram' && id.startsWith('share/')) return `${base}/audio?share=${encodeURIComponent(id.slice(6))}`;
  return `${base}/audio?${site === 'instagram' ? 'ig' : 'v'}=${encodeURIComponent(id)}`;
}

const rest = (ms, signal) => new Promise((done, stop) => {
  if (signal?.aborted) return stop(signal.reason);
  const t = setTimeout(done, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); stop(signal.reason); }, { once: true });
});

/** The answer to [url], given up after [ms], its body included ([read]). */
async function within(ms, url, { get, signal, read }) {
  const own = new AbortController();
  const stop = () => own.abort(signal.reason);
  signal?.throwIfAborted();
  signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(() => own.abort(new DOMException('zu langsam', 'TimeoutError')), ms);
  try {
    return await read(await get(url, { signal: own.signal }));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/**
 * Waits until the helper answers. On Render's free plan it sleeps when idle,
 * and a request sent meanwhile can hang for minutes: so it is asked again and
 * again, each time briefly. Rejects after [patience] ms.
 */
export async function awake(base, { get = fetch, signal, patience = 120_000, refused = 25_000, each = 8000, pause = 1500, now = Date.now } = {}) {
  // A server that sleeps lets one wait; a browser that forbids the question
  // says no at once, again and again.
  let since = null;
  for (const end = now() + patience; ;) {
    try {
      if (await within(each, `${base}/health`, { get, signal, read: async (r) => r.ok && (await r.json()).ok === true })) return;
      since = null;
    } catch (error) {
      signal?.throwIfAborted();
      since = error?.name === 'TypeError' ? since ?? now() : null;
      if (since !== null && now() - since >= refused) throw new Error('Der Browser lässt das Studio nicht mit dem Helfer-Server sprechen (vielleicht ein Werbeblocker oder VPN).');
    }
    if (now() >= end) throw new Error('Der Helfer-Server antwortet gerade nicht. Bitte später noch einmal versuchen oder die Datei öffnen.');
    await rest(pause, signal);
  }
}

/**
 * The sound at [url] (audioUrl) as a Blob, once the helper is awake. A
 * connection lost or hanging is tried again; a reason the helper gives
 * (a private reel) is not. [say] hears 'wake' and 'fetch'.
 */
export async function soundFrom(url, { get = fetch, signal, say = () => {}, tries = 3, each = 90_000, ...waking } = {}) {
  for (let k = 1; ; k++) {
    say('wake');
    await awake(new URL(url).href.replace(/\/audio\?.*$/, ''), { get, signal, ...waking });
    say('fetch');
    try {
      const { blob, status, reason } = await within(each, url, { get, signal, read: async (r) => (r.ok
        ? { blob: await r.blob() } : { status: r.status, reason: await r.json().then((x) => x.error, () => '') }) });
      if (blob?.size) return blob;
      // Without a reason it is not the helper that answers, but Render waking it.
      if (reason || k >= tries) throw Object.assign(new Error(reason || `Der Server antwortet mit ${status ?? 'nichts'}.`), { final: true });
    } catch (error) {
      signal?.throwIfAborted();
      if (error.final) throw error;
      if (k >= tries) throw new Error('Der Server ist nicht erreichbar. Bitte gleich noch einmal versuchen.');
    }
  }
}

/**
 * The shortcode of the Instagram reel or post that [link] names: an
 * instagram.com/reel/…, /reels/…, /p/… or /tv/… address (also with a user
 * name before it, with or without https://, www. or m., with ?igsh=… and
 * the like), or instagr.am/p/…; null for anything else.
 */
export function instagramId(link) {
  let url;
  const text = String(link ?? '').trim();
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (host !== 'instagram.com' && host !== 'instagr.am') return null;
  const path = url.pathname.split('/').filter(Boolean);
  const at = path.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p));
  const code = at >= 0 && at <= 1 ? path[at + 1] : null;
  // The app's share link names no reel: only Instagram knows which it is, and
  // the helper asks (share/<code>).
  if (path[0] === 'share') {
    const shared = path[path.length - 1];
    return path.length > 1 && /^[A-Za-z0-9_-]{5,64}$/.test(shared) ? `share/${shared}` : null;
  }
  if (code === 'audio') return null;
  return code && /^[A-Za-z0-9_-]{5,64}$/.test(code) ? code : null;
}

/** The video a link names: {site: 'youtube' | 'instagram', id}, or null. */
export function videoOf(link) {
  // A link pasted with words around it, as apps share them.
  link = /https?:\/\/\S+/i.exec(String(link ?? ''))?.[0] ?? link;
  const yt = youtubeId(link);
  if (yt) return { site: 'youtube', id: yt };
  const ig = instagramId(link);
  return ig ? { site: 'instagram', id: ig } : null;
}

/**
 * The id of the YouTube video that [link] names: a watch, short, embed,
 * live or youtu.be address (with or without https://, www., m. or music.),
 * or the bare 11-character id; null for anything else.
 */
export function youtubeId(link) {
  const text = String(link ?? '').trim();
  const ID = /^[A-Za-z0-9_-]{11}$/;
  if (ID.test(text)) return text;
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = path[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = path[0] === 'watch' || path.length === 0 ? url.searchParams.get('v')
      : ['shorts', 'embed', 'live', 'v', 'e'].includes(path[0]) ? path[1] : null;
  }
  return id && ID.test(id) ? id : null;
}

/** What videos put into their titles that is not the song's name. */
const VIDEO_NOISE = new RegExp([
  'official( music| lyrics?)? (video|audio|clip|visualizer)', 'music video', 'lyrics?( video)?', 'audio', 'video ?clip', 'clip officiel',
  'hd', 'hq', '4k( remaster(ed)?)?', 'remaster(ed)?', 'live', 'full song', 'karaoke',
  'فيديو كليب', 'كليب', 'حصري[اًا]?', 'بالكلمات', 'مع الكلمات', 'كاملة', 'اغنية', 'أغنية',
].map((w) => `^\\s*(${w})\\s*$`).join('|'), 'i');

/**
 * The song's title and artist from a YouTube video's [title] and channel
 * ([author]): „Artist - Title (Official Video)“ gives both, without what is
 * in brackets or after a „|“ when that is not the name; otherwise the
 * whole title, and the channel as artist (without „ - Topic“ or „VEVO“).
 */
export function songOfVideo(title, author = '') {
  let text = String(title ?? '').replace(/\s+/g, ' ').trim();
  // „Arabic name | Latin name“: the first part is enough.
  text = text.split(/\s[|｜]\s|\s\/\/\s/)[0];
  // Brackets with words like „Official Video“ go; others (a featured artist) stay.
  text = text.replace(/\s*[([【]([^)\]】]*)[)\]】]/g, (whole, inner) =>
    VIDEO_NOISE.test(inner) || /^(official|offizielle?s?|ft\.?$)/i.test(inner.trim()) ? '' : whole);
  text = text.replace(/\s*#\S+/g, '').trim();
  const artistOf = (name) => String(name ?? '').replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, '').trim();
  const dash = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) return { title: dash[2].trim(), artist: dash[1].trim() };
  return { title: text, artist: artistOf(author) };
}
