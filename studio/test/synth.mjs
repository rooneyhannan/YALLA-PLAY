// Small songs made up in code, for testing the song analysis: drums, bass,
// chords and a melody, mixed to mono at 22 050 Hz. Each comes with the
// truth the analysis should find (tempo, metre, bar lines, key, hook).

export const RATE = 22050;

/** A repeatable pseudo-random generator, so every run hears the same noise. */
export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

export class Mix {
  constructor(seconds, seed = 1) {
    this.out = new Float32Array(Math.ceil(seconds * RATE));
    this.rand = random(seed);
  }

  /** A plucked or sung tone: a few harmonics, a soft attack, a decay. */
  tone(at, seconds, midi, gain, { harmonics = [1, 0.5, 0.3, 0.2, 0.1], decay = 1.5, attack = 0.01, vibrato = 0 } = {}) {
    const from = Math.round(at * RATE), n = Math.round(seconds * RATE);
    const f = hz(midi);
    const phases = harmonics.map(() => this.rand() * 2 * Math.PI);
    for (let i = 0; i < n && from + i < this.out.length; i++) {
      const t = i / RATE;
      const env = Math.min(1, t / attack) * Math.exp(-t / decay) * Math.min(1, (n - i) / (0.02 * RATE));
      const wobble = vibrato ? 1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t) : 1;
      let v = 0;
      harmonics.forEach((h, k) => { v += h * Math.sin(2 * Math.PI * f * (k + 1) * wobble * t + phases[k]); });
      this.out[from + i] += gain * env * v;
    }
  }

  kick(at, gain) {
    const from = Math.round(at * RATE);
    let phase = 0;
    for (let i = 0; i < 0.3 * RATE && from + i < this.out.length; i++) {
      const t = i / RATE;
      phase += (2 * Math.PI * (45 + 90 * Math.exp(-t / 0.03))) / RATE;
      this.out[from + i] += gain * Math.exp(-t / 0.12) * Math.sin(phase);
    }
  }

  snare(at, gain) {
    const from = Math.round(at * RATE);
    for (let i = 0; i < 0.2 * RATE && from + i < this.out.length; i++) {
      const t = i / RATE;
      this.out[from + i] += gain * Math.exp(-t / 0.06) * (0.7 * (this.rand() * 2 - 1) + 0.4 * Math.sin(2 * Math.PI * 190 * t));
    }
  }

  hat(at, gain) {
    const from = Math.round(at * RATE);
    let last = 0;
    for (let i = 0; i < 0.05 * RATE && from + i < this.out.length; i++) {
      const v = this.rand() * 2 - 1;
      this.out[from + i] += gain * Math.exp(-i / RATE / 0.012) * (v - last);
      last = v;
    }
  }

  /** A darbuka: doum (deep, from the middle of the skin) or tek (dry, from the rim). */
  darbuka(at, gain, doum) {
    const from = Math.round(at * RATE);
    for (let i = 0; i < 0.25 * RATE && from + i < this.out.length; i++) {
      const t = i / RATE;
      this.out[from + i] += doum
        ? gain * Math.exp(-t / 0.09) * Math.sin(2 * Math.PI * (95 + 40 * Math.exp(-t / 0.02)) * t)
        : gain * Math.exp(-t / 0.025) * (0.6 * (this.rand() * 2 - 1) + 0.5 * Math.sin(2 * Math.PI * 820 * t));
    }
  }

  noise(gain) {
    for (let i = 0; i < this.out.length; i++) this.out[i] += gain * (this.rand() * 2 - 1);
  }

  normalized() {
    let peak = 0;
    for (const v of this.out) peak = Math.max(peak, Math.abs(v));
    for (let i = 0; i < this.out.length; i++) this.out[i] *= 0.9 / peak;
    return this.out;
  }
}

const TRIADS = { '': [0, 4, 7], m: [0, 3, 7] };
/** Maqsum in eighths: doum, tek, –, tek, doum, –, tek, –. */
export const MAQSUM = [[0, true], [1, false], [3, false], [4, true], [6, false]];
/** `Dm` → {root: 2, tones: [0, 3, 7]} */
export function chord(name) {
  const roots = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
  const m = /^([A-G][b#]?)(m?)$/.exec(name);
  return { root: roots[m[1]], tones: TRIADS[m[2]] };
}

/**
 * A song from its sections, played in [order]. A section: {bars, chords
 * (one per bar), melody (per bar a list of [beat, beats, midi]) or null,
 * level (loudness of drums and melody, 0–1)}. The groove: 'pop' (kick on 1
 * and 3, snare on 2 and 4, eighth-note hats) or 'waltz' (bass on 1, chord
 * on 2 and 3). [shift] transposes it by semitones.
 */
export function song({ bpm, beatsPerBar, sections, order, lead = 0.73, groove = 'pop', seed = 7, tonic, hook, shift = 0 }) {
  const beat = 60 / bpm;
  const totalBars = order.reduce((n, name) => n + sections[name].bars, 0);
  const mix = new Mix(lead + totalBars * beatsPerBar * beat + 2, seed);
  const downbeats = [];
  const starts = {};
  let bar = 0;
  for (const name of order) {
    const section = sections[name];
    (starts[name] ??= []).push(bar);
    const level = section.level ?? 0.7;
    for (let k = 0; k < section.bars; k++, bar++) {
      const t0 = lead + bar * beatsPerBar * beat;
      downbeats.push(t0);
      const named = chord(section.chords[k % section.chords.length]);
      const c = { ...named, root: (named.root + shift + 12) % 12 };
      const bass = 36 + c.root;
      if (groove === 'pop') {
        for (let b = 0; b < beatsPerBar; b++) {
          const t = t0 + b * beat;
          if (b % 2 === 0) mix.kick(t, 0.8 * level + 0.2);
          else mix.snare(t, 0.35 * level + 0.1);
          mix.hat(t, 0.15);
          mix.hat(t + beat / 2, 0.1);
        }
        mix.tone(t0, 2 * beat, bass, 0.35, { harmonics: [1, 0.6, 0.3], decay: 0.8 });
        mix.tone(t0 + 2 * beat, 2 * beat, bass, 0.25, { harmonics: [1, 0.6, 0.3], decay: 0.8 });
        for (const i of c.tones) mix.tone(t0, beatsPerBar * beat, 60 + ((c.root + i) % 12), 0.07, { harmonics: [1, 0.3, 0.1], decay: 4, attack: 0.05 });
      } else if (groove === 'maqsum') {
        for (const [eighth, doum] of MAQSUM) mix.darbuka(t0 + (eighth * beat) / 2, doum ? 0.7 : 0.25 + 0.2 * level, doum);
        for (let b = 0; b < beatsPerBar; b++) mix.hat(t0 + b * beat + beat / 2, 0.05);
        mix.tone(t0, 1.5 * beat, bass, 0.35, { harmonics: [1, 0.6, 0.3], decay: 0.6 });
        mix.tone(t0 + 2 * beat, beat, bass, 0.25, { harmonics: [1, 0.6, 0.3], decay: 0.6 });
        for (const i of c.tones) {
          for (const b of [1, 3]) mix.tone(t0 + b * beat, 0.9 * beat, 60 + ((c.root + i) % 12), 0.06, { harmonics: [1, 0.4, 0.2], decay: 0.4 });
        }
      } else {
        mix.kick(t0, 0.4 + 0.3 * level);
        mix.tone(t0, beat, bass, 0.4, { harmonics: [1, 0.6, 0.3], decay: 0.6 });
        for (let b = 1; b < beatsPerBar; b++) {
          mix.hat(t0 + b * beat, 0.12);
          for (const i of c.tones) mix.tone(t0 + b * beat, 0.8 * beat, 60 + ((c.root + i) % 12), 0.06, { harmonics: [1, 0.4, 0.2], decay: 0.5 });
        }
      }
      for (const [at, length, midi] of section.melody?.[k] ?? []) {
        mix.tone(t0 + at * beat, length * beat, midi + shift, 0.12 + 0.18 * level, { harmonics: [1, 0.7, 0.45, 0.3, 0.15, 0.1], decay: 2.5, attack: 0.03, vibrato: 0.003 });
      }
    }
  }
  mix.noise(0.002);
  return {
    samples: mix.normalized(),
    rate: RATE,
    truth: { bpm, beatsPerBar, downbeats, tonic: (tonic + shift + 12) % 12, hookStarts: starts[hook], hookBars: sections[hook].bars, starts },
  };
}

/** A pop song in D minor at 100 BPM: intro, verse, chorus (three times), bridge. */
export function popSong(options = {}) {
  const D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, Bb4 = 70, C5 = 72, D5 = 74, E5 = 76, F5 = 77;
  const verse = [
    [[0, 1, D4], [1, 1, F4], [2, 2, A4]],
    [[0, 1, G4], [1, 1, F4], [2, 1, E4], [3, 1, D4]],
    [[0, 1.5, Bb4], [1.5, 0.5, A4], [2, 2, G4]],
    [[0, 1, D4], [1, 1, E4], [2, 2, F4]],
    [[0, 1, E4], [1, 1, G4], [2, 2, C5]],
    [[0, 1, C5], [1, 1, Bb4], [2, 2, A4]],
    [[0, 2, F4], [2, 1, A4], [3, 1, C5]],
    [[0, 2, A4], [2, 2, E4]],
  ];
  const chorus = [
    [[0, 0.5, D5], [0.5, 0.5, D5], [1, 1, F5], [2, 1.5, E5], [3.5, 0.5, D5]],
    [[0, 1, C5], [1, 1, E5], [2, 2, G4]],
    [[0, 0.5, A4], [0.5, 0.5, D5], [1, 1, F5], [2, 1, A4], [3, 1, D5]],
    [[0, 3, D5], [3, 1, C5]],
    [[0, 0.5, Bb4], [0.5, 0.5, D5], [1, 1, F5], [2, 1.5, E5], [3.5, 0.5, D5]],
    [[0, 1, E5], [1, 1, C5], [2, 2, G4]],
    [[0, 1, A4], [1, 1, C5], [2, 1, E5], [3, 1, D5]],
    [[0, 4, D5]],
  ];
  return song({
    bpm: 100,
    beatsPerBar: 4,
    tonic: 2,
    hook: 'chorus',
    sections: {
      intro: { bars: 4, chords: ['Dm', 'Gm', 'C', 'A'], melody: null, level: 0.3 },
      verse: { bars: 8, chords: ['Dm', 'Dm', 'Gm', 'Gm', 'C', 'C', 'F', 'A'], melody: verse, level: 0.5 },
      chorus: { bars: 8, chords: ['Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'A', 'Dm'], melody: chorus, level: 1 },
      bridge: { bars: 4, chords: ['Gm', 'Gm', 'A', 'A'], melody: [[[0, 4, G4]], [[0, 4, Bb4]], [[0, 4, A4]], [[0, 4, E4]]], level: 0.6 },
    },
    order: ['intro', 'verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus', 'intro'],
    ...options,
  });
}

/** A waltz in G major at 138 BPM: a verse twice, its refrain three times. */
export function waltz(options = {}) {
  const G4 = 67, A4 = 69, B4 = 71, C5 = 72, D5 = 74, E5 = 76, Fs5 = 78, G5 = 79;
  const verse = [
    [[0, 2, B4], [2, 1, A4]], [[0, 3, G4]], [[0, 2, A4], [2, 1, B4]], [[0, 3, A4]],
    [[0, 2, B4], [2, 1, C5]], [[0, 3, D5]], [[0, 2, C5], [2, 1, A4]], [[0, 3, G4]],
  ];
  const refrain = [
    [[0, 1, D5], [1, 1, G5], [2, 1, Fs5]], [[0, 3, E5]], [[0, 1, C5], [1, 1, E5], [2, 1, D5]], [[0, 3, B4]],
    [[0, 1, A4], [1, 1, D5], [2, 1, C5]], [[0, 2, B4], [2, 1, A4]], [[0, 1, Fs5], [1, 1, E5], [2, 1, Fs5]], [[0, 3, G5]],
  ];
  return song({
    bpm: 138,
    beatsPerBar: 3,
    tonic: 7,
    hook: 'refrain',
    groove: 'waltz',
    sections: {
      verse: { bars: 8, chords: ['G', 'G', 'D', 'D', 'G', 'G', 'D', 'G'], melody: verse, level: 0.4 },
      refrain: { bars: 8, chords: ['G', 'C', 'Am', 'G', 'D', 'G', 'D', 'G'], melody: refrain, level: 1 },
    },
    order: ['verse', 'refrain', 'verse', 'refrain', 'refrain'],
    lead: 0.41,
    ...options,
  });
}

/** An Arabic song in D Hijaz at 112 BPM over maqsum: an instrumental
 * lazma (the riff the song is known by) four times, a verse twice. */
export function hijazSong(options = {}) {
  const D4 = 62, Eb4 = 63, Fs4 = 66, G4 = 67, A4 = 69, Bb4 = 70, C5 = 72, D5 = 74;
  const lazma = [
    [[0, 0.5, D5], [0.5, 0.5, C5], [1, 0.5, Bb4], [1.5, 0.5, A4], [2, 1, Bb4], [3, 1, A4]],
    [[0, 0.5, G4], [0.5, 0.5, Fs4], [1, 1, Eb4], [2, 2, D4]],
    [[0, 0.5, Fs4], [0.5, 0.5, G4], [1, 0.5, A4], [1.5, 0.5, Bb4], [2, 1, C5], [3, 1, Bb4]],
    [[0, 1, A4], [1, 1, G4], [2, 2, A4]],
  ];
  const verse = [
    [[0, 2, A4], [2, 2, G4]], [[0, 4, Fs4]], [[0, 2, G4], [2, 2, A4]], [[0, 4, D4]],
    [[0, 2, Fs4], [2, 2, G4]], [[0, 4, A4]], [[0, 2, G4], [2, 2, Fs4]], [[0, 4, D4]],
  ];
  return song({
    bpm: 112,
    beatsPerBar: 4,
    tonic: 2,
    hook: 'lazma',
    groove: 'maqsum',
    sections: {
      lazma: { bars: 4, chords: ['D', 'D', 'Gm', 'D'], melody: lazma, level: 1 },
      verse: { bars: 8, chords: ['D', 'D', 'Gm', 'D', 'D', 'Cm', 'Gm', 'D'], melody: verse, level: 0.5 },
    },
    order: ['lazma', 'lazma', 'verse', 'lazma', 'verse', 'lazma'],
    lead: 1.1,
    ...options,
  });
}
