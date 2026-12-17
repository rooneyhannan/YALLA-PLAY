// The singing voice of a recording, on the device: UVR's MDX-Net model takes
// the voice out of the mix, then ROSVOT (with its RMVPE pitch model) writes
// the notes sung. The models run in ONNX Runtime; everything around them,
// the spectra, the pitch curve and the note boundaries, is here, the same
// steps as in the models' own Python code (see studio/README.md).
//
// The functions take the ONNX Runtime module and sessions as arguments, so
// this file runs in a worker, on a page and under Node alike.

// ---------------------------------------------------------------- signal

/** [x] at [from] Hz resampled to [to] Hz (windowed sinc, low-passed below the lower Nyquist). */
export function resample(x, from, to, { zeros = 24 } = {}) {
  if (from === to) return Float32Array.from(x);
  const ratio = to / from, cutoff = Math.min(1, ratio) * 0.97;
  const n = Math.floor(x.length * ratio), out = new Float32Array(n);
  const half = Math.ceil(zeros / cutoff);
  for (let i = 0; i < n; i++) {
    const t = i / ratio, c = Math.floor(t);
    let sum = 0;
    for (let j = Math.max(0, c - half + 1); j <= Math.min(x.length - 1, c + half); j++) {
      const d = t - j, a = Math.PI * cutoff * d;
      const w = 0.5 + 0.5 * Math.cos(Math.PI * d / (half + 1));
      sum += x[j] * (a === 0 ? 1 : Math.sin(a) / a) * w;
    }
    out[i] = sum * cutoff;
  }
  return out;
}

/** A complex FFT of any length made of factors 2, 3 and 5 (7680 = 2⁹·3·5):
 * fft(re, im) transforms in place; inverse = true for the unscaled inverse. */
export function makeFft(n) {
  const factors = [];
  for (let m = n, f = 2; m > 1;) {
    if (m % f === 0) { factors.push(f); m /= f; } else if (++f > 5) throw new Error(`FFT length ${n}: only factors 2, 3, 5`);
  }
  const cos = new Float64Array(n), sin = new Float64Array(n);
  for (let k = 0; k < n; k++) { cos[k] = Math.cos(2 * Math.PI * k / n); sin[k] = Math.sin(2 * Math.PI * k / n); }
  const tr = new Float64Array(n), ti = new Float64Array(n);
  // Recursive decimation in time: x[start + stride·j], length len, into out[offset…].
  function step(xr, xi, start, stride, len, depth, or, oi, offset, sign) {
    if (len === 1) { or[offset] = xr[start]; oi[offset] = xi[start]; return; }
    const p = factors[depth], m = len / p;
    for (let q = 0; q < p; q++) step(xr, xi, start + q * stride, stride * p, m, depth + 1, or, oi, offset + q * m, sign);
    // Butterflies of radix p over the p sub-transforms of length m.
    const tw = n / len, br = new Float64Array(p), bi = new Float64Array(p);
    for (let k = 0; k < m; k++) {
      for (let q = 0; q < p; q++) {
        const idx = (q * k * tw) % n, r = or[offset + q * m + k], i = oi[offset + q * m + k];
        const c = cos[idx], s = sign * sin[idx];
        br[q] = r * c - i * s; bi[q] = r * s + i * c;
      }
      for (let u = 0; u < p; u++) {
        let sr = 0, si = 0;
        for (let q = 0; q < p; q++) {
          const idx = ((q * u * m * tw) % n);
          const c = cos[idx], s = sign * sin[idx];
          sr += br[q] * c - bi[q] * s; si += br[q] * s + bi[q] * c;
        }
        tr[offset + u * m + k] = sr; ti[offset + u * m + k] = si;
      }
    }
    for (let k = 0; k < len; k++) { or[offset + k] = tr[offset + k]; oi[offset + k] = ti[offset + k]; }
  }
  const ar = new Float64Array(n), ai = new Float64Array(n);
  return (re, im, inverse = false) => {
    ar.set(re); ai.set(im);
    step(ar, ai, 0, 1, n, 0, re, im, 0, inverse ? 1 : -1);
  };
}

// ---------------------------------------------------------------- the voice out of the mix

/** UVR-MDX-NET-Voc_FT's spectrum, as its Python inference cuts it. */
export const MDX = { nFft: 7680, hop: 1024, dimF: 3072, dimT: 256, rate: 44100 };

/**
 * The voice of a stereo mix at 44.1 kHz ([left, right] Float32Arrays), with
 * the MDX-Net session [session] (input and output [1, 4, 3072, 256]: left
 * real, left imaginary, right real, right imaginary). Answers the voice in
 * mono at 44.1 kHz. pause(p) is awaited after each piece (progress 0…1).
 */
export async function separate(ort, session, [left, right], { pause = async () => {} } = {}) {
  const { nFft, hop, dimF, dimT } = MDX;
  const chunk = hop * (dimT - 1), trim = nFft / 2, gen = chunk - 2 * trim, bins = nFft / 2 + 1;
  const n = left.length, pad = gen - (n % gen), total = n + pad;
  const padded = (x) => { const p = new Float32Array(trim + total + trim); p.set(x, trim); return p; };
  const L = padded(left), R = padded(right ?? left);
  const fft = makeFft(nFft), re = new Float64Array(nFft), im = new Float64Array(nFft);
  const win = Float64Array.from({ length: nFft }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / nFft));
  // The window's overlapped square, what torch.istft divides by.
  const span = chunk + nFft, envelope = new Float64Array(span);
  for (let t = 0; t < dimT; t++) for (let i = 0; i < nFft; i++) envelope[t * hop + i] += win[i] * win[i];
  const voice = new Float32Array(n), input = new Float32Array(4 * dimF * dimT), name = session.inputNames[0];
  const reflect = (x, from, i) => { // torch.stft(center = True) pads by reflection
    let k = i - nFft / 2;
    if (k < 0) k = -k; else if (k >= chunk) k = 2 * (chunk - 1) - k;
    return x[from + k];
  };
  for (let from = 0; from < total; from += gen) {
    // Both channels in one transform: left real, right imaginary.
    for (let t = 0; t < dimT; t++) {
      for (let i = 0; i < nFft; i++) {
        const k = t * hop + i;
        re[i] = reflect(L, from, k) * win[i]; im[i] = reflect(R, from, k) * win[i];
      }
      fft(re, im);
      for (let f = 0; f < dimF; f++) {
        const g = (nFft - f) % nFft;
        const lr = (re[f] + re[g]) / 2, li = (im[f] - im[g]) / 2; // left = (Z[f] + conj Z[−f]) / 2
        const rr = (im[f] + im[g]) / 2, ri = (re[g] - re[f]) / 2; // right = (Z[f] − conj Z[−f]) / 2i
        const at = f * dimT + t;
        input[at] = lr; input[dimF * dimT + at] = li; input[2 * dimF * dimT + at] = rr; input[3 * dimF * dimT + at] = ri;
      }
    }
    const result = await session.run({ [name]: new ort.Tensor('float32', input, [1, 4, dimF, dimT]) });
    const y = result[session.outputNames[0]].data;
    // Back to sound: the two channels' spectra (bins above dimF silent) as
    // one complex signal, then overlap-add with the window.
    const out = new Float64Array(span);
    for (let t = 0; t < dimT; t++) {
      re.fill(0); im.fill(0);
      for (let f = 0; f < dimF; f++) {
        const at = f * dimT + t;
        const lr = y[at], li = y[dimF * dimT + at], rr = y[2 * dimF * dimT + at], ri = y[3 * dimF * dimT + at];
        if (f === 0) { re[0] = lr; im[0] = rr; continue; } // the real parts only, as irfft
        re[f] = lr - ri; im[f] = li + rr; // Z = L + iR
        const g = nFft - f; re[g] = lr + ri; im[g] = rr - li; // Z[−f] = conj L + i conj R
      }
      fft(re, im, true);
      // Mono: the mean of left (real) and right (imaginary).
      for (let i = 0; i < nFft; i++) out[t * hop + i] += (re[i] + im[i]) / 2 / nFft * win[i];
    }
    for (let i = trim; i < chunk - trim && from + i - trim < n; i++) {
      const k = i + nFft / 2; // istft drops the centre padding
      voice[from + i - trim] = envelope[k] > 1e-11 ? out[k] / envelope[k] : 0;
    }
    await pause(Math.min(1, (from + gen) / total));
  }
  return voice;
}

// ---------------------------------------------------------------- the notes sung

/** ROSVOT's settings (config.json next to the models). */
export const ROSVOT = {
  rate: 24000, hop: 128, noteBdThreshold: 0.8, noteBdMinGap: 90, noteBdRefMinGap: 40,
  noteNum: 85, noteStart: 30, wordBdThreshold: 0.9, wordBdMinGap: 90,
};

const roundHalfEven = (x) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 ? r - 1 : r; };

/** Boundary frames from boundary logits, as ROSVOT's regulate_boundary: above
 * [threshold] the most likely frame of each run; two closer than [minGap]
 * frames become one between them; each reference boundary is kept, the
 * nearest other one within [refGap] giving way. */
export function regulate(logits, threshold, minGap, { ref = null, refGap = 0, length = logits.length } = {}) {
  const T = logits.length, p = Float64Array.from(logits, (v) => 1 / (1 + Math.exp(-v)));
  const res = new Uint8Array(T);
  let last = -1, start = -1;
  for (let j = 0; j < T; j++) {
    if (p[j] > threshold) { if (start < 0) start = j; continue; }
    if (start >= 0 && start < j) {
      let idx = start;
      if (j - 1 > start) for (let k = start; k < j; k++) if (p[k] > p[idx]) idx = k;
      if (idx - last < minGap && last > 0) { idx = roundHalfEven((idx + last) / 2); res[last] = 0; }
      res[idx] = 1; last = idx; start = -1;
    }
  }
  if (ref && refGap > 0) {
    for (let j = 0; j < T; j++) {
      if (ref[j] !== 1) continue;
      const lo = Math.max(0, j - refGap), hi = Math.min(T, j + refGap);
      let sum = 0;
      for (let k = lo; k < hi; k++) sum += res[k];
      if (sum === 0) res[j] = 1;
      else if (sum === 1 && res[j] !== 1) for (let k = lo; k < hi; k++) res[k] = ref[k];
      else if (sum > 1) {
        for (let k = 1; k <= refGap; k++) {
          const a = Math.max(0, j - k);
          if (res[a] === 1 && ref[a] !== 1) { res[a] = 0; break; }
          const b = Math.min(T - 1, j + k);
          if (res[b] === 1 && ref[b] !== 1) { res[b] = 0; break; }
        }
        res[j] = 1;
      }
    }
  }
  res[0] = 0;
  for (let k = Math.max(0, length - 1); k < T; k++) res[k] = 0;
  return res;
}

/** RMVPE's salience [frames × 360] → f0 in Hz per 10 ms (0: unvoiced), its local average decoding. */
export function salienceToF0(sal, frames, { threshold = 0.03 } = {}) {
  const f0 = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    const row = sal.subarray(t * 360, t * 360 + 360);
    let c = 0;
    for (let k = 1; k < 360; k++) if (row[k] > row[c]) c = k;
    if (row[c] < threshold) continue;
    let ws = 0, cs = 0;
    for (let k = Math.max(0, c - 4); k < Math.min(360, c + 5); k++) { ws += row[k]; cs += row[k] * (k * 20 + 1997.3794084376191); }
    f0[t] = 10 * 2 ** (cs / (ws || 1) / 1200);
  }
  return f0;
}

/** The pitch curve ROSVOT is given, per frame of [hop] samples at [rate]:
 * {pitch: coarse bins 1…255, uv: 1 where unvoiced}. f0: RMVPE's, per 10 ms. */
export function pitchInput(f0In, frames, { rate = ROSVOT.rate, hop = ROSVOT.hop, fmin = 30, fmax = 12000, minGap = 6 } = {}) {
  const f0 = Float32Array.from(f0In, (v) => (v < fmin || v > fmax ? 0 : v));
  // glitches: a voiced run shorter than minGap + 1 frames between silences
  for (let i = 0; i < f0.length - minGap - 1; i++) {
    if (f0[i] !== 0 || f0[i + minGap + 1] !== 0) continue;
    let any = false;
    for (let k = i; k < i + minGap + 2; k++) any ||= f0[k] > 0;
    if (any) f0.fill(0, i, i + minGap + 2);
  }
  // onto ROSVOT's frames, by linear interpolation of the 10 ms curve
  const step = hop / rate, tMax = (f0.length - 1) * 0.01;
  const resampled = (src) => {
    const out = new Float32Array(frames);
    let last = 0, n = 0;
    for (let i = 0; i < frames; i++) {
      const t = i * step;
      if (t >= tMax - 1e-12) { out[i] = n ? last : src[src.length - 1]; continue; }
      const x = t / 0.01, k = Math.floor(x), a = x - k;
      out[i] = last = src[k] * (1 - a) + src[Math.min(src.length - 1, k + 1)] * a; n++;
    }
    return out;
  };
  const unvoiced = resampled(Float32Array.from(f0, (v) => (v === 0 ? 1 : 0)));
  const f = resampled(f0);
  const uv = new Uint8Array(frames), pitch = new BigInt64Array(frames);
  for (let i = 0; i < frames; i++) uv[i] = unvoiced[i] > 0.5 || f[i] === 0 ? 1 : 0;
  // log₂ f0 interpolated through the unvoiced frames, back to Hz, clipped to 50…900, unvoiced 0
  const lo = 1127 * Math.log(1 + 50 / 700), hi = 1127 * Math.log(1 + 900 / 700);
  for (let i = 0; i < frames; i++) {
    if (uv[i]) { pitch[i] = 1n; continue; }
    const hz = Math.min(900, Math.max(50, f[i]));
    let m = (1127 * Math.log(1 + hz / 700) - lo) * 254 / (hi - lo) + 1;
    m = Math.min(255, Math.max(1, m));
    pitch[i] = BigInt(Math.floor(m + 0.5));
  }
  return { pitch, uv };
}

/**
 * The notes sung in [audio24] (mono, 24 kHz) with [audio16] the same at
 * 16 kHz: [{start, end, midi}] in s. sessions: {rmvpe, mel, rwbd, rosvot,
 * pitch}. Up to about 20 s at a time, as ROSVOT was trained; longer is cut
 * at its quietest moments.
 */
export async function singNotes(ort, sessions, audio24, audio16, { config = ROSVOT, pause = async () => {} } = {}) {
  const { rate, hop } = config, frames = Math.ceil(audio24.length / hop);
  const pieces = cutAtRests(audio24, rate, hop, 3900);
  const notes = [];
  for (const [k, [a, b]] of pieces.entries()) {
    const part24 = audio24.subarray(a * hop, Math.min(audio24.length, b * hop));
    const from16 = Math.round(a * hop * 16000 / rate), to16 = Math.min(audio16.length, Math.round(b * hop * 16000 / rate));
    for (const n of await piece(ort, sessions, part24, audio16.subarray(from16, to16), config)) {
      notes.push({ start: n.start + a * hop / rate, end: n.end + a * hop / rate, midi: n.midi });
    }
    await pause((k + 1) / pieces.length);
  }
  return frames ? notes : [];
}

/** Frame ranges [[from, to]] of at most [most] frames, cut where it is quietest. */
export function cutAtRests(audio, rate, hop, most) {
  const T = Math.ceil(audio.length / hop);
  const level = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    let s = 0;
    const end = Math.min(audio.length, (t + 1) * hop);
    for (let i = t * hop; i < end; i++) s += audio[i] * audio[i];
    level[t] = s;
  }
  const cut = (a, b) => {
    if (b - a <= most) return [[a, b]];
    // the quietest 50 ms in the middle half
    const w = Math.round(0.05 * rate / hop);
    let best = a + Math.floor((b - a) / 2), quiet = Infinity;
    for (let t = a + Math.floor((b - a) / 4); t < b - Math.floor((b - a) / 4); t++) {
      let s = 0;
      for (let k = t; k < Math.min(b, t + w); k++) s += level[k];
      if (s < quiet) { quiet = s; best = t + Math.floor(w / 2); }
    }
    return [...cut(a, best), ...cut(best, b)];
  };
  return cut(0, T);
}

async function piece(ort, S, audio24, audio16, cfg) {
  const { rate, hop } = cfg;
  const T = Math.ceil(audio24.length / hop), Tp = Math.ceil(T / 16) * 16; // ROSVOT's UNet halves four times
  if (T < 16) return [];
  const run = async (s, feeds) => s.run(feeds);
  const tensor = (type, data, dims) => new ort.Tensor(type, data, dims);
  const sal = (await run(S.rmvpe, { audio: tensor('float32', Float32Array.from(audio16), [1, audio16.length]) })).salience;
  const n16 = Math.min(sal.dims[1], Math.ceil((audio16.length + 1) / 160));
  const { pitch, uv } = pitchInput(salienceToF0(sal.data, n16), T, { rate, hop });
  const melOut = (await run(S.mel, { audio: tensor('float32', Float32Array.from(audio24), [1, audio24.length]) })).mel;
  const bins = melOut.dims[2], mel = new Float32Array(Tp * 40);
  for (let t = 0; t < Math.min(T, melOut.dims[1]); t++) mel.set(melOut.data.subarray(t * bins, t * bins + 40), t * 40);
  const longs = (src) => { const out = new BigInt64Array(Tp); for (let i = 0; i < src.length; i++) out[i] = BigInt(src[i]); return out; };
  const pitchP = new BigInt64Array(Tp); pitchP.set(pitch);
  const feedsOf = () => ({ mel: tensor('float32', mel, [1, Tp, 40]), pitch: tensor('int64', pitchP, [1, Tp]), uv: tensor('int64', longs(uv), [1, Tp]) });
  const gap = (ms) => Math.round(ms * rate / 1000 / hop);
  const wl = (await run(S.rwbd, feedsOf())).word_bd_logits.data;
  const wordBd = regulate(wl, cfg.wordBdThreshold, gap(cfg.wordBdMinGap), { length: T });
  const out = await run(S.rosvot, { ...feedsOf(), word_bd: tensor('int64', longs(wordBd), [1, Tp]) });
  const noteBd = regulate(out.note_bd_logits.data, cfg.noteBdThreshold, gap(cfg.noteBdMinGap), { ref: wordBd, refGap: gap(cfg.noteBdRefMinGap), length: T });
  const mel2note = new BigInt64Array(Tp);
  let count = 0;
  for (let t = 0; t < Tp; t++) { count += noteBd[t]; mel2note[t] = BigInt(count); }
  const logits = (await run(S.pitch, { feat: out.feat, mel2note: tensor('int64', mel2note, [1, Tp]) })).note_logits;
  const classes = logits.dims[2], bounds = [0];
  for (let t = 1; t < T; t++) if (noteBd[t]) bounds.push(t);
  bounds.push(T - 1);
  const notes = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    let best = 0;
    for (let c = 1; c < classes; c++) if (logits.data[k * classes + c] > logits.data[k * classes + best]) best = c;
    if (best > cfg.noteNum || best < cfg.noteStart) continue; // unvoiced
    notes.push({ start: bounds[k] * hop / rate, end: bounds[k + 1] * hop / rate, midi: best });
  }
  return notes;
}
