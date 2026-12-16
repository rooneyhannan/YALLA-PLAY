// Songs whose melody is hard to hear out, for testing the melody reader:
// strings playing it legato with vibrato (often in octaves) over qanun
// arpeggios in the same register, a voice gliding between notes over
// piano chords, a synth riff over strummed chords. Every song has the hook
// three times, each time played a little differently, and knows its
// melody: the truth to measure against.
import { MAQSUM, Mix, RATE, chord, hz, random } from './synth.mjs';

/**
 * One continuous line, as a bow or a voice plays it: the pitch glides into
 * each note (portamento), the loudness dips a little between notes and
 * swells into each, with vibrato. notes: [{at, dur, midi}] in seconds.
 */
function line(mix, notes, gain, { harmonics, vibrato = 0.012, glide = 0.05, attack = 0.08, rand }) {
  let phase = harmonics.map(() => rand() * 2 * Math.PI);
  for (let k = 0; k < notes.length; k++) {
    const n = notes[k], before = notes[k - 1];
    const joined = before && n.at - (before.at + before.dur) < 0.02;
    const from = Math.round(n.at * RATE), length = Math.round(n.dur * RATE);
    const f1 = hz(n.midi), f0 = joined ? hz(before.midi) : f1;
    for (let i = 0; i < length && from + i < mix.out.length; i++) {
      const t = i / RATE;
      const f = (t < glide ? f0 + (f1 - f0) * (t / glide) : f1) * (1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t / 0.25));
      const env = (joined ? 0.75 + 0.25 * Math.min(1, t / attack) : Math.min(1, t / attack)) * Math.min(1, (length - i) / (0.03 * RATE));
      let v = 0;
      harmonics.forEach((h, j) => {
        phase[j] += (2 * Math.PI * f * (j + 1)) / RATE;
        v += h * Math.sin(phase[j]);
      });
      mix.out[from + i] += gain * env * v;
    }
  }
}

const TIMBRES = {
  strings: [1, 0.55, 0.4, 0.3, 0.22, 0.16, 0.12, 0.09, 0.07, 0.05],
  voice: [1, 0.8, 0.35, 0.5, 0.2, 0.12, 0.06],
  synth: [1, 0.45, 0.3, 0.22, 0.17, 0.13, 0.1],
};

/**
 * A song: [order] of sections {bars, chords, melody (per bar [beat, beats,
 * midi]) or null}; the hook is the section named 'hook'. lead: 'strings'
 * (with the octave below, as a string section plays), 'voice' or 'synth';
 * band: 'arabic' (qanun arpeggios in eighths, bass on the doum, darbuka
 * maqsum), 'pop' (piano chords off the beat, bass, drums) or 'rock'
 * (strummed chords in eighths, bass, drums).
 */
export function arrangement({ bpm, beatsPerBar = 4, tonic, sections, order, lead, band, seed = 11, lead0 = 0.6 }) {
  const beat = 60 / bpm;
  const rand = random(seed);
  const totalBars = order.reduce((n, name) => n + sections[name].bars, 0);
  const mix = new Mix(lead0 + totalBars * beatsPerBar * beat + 2, seed);
  const downbeats = [];
  const hookStarts = [];
  const leadNotes = [];
  let bar = 0, time = 0;
  for (const name of order) {
    const section = sections[name];
    if (name === 'hook') hookStarts.push(bar);
    const take = time++;
    for (let k = 0; k < section.bars; k++, bar++) {
      const t0 = lead0 + bar * beatsPerBar * beat;
      downbeats.push(t0);
      const c = chord(section.chords[k % section.chords.length]);
      const tones = c.tones.map((i) => (c.root + i) % 12);
      const bass = 36 + c.root;
      if (band === 'arabic') {
        for (const [eighth, doum] of MAQSUM) mix.darbuka(t0 + (eighth * beat) / 2, doum ? 0.6 : 0.3, doum);
        mix.tone(t0, 1.5 * beat, bass, 0.3, { harmonics: [1, 0.6, 0.3], decay: 0.6 });
        mix.tone(t0 + 2 * beat, beat, bass, 0.22, { harmonics: [1, 0.6, 0.3], decay: 0.6 });
        // Qanun: up and down the chord in eighths, in the melody's register.
        const up = [0, 1, 2, 1, 0, 1, 2, 1].map((j, e) => 60 + tones[(j + (take % 2) * e) % 3] + (e >= 4 && take === 2 ? 12 : 0));
        up.forEach((m, e) => mix.tone(t0 + (e * beat) / 2, beat / 2, m, 0.09, { harmonics: [1, 0.5, 0.35, 0.2, 0.1], decay: 0.35, attack: 0.003 }));
      } else {
        for (let b = 0; b < beatsPerBar; b++) {
          const t = t0 + b * beat;
          if (b % 2 === 0) mix.kick(t, 0.7);
          else mix.snare(t, 0.35);
          mix.hat(t, 0.12);
          mix.hat(t + beat / 2, 0.08);
        }
        mix.tone(t0, 2 * beat, bass, 0.3, { harmonics: [1, 0.6, 0.3], decay: 0.8 });
        mix.tone(t0 + 2 * beat, 2 * beat, bass, 0.22, { harmonics: [1, 0.6, 0.3], decay: 0.8 });
        if (band === 'pop') {
          // Piano: the chord off the beat, its top in the melody's register.
          for (const at of [0.5, 1.5, 2.5, 3.5].slice(0, beatsPerBar)) {
            for (const tone of tones) mix.tone(t0 + at * beat, 0.45 * beat, 60 + tone, 0.06, { harmonics: [1, 0.4, 0.25, 0.1], decay: 0.5, attack: 0.004 });
          }
        } else {
          for (let e = 0; e < 2 * beatsPerBar; e++) {
            tones.forEach((tone, j) => mix.tone(t0 + (e * beat) / 2 + j * 0.008, 0.45 * beat, 52 + ((tone + 12 - 4) % 12), 0.045, { harmonics: [1, 0.6, 0.45, 0.3, 0.2], decay: 0.3, attack: 0.002 }));
          }
        }
      }
      for (const [at, length, midi] of section.melody?.[k] ?? []) {
        // Each time a little different: timing and loudness, as players do.
        const jitter = (rand() - 0.5) * 0.024;
        leadNotes.push({ at: t0 + at * beat + jitter, dur: length * beat - 0.01, midi, gain: 0.85 + 0.3 * rand(), hook: name === 'hook', bar, beat: at });
      }
    }
  }
  const gain = lead === 'strings' ? 0.11 : lead === 'voice' ? 0.16 : 0.13;
  line(mix, leadNotes, gain, { harmonics: TIMBRES[lead], vibrato: lead === 'synth' ? 0.002 : 0.012, glide: lead === 'synth' ? 0.005 : 0.05, attack: lead === 'synth' ? 0.01 : 0.08, rand });
  if (lead === 'strings') line(mix, leadNotes.map((n) => ({ ...n, midi: n.midi - 12 })), 0.5 * gain, { harmonics: TIMBRES.strings, rand });
  mix.noise(0.002);
  const ticks = 4;
  // The hook's melody in ticks from its first bar (sixteenths).
  const first = hookStarts[0];
  const melody = leadNotes.filter((n) => n.bar >= first && n.bar < first + sections.hook.bars)
    .map((n) => ({ t: Math.round(((n.bar - first) * beatsPerBar + n.beat) * ticks), midi: n.midi, d: Math.round(((n.dur + 0.01) / beat) * ticks) }));
  return {
    samples: mix.normalized(),
    rate: RATE,
    truth: { bpm, beatsPerBar, downbeats, tonic, hookStarts, hookBars: sections.hook.bars, melody },
  };
}

/** Per bar [beat, beats, midi] from a compact list of [beats, midi] (0 = rest). */
const bars = (beatsPerBar, ...notes) => {
  const out = [];
  let at = 0;
  for (const [length, midi] of notes) {
    const bar = Math.floor(at / beatsPerBar + 1e-9);
    (out[bar] ??= []);
    if (midi) out[bar].push([at - bar * beatsPerBar, length, midi]);
    at += length;
  }
  return out;
};

const N = { D4: 62, Eb4: 63, E4: 64, F4: 65, Fs4: 66, G4: 67, A4: 69, Bb4: 70, B4: 71, C5: 72, D5: 74, E5: 76, F5: 77, G5: 79 };

/** Strings in D Hijaz at 96 BPM over qanun and darbuka: motif, its sequence a step lower, an answer. */
export function stringsSong(options = {}) {
  const { D4, Eb4, Fs4, G4, A4, Bb4, C5, D5 } = N;
  const hook = bars(4,
    [1, A4], [0.5, Bb4], [0.5, A4], [1, G4], [1, Fs4],
    [1, G4], [1, A4], [2, Bb4],
    [1, G4], [0.5, A4], [0.5, G4], [1, Fs4], [1, Eb4],
    [1, Fs4], [1, G4], [2, A4],
    [1, D5], [0.5, C5], [0.5, Bb4], [1, A4], [1, Bb4],
    [1, C5], [1, Bb4], [2, A4],
    [0.5, G4], [0.5, A4], [0.5, Bb4], [0.5, A4], [1, G4], [1, Fs4],
    [4, D4]);
  const verse = bars(4, [2, D4], [2, Fs4], [4, G4], [2, A4], [2, G4], [4, Fs4], [2, G4], [2, A4], [4, Bb4], [2, A4], [2, G4], [4, D4]);
  return arrangement({
    bpm: 96, tonic: 2, lead: 'strings', band: 'arabic',
    sections: {
      intro: { bars: 4, chords: ['D', 'Gm', 'Cm', 'D'], melody: null },
      verse: { bars: 8, chords: ['D', 'D', 'Gm', 'D', 'D', 'Cm', 'Gm', 'D'], melody: verse },
      hook: { bars: 8, chords: ['D', 'Gm', 'Cm', 'D', 'Gm', 'Cm', 'Gm', 'D'], melody: hook },
    },
    order: ['intro', 'verse', 'hook', 'verse', 'hook', 'hook'],
    ...options,
  });
}

/** A voice in A minor at 104 BPM over piano: a figure, the same a third higher, an answer, a close. */
export function voiceSong(options = {}) {
  const { E4, F4, G4, A4, B4, C5, D5, E5, F5, G5 } = N;
  const hook = bars(4,
    [0.5, E5], [0.5, E5], [0.5, D5], [0.5, C5], [1, D5], [1, E5],
    [2, A4], [1, G4], [1, A4],
    [0.5, G5], [0.5, G5], [0.5, F5], [0.5, E5], [1, F5], [1, G5],
    [2, C5], [1, B4], [1, C5],
    [1, D5], [1, E5], [1, F5], [1, E5],
    [1.5, D5], [0.5, C5], [2, B4],
    [0.5, E5], [0.5, D5], [0.5, C5], [0.5, B4], [1, C5], [1, B4],
    [4, A4]);
  const verse = bars(4, [1, A4], [1, B4], [2, C5], [2, B4], [2, A4], [1, G4], [1, A4], [2, B4], [4, E4], [0, 0],
    [1, F4], [1, G4], [2, A4], [2, G4], [2, F4], [1, E4], [1, F4], [2, G4], [4, E4]);
  return arrangement({
    bpm: 104, tonic: 9, lead: 'voice', band: 'pop',
    sections: {
      intro: { bars: 4, chords: ['Am', 'F', 'C', 'G'], melody: null },
      verse: { bars: 8, chords: ['Am', 'G', 'F', 'E', 'Am', 'G', 'F', 'E'], melody: verse },
      hook: { bars: 8, chords: ['Am', 'Am', 'C', 'C', 'Dm', 'G', 'E', 'Am'], melody: hook },
    },
    order: ['intro', 'verse', 'hook', 'verse', 'hook', 'hook'],
    ...options,
  });
}

/** A synth riff in G at 120 BPM over strummed chords: four bars, its answer a step higher. */
export function riffSong(options = {}) {
  const { D4, G4, A4, B4, C5, D5, E5 } = N;
  const hook = bars(4,
    [0.5, G4], [0.5, B4], [0.5, D5], [0.5, B4], [1, C5], [0.5, B4], [0.5, A4],
    [1, G4], [1, D4], [2, G4],
    [0.5, A4], [0.5, C5], [0.5, E5], [0.5, C5], [1, D5], [0.5, C5], [0.5, B4],
    [1, A4], [1, D5], [2, G4]);
  const verse = bars(4, [2, B4], [2, A4], [4, G4], [2, A4], [2, B4], [4, A4]);
  return arrangement({
    bpm: 120, tonic: 7, lead: 'synth', band: 'rock',
    sections: {
      intro: { bars: 4, chords: ['G', 'C', 'D', 'G'], melody: null },
      verse: { bars: 4, chords: ['G', 'C', 'G', 'D'], melody: verse },
      hook: { bars: 4, chords: ['G', 'C', 'Am', 'D'], melody: hook },
    },
    order: ['intro', 'verse', 'hook', 'verse', 'hook', 'hook'],
    ...options,
  });
}
