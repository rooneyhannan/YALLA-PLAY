// Runs Basic Pitch off the page's thread, on WebAssembly: fast on every
// device and independent of the graphics card, which some browsers offer
// but cannot run TensorFlow on. Receives mono samples at 22 050 Hz,
// answers with the engine, progress messages and finally the notes. With
// slow (2: half speed) it listens a second time, to the recording slowed down
// at the same pitch: these notes come as slowNotes, in the recording's time.
// With fine, all that lower thresholds let through comes too, as faint.
self.onmessage = async ({ data: { samples, slow = 1, fine = false } }) => {
  try {
    // The same version as this worker, so no cached older copy mixes in.
    const version = new URL(import.meta.url).search;
    const {
      BasicPitch, addPitchBendsToNoteEvents, noteFramesToTime, outputToNotesPoly,
      setBackend, getBackend, setWasmPaths,
    } = await import(`./vendor/basic-pitch.js${version}`);
    setWasmPaths(new URL('./vendor/wasm/', import.meta.url).href);
    let engine = 'WebAssembly';
    if (!(await setBackend('wasm').catch(() => false)) || getBackend() !== 'wasm') {
      await setBackend('cpu');
      engine = 'Prozessor (langsamer)';
    }
    self.postMessage({ engine });
    const model = new BasicPitch(new URL('./vendor/model/model.json', import.meta.url).href);
    // The slow hearing is [slow] times as long: the progress of both as one.
    const whole = slow === 1 ? 1 : 1 + slow;
    const hear = async (sound, speed, done) => {
      const frames = [], onsets = [], contours = [];
      await model.evaluateModel(sound, (f, o, c) => {
        frames.push(...f);
        onsets.push(...o);
        contours.push(...c);
      }, (p) => self.postMessage({ progress: (done + p * speed) / whole }));
      const notesFrom = (onset, frame) => noteFramesToTime(addPitchBendsToNoteEvents(contours, outputToNotesPoly(frames, onsets, onset, frame, 11)))
        .map((n) => ({ start: n.startTimeSeconds / speed, duration: n.durationSeconds / speed, midi: n.pitchMidi, amplitude: n.amplitude }));
      return { notes: notesFrom(0.5, 0.3), faint: fine ? notesFrom(0.3, 0.2) : [], frames, onsets };
    };
    const { notes, faint, frames, onsets } = await hear(samples, 1, 0);
    const slowly = slow === 1 ? null : await hear((await import(`./slow.js${version}`)).slower(samples, slow), slow, 1);
    // What the model heard frame by frame, before notes were made of it:
    // how likely each pitch sounds and starts (MIDI 48 … 88). Short and
    // quiet notes a note needs to pass thresholds for still show here.
    const pitches = 41, first = 48 - 21;
    const sounding = new Float32Array(frames.length * pitches), starting = new Float32Array(frames.length * pitches);
    for (let i = 0; i < frames.length; i++) {
      for (let p = 0; p < pitches; p++) {
        sounding[i * pitches + p] = frames[i][first + p];
        starting[i * pitches + p] = onsets[i][first + p];
      }
    }
    self.postMessage({ notes, slowNotes: slowly?.notes ?? null, faint: [...faint, ...(slowly?.faint ?? [])], posteriors: { sounding, starting, pitches, low: 48 } }, [sounding.buffer, starting.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
