// A recording played slower at the same pitch, so that the note recognition,
// which hears one frame every 11.6 ms and drops notes shorter than 11 of
// them, gets twice the frames for a fast run.
import { makeFft } from './voice.js';

/**
 * [x] made [factor] times as long, every pitch kept: a phase vocoder that
 * moves each partial's phase on by its own frequency and the bins around it
 * with it, and starts anew at an attack so that it stays sharp.
 */
export function slower(x, factor = 2, { size = 2048 } = {}) {
  const out = new Float32Array(Math.round(x.length * factor));
  const hop = size / 4, step = hop / factor, half = size / 2;
  const fft = makeFft(size), window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const re = new Float64Array(size), im = new Float64Array(size);
  const mag = new Float64Array(half + 1), phase = new Float64Array(half + 1);
  const lastMag = new Float64Array(half + 1), lastPhase = new Float64Array(half + 1);
  const turned = new Float64Array(half + 1), next = new Float64Array(half + 1); // the phases written
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  let read = 0; // where the frame before was read
  for (let frame = 0; ; frame++) {
    const to = frame * hop - half; // both frames are centred: the first on 0
    if (to >= out.length) break;
    const from = Math.round(frame * step) - half, moved = from - read;
    read = from;
    for (let i = 0; i < size; i++) { re[i] = (x[from + i] ?? 0) * window[i]; im[i] = 0; }
    fft(re, im);
    let rise = 0, before = 1e-9;
    for (let k = 0; k <= half; k++) {
      mag[k] = Math.hypot(re[k], im[k]);
      phase[k] = Math.atan2(im[k], re[k]);
      rise += Math.max(0, mag[k] - lastMag[k]);
      before += lastMag[k];
    }
    if (frame === 0 || rise > 0.6 * before) {
      next.set(phase);
    } else {
      const peaks = [];
      for (let k = 0; k <= half; k++) {
        const m = mag[k];
        if (m > (mag[k - 1] ?? 0) && m > (mag[k - 2] ?? 0) && m >= (mag[k + 1] ?? 0) && m >= (mag[k + 2] ?? 0)) peaks.push(k);
      }
      let start = 0;
      for (let p = 0; p < peaks.length; p++) {
        const k = peaks[p], end = p + 1 < peaks.length ? (k + peaks[p + 1]) >> 1 : half;
        const expected = 2 * Math.PI * k * moved / size;
        const speed = (expected + wrap(phase[k] - lastPhase[k] - expected)) / moved;
        const turn = turned[k] + speed * hop - phase[k];
        for (let b = start; b <= end; b++) next[b] = phase[b] + turn;
        start = end + 1;
      }
      if (!peaks.length) next.set(phase);
    }
    for (let k = 0; k <= half; k++) {
      turned[k] = wrap(next[k]);
      re[k] = mag[k] * Math.cos(turned[k]);
      im[k] = mag[k] * Math.sin(turned[k]);
      if (k > 0 && k < half) { re[size - k] = re[k]; im[size - k] = -im[k]; }
    }
    im[0] = im[half] = 0;
    lastMag.set(mag);
    lastPhase.set(phase);
    fft(re, im, true);
    // Squared Hann windows a quarter apart add up to 1.5.
    for (let i = Math.max(0, -to); i < size && to + i < out.length; i++) out[to + i] += re[i] * window[i] / (size * 1.5);
  }
  return out;
}
