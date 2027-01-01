// Yalla Studio: what a whole song is made of, before its melody is read:
// its beat, its bars, its key and the part of it that comes back most (the
// hook, the song's signature). Pure functions on mono samples, no browser
// APIs, so they run under `node --test` too.
import { MAQAMS, ROOT_NAMES } from './transcribe.js';

// ---------------------------------------------------------------- spectrum

const tables = new Map();
/** Bit reversal and twiddles for an FFT of [size] (a power of two). */
function fftTables(size) {
  if (tables.has(size)) return tables.get(size);
  const bits = Math.log2(size);
  const reverse = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    reverse[i] = r;
  }
  const cos = new Float64Array(size / 2), sin = new Float64Array(size / 2);
  for (let i = 0; i < size / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  const window = new Float64Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const t = { reverse, cos, sin, window };
  tables.set(size, t);
  return t;
}

/** In-place radix-2 FFT of (re, im). */
function fft(re, im) {
  const n = re.length;
  const { reverse, cos, sin } = fftTables(n);
  for (let i = 0; i < n; i++) {
    const j = reverse[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2, step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sin[k * step];
        const a = start + k, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** The magnitudes of the windowed frame of [size] samples centred on [centre]. */
function spectrum(samples, centre, size, re, im, out) {
  const { window } = fftTables(size);
  const from = centre - size / 2;
  for (let i = 0; i < size; i++) {
    const at = from + i;
    re[i] = at >= 0 && at < samples.length ? samples[at] * window[i] : 0;
    im[i] = 0;
  }
  fft(re, im);
  for (let k = 0; k <= size / 2; k++) out[k] = Math.hypot(re[k], im[k]);
}

const pow2 = (n) => 2 ** Math.round(Math.log2(n));

/**
 * What the analysis needs of every frame (about 23 ms): how much new sound
 * starts in it (spectral flux, over all and in the bass where the kick
 * drum and the bass lie), its loudness, and its chroma (how much of each
 * of the twelve pitch classes sounds, over all and in the bass).
 * [pause] is awaited now and then with the share done, so a page stays
 * responsive.
 */
export async function frameFeatures(samples, rate, { pause } = {}) {
  const hop = Math.round(rate * 0.0232);
  const small = pow2(rate * 0.0464), big = pow2(rate * 0.186);
  const n = Math.max(1, Math.floor(samples.length / hop));
  const flux = new Float32Array(n), lowFlux = new Float32Array(n), bassFlux = new Float32Array(n), energy = new Float32Array(n);
  const chroma = new Float32Array(n * 12), bass = new Float32Array(n * 12);
  const tones = new Float32Array(n * 12), bassTones = new Float32Array(n * 12);
  const reS = new Float64Array(small), imS = new Float64Array(small), magS = new Float64Array(small / 2 + 1);
  const reB = new Float64Array(big), imB = new Float64Array(big), magB = new Float64Array(big / 2 + 1);
  let previous = new Float64Array(small / 2 + 1), current = new Float64Array(small / 2 + 1);
  const fluxTop = Math.min(small / 2, Math.round((8000 * small) / rate));
  const bassTop = Math.round((160 * small) / rate), lowTop = Math.round((500 * small) / rate);
  const lowBin = Math.floor((55 * big) / rate), highBin = Math.min(big / 2 - 1, Math.ceil((2100 * big) / rate));
  // For the chroma, each bin belongs to one pitch class, weighted by how
  // close it lies to that pitch (the centre of a semitone counts fully).
  const binClass = new Int8Array(big / 2 + 1).fill(-1), binWeight = new Float32Array(big / 2 + 1);
  for (let k = lowBin; k <= highBin; k++) {
    const midi = 69 + 12 * Math.log2((k * rate) / big / 440);
    const near = Math.round(midi);
    binClass[k] = ((near % 12) + 12) % 12;
    binWeight[k] = Math.cos(Math.PI * (midi - near)) ** 2;
  }
  for (let t = 0; t < n; t++) {
    if (pause && t % 400 === 0) await pause(t / n);
    const centre = t * hop;
    spectrum(samples, centre, small, reS, imS, magS);
    let f = 0, fl = 0, fb = 0, e = 0;
    for (let k = 1; k <= small / 2; k++) {
      current[k] = Math.log1p(100 * magS[k]);
      e += magS[k] * magS[k];
      const rise = current[k] - previous[k];
      if (rise > 0 && k <= fluxTop) {
        f += rise;
        if (k <= lowTop) fl += rise;
        if (k <= bassTop) fb += rise;
      }
    }
    flux[t] = t ? f : 0;
    lowFlux[t] = t ? fl : 0;
    bassFlux[t] = t ? fb : 0;
    energy[t] = e / small;
    [previous, current] = [current, previous];
    spectrum(samples, centre, big, reB, imB, magB);
    // The bass up to 200 Hz, the rest from 100 Hz: in between counts for both.
    for (let k = lowBin; k <= highBin; k++) {
      const f = (k * rate) / big;
      if (f < 55) continue; // under 55 Hz: the kick drum's boom
      const v = magB[k] * binWeight[k];
      if (f < 200) bass[t * 12 + binClass[k]] += v;
      if (f >= 100) chroma[t * 12 + binClass[k]] += v;
    }
    // The tones for the key from the spectrum's peaks, each at the frequency between
    // bins where it really lies (a parabola through the log magnitudes):
    // in the bass, semitones lie closer together than the bins.
    let top = 0;
    for (let k = lowBin; k <= highBin; k++) top = Math.max(top, magB[k]);
    for (let k = Math.max(2, lowBin); k <= highBin; k++) {
      const m = magB[k];
      if (!(m > magB[k - 1] && m >= magB[k + 1] && m > top * 0.01)) continue;
      const a = Math.log(magB[k - 1] + 1e-12), b = Math.log(m), c = Math.log(magB[k + 1] + 1e-12);
      const shift = 0.5 * (a - c) / (a - 2 * b + c || 1);
      const f = ((k + shift) * rate) / big;
      if (f < 55 || f > 2100) continue;
      const midi = 69 + 12 * Math.log2(f / 440);
      const near = Math.round(midi);
      const pc = ((near % 12) + 12) % 12;
      const v = Math.exp(b - 0.25 * (a - c) * shift) * Math.cos(Math.PI * (midi - near)) ** 2;
      if (f < 200) bassTones[t * 12 + pc] += v;
      if (f >= 100) tones[t * 12 + pc] += v;
    }
  }
  return { frame: hop / rate, n, flux, lowFlux, bassFlux, energy, chroma, bass, tones, bassTones };
}

// ---------------------------------------------------------------- beat

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const std = (xs) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1;
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** The onset curve: flux above its local average (half a second), in standard deviations. */
export function onsetCurve(flux, frame) {
  const n = flux.length, half = Math.max(1, Math.round(0.25 / frame));
  const out = new Float32Array(n);
  let sum = 0, count = 0, lo = 0, hi = 0;
  for (let t = 0; t < n; t++) {
    while (hi < n && hi <= t + half) { sum += flux[hi++]; count++; }
    while (lo < t - half) { sum -= flux[lo++]; count--; }
    out[t] = Math.max(0, flux[t] - sum / count);
  }
  const s = std(Array.from(out));
  for (let t = 0; t < n; t++) out[t] /= s;
  return out;
}

/**
 * The tempo: the beat period that the onset curve repeats with most
 * (autocorrelation), with two and four such beats (half a bar, a bar)
 * repeating too, preferring
 * tempos around 110 BPM, as listeners do. A strummed rhythm often accents every
 * third eighth or sixteenth; so the tempos those would be mistaken for are tried
 * too, and taken where their beat also falls in halves clearly better, or where
 * the onsets lie far more closely on its eighths or sixteenths (a shuffle lies
 * somewhat more closely on those of 3/2 its tempo). Then it is measured finely,
 * for the beats to follow it over a whole piece. Returns BPM.
 */
export function tempoOf(onset, frame, { min = 55, max = 200, centre = 110 } = {}) {
  const n = onset.length;
  const maxLag = Math.min(n - 1, Math.ceil((4 * 60) / min / frame) + 2);
  const ac = new Float64Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let s = 0;
    for (let t = 0; t + lag < n; t++) s += onset[t] * onset[t + lag];
    ac[lag] = s / (n - lag);
  }
  const at = (lag) => {
    if (lag >= maxLag) return 0;
    const i = Math.floor(lag), f = lag - i;
    return ac[i] * (1 - f) + ac[i + 1] * f;
  };
  // Half a beat is few frames long: the highest value next to it.
  const half = (lag) => Math.max(...[-1, -0.5, 0, 0.5, 1].map((d) => at(lag / 2 + d)));
  // How closely the onsets lie on [parts] of a beat: 1 is on the dot, 0 anywhere.
  // Over six seconds at a time, for no player keeps one tempo for long.
  const closeness = (bpm, parts) => {
    const span = Math.round(6 / frame), turn = (2 * Math.PI * bpm * parts * frame) / 60;
    let on = 0, all = 0;
    for (let from = 0; from < n; from += span >> 1) {
      let re = 0, im = 0;
      for (let t = from; t < Math.min(n, from + span); t++) {
        re += onset[t] * Math.cos(turn * t);
        im += onset[t] * Math.sin(turn * t);
        all += onset[t];
      }
      on += Math.hypot(re, im);
    }
    return on / (all || 1);
  };
  const search = (from, to, halves = false) => {
    let best = { bpm: centre, score: -Infinity };
    for (let bpm = Math.max(min, from); bpm <= Math.min(max, to); bpm += 0.25) {
      const lag = 60 / bpm / frame;
      const prior = Math.exp(-0.5 * (Math.log2(bpm / centre) / 0.9) ** 2);
      const score = prior * (at(lag) + 0.5 * at(2 * lag) + (halves ? at(4 * lag) + 0.75 * half(lag) : 0.5 * at(4 * lag)));
      if (score > best.score) best = { bpm, score };
    }
    return best;
  };
  const { bpm } = search(min, max);
  const tried = [{ bpm, score: 1.05 * search(bpm, bpm, true).score },
    ...[2 / 3, 3 / 4, 4 / 3, 3 / 2].map((times) => search(bpm * times * 0.98, bpm * times * 1.02, true)).filter((o) => o.score > 0)];
  for (const o of tried) o.close = o.score * Math.max(closeness(o.bpm, 2), closeness(o.bpm, 4));
  const most = (of) => tried.reduce((a, b) => (b[of] > a[of] ? b : a));
  const found = most('score'), closest = most('close');
  const near = (closest.close > 2 * found.close ? closest : found).bpm;
  let fine = { bpm: near, close: 0 };
  for (let b = near * 0.985; b <= near * 1.015; b += 0.1) {
    const close = Math.max(closeness(b, 2), closeness(b, 4));
    if (close > fine.close) fine = { bpm: b, close };
  }
  return fine.bpm;
}

/**
 * The beats: the times that sit on strong onsets and lie about one beat
 * period apart (dynamic programming, after Ellis 2007). Held too loosely
 * ([tightness]), they slip onto the off-beats of a syncopated guitar midway.
 * Returns frames.
 */
export function trackBeats(onset, period, { tightness = 1600 } = {}) {
  const n = onset.length;
  const score = new Float64Array(n), back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    let best = 0, arg = -1;
    const lo = Math.max(0, Math.round(t - 2 * period)), hi = Math.round(t - period / 2);
    for (let u = lo; u <= hi; u++) {
      const v = score[u] - tightness * Math.log((t - u) / period) ** 2;
      if (v > best) { best = v; arg = u; }
    }
    score[t] = onset[t] + best;
    back[t] = arg;
  }
  let t = n - 1;
  for (let u = Math.max(0, Math.floor(n - period)); u < n; u++) if (score[u] > score[t]) t = u;
  const beats = [];
  for (; t >= 0; t = back[t]) beats.push(t);
  return beats.reverse();
}

/**
 * The [beats] (frames), or the moments halfway between them where those are the
 * beats: there the bass and the chords change more, the bass is struck harder
 * and more sounds afterwards. The onsets ([pulse]) alone do not tell, for
 * strumming is as strong on the off-beats, unless they swing: then the off-beat
 * comes late, two thirds into the beat.
 */
export function onTheBeat(beats, features, period, pulse = null) {
  const { n, frame, chroma, bass, energy } = features;
  if (beats.length < 8) return beats;
  const struck = onsetCurve(features.bassFlux, frame);
  const reach = Math.round(0.45 * period);
  const heard = (from, a, b) => {
    const v = new Array(12).fill(0);
    for (let t = Math.max(0, a); t < Math.min(n, b); t++) for (let p = 0; p < 12; p++) v[p] += from[t * 12 + p];
    const length = Math.hypot(...v) || 1;
    return v.map((x) => x / length);
  };
  const change = (from) => (t) => 1 - dot(heard(from, t - reach, t - 1), heard(from, t + 2, t + reach));
  const signs = [
    change(bass),
    change(chroma),
    (t) => Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((d) => struck[t + d] ?? 0)),
    (t) => mean(Array.from(energy.slice(t, t + Math.round(0.3 * period)))),
  ];
  const between = beats.slice(1).map((t, i) => Math.round((t + beats[i]) / 2));
  // How strong the onsets are at each of 48 places within the beat.
  const places = new Array(48).fill(0);
  if (pulse) {
    for (let i = 0; i + 1 < beats.length; i++) {
      for (let k = 0; k < 48; k++) places[k] += pulse[Math.round(beats[i] + (k / 48) * (beats[i + 1] - beats[i]))];
    }
  }
  // Only a clear swing counts: a slight one is chance.
  const swing = swingOf(places), clear = Math.sign(swing) * Math.max(0, Math.abs(swing) - 0.1);
  const lead = 4 * clear + signs.reduce((sum, sign) => {
    const on = mean(beats.map(sign)), off = mean(between.map(sign));
    return sum + (on - off) / (on + off + 1e-9);
  }, 0);
  if (lead >= 0) return beats;
  // Not quite halfway if it swings: where the onsets are strongest.
  let to = 24, most = 0;
  for (let k = 14; k <= 34; k++) {
    const here = places[k - 1] + 2 * places[k] + places[k + 1];
    if (here > most) { most = here; to = k; }
  }
  const moved = beats.slice(1).map((t, i) => Math.round(beats[i] + (to / 48) * (t - beats[i])));
  const first = Math.round(beats[0] - (1 - to / 48) * period), last = Math.round(beats.at(-1) + (to / 48) * period);
  return [...(first >= 0 ? [first] : []), ...moved, ...(last < n ? [last] : [])];
}

/**
 * How much more is struck two thirds into the beat than one third, from -1 to 1,
 * given the onsets' strength at equal [places] within it. Counted on the
 * off-beats, a swing is heard the other way round.
 */
function swingOf(places) {
  const least = Math.min(...places), count = places.length;
  let late = 0, early = 0, all = 0;
  places.forEach((v, k) => {
    const at = k / count, x = v - least;
    all += x;
    if (at >= 0.6 && at <= 0.73) late += x;
    if (at >= 0.27 && at <= 0.4) early += x;
  });
  const both = late + early;
  return ((late - early) / (both + 1e-9)) * Math.min(1, (2 * both) / (all - both + 1e-9));
}

// ---------------------------------------------------------------- bars

/** A vector scaled to length 1 after taking away its mean; zero stays zero. */
function centred(v) {
  const m = mean(v);
  const out = v.map((x) => x - m);
  const length = Math.hypot(...out);
  return length > 1e-9 ? out.map((x) => x / length) : out.map(() => 0);
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Per beat: its chroma (with the bass twice), its bass onset and its loudness. */
function beatFeatures(features, beats) {
  const { chroma, bass, bassFlux, energy, n } = features;
  return beats.map((b, i) => {
    const end = i + 1 < beats.length ? beats[i + 1] : Math.min(n, b + (b - (beats[i - 1] ?? b - 20)));
    const c = new Array(12).fill(0), lowC = new Array(12).fill(0);
    let e = 0;
    for (let t = b; t < Math.max(b + 1, end) && t < n; t++) {
      for (let p = 0; p < 12; p++) { c[p] += chroma[t * 12 + p]; lowC[p] += bass[t * 12 + p]; }
      e += energy[t];
    }
    let hit = 0;
    for (let t = Math.max(0, b - 2); t <= Math.min(n - 1, b + 2); t++) hit = Math.max(hit, bassFlux[t]);
    const frames = Math.max(1, Math.min(n, end) - b);
    // What sounds, with the bass counting as much as all the rest: it
    // tells the chords apart.
    const share = (v) => {
      const s = v.reduce((a, x) => a + x, 0) || 1;
      return v.map((x) => x / s);
    };
    const high = share(c), low = share(lowC);
    return { chroma: centred(high.map((x, p) => x + low[p])), raw: c, bass: lowC, hit, energy: e / frames };
  });
}

/**
 * The metre (3 or 4 beats to the bar) and where bars begin: chords change
 * and the bass strikes mostly on the first beat of a bar. Returns
 * {beatsPerBar, first: the index of the first downbeat, confidence 0–1}.
 * [beatsPerBar] (3 or 4) fixes the metre; only the downbeat is looked for.
 */
export function findMetre(beatInfo, { beatsPerBar = null } = {}) {
  const change = beatInfo.map((b, i) => (i ? 1 - dot(beatInfo[i - 1].chroma, b.chroma) : 0));
  const hits = beatInfo.map((b) => b.hit);
  const zc = std(change), mc = mean(change), zh = std(hits), mh = mean(hits);
  const strength = beatInfo.map((_, i) => (change[i] - mc) / zc + 0.5 * (hits[i] - mh) / zh);
  const fit = (m) => {
    let best = { first: 0, score: -Infinity };
    for (let phase = 0; phase < m; phase++) {
      const on = strength.filter((_, i) => i % m === phase);
      const score = mean(on);
      if (score > best.score) best = { first: phase, score };
    }
    return best;
  };
  const four = fit(4), three = fit(3);
  // Real waltzes reach 0.9 and more; below 0.65 it is chance in a guitar's 4/4.
  const waltz = beatsPerBar ? beatsPerBar === 3 : three.score > 1.2 * four.score && three.score > 0.7;
  const chosen = waltz ? three : four;
  return {
    beatsPerBar: waltz ? 3 : 4,
    first: chosen.first,
    confidence: Math.round(Math.max(0, Math.min(1, chosen.score / 1.5)) * 100) / 100,
  };
}

// ---------------------------------------------------------------- key

/**
 * The key of the whole song from its chroma: the maqam scale that holds
 * most of what sounds (notes outside count against it), its tonic the one
 * the bass stays on and ends on. Returns {tonic, maqam, name, minor}.
 */
export function keyOf(total, bassTotal, finalBass) {
  const norm = (v) => {
    const s = v.reduce((a, b) => a + b, 0) || 1;
    return v.map((x) => x / s);
  };
  const corr = (x, y) => {
    const mx = mean(x), my = mean(y);
    let sxy = 0, sxx = 0, syy = 0;
    x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; syy += (y[i] - my) ** 2; });
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
  };
  const w = norm(total), low = norm(bassTotal), end = norm(finalBass);
  let best = null, bestScore = -Infinity;
  for (const [maqam, m] of Object.entries(MAQAMS)) {
    // How much each step of the scale sounds in a melody, after the
    // Krumhansl profiles: the tonic most, then the fifth, the third …
    const profile = new Array(12).fill(2.3);
    m.scale.forEach((step, degree) => { profile[step] = DEGREE_WEIGHT[degree]; });
    for (const step of m.also ?? []) profile[step] = 2.9;
    for (let tonic = 0; tonic < 12; tonic++) {
      const rotated = w.map((_, p) => w[(p + tonic) % 12]);
      const lowRotated = low.map((_, p) => low[(p + tonic) % 12]);
      const s = corr(rotated, profile) + 0.5 * corr(lowRotated, profile) + 0.5 * low[tonic] + 0.3 * end[tonic];
      if (s > bestScore) { bestScore = s; best = { tonic, maqam }; }
    }
  }
  return { ...best, minor: MAQAMS[best.maqam].minor, name: `${ROOT_NAMES[best.tonic]} ${MAQAMS[best.maqam].name}` };
}
/** Weight of the scale's degrees 1–7 in a melody (from the Krumhansl profiles). */
const DEGREE_WEIGHT = [6.35, 3.5, 4.8, 4.0, 5.1, 3.8, 3.1];

// ---------------------------------------------------------------- hook

/**
 * The parts of the song that come back: for every stretch of 4, 8 or 16
 * bars, where else in the song the same chords and melody sound again
 * (bar by bar, every 4 bars of it alike). The best stretch repeats most,
 * is louder than the rest and begins where something new begins; a
 * stretch whose double also repeats (a chorus of two equal halves) grows
 * to it, up to 16 bars. Returns up to [count] hooks, each
 * {startBar, bars, repeats, occurrences: [startBar], similarity, loudness},
 * best first, none overlapping another one's occurrences.
 */
export function findHooks(barVectors, barLoudness, { count = 3, lengths = [4, 8, 16] } = {}) {
  const nb = barVectors.length;
  if (!nb) return [];
  const sim = barVectors.map((a) => barVectors.map((b) => dot(a, b)));
  const off = [];
  for (let i = 0; i < nb; i++) for (let j = i + 1; j < nb; j++) off.push(sim[i][j]);
  off.sort((a, b) => a - b);
  const threshold = Math.min(0.85, Math.max(0.5, off[Math.floor(off.length * 0.9)] ?? 0.5));
  const loudest = Math.max(...barLoudness);
  const silent = barLoudness.map((l) => l < loudest - 30);
  const typical = median(barLoudness.filter((_, i) => !silent[i]));
  const firstBar = Math.max(0, silent.indexOf(false));
  const segment = (i, j, length) => {
    let s = 0;
    for (let k = 0; k < length; k++) s += sim[i + k][j + k];
    return s / length;
  };
  // Alike all through: each block of up to 4 bars.
  const alike = (i, j, length) => {
    for (let k = 0; k < length; k += 4) if (segment(i + k, j + k, Math.min(4, length - k)) < threshold) return false;
    return true;
  };
  // Where something new begins: the two bars before unlike the two after,
  // and the music getting louder.
  const novelty = (i) => {
    if (i === 0) return 1;
    let s = 0, k = 0;
    for (let a = Math.max(0, i - 2); a < i; a++) for (let b = i; b < Math.min(nb, i + 2); b++) { s += 1 - sim[a][b]; k++; }
    const rise = Math.max(0, Math.min(1, (barLoudness[i] - barLoudness[i - 1]) / 6));
    return 0.5 * Math.min(1, s / k) + 0.5 * rise;
  };
  const repeatsOf = (i, length) => {
    const matches = [];
    for (let j = 0; j + length <= nb; j++) {
      if (Math.abs(j - i) < length || !alike(i, j, length)) continue;
      matches.push({ j, s: segment(i, j, length) });
    }
    matches.sort((a, b) => b.s - a.s);
    const chosen = [{ j: i, s: 1 }];
    for (const m of matches) if (chosen.every((c) => Math.abs(c.j - m.j) >= length)) chosen.push(m);
    return chosen.sort((a, b) => a.j - b.j);
  };
  const prior = { 4: 0, 8: 0.25, 16: 0.1 };
  const all = [];
  for (const length of lengths) {
    for (let i = 0; i + length <= nb; i++) {
      if (silent.slice(i, i + length).some(Boolean)) continue;
      const occ = repeatsOf(i, length);
      const others = occ.filter((o) => o.j !== i);
      const similarity = others.length ? mean(others.map((o) => o.s)) : 0;
      const loud = mean(barLoudness.slice(i, i + length)) - typical;
      // Repeats count by how exactly they repeat: the same chords alone
      // (a verse ending like the chorus) count less than the same music.
      const exact = others.reduce((sum, o) => sum + Math.max(0, (o.s - threshold) / (1 - threshold)), 0);
      // Songs are built in groups of four and eight bars from where the
      // music starts: a hook begins on such a line far more often.
      const phrase = (i - firstBar) % 8 === 0 ? 0.45 : (i - firstBar) % 4 === 0 ? 0.35 : 0;
      const score = others.length * similarity + exact + phrase + 0.4 * Math.max(-1, Math.min(1, loud / 6)) + 0.3 * novelty(i) + (prior[length] ?? 0);
      all.push({ startBar: i, bars: length, occurrences: occ.map((o) => o.j), repeats: occ.length, similarity, loudness: Math.round(loud * 10) / 10, score });
    }
  }
  all.sort((a, b) => b.score - a.score);
  const hooks = [];
  const taken = new Set();
  for (const h of all) {
    if (hooks.length >= count) break;
    if (h.repeats < 2 && hooks.length) continue;
    // A chorus of two equal halves, or a stretch that comes back nearly as
    // often with what follows it (the intro playing the chorus's first
    // chords only): the stretch twice as long is the hook when it repeats
    // too and fits beside the hooks taken.
    const overlaps = (c) => c.occurrences.some((o) => Array.from({ length: c.bars }, (_, k) => o + k).some((b) => taken.has(b)));
    let hook = h;
    while (hook.bars < 16) {
      const longer = all.find((o) => o.startBar === hook.startBar && o.bars === hook.bars * 2);
      if (!longer || longer.repeats < 2 || overlaps(longer)) break;
      if (!alike(hook.startBar, hook.startBar + hook.bars, hook.bars) && longer.repeats < hook.repeats - 1) break;
      hook = longer;
    }
    if (overlaps(hook)) continue;
    hook.occurrences.forEach((o) => { for (let k = 0; k < hook.bars; k++) taken.add(o + k); });
    hooks.push(hook);
  }
  return hooks.map(({ score, ...h }) => ({ ...h, score: Math.round(score * 100) / 100 }));
}

// ---------------------------------------------------------------- song

/** A straight line through (x, y): {slope, at(x)}. */
function line(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
  const slope = sxx ? sxy / sxx : 0;
  return { slope, at: (x) => my + slope * (x - mx) };
}

/**
 * Everything the Studio learns from a whole song before reading its melody:
 * {duration, bpm, heardTempo (before the beats were followed), beatsPerBar, metreConfidence, beats (s), bars [{start,
 * end}], key, hooks [{…, start, end, pick: the occurrence to transcribe}],
 * steadiness (how far beats stray from a steady tempo, s)}.
 */
export async function analyzeSong(samples, rate, { pause, debug = false } = {}) {
  const features = await frameFeatures(samples, rate, { pause });
  return analyzeFeatures(features, { debug });
}

/**
 * The analysis from the frames' features. [tempo] (BPM) overrides the tempo
 * found, e.g. with twice or half of it when the beat was counted in eighths
 * or in half bars; [beatsPerBar] (3 or 4) the metre.
 */
export function analyzeFeatures(features, { tempo = null, beatsPerBar = null, debug = false } = {}) {
  const { frame, n } = features;
  const onset = onsetCurve(features.flux, frame);
  // Silence before and after the song carries no beat.
  const loudest = Math.max(...features.energy);
  const sounding = (t) => features.energy[t] > loudest * 1e-4;
  let first = 0, last = n - 1;
  while (first < n - 1 && !sounding(first)) first++;
  while (last > first && !sounding(last)) last--;
  // The tempo from all onsets and from those in the low range (kick, snare,
  // bass, chords) together: hi-hats in eighths alone do not make the beat.
  const low = onsetCurve(features.lowFlux, frame);
  const pulse = onset.map((x, t) => x + low[t]);
  const heardTempo = tempo ?? tempoOf(pulse.subarray(first, last + 1), frame);
  const period = 60 / heardTempo / frame;
  const followed = trackBeats(pulse, period).filter((t) => t >= first - period / 2 && t <= last);
  const beatFrames = onTheBeat(followed, features, period, pulse).filter((t) => t <= last);
  const info = beatFeatures(features, beatFrames);
  const metre = beatFrames.length >= 8 ? findMetre(info, { beatsPerBar }) : { beatsPerBar: beatsPerBar ?? 4, first: 0, confidence: 0 };
  const m = metre.beatsPerBar;
  // Onsets are heard a few milliseconds after the frame they start in.
  const time = (t) => Math.max(0, t * frame - 0.01);
  const beats = beatFrames.map(time);
  const fit = line(beats.map((_, i) => i), beats);
  const bpm = Math.round((60 / fit.slope) * 10) / 10;
  const steadiness = Math.round(std(beats.map((b, i) => b - fit.at(i))) * 1000) / 1000;

  // Bars: from each downbeat to the next.
  const bars = [], barVectors = [], barLoudness = [];
  for (let i = metre.first; i + m <= info.length; i += m) {
    const beatsOf = info.slice(i, i + m);
    bars.push({ start: beats[i], end: i + m < beats.length ? beats[i + m] : beats[i + m - 1] + 60 / bpm, beat: i });
    barVectors.push(centred(beatsOf.flatMap((b) => b.chroma)));
    barLoudness.push(10 * Math.log10(mean(beatsOf.map((b) => b.energy)) + 1e-12));
  }
  // The key: from what sounds over the whole song and what the bass plays
  // in its last bars that are not silent.
  const total = new Array(12).fill(0), bassTotal = new Array(12).fill(0), finalBass = new Array(12).fill(0);
  const sum = (into, from, a, b) => {
    for (let t = Math.max(0, a); t < Math.min(n, b); t++) for (let p = 0; p < 12; p++) into[p] += from[t * 12 + p];
  };
  sum(total, features.tones, 0, n);
  sum(bassTotal, features.bassTones, 0, n);
  const audible = bars.map((_, k) => k).filter((k) => barLoudness[k] > Math.max(...barLoudness) - 20);
  for (const k of audible.slice(-2)) sum(finalBass, features.bassTones, Math.round(bars[k].start / frame), Math.round(bars[k].end / frame));
  const key = keyOf(total, bassTotal, finalBass);

  const hooks = findHooks(barVectors, barLoudness).map((h) => {
    // The occurrence most like all the others is transcribed.
    const alike = (a) => h.occurrences.reduce((s, b) => s + (a === b ? 0 : mean(Array.from({ length: h.bars }, (_, k) => dot(barVectors[a + k], barVectors[b + k])))), 0);
    const pick = h.occurrences.reduce((a, b) => (alike(b) > alike(a) + 1e-6 ? b : a));
    return { ...h, pick, start: bars[pick].start, end: bars[pick + h.bars - 1].end };
  });
  return {
    duration: n * frame,
    bpm,
    heardTempo,
    beatsPerBar: m,
    metreConfidence: metre.confidence,
    beats,
    bars: bars.map(({ start, end }) => ({ start, end })),
    key,
    hooks,
    steadiness,
    ...(debug ? { barVectors, barLoudness } : {}),
  };
}

/**
 * The grid for one stretch of the song, from the beats in it: {bpm, offset}
 * with offset the time of its first downbeat, as quantize wants it.
 */
export function gridOf(analysis, startBar, bars) {
  const from = analysis.bars[startBar].start, to = analysis.bars[Math.min(analysis.bars.length - 1, startBar + bars - 1)].end;
  const idx = [], times = [];
  analysis.beats.forEach((b, i) => { if (b >= from - 0.01 && b <= to + 0.01) { idx.push(i); times.push(b); } });
  if (idx.length < 4) return { bpm: analysis.bpm, offset: from };
  const fit = line(idx, times);
  const first = idx[0];
  return { bpm: Math.round((60 / fit.slope) * 10) / 10, offset: fit.at(first) };
}

const clock = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** A short text of what the analysis found, to send back when something is off. */
export function report(analysis, { file = '', version = '', chosen = null, notes = null, heard = null } = {}) {
  const a = analysis;
  const lines = [
    `Yalla Studio ${version}${file ? ` · ${file}` : ''} · ${clock(a.duration)} min`,
    `Tempo ${a.bpm} BPM (Abweichung ±${Math.round(a.steadiness * 1000)} ms) · ${a.beatsPerBar}/4 (Sicherheit ${a.metreConfidence})` +
      ` · Takt-Eins ${a.bars.length ? clock(a.bars[0].start) : '–'} · ${a.bars.length} Takte`,
    `Tonart ${a.key.name}`,
    'Hook-Vorschläge:',
    ...a.hooks.map((h, i) => `  ${i + 1}. Takt ${h.pick + 1}–${h.pick + h.bars} (${clock(h.start)}–${clock(h.end)}) · ${h.bars} Takte · ${h.repeats}× im Lied` +
      ` (Takt ${h.occurrences.map((o) => o + 1).join(', ')}) · ${h.loudness >= 0 ? '+' : ''}${h.loudness} dB${chosen === i ? '  ← gewählt' : ''}`),
  ];
  if (chosen === 'all') lines.push('Gewählt: ganzes Lied');
  if (heard != null) lines.push(`Erkennung: ${heard} Töne gehört · Melodie ${notes ?? '–'} Noten`);
  return lines.join('\n');
}
