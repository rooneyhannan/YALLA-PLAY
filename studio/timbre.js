// Which string a note was played on, by its sound. A stiff string's overtones
// lie a little higher than whole multiples of its pitch: the nth at
// n f √(1 + B n²). The thicker the string and the shorter it is fretted, the
// larger B is, so the same pitch has another B on every string. And whether it
// was played at all: only its own overtones tell.
import { makeFft } from './voice.js';
import { loudness, OPEN_STRINGS } from './transcribe.js';

/**
 * log₂ B of the open strings, e' to E: of two sets of steel strings, medians
 * over the reels measured, and over GuitarSet's guitar, strung heavier; and of
 * a classical guitar's nylon strings, where the g is the stiffest.
 */
const SETS = [[-16.2, -14.4, -15.5, -14.5, -13.8, -12.6], [-15.3, -13.8, -15.05, -14.3, -13.3, -11.5], [-14.6, -13.8, -12.8, -14.5, -14.9, -14.9]];
const SIZE = 8192, HIGHEST = 19;
/** Overtones of two notes nearer than this (Hz) are one to the ear; fewer than [LEAST] of its own tell nothing. */
const APART = 15, LEAST = 4;
/** How far off (cents) a guitar may be tuned. */
const TUNINGS = Array.from({ length: 21 }, (_, i) => 2 ** ((i - 10) * 3 / 1200));

/** The notes' loudness over their surroundings, by frequency, from 30 ms after [start]: {at(Hz)}. */
function spectrum(fft, samples, rate, start, seconds) {
  const from = Math.round((start + 0.03) * rate), count = Math.min(Math.round(seconds * rate), samples.length - from, SIZE);
  if (from < 0 || count < 0.08 * rate) return null;
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), half = SIZE / 2;
  for (let i = 0; i < count; i++) re[i] = samples[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (count - 1)));
  fft(re, im);
  const loud = new Float64Array(half), sum = new Float64Array(half + 1);
  for (let k = 0; k < half; k++) {
    loud[k] = Math.log(Math.hypot(re[k], im[k]) + 1e-6);
    sum[k + 1] = sum[k] + loud[k];
  }
  const hz = rate / SIZE, near = Math.round(150 / hz);
  const over = loud.map((v, k) => {
    const a = Math.max(0, k - near), b = Math.min(half, k + near);
    return Math.max(0, v - (sum[b] - sum[a]) / (b - a));
  });
  return (f) => {
    const x = f / hz, k = Math.floor(x);
    return k + 1 < half ? over[k] + (x - k) * (over[k + 1] - over[k]) : 0;
  };
}

/**
 * The notes with {strings}: for each of the [SETS], per string, e' to E, how
 * much worse the note's overtones fit it than the best string of any set; null
 * where the pitch is not on it. Which set was played shows over the whole
 * piece (gripTab). A note without enough sound to tell by has no {strings}.
 */
export function withStrings(notes, samples, rate, { seconds = 0.2 } = {}) {
  const fft = makeFft(SIZE);
  return notes.map((n) => {
    const loud = spectrum(fft, samples, rate, n.start, seconds);
    const pitch = 440 * 2 ** ((n.midi - 69) / 12), count = Math.min(24, Math.floor(Math.min(6500, rate / 2 - 200) / pitch));
    if (!loud || count < LEAST) return n;
    // Overtones a note struck with it has too say nothing about this one's string.
    const others = notes.filter((o) => o.midi !== n.midi && Math.abs(o.start - n.start) < 0.05).map((o) => 440 * 2 ** ((o.midi - 69) / 12));
    const all = Array.from({ length: count }, (_, k) => k + 1);
    const alone = all.filter((k) => !others.some((f) => Math.abs(k * pitch - Math.max(1, Math.round((k * pitch) / f)) * f) < APART));
    const own = alone.length < LEAST ? all : alone;
    // How loud its overtones are where a string this stiff has them, a little out of tune or not.
    const fit = (stiff) => {
      const at = own.map((k) => k * pitch * Math.sqrt(1 + stiff * k * k));
      return Math.max(...TUNINGS.map((tuned) => at.reduce((sum, f) => sum + loud(f * tuned), 0))) / own.length;
    };
    const fits = SETS.map((set) => OPEN_STRINGS.map((open, s) => {
      const fret = n.midi - open;
      return fret < 0 || fret > HIGHEST ? null : Math.max(...[-0.1, 0, 0.1].map((off) => fit(2 ** (set[s] + fret / 6 + off))));
    }));
    const found = fits.flat().filter((x) => x != null), top = Math.max(...found);
    return found.length ? { ...n, strings: fits.map((f) => f.map((x) => (x == null ? null : top - x))) } : n;
  });
}

const middle = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/**
 * The notes with what only their [own] overtones say, those no other note
 * sounding shares: by how many dB they get louder where the note starts
 * ({rise}), and how far they stand out of the sound beside them then ({over}).
 * An octave stirred by a stroke, or a string ringing on, does neither. A note
 * that shares them all has no {own}. [among]: the notes sounding.
 */
export function withOwn(notes, samples, rate, among = notes) {
  const count = Math.round(0.12 * rate), db = (a, b) => 20 * Math.log10((a + 2e-5) / (b + 2e-5));
  const pitchOf = (n) => 440 * 2 ** ((n.midi - 69) / 12);
  return notes.map((n) => {
    const pitch = pitchOf(n);
    const others = among.filter((o) => o.midi !== n.midi && o.amplitude >= 0.35 && o.start < n.start + 0.08 && o.start + o.duration > n.start - 0.05).map(pitchOf);
    const rises = [], overs = [];
    for (let k = 1; k <= 10 && k * pitch < 5000; k++) {
      if (others.some((f) => Math.abs(k * pitch - Math.max(1, Math.round((k * pitch) / f)) * f) < 18)) continue;
      const f = k * pitch * Math.sqrt(1 + 5e-5 * k * k), at = (t, hz = f) => loudness(samples, Math.round((n.start + t) * rate), count, hz, rate);
      const after = Math.max(at(0.03), at(0.06));
      rises.push(db(after, at(-0.14)));
      overs.push(db(after, Math.max(at(0.03, f - 30), at(0.03, f + 30))));
    }
    return rises.length ? { ...n, own: { rise: middle(rises), over: middle(overs) } } : n;
  });
}
