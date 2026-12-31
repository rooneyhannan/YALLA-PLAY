// Yalla Studio: open a recording, let Basic Pitch find its notes, turn them
// into a guitar tab, correct it by hand and save it as a yalla-song/1 file.
import {
  BACKING_GUITARS, BACKING_RHYTHMS, CHORD_QUALITIES, DEFAULT_BACKING, ROOT_NAMES, appSongIds, backingOf, assignFingers, chartNotes, fingerTab, chordName, chordTones, detectTempo, findMaqam, fromJson,
  hasBacking, hz, midiOf, noteName, onsetEnergy, parseChord, pickMelody, pluckedLine, positions, slug, suggestChords, toJson, transposeChord, withAttacks, withoutEchoes, withRises,
  SONG_PAGE, agreeing, audioUrl, awake, soundFrom, pcm16, songOfVideo, startOf, transcribedNotes, TRANSCRIBER, transcriberUrl, videoOf, withSong,
} from './transcribe.js';
import { resample } from './voice.js';
import { analyzeFeatures, frameFeatures, gridOf, report } from './analysis.js';
import { coarse, readMelody } from './melody.js';
import { chordsBetween, fingerstyle, finestGrid, gripChart, gripFingers, gripTab, loudnessOf, pickedOver, severalAtOnce, struckNotes, strummedNotes } from './fingerstyle.js';
import { leadLine, writeSung } from './sung.js';
import { withOwn, withStrings } from './timbre.js';
import { betterNotes, mendedNotes, EAR } from './ear.js';
import { bendable, bendCurve, bendsWritten, bendText, bendsHeard, withBends } from './bend.js';
import { gp5 } from './guitarpro.js';
import { playable, readGp, songFromScore } from './gpread.js';

const $ = (id) => document.getElementById(id);
const FINGER_COLORS = ['#9aa0a6', '#4f8bff', '#3ed8e8', '#a27bff', '#e860c0'];
const STRING_NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];

/** Everything the page edits. */
const state = {
  meta: { id: '', title: '', artist: '', bpm: 90, ticksPerBeat: 4, beatsPerBar: 4 },
  /** {t, s, f, d, finger, fingerAuto} */
  notes: [],
  /** The backing's chords: {t, d, name}. */
  chords: [],
  /** How the app's backing plays: {guitar, rhythm, darbuka}. */
  backing: { ...DEFAULT_BACKING },
  selectedChord: -1,
  /** What Basic Pitch heard, kept to fit the grid again with a new tempo. */
  detected: null,
  /** How the notes came from it: recognition mode, simplify level, transposition. */
  arrange: { mode: 'single', simplify: 0, transpose: 0 },
  /** The recording, and the time in it where tick 0 lies. */
  audio: null,
  /** What the analysis of a whole song found, and which part was chosen:
   * {analysis, choice: hook index or 'all', file, grid}, for the report. */
  song: null,
  offset: 0,
  selected: -1,
  zoom: 22, // pixels per tick
  scroll: 0, // first visible tick
  playhead: 0, // tick
  playing: null,
  edited: false,
  /** Where the song came from, when from the app: {kind: 'app' | 'mine', id}. */
  origin: null,
};
const undo = [], redo = [];
let ctx;
const audioContext = () => (ctx ??= new AudioContext());
const tickSeconds = () => 60 / state.meta.bpm / state.meta.ticksPerBeat;

// ---------------------------------------------------------------- files

// Emptied after each choice, so choosing the same file again opens it again.
$('open-audio').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) openAudio(file);
});
$('open-gp').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) openGp(file);
});
$('open-json').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) openJson(file);
});
const drop = $('drop');
for (const type of ['dragenter', 'dragover']) {
  document.addEventListener(type, (e) => { e.preventDefault(); drop.classList.add('over'); });
}
document.addEventListener('dragleave', () => drop.classList.remove('over'));
document.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (file.name.endsWith('.json')) openJson(file);
  else if (/\.gp$/i.test(file.name)) openGp(file);
  else if (/\.(gpx|gp[345])$/i.test(file.name)) alert('Diese Guitar-Pro-Version kann das Studio noch nicht lesen. Speichere die Datei in Guitar Pro 7 oder 8 als .gp, oder schick sie mir.');
  else openAudio(file);
});

// ---------------------------------------------------------------- ways in

// The app's „Song hinzufügen“ opens the Studio with ?start=…: straight into
// recording, or with the file to open asked for at once. A browser opens a
// file dialog only on a tap, so if it does not open by itself one big
// button does it.
const START_PICK = {
  audio: ['🎵 Audiodatei wählen', 'MP3, WAV, M4A, OGG oder FLAC. Am besten eine Gitarre allein.'],
  gp: ['🎼 Guitar-Pro-Datei wählen', 'Eine .gp-Datei aus Guitar Pro 7 oder 8.'],
  json: ['📄 Yalla-Song wählen', 'Eine .json-Datei, die du hier im Studio gespeichert hast.'],
};
for (const id of ['back', 'saved-back']) $(id).href = SONG_PAGE;
for (const id of ['open-audio', 'open-gp', 'open-json', 'record']) {
  $(id).addEventListener(id === 'record' ? 'click' : 'change', () => showStart(false));
}

$('start-other').addEventListener('click', () => showStart(false));

/** Shows or hides the start for a way in; while it shows, the page is only it. */
function showStart(shown) {
  $('start').hidden = !shown;
  document.body.classList.toggle('starting', shown);
}
function startWith(way) {
  if (!way) return;
  if (way.name === 'record' && way.ready) return $('record').click();
  if ((way.name === 'youtube' || way.name === 'instagram') && way.ready) return showYoutube(true, way.name);
  showStart(true);
  $('start-title').textContent = way.ready ? way.label : `${way.label}: kommt bald`;
  $('start-pick').hidden = !way.ready;
  if (!way.ready) {
    $('start-hint').textContent = 'Das kann das Studio noch nicht. Bis dahin: eine Aufnahme oder Datei öffnen, wie unten beschrieben.';
    return;
  }
  const [label, hint] = START_PICK[way.name];
  $('start-pick').htmlFor = way.input;
  $('start-pick').textContent = label;
  $('start-hint').textContent = hint;
  try { $(way.input).showPicker(); } catch { /* needs a tap: the button is there */ }
}

/**
 * Opens a recording: a file, or what was recorded here. [meta] gives the
 * song's title, artist and id when they are known (from a YouTube video);
 * otherwise the title is the file's name.
 */
async function openAudio(file, { asked = false, mode: given = null, meta = null, precise = null } = {}) {
  if (!asked && state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  diagnose(true, `${browser()} · ${file.name} (${(file.size / 1e6).toFixed(1)} MB)`);
  showProgress('Lese die Aufnahme …', 0);
  try {
    let decoded;
    try {
      decoded = await audioContext().decodeAudioData(await file.arrayBuffer());
      diagnose(false, `gelesen: ${Math.round(decoded.sampleRate / 1000)} kHz, ${decoded.numberOfChannels} Kanal, ${decoded.duration.toFixed(1)} s`);
    } catch {
      throw new Error('Dieses Audioformat kann dein Browser nicht lesen. Versuche MP3 oder WAV, oder einen anderen Browser (Chrome, Edge, Safari).');
    }
    state.audio = decoded;
    state.song = null;
    const kind = given ?? document.querySelector('input[name="open-mode"]:checked')?.value ?? 'lead';
    // A tune over a band is read as a guitar alone is: leadLine tells them apart.
    let mode = kind === 'band' ? 'lead' : kind;
    const samples = await prepare(decoded);
    // MuScriptor on the server, where there is one, for a tune or one
    // instrument (a whole song is read part by part on the device).
    const exact = mode !== 'song' && !!transcriberUrl(location.search) && (precise ?? $('open-precise').checked);
    const title = meta?.title || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    let detected, tempo, beatsPerBar = 4, part = '', asHeard = exact, mended = false, heardTempo = null;
    if (mode === 'lead' || mode === 'fingerstyle') {
      // A tune over a backing (a guitar reel): the beat from the whole
      // recording, then the highest line above the bass and chords, on it.
      const analysis = await analyze(samples);
      diagnose(false, `Analyse: ${analysis.bpm} BPM, ${analysis.beatsPerBar}/4, ${analysis.key.name}`);
      beatsPerBar = analysis.beatsPerBar;
      let beats = analysis.beats, first = analysis.bars[0]?.start ?? 0;
      if (exact) {
        const heard = await transcribeOnServer(samples);
        detected = heard.notes;
        // MuScriptor's beat tracking follows a played tune more closely.
        if (heard.grid?.beats?.length >= 8) {
          beats = heard.grid.beats;
          first = heard.grid.firstDownbeat;
          beatsPerBar = heard.grid.beatsPerBar ?? beatsPerBar;
        }
      } else {
        // A guitar alone is heard by the network trained on guitars too; over a band it hears the band.
        const [heard, ear] = await withEar(kind !== 'band' && decoded,
          () => recognize(samples, 0, decoded.duration, null, { slow: 2, fine: mode === 'fingerstyle' || kind === 'lead' }));
        detected = withRises(heard, samples, RATE);
        detected.faint = withRises(heard.faint.filter((n) => n.amplitude >= 0.3), samples, RATE);
        // The strings of a chord picked one by one ring over each other: no melody, though one note at a time.
        // Nor is it where whole chords are struck between the notes of a melody.
        const dry = withoutEchoes(detected), line = kind === 'lead' ? pluckedLine(dry) : [];
        const picked = kind === 'lead' && pickedOver(dry, beats, line);
        if (picked || (kind === 'lead' && chordsBetween(dry, beats) && !hasBacking(dry, line))) {
          mode = 'fingerstyle';
          part = picked ? ' · Saiten klingen ineinander: als Fingerstyle gelesen' : ' · Melodie und Akkorde: als Fingerstyle gelesen';
          diagnose(false, picked ? 'Gezupfte Akkorde erkannt' : 'Akkorde zwischen den Melodienoten erkannt');
        }
        if (mode === 'lead') detected = Object.assign(withoutEchoes(detected), { faint: detected.faint });
        state.hearing = { notes: detected, ear }; // both, for the bench
        const heardNotes = mode === 'fingerstyle' && [withSound(detected, samples), beats, withOwn(detected.faint, samples, RATE, detected)];
        const old = heardNotes ? struckNotes(...heardNotes) : pluckedLine(dry);
        const guitar = fromEar(ear, () => old, samples);
        if (guitar) [detected, asHeard] = [guitar, true];
        else if (heardNotes && ear) {
          // Strummed chords: the old notes, put right by the network's.
          const both = mendedNotes(strummedNotes(...heardNotes, ear), withRises(withAttacks(ear, onsetEnergy(samples, RATE)), samples, RATE),
            [...detected, ...detected.faint ?? []]);
          if (both) {
            diagnose(false, `Akkorde aus beiden Gehören: ${both.length} Töne`);
            [detected, mended] = [Object.assign(both, { faint: detected.faint }), true];
          }
        }
      }
      // By its sound, whether a note was played at all and on which string, where several strings are read or may be.
      if (mode === 'fingerstyle' || (kind === 'lead' && hasBacking(detected, pluckedLine(detected)))) {
        detected = Object.assign(withSound(detected, samples), { faint: detected.faint && withOwn(detected.faint, samples, RATE, detected) });
      }
      // A guitar alone: which strings are bent. Over a band, voices glide too.
      if (!exact && kind !== 'band') detected = bent(detected, samples);
      const down = Math.max(0, beats.findIndex((b) => b >= first - 0.05));
      // A bar before the first downbeat, for notes leading into it.
      const strings = mode === 'fingerstyle';
      const bar = beats[down] - beats[Math.max(0, down - beatsPerBar)] || beatsPerBar * 60 / analysis.bpm;
      const upbeat = !strings || detected.some((n) => n.amplitude >= 0.35 && n.start < beats[down] - 0.08 * bar);
      const origin = down - (upbeat ? beatsPerBar : 0);
      const melody = leadLine(withoutEchoes(detected), beats, { origin, ticksPerBeat: 4, ...(exact ? { minAmp: 0 } : { solo: true }) });
      // The tempo of the whole recording, not of its first beat, so that it stays under the notes.
      const beat = (beats[beats.length - 1] - beats[down]) / (beats.length - 1 - down) || 60 / analysis.bpm;
      tempo = { bpm: Math.round(600 / beat) / 10, offset: beats[down] - (down - origin) * beat };
      diagnose(false, strings ? `Fingerstyle: ${beatsPerBar}/4, mehrere Saiten` : `Melodie über der Begleitung: ${melody.length} Noten`);
      state.song = { analysis, choice: 'lead', file: file.name, grid: tempo, melody, raw: null, beats, origin, asHeard, mended };
    } else if (mode === 'song') {
      // A whole song: first its beat, bars, key and hook from the whole
      // recording, then the notes of the part chosen only.
      const analysis = await analyze(samples);
      diagnose(false, `Analyse: ${analysis.bpm} BPM, ${analysis.beatsPerBar}/4, ${analysis.key.name}, ${analysis.hooks.length} Hook-Vorschläge`);
      const choice = await chooseHook(analysis, file.name);
      if (!choice) return hideProgress();
      const chosen = choice.analysis;
      beatsPerBar = chosen.beatsPerBar;
      let read = null, raw = null;
      if (choice.hook == null) {
        detected = await recognize(samples, 0, decoded.duration);
        // The melody read over the whole song, on its beats; too short for
        // bars, the grid comes from the melody, as for one voice.
        if (chosen.bars.length >= 2) {
          tempo = gridOf(chosen, 0, chosen.bars.length);
          read = readMelody([{ notes: detected, ...tempo, beats: chosen.beats.filter((b) => b >= tempo.offset - 0.05), posteriors: detected.posteriors }],
            { key: chosen.key, bars: chosen.bars.length, beatsPerBar });
        }
      } else if (choice.voice) {
        // The melody sung: the voice taken out of the chosen hook, its notes
        // read by ROSVOT and written with the hook's structure (sung.js).
        const hook = chosen.hooks[choice.hook];
        const grid = gridOf(chosen, hook.pick, hook.bars);
        const start = chosen.bars[hook.pick].start, end = chosen.bars[Math.min(chosen.bars.length - 1, hook.pick + hook.bars - 1)].end;
        const from = Math.max(0, start - 0.3), to = Math.min(decoded.duration, end + 0.3);
        const sung = await singVoice(decoded, from, to);
        diagnose(false, `Gesang: ${sung.notes.length} Noten gesungen`);
        // Basic Pitch in the voice alone: the highest voice of a choir, and
        // what is heard on the grid to choose between versions.
        const heard = await recognize(sung.voice, 0, sung.voice.length / RATE, 'Gesang');
        const inSong = heard.map((n) => ({ ...n, start: n.start + from }));
        const pace = 60 / grid.bpm;
        const beats = chosen.beats.filter((b) => b >= start - 0.05 && b <= end + 1.5 * pace);
        const occurrence = { notes: inSong, ...grid, posteriors: heard.posteriors && { ...heard.posteriors, start: from },
          ...(beats.length >= hook.bars * beatsPerBar ? { beats } : {}) };
        read = readMelody([occurrence], { key: chosen.key, bars: hook.bars, beatsPerBar });
        const written = writeSung(sung.notes.map((n) => ({ ...n, start: n.start + from, end: n.end + from })),
          { heard: inSong, beats: occurrence.beats ?? read.beats, key: chosen.key, bars: hook.bars, beatsPerBar, evidence: read.evidence });
        read.notes = written.notes;
        raw = { bars: hook.bars, occurrences: [occurrence] };
        tempo = { bpm: Math.round(read.bpm * 10) / 10, offset: read.offset };
        detected = inSong.filter((n) => n.start >= tempo.offset - 0.15 * pace);
        part = ` · Takt ${hook.pick + 1}–${hook.pick + hook.bars}, gesungen` +
          (written.phrases.length ? ` · ${written.phrases.length}× gleiche Phrase` : '') + (written.rhythms.length ? ` · ${written.rhythms.length}× gleicher Rhythmus` : '');
      } else {
        // Every time the hook comes (up to four), the chosen one first: the
        // melody is what sounds the same each time.
        const hook = chosen.hooks[choice.hook];
        const order = [hook.pick, ...hook.occurrences.filter((o) => o !== hook.pick)].slice(0, 4);
        const occurrences = [];
        for (const [k, bar] of order.entries()) {
          const grid = gridOf(chosen, bar, hook.bars);
          const start = chosen.bars[bar].start, end = chosen.bars[Math.min(chosen.bars.length - 1, bar + hook.bars - 1)].end;
          // A little before and after, so notes at its edges are heard whole.
          const heard = await recognize(samples, Math.max(0, start - 0.3), Math.min(decoded.duration, end + 0.3),
            order.length > 1 ? `Wiederholung ${k + 1} von ${order.length}` : 'Ausschnitt');
          // The grid follows the beats heard, from the hook's first downbeat on.
          const pace = 60 / grid.bpm;
          const beats = chosen.beats.filter((b) => b >= start - 0.05 && b <= end + 1.5 * pace);
          occurrences.push({ notes: heard.filter((n) => n.start >= start - 0.3 && n.start < end), ...grid, posteriors: heard.posteriors,
            ...(beats.length >= hook.bars * beatsPerBar ? { beats } : {}) });
        }
        read = readMelody(occurrences, { key: chosen.key, bars: hook.bars, beatsPerBar });
        raw = { bars: hook.bars, occurrences };
        tempo = { bpm: Math.round(read.bpm * 10) / 10, offset: read.offset };
        const beat = 60 / tempo.bpm;
        detected = occurrences[0].notes.filter((n) => n.start >= tempo.offset - 0.15 * beat);
        diagnose(false, `${occurrences.map((o) => o.notes.length).join(' + ')} Töne in ${occurrences.length} Wiederholungen`);
        part = ` · Takt ${hook.pick + 1}–${hook.pick + hook.bars}${order.length > 1 ? `, aus ${order.length} Wiederholungen` : ''}`;
      }
      if (read) diagnose(false, `Melodie gelesen: ${read.notes.length} Noten`);
      state.song = { analysis: chosen, choice: choice.hook ?? 'all', file: file.name, grid: tempo, melody: read?.notes ?? null, raw };
    } else {
      if (exact) detected = (await transcribeOnServer(samples)).notes;
      else {
        const [heard, ear] = await withEar(decoded, () => recognize(samples, 0, decoded.duration, null, { slow: 2 }));
        detected = withoutEchoes(withRises(heard, samples, RATE));
        state.hearing = { notes: detected, ear };
        const guitar = fromEar(ear, () => pluckedLine(detected), samples);
        asHeard = !!guitar;
        detected = bent(guitar ?? detected, samples);
      }
      heardTempo = (await analyze(samples)).heardTempo;
    }
    diagnose(false, `${detected.length} Töne gehört`);
    state.detected = detected;
    state.quick = asHeard && !exact; // by the guitar network, hammer-ons and all
    // The tune over a backing is a melody read on the grid, as a whole song's.
    state.arrange = { mode: mode === 'lead' ? 'song' : mode, simplify: 0, transpose: 0 };
    const melody = pickMelody(detected, state.arrange.mode, { quick: state.quick });
    if (!melody.length) throw new Error('In der Aufnahme wurden keine Gitarrennoten gefunden.');
    state.heardTempo = heardTempo;
    tempo ??= detectTempo(melody, { ticksPerBeat: 4, heard: heardTempo });
    state.meta = { id: meta?.id || slug(title), title, artist: meta?.artist ?? '', bpm: tempo.bpm, ticksPerBeat: 4, beatsPerBar };
    state.offset = tempo.offset;
    setNotes(chart());
    if (state.song) Object.assign(state.song, { heard: detected.length, notes: state.notes.length });
    state.chords = [];
    // Several strings bring their own accompaniment.
    state.backing = { ...DEFAULT_BACKING, ...(mode === 'fingerstyle' ? { guitar: 'off' } : {}) };
    const maqam = autoChords();
    undo.length = redo.length = 0;
    state.edited = false;
    // Other instruments heard, though a guitar alone was chosen.
    const plucked = kind === 'lead' ? pluckedLine(detected) : [];
    const band = mode === 'lead' && plucked.length && hasBacking(detected, plucked) ? ' · ⚠️ Hier klingt mehr als eine Note zugleich. Nur eine Gitarre? Dann bei „Erkennung“ Fingerstyle wählen. Mit Band ist das Studio noch ungenau' : '';
    const pulled = state.notes.filter((n) => n.b).length;
    openEditor(`${state.notes.length} Noten erkannt${pulled ? ` (${pulled} mit Bending)` : ''}${part} · Tempo ${tempo.bpm} BPM` + maqam + band);
  } catch (error) {
    if (error.cancelled) return hideProgress();
    console.error(error);
    // Stays on screen with the diagnostics, for a screenshot.
    clearInterval(progressClock);
    $('progress-text').textContent = 'Fehler: ' + (error.message ?? error);
    $('progress-text').classList.add('error');
    diagnose(false, 'Fehler: ' + (error.message ?? error));
  } finally {
    cancelRecognition = null;
  }
}

/** Counts the song in [ticksPerBeat] steps: chords and view stay where they are. */
function regrid(ticksPerBeat) {
  const by = ticksPerBeat / state.meta.ticksPerBeat;
  if (by === 1) return;
  state.meta.ticksPerBeat = ticksPerBeat;
  // Chords the Studio chose are chosen anew for the notes.
  if (!state.chordsAuto) state.chords = state.chords.map((c) => ({ ...c, t: Math.round(c.t * by), d: Math.max(1, Math.round(c.d * by)) }));
  state.scroll *= by;
  peaks = null;
}

/**
 * The notes of what was heard, as [state.arrange] wants them. Several strings
 * at once follow the recording's own beats, unless they are to [refit] the
 * tempo typed in.
 */
function chart({ refit = false } = {}) {
  const { bpm } = state.meta, song = state.song;
  let notes, ticksPerBeat = 4;
  if (state.arrange.mode === 'fingerstyle') {
    const beat = 60 / bpm, end = state.detected.reduce((m, n) => Math.max(m, n.start), 0);
    const own = song?.beats && !refit;
    const beats = own ? song.beats : Array.from({ length: Math.max(2, Math.ceil((end - state.offset) / beat) + 2) }, (_, k) => state.offset + k * beat);
    const options = { origin: own ? song.origin : 0, clean: !song?.asHeard && !song?.mended, faint: state.detected.faint };
    let grid;
    // Only the guitar network hears hammer-ons well enough to write them finer.
    if (song?.asHeard) ({ grid, ticksPerBeat } = finestGrid(state.detected, beats, options));
    else grid = fingerstyle(state.detected, beats, options);
    notes = gripChart(grid, state.arrange);
  } else {
    const written = (ticksPerBeat, quick) => chartNotes(state.detected, { bpm, offset: state.offset, ticksPerBeat, quick, ...state.arrange, melody: song?.melody });
    const quick = !!state.quick && state.arrange.mode === 'single';
    if (quick) [notes, ticksPerBeat] = [written(8, true), 8];
    // Nothing quicker than sixteenths: written on them.
    if (!quick || notes.every((n) => n.t % 2 === 0)) [notes, ticksPerBeat] = [written(4, quick), 4];
  }
  regrid(ticksPerBeat);
  // When a tick sounds: on the recording's own beats where they are known.
  let secondsAt = (t) => state.offset + (t * 60) / bpm / ticksPerBeat;
  if (song?.beats && !refit && state.arrange.mode !== 'single') {
    const { beats, origin } = song, last = beats.length - 1;
    secondsAt = (t) => {
      const p = origin + t / ticksPerBeat, k = Math.max(0, Math.min(last - 1, Math.floor(p)));
      return beats[k] + (p - k) * (beats[k + 1] - beats[k]);
    };
  }
  return bendsWritten(notes, state.detected, secondsAt, state.arrange).map((n) => ({ ...n, fingerAuto: true }));
}

async function openJson(file) {
  if (state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  try {
    loadSong(fromJson(await file.text()));
  } catch (error) {
    alert('Die Datei ist keine gültige Song-Datei:\n' + error.message);
  }
}

/** Puts a `yalla-song/1` song into the editor; [origin] says where in the app it came from. */
function loadSong(data, origin = null) {
  state.song = null;
  state.meta = {
    id: data.id ?? slug(data.title ?? 'song'), title: data.title ?? '', artist: data.artist ?? '',
    bpm: data.bpm ?? 90, ticksPerBeat: data.ticksPerBeat ?? 4, beatsPerBar: data.beatsPerBar ?? 4,
  };
  setNotes(data.notes.map((n) => ({ t: n.t, s: n.s, f: n.f, d: n.d, finger: n.finger ?? null, fingerAuto: n.finger == null, b: n.b ?? null, bend: n.b ? n.bend ?? 'up' : null })));
  state.chords = (data.chords ?? []).map((c) => ({ t: c.t, d: c.d, name: c.name })).sort((a, b) => a.t - b.t);
  state.backing = backingOf(data.backing);
  const given = state.chords.length;
  const maqam = autoChords();
  state.detected = null;
  state.arrange = { mode: 'single', simplify: 0, transpose: 0 };
  undo.length = redo.length = 0;
  state.edited = false;
  openEditor(`${state.notes.length} Noten${given ? `, ${given} Akkorde` : ''} geladen` + maqam, origin);
}

// ---------------------------------------------------------------- the app's songs

// The app is served from the same site: its songs lie in its web build, and
// this browser's storage holds the songs added from here and the changes
// made here to the app's own songs.
const MY_SONGS = 'yalla.mySongs';
/** A JSON object from the id of a song the app ships with to that song as
 * changed here; the app plays it instead of its own, on this device. */
const SONG_EDITS = 'yalla.songEdits';

function readStored(key, empty) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' && Array.isArray(value) === Array.isArray(empty) ? value : empty;
  } catch { return empty; }
}

$('open-app').addEventListener('click', () => listAppSongs());

/** Shows the app's songs to choose one: its own (as changed here, if they
 * were) and the ones added from here. */
async function listAppSongs() {
  const dialog = $('app-dialog'), list = $('app-songs');
  list.replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Lade die Songs der App …' }));
  if (!dialog.open) dialog.showModal();
  let shipped = [];
  try {
    const response = await fetch('../assets/AssetManifest.bin.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const ids = appSongIds(await response.text());
    shipped = await Promise.all(ids.map(async (id) => {
      try {
        const res = await fetch(`../assets/assets/songs/${id}.json`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { id, song: fromJson(await res.text()) };
      } catch (error) {
        return { id, error };
      }
    }));
  } catch (error) {
    shipped = [{ id: '', error }];
  }
  const edits = readStored(SONG_EDITS, {});
  const mine = readStored(MY_SONGS, []).filter((s) => s && typeof s === 'object');
  const rows = [];
  for (const { id, song, error } of shipped) {
    if (error) {
      rows.push(row(id ? `${id}: konnte nicht geladen werden (${error.message ?? error})`
        : `Die Songs der App konnten nicht geladen werden (${error.message ?? error}). Das geht nur auf der Seite im Netz, nicht mit einer lokal geöffneten Datei.`));
      continue;
    }
    const edited = edits[id];
    const name = `${song.title || id}${song.artist ? ` · ${song.artist}` : ''}`;
    rows.push(row(name, edited ? 'in diesem Browser geändert' : 'App-Song', [
      ['Öffnen', () => openFromApp(edited ?? song, { kind: 'app', id })],
      ...(edited ? [['↺ Original', () => {
        if (!confirm(`Deine Änderungen an „${song.title || id}“ verwerfen? Die App spielt dann wieder das Original.`)) return;
        const all = readStored(SONG_EDITS, {});
        delete all[id];
        localStorage.setItem(SONG_EDITS, JSON.stringify(all));
        listAppSongs();
      }]] : []),
    ]));
  }
  for (const song of mine) {
    rows.push(row(`${song.title || song.id}${song.artist ? ` · ${song.artist}` : ''}`, 'aus dem Studio',
      [['Öffnen', () => openFromApp(song, { kind: 'mine', id: song.id })]]));
  }
  list.replaceChildren(...rows);
}

function row(name, badge = '', buttons = []) {
  const li = document.createElement('li');
  li.append(Object.assign(document.createElement('span'), { className: 'app-song-name', textContent: name }));
  if (badge) li.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: badge }));
  for (const [label, action] of buttons) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'button small', textContent: label });
    button.addEventListener('click', action);
    li.append(button);
  }
  return li;
}

function openFromApp(song, origin) {
  if (state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  try {
    loadSong(fromJson(JSON.stringify(song)), origin);
    $('app-dialog').close();
  } catch (error) {
    alert('Der Song lässt sich nicht öffnen:\n' + error.message);
  }
}

// ---------------------------------------------------------------- recording

/** Recording straight into the Studio: listen back, then convert. */
const rec = {
  stream: null, recorder: null, chunks: [], blob: null, url: null,
  since: 0, clock: null, countdown: null, meter: null, source: null, converted: false,
};
const MAX_SECONDS = 15 * 60;
const recFormat = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']
  .find((type) => MediaRecorder.isTypeSupported?.(type)) ?? '';
const recExtension = (type) => (type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm');
const recording = () => rec.recorder?.state === 'recording';

$('record').addEventListener('click', async () => {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return alert('Dein Browser kann hier nicht aufnehmen. Nimm Chrome, Edge, Firefox oder Safari in aktueller Version.');
  }
  $('recorder').hidden = false;
  $('recorder').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  if (!rec.stream) await listen();
});

/** Opens the microphone and shows its level, before and during recording. */
async function listen(deviceId) {
  stopListening();
  try {
    rec.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        // A guitar is music, not speech: keep the sound as it is.
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      },
    });
  } catch (error) {
    setRecState(error.name === 'NotAllowedError'
      ? 'Kein Zugriff aufs Mikrofon. Erlaube es über das Schloss-Symbol neben der Adresse und versuche es noch einmal.'
      : 'Kein Mikrofon gefunden: ' + (error.message ?? error), false, true);
    return;
  }
  await fillDevices(rec.stream.getAudioTracks()[0]?.getSettings().deviceId);
  const audio = audioContext();
  // Opened from a link, the page has had no tap yet: the level shows from
  // the first one on.
  audio.resume();
  if (audio.state !== 'running') document.addEventListener('pointerdown', () => audio.resume(), { once: true });
  rec.source = audio.createMediaStreamSource(rec.stream);
  const analyser = audio.createAnalyser();
  analyser.fftSize = 2048;
  rec.source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let held = 0, loudUntil = 0;
  const level = $('rec-level');
  const show = () => {
    analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
    held = Math.max(peak, held * 0.92);
    if (peak > 0.97) loudUntil = Date.now() + 1500;
    level.style.width = `${Math.min(100, Math.round(Math.sqrt(held) * 100))}%`;
    level.classList.toggle('loud', Date.now() < loudUntil);
    rec.meter = requestAnimationFrame(show);
  };
  show();
  if (!recording() && !rec.blob) setRecState('Bereit');
}

function stopListening() {
  cancelAnimationFrame(rec.meter);
  rec.source?.disconnect();
  rec.stream?.getTracks().forEach((track) => track.stop());
  rec.stream = rec.source = null;
  $('rec-level').style.width = '0';
}

async function fillDevices(current) {
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  $('rec-device').replaceChildren(...inputs.map((d, i) => new Option(d.label || `Mikrofon ${i + 1}`, d.deviceId, false, d.deviceId === current)));
}
$('rec-device').addEventListener('change', (e) => { if (!recording()) listen(e.target.value); });

function setRecState(text, on = false, error = false) {
  $('rec-state').textContent = text;
  $('rec-state').classList.toggle('on', on);
  $('rec-state').classList.toggle('error', error);
}

$('rec-toggle').addEventListener('click', async () => {
  if (recording()) return rec.recorder.stop();
  if (rec.countdown) return stopCountdown('Bereit');
  if (!rec.stream) await listen($('rec-device').value || undefined);
  if (!rec.stream) return;
  if (rec.blob && !rec.converted && !confirm('Die letzte Aufnahme wird verworfen. Neu aufnehmen?')) return;
  if (!$('rec-countin').checked) return startRecording();
  let left = 3;
  setRecState(`Gleich … ${left}`, true);
  $('rec-toggle').title = 'Vorzählen abbrechen';
  rec.countdown = setInterval(() => {
    if (--left > 0) return setRecState(`Gleich … ${left}`, true);
    stopCountdown();
    startRecording();
  }, 1000);
});

function stopCountdown(state) {
  clearInterval(rec.countdown);
  rec.countdown = null;
  $('rec-toggle').title = 'Aufnahme starten';
  if (state) setRecState(state);
}

function startRecording() {
  discardRecording();
  const mimeType = recFormat();
  rec.chunks = [];
  try {
    rec.recorder = new MediaRecorder(rec.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 192000 });
  } catch {
    rec.recorder = new MediaRecorder(rec.stream);
  }
  rec.recorder.ondataavailable = (e) => { if (e.data.size) rec.chunks.push(e.data); };
  rec.recorder.onstop = finishRecording;
  rec.recorder.start(1000);
  rec.since = Date.now();
  $('rec-time').textContent = '0:00';
  rec.clock = setInterval(() => {
    const seconds = Math.floor((Date.now() - rec.since) / 1000);
    $('rec-time').textContent = clock(seconds);
    if (seconds >= MAX_SECONDS) rec.recorder.stop();
  }, 250);
  $('rec-toggle').textContent = '■';
  $('rec-toggle').title = 'Aufnahme beenden';
  $('rec-toggle').classList.add('on');
  $('rec-device').disabled = true;
  setRecState('● Aufnahme läuft', true);
}

function finishRecording() {
  clearInterval(rec.clock);
  $('rec-toggle').textContent = '●';
  $('rec-toggle').title = 'Neu aufnehmen';
  $('rec-toggle').classList.remove('on');
  $('rec-device').disabled = false;
  const type = rec.recorder.mimeType || rec.chunks[0]?.type || 'audio/webm';
  rec.blob = new Blob(rec.chunks, { type });
  rec.chunks = [];
  if (!rec.blob.size) {
    rec.blob = null;
    return setRecState('Es kam nichts an, bitte noch einmal versuchen.', false, true);
  }
  rec.converted = false;
  rec.url = URL.createObjectURL(rec.blob);
  $('rec-audio').src = rec.url;
  $('rec-review').hidden = false;
  setRecState(`Aufgenommen · ${clock(Math.round((Date.now() - rec.since) / 1000))} min`);
}

// Chrome writes recordings without their length; the player then cannot
// seek. Asking for a time far past the end makes it find the length.
$('rec-audio').addEventListener('loadedmetadata', (e) => {
  const audio = e.target;
  if (audio.duration !== Infinity) return;
  audio.addEventListener('durationchange', () => { audio.currentTime = 0; }, { once: true });
  audio.currentTime = 1e7;
});

function discardRecording() {
  if (rec.url) URL.revokeObjectURL(rec.url);
  rec.blob = rec.url = null;
  $('rec-audio').removeAttribute('src');
  $('rec-audio').load();
  $('rec-review').hidden = true;
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const recName = () => {
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  return `aufnahme-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
};

$('rec-again').addEventListener('click', () => {
  rec.converted = true; // asked here already
  $('rec-toggle').click();
});
$('rec-save').addEventListener('click', () => {
  if (rec.blob) download(rec.blob, `${recName()}.${recExtension(rec.blob.type)}`);
});
$('rec-convert').addEventListener('click', () => {
  if (!rec.blob) return;
  if (state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  $('rec-audio').pause();
  rec.converted = true;
  const file = new File([rec.blob], `Aufnahme.${recExtension(rec.blob.type)}`, { type: rec.blob.type });
  closeRecorder();
  // Recorded here: the guitar alone.
  openAudio(file, { asked: true, mode: 'single' });
});
$('rec-close').addEventListener('click', () => {
  if (recording() || (rec.blob && !rec.converted)) {
    if (!confirm('Die Aufnahme wird verworfen. Schließen?')) return;
  }
  closeRecorder();
});

function closeRecorder() {
  stopCountdown();
  if (recording()) {
    rec.recorder.onstop = null;
    rec.recorder.stop();
    clearInterval(rec.clock);
    $('rec-toggle').textContent = '●';
    $('rec-toggle').classList.remove('on');
    $('rec-device').disabled = false;
  }
  stopListening();
  discardRecording();
  setRecState('Bereit');
  $('rec-time').textContent = '0:00';
  $('recorder').hidden = true;
}

/** A Guitar Pro 7/8 file: one of its guitar tracks becomes the tab. */
async function openGp(file) {
  if (state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  let score;
  try {
    score = await readGp(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    console.error(error);
    return alert('Diese Guitar-Pro-Datei konnte nicht gelesen werden:\n' + (error.message ?? error));
  }
  state.song = null;
  const tracks = playable(score);
  if (!tracks.length) return alert('In der Datei gibt es keine Gitarrenspur mit Noten.');
  const index = tracks.length === 1 ? tracks[0].index : await chooseTrack(tracks);
  if (index == null) return;
  const song = songFromScore(score, index);
  if (!song.notes.length) return alert('Die gewählte Spur hat keine Noten.');
  state.meta = song.meta;
  setNotes(song.notes.map((n) => ({ ...n, fingerAuto: n.finger == null })));
  state.chords = song.chords;
  state.backing = { ...DEFAULT_BACKING };
  const given = state.chords.length;
  const maqam = autoChords();
  state.detected = null;
  state.audio = null;
  state.offset = 0;
  peaks = null;
  state.arrange = { mode: 'single', simplify: 0, transpose: 0 };
  undo.length = redo.length = 0;
  state.edited = false;
  const name = score.tracks[index].name;
  openEditor(`${state.notes.length} Noten aus „${name}“${given ? `, ${given} Akkorde` : ''} · ${song.meta.bpm} BPM` +
    (song.retuned ? ' · auf Standardstimmung umgelegt' : '') + maqam);
}

/** Asks which track to take; resolves with its index, or null. */
function chooseTrack(tracks) {
  const dialog = $('track-dialog');
  $('track-choice').replaceChildren(...tracks.map((t) =>
    new Option(`${t.name} · ${t.notes.length} Noten${t.tuning.length !== 6 ? ` · ${t.tuning.length} Saiten` : ''}`, t.index)));
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok' ? +$('track-choice').value : null), { once: true });
    dialog.showModal();
  });
}

/** Set while a recognition runs: stops it. */
let cancelRecognition = null;

/** This page's version (`?v=…`), handed on so every file is the same release. */
const VERSION = new URL(import.meta.url).search;

const RATE = 22050;

/** The recording as Basic Pitch expects it, mono at 22 050 Hz: rumble under
 * the lowest string (handling, wind, the body) goes, and it is brought to a
 * full level, however far the microphone was. */
async function prepare(decoded) {
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * RATE), RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  const rumble = offline.createBiquadFilter();
  rumble.type = 'highpass';
  rumble.frequency.value = 65;
  source.connect(rumble).connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0).slice();
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  if (peak > 1e-4) for (let i = 0; i < samples.length; i++) samples[i] *= 0.9 / peak;
  return samples;
}

/** The whole song's beat, bars, key and hooks; a few seconds, with progress. */
async function analyze(samples) {
  let cancelled = false;
  cancelRecognition = () => { cancelled = true; };
  const minutes = clock(samples.length / RATE);
  const features = await frameFeatures(samples, RATE, {
    pause: async (p) => {
      if (cancelled) throw Object.assign(new Error('Abgebrochen'), { cancelled: true });
      showProgress(`Analysiere das Lied: Takt, Tonart, Hook … ${Math.round(p * 100)} % · ${minutes} min`, p);
      await new Promise((resolve) => setTimeout(resolve));
    },
  });
  cancelRecognition = null;
  const analysis = analyzeFeatures(features);
  analysis.features = features;
  return analysis;
}


/** Lets the user choose the part of the song to transcribe: one of the hooks
 * found, or the whole song; tempo and metre can be put right first.
 * Resolves with {analysis, hook: index or null for the whole song}, or null. */
function chooseHook(first, fileName) {
  hideProgress();
  const dialog = $('hook-dialog');
  let analysis = first, preview = null;
  const stopPreview = () => {
    preview?.source.stop();
    preview?.button && (preview.button.textContent = '▶');
    preview = null;
  };
  const play = (button, from, to) => {
    const again = preview?.button === button;
    stopPreview();
    if (again) return;
    const source = audioContext().createBufferSource();
    source.buffer = state.audio;
    source.connect(audioContext().destination);
    audioContext().resume();
    source.start(0, from, to - from);
    source.onended = () => { if (preview?.source === source) stopPreview(); };
    button.textContent = '■';
    preview = { source, button };
  };
  return new Promise((resolve) => {
    const finish = (value) => {
      stopPreview();
      dialog.onclose = null;
      dialog.close();
      resolve(value);
    };
    const show = () => {
      $('hook-summary').textContent = `Tempo ${analysis.bpm} BPM · ${analysis.beatsPerBar}/4 · Tonart ${analysis.key.name} · ` +
        `${analysis.bars.length} Takte · ${clock(analysis.duration)} min`;
      $('hook-metre').value = analysis.beatsPerBar;
      const rows = analysis.hooks.map((h, i) => {
        const name = `${i === 0 ? '⭐ Hook' : `Teil ${i + 1}`} · Takt ${h.pick + 1}–${h.pick + h.bars} · ${clock(h.start)}–${clock(h.end)}`;
        const badge = `${h.bars} Takte · ${h.repeats}× im Lied${h.loudness >= 2 ? ' · lauter' : h.loudness <= -2 ? ' · leiser' : ''}`;
        const li = row(name, badge, [['Nehmen', () => finish({ analysis, hook: i, voice: $('hook-voice').checked })]]);
        const listen = Object.assign(document.createElement('button'), { type: 'button', className: 'button small', textContent: '▶', title: 'Anhören' });
        listen.addEventListener('click', () => play(listen, h.start, h.end));
        li.prepend(listen);
        return li;
      });
      if (!analysis.hooks.length) rows.push(row('Keine Wiederholung gefunden: nimm das ganze Lied.'));
      rows.push(row('Ganzes Lied', 'dauert länger', [['Nehmen', () => finish({ analysis, hook: null })]]));
      $('hook-list').replaceChildren(...rows);
    };
    const redo = (options) => {
      stopPreview();
      const features = analysis.features;
      analysis = Object.assign(analyzeFeatures(features, options), { features });
      diagnose(false, `neu: ${analysis.bpm} BPM, ${analysis.beatsPerBar}/4`);
      show();
    };
    $('hook-half').onclick = () => redo({ tempo: analysis.bpm / 2, beatsPerBar: analysis.beatsPerBar });
    $('hook-double').onclick = () => redo({ tempo: analysis.bpm * 2, beatsPerBar: analysis.beatsPerBar });
    $('hook-metre').onchange = () => redo({ tempo: analysis.bpm, beatsPerBar: +$('hook-metre').value });
    $('hook-file').textContent = fileName;
    $('hook-voice').checked = localStorage.getItem(VOICE_CHOICE) === '1';
    $('hook-voice').onchange = () => localStorage.setItem(VOICE_CHOICE, $('hook-voice').checked ? '1' : '0');
    dialog.onclose = () => finish(null);
    show();
    dialog.showModal();
  });
}

/** Remembers whether the melody is read from the singing voice. */
const VOICE_CHOICE = 'yalla.studio.voice';
const PRECISE_CHOICE = 'yalla.studio.precise';
/** The access code of the Studio's own transcriber, as typed once. */
const ACCESS_CODE = 'yalla.studio.code';
/** Whether the transcriber in use wants the code; it is never sent to another one. */
const wantsCode = () => transcriberUrl(location.search) === TRANSCRIBER;
// „Genau erkennen“ with MuScriptor: offered where there is a transcriber,
// remembered, the same in the link panel and under the drop zone. Ticking it
// asks for the access code once.
for (const id of ['open-precise', 'yt-precise']) {
  const box = $(id);
  box.closest('label').hidden = !transcriberUrl(location.search);
  box.checked = localStorage.getItem(PRECISE_CHOICE) !== '0' && !(wantsCode() && !localStorage.getItem(ACCESS_CODE));
  box.addEventListener('change', () => {
    if (box.checked && wantsCode() && !localStorage.getItem(ACCESS_CODE)) {
      const code = prompt('„Genau erkennen“ läuft auf einem Server, der Geld kostet. Bitte den Zugangscode eingeben:')?.trim();
      if (code) localStorage.setItem(ACCESS_CODE, code);
      else box.checked = false;
    }
    localStorage.setItem(PRECISE_CHOICE, box.checked ? '1' : '0');
    for (const other of ['open-precise', 'yt-precise']) $(other).checked = box.checked;
  });
}

/** The singing voice of [from, to] s of the recording and the notes sung in
 * it, in a worker (voice.worker.js): {notes: [{start, end, midi}] (s from
 * [from]), voice: the voice at 22 050 Hz}. The first time it loads the models. */
async function singVoice(decoded, from, to) {
  const rate = 44100, length = Math.ceil((to - from) * rate);
  const offline = new OfflineAudioContext(2, length, rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0, from, to - from);
  const mix = await offline.startRendering();
  const left = mix.getChannelData(0).slice(), right = mix.getChannelData(mix.numberOfChannels > 1 ? 1 : 0).slice();
  const minutes = clock(to - from);
  let engine = 'wird gestartet';
  const stages = {
    load: (p, mb) => `Lade die Gesangs-Modelle (einmalig, ${mb} MB) … ${Math.round(p * 100)} %`,
    separate: (p) => `Trenne den Gesang von der Musik … ${Math.round(p * 100)} % · ${minutes} min · ${engine}`,
    notes: (p) => `Lese die gesungenen Noten … ${Math.round(p * 100)} %`,
  };
  showProgress(stages.separate(0), 0);
  const worker = new Worker(new URL(`./voice.worker.js${VERSION}`, import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      cancelRecognition = () => reject(Object.assign(new Error('Abgebrochen'), { cancelled: true }));
      worker.onmessage = ({ data }) => {
        if (data.engine) { engine = data.engine; diagnose(false, `Gesang: ${engine}`); }
        else if (data.stage) showProgress(stages[data.stage](data.progress, data.megabytes), data.progress);
        else if (data.error) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = (e) => reject(new Error(e.message || 'Die Gesangserkennung konnte nicht starten.'));
      worker.postMessage({ left, right }, [left.buffer, right.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

/** Runs Basic Pitch on [from, to] s of the prepared recording, in a worker on
 * WebAssembly: the page keeps responding, and no graphics card is
 * involved. Note times are in the whole recording. */
async function recognize(all, from, to, label = null, { slow = 1, fine = false } = {}) {
  const samples = all.slice(Math.floor(from * RATE), Math.ceil(to * RATE));
  const onsets = onsetEnergy(samples, RATE);
  const minutes = clock(samples.length / RATE);
  let engine = 'wird gestartet', shown = '';
  const progress = (p) => {
    if (engine !== shown) diagnose(false, `Erkennung: ${(shown = engine)}${slow > 1 ? ', normal und verlangsamt' : ''}`);
    showProgress(`Erkenne Noten … ${Math.round(p * 100)} % · ${label ?? (from > 0 || to < all.length / RATE - 0.5 ? 'Ausschnitt' : 'Aufnahme')} ${minutes} min${slow > 1 ? ' · normal und verlangsamt' : ''} · ${engine}`, p);
  };
  progress(0);
  const worker = new Worker(new URL(`./transcribe.worker.js${VERSION}`, import.meta.url), { type: 'module' });
  try {
    const heard = await new Promise((resolve, reject) => {
      cancelRecognition = () => reject(Object.assign(new Error('Abgebrochen'), { cancelled: true }));
      let last = 0;
      worker.onmessage = ({ data }) => {
        if (data.engine) { engine = data.engine; progress(last); }
        else if (data.progress != null) progress((last = data.progress));
        else if (data.error) reject(new Error(data.error));
        else resolve({ notes: withAttacks(data.slowNotes ? agreeing(data.slowNotes, data.notes) : data.notes, onsets), faint: data.faint, posteriors: data.posteriors });
      };
      worker.onerror = (e) => reject(new Error(e.message || 'Die Notenerkennung konnte nicht starten.'));
      worker.postMessage({ samples, slow, fine }, [samples.buffer]);
    });
    const notes = from ? heard.notes.map((n) => ({ ...n, start: n.start + from })) : heard.notes;
    // What the model heard frame by frame, for the melody reader.
    notes.faint = heard.faint;
    if (heard.posteriors) notes.posteriors = { ...coarse(heard.posteriors), start: from };
    return notes;
  } finally {
    worker.terminate();
  }
}

/** [notes] with what their sound says: which strings they fit, and whether they were played at all (timbre.js). */
const withSound = (notes, samples) => withOwn(withStrings(notes, samples, RATE), samples, RATE);

/**
 * Runs [recognition] and, at the same time, the guitar network (ear.worker.js)
 * on the whole recording [decoded], if any: [notes, the network's notes or
 * null]. Without the network the Studio works as before.
 */
async function withEar(decoded, recognition) {
  if (!decoded) return [await recognition(), null];
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * EAR.rate), EAR.rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0).slice();
  const worker = new Worker(new URL(`./ear.worker.js${VERSION}`, import.meta.url), { type: 'module' });
  let waiting = false, text = 'Gitarren-Modell wird gestartet …', share = 0;
  const show = () => { if (waiting) showProgress(text, share); };
  const ear = new Promise((resolve) => {
    const without = (why) => { diagnose(false, `Gitarren-Modell: ${why}`); resolve(null); };
    worker.onmessage = ({ data }) => {
      if (data.loading != null) [text, share] = [`Lade das Gitarren-Modell (einmalig, 21 MB) … ${Math.round(data.loading * 100)} %`, data.loading];
      else if (data.progress != null) [text, share] = [`Höre mit dem Gitarren-Modell … ${Math.round(data.progress * 100)} % · ${clock(decoded.duration)} min`, data.progress];
      else if (data.engine) return diagnose(false, `Gitarren-Modell: ${data.engine}`);
      else if (data.error) return without(data.error);
      else return resolve(data.notes);
      show();
    };
    worker.onerror = (e) => without(e.message || 'konnte nicht starten');
    worker.postMessage({ samples }, [samples.buffer]);
  });
  try {
    const notes = await recognition();
    waiting = true;
    show();
    return [notes, await Promise.race([ear, new Promise((_, reject) => {
      cancelRecognition = () => reject(Object.assign(new Error('Abgebrochen'), { cancelled: true }));
    })])];
  } finally {
    worker.terminate();
  }
}

/** The guitar network's notes, ready to write, where they are better than the [old] ones; else null. */
function fromEar(ear, old, samples) {
  if (!ear) return null;
  const notes = betterNotes(old(), ear);
  diagnose(false, `Gitarren-Modell: ${notes ? `${notes.length} Töne genommen` : 'nicht genommen (Akkordschläge oder Begleitung)'}`);
  return notes && withRises(withAttacks(notes, onsetEnergy(samples, RATE)), samples, RATE);
}

/** [notes] with the strings bent among them (bend.js); the notes heard faintly on the way there go too. */
function bent(notes, samples) {
  const ear = state.hearing?.ear?.filter((n) => n.amplitude >= 0.45);
  const bends = bendsHeard(notes, ear && withAttacks(ear, onsetEnergy(samples, RATE)), samples, RATE);
  if (state.hearing) state.hearing.bends = bends; // for the bench
  if (!bends.length) return notes;
  diagnose(false, `${bends.length} Bending${bends.length > 1 ? 's' : ''} erkannt`);
  const faint = notes.faint?.filter((n) => !bends.some((x) => n.start >= x.start - 0.05 && n.start < x.end && n.midi >= x.midi && n.midi <= x.midi + x.b));
  return Object.assign(withBends(notes, bends), { faint });
}

/**
 * The notes of [samples] (RATE, mono) heard by MuScriptor on the transcriber
 * server: {notes, grid}. A sleeping Space takes a minute or two to wake.
 */
async function transcribeOnServer(samples) {
  const base = transcriberUrl(location.search);
  const minutes = clock(samples.length / RATE);
  const body = pcm16(resample(samples, RATE, 16000));
  const controller = new AbortController();
  let cancelled = false;
  cancelRecognition = () => { cancelled = true; controller.abort(); };
  const check = () => { if (cancelled) throw Object.assign(new Error('Abgebrochen'), { cancelled: true }); };
  const wait = async (ms) => { await new Promise((r) => setTimeout(r, ms)); check(); };
  const reason = async (r) => {
    try { return (await r.json()).error || `Der MuScriptor-Server antwortet mit ${r.status}.`; } catch { return `Der MuScriptor-Server antwortet mit ${r.status}.`; }
  };
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (wantsCode()) headers['X-Access-Code'] = encodeURIComponent(localStorage.getItem(ACCESS_CODE) ?? '');
  const since = Date.now();
  diagnose(false, 'Erkennung: MuScriptor (Server)');
  try {
    let id = null;
    while (!id) {
      showProgress(`Sende die Aufnahme an MuScriptor … ${minutes} min (schläft der Server, dauert das beim ersten Mal ein paar Minuten)`, 0.02);
      let r = null;
      try {
        r = await fetch(`${base}/jobs`, { method: 'POST', body, signal: controller.signal, headers });
      } catch { check(); }
      if (r?.ok) { id = (await r.json()).id; break; }
      // Waking or building: it answers without the Studio's permission (a
      // network error here) or with 502–504 until it is up.
      if (r?.status === 401) {
        localStorage.removeItem(ACCESS_CODE);
        for (const box of ['open-precise', 'yt-precise']) $(box).checked = false;
        throw new Error('Der Zugangscode stimmt nicht. Setze das Häkchen „Genau erkennen“ neu und gib ihn noch einmal ein.');
      }
      if (r && ![502, 503, 504].includes(r.status)) throw new Error(await reason(r));
      if (Date.now() - since > 10 * 60_000) throw new Error('Der MuScriptor-Server antwortet nicht. Bitte später noch einmal versuchen.');
      await wait(5000);
    }
    let misses = 0;
    for (;;) {
      await wait(2000);
      let r;
      try { r = await fetch(`${base}/jobs/${id}`, { signal: controller.signal }); } catch {
        check();
        if (++misses > 30) throw new Error('Die Verbindung zum MuScriptor-Server ist abgerissen.');
        continue;
      }
      if (!r.ok) throw new Error(await reason(r));
      misses = 0;
      const job = await r.json();
      if (job.state === 'done') return { notes: transcribedNotes(job.notes), grid: job.grid };
      if (job.state === 'error') throw new Error(job.error);
      showProgress(job.state === 'queued'
        ? `Warte auf MuScriptor … ${job.ahead ? `(${job.ahead} Aufnahme${job.ahead > 1 ? 'n' : ''} vor dir)` : ''}`
        : `MuScriptor erkennt Noten … ${Math.round(job.progress * 100)} % · Aufnahme ${minutes} min`, Math.max(0.03, job.progress));
    }
  } finally {
    cancelRecognition = null;
  }
}

// The report of the analysis, to copy and send back when something is off.
$('show-report').addEventListener('click', () => {
  const song = state.song;
  const text = (song
    ? report(song.analysis, { file: song.file, version: VERSION.replace('?v=', '') || 'dev', chosen: song.choice, heard: song.heard, notes: song.notes }) +
      `\nRaster: ${song.grid.bpm} BPM ab ${song.grid.offset.toFixed(2)} s · jetzt ${state.meta.bpm} BPM, ${state.notes.length} Noten`
    : `Yalla Studio ${VERSION.replace('?v=', '') || 'dev'} · ${state.meta.title} · ${state.meta.bpm} BPM · ${state.notes.length} Noten`) +
    `\n${browser()}\nAblauf: ${steps.join(' → ')}`;
  $('report-text').value = text + melodyLines(song);
  $('report-dialog').showModal();
  // The raw data comes packed: what was heard, to read again without the audio.
  if (song?.raw) packed(song).then((data) => { $('report-text').value = text + melodyLines(song) + data; });
});

/** The melody as read and as it stands now (corrected by hand), one bar a line: tick:note/length. */
function melodyLines(song) {
  const bar = state.meta.ticksPerBeat * state.meta.beatsPerBar;
  const lines = (notes) => {
    const out = [];
    for (const n of notes) (out[Math.floor(n.tick / bar)] ??= []).push(`${n.tick % bar}:${noteName(n.midi)}/${n.length}`);
    return Array.from(out, (l, i) => `  T${i + 1} ${l ? l.join(' ') : '–'}`).join('\n');
  };
  const now = state.notes.map((n) => ({ tick: n.t, midi: midiOf(n.s, n.f), length: n.d }))
    .sort((a, b) => a.tick - b.tick);
  return (song?.melody ? `\n\nMelodie gelesen (Takt: Tick:Ton/Länge, ${bar} Ticks je Takt):\n${lines(song.melody)}` : '') +
    `\n\nNoten jetzt im Editor:\n${lines(now)}`;
}

/** The detected notes and beats of every occurrence, deflated and in base64. */
async function packed(song) {
  const r = (x) => Math.round(x * 1000) / 1000;
  const data = {
    v: 2, key: song.analysis.key, beatsPerBar: song.analysis.beatsPerBar, bars: song.raw.bars,
    occurrences: song.raw.occurrences.map((o) => ({
      offset: r(o.offset), bpm: r(o.bpm), beats: o.beats?.map(r),
      notes: o.notes.map((n) => [r(n.start), r(n.duration), n.midi, Math.round(n.amplitude * 100) / 100]),
      // One hex digit a value, frame by frame: long runs of 0 pack small.
      posteriors: o.posteriors && {
        ...o.posteriors, start: r(o.posteriors.start),
        sounding: Array.from(o.posteriors.sounding, (v) => v.toString(16)).join(''),
        starting: Array.from(o.posteriors.starting, (v) => v.toString(16)).join(''),
      },
    })),
  };
  try {
    const stream = new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `\n\nRohdaten (yalla-raw/2, deflate+base64):\n${btoa(text).replace(/.{1,76}/g, '$&\n')}`;
  } catch {
    return `\n\nRohdaten (yalla-raw/2, json):\n${JSON.stringify(data)}`;
  }
}
$('copy-report').addEventListener('click', async () => {
  const text = $('report-text');
  try {
    await navigator.clipboard.writeText(text.value);
  } catch {
    text.select();
    document.execCommand('copy');
  }
  $('copy-report').textContent = '✓ Kopiert';
  setTimeout(() => { $('copy-report').textContent = '📋 Kopieren'; }, 2000);
});

$('save-json').addEventListener('click', () => {
  readMeta();
  download(new Blob([exportJson()], { type: 'application/json' }), `${state.meta.id || 'song'}.json`);
  state.edited = false;
});
// The app reads its songs from this browser's storage too: a song put there
// shows in its library at once.
$('to-app').addEventListener('click', () => {
  readMeta();
  if (!state.meta.title.trim()) {
    alert('Gib dem Song zuerst einen Titel; so heißt er dann in der App.');
    return $('title').focus();
  }
  if (!state.notes.length) return alert('Der Song hat noch keine Noten.');
  const song = JSON.parse(exportJson());
  // One of the app's own songs, changed here: the app plays it so from now on.
  if (state.origin?.kind === 'app' && song.id === state.origin.id) {
    const edits = readStored(SONG_EDITS, {});
    edits[song.id] = song;
    try {
      localStorage.setItem(SONG_EDITS, JSON.stringify(edits));
    } catch (error) {
      return alert('Konnte die Änderungen nicht speichern: ' + (error.message ?? error));
    }
    state.edited = false;
    setStatus(`„${song.title}“ ist in der App aktualisiert (in diesem Browser)`);
    return showSaved(`Die App spielt „${song.title}“ jetzt so, mit deinen Akkorden: auf diesem Gerät, in diesem Browser.`);
  }
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(MY_SONGS) ?? '[]');
    if (!Array.isArray(list)) list = [];
  } catch { list = []; }
  const at = list.findIndex((s) => s?.id === song.id);
  if (at >= 0 && !(state.origin?.kind === 'mine' && state.origin.id === song.id) && !confirm(`In der App gibt es schon einen Song mit der Datei-ID „${song.id}“ („${list[at].title}“). Ersetzen?`)) return;
  try {
    localStorage.setItem(MY_SONGS, JSON.stringify(withSong(list, song)));
  } catch (error) {
    return alert('Konnte den Song nicht speichern: ' + (error.message ?? error));
  }
  state.edited = false;
  setStatus(`„${song.title}“ ist in der App · Songs › أغانيّ`);
  showSaved(`„${song.title}“ ist jetzt in der Yalla-Guitar-App: auf der Songseite ganz vorn unter „أغانيّ“ (Meine Songs).`);
});

/** Says that the song is in the app, with the way back to the song page. */
function showSaved(text) {
  $('saved-text').textContent = text;
  $('saved').hidden = false;
  $('saved').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  $('saved-back').focus({ preventScroll: true });
}

$('save-gp5').addEventListener('click', () => {
  readMeta();
  download(new Blob([exportGp5()], { type: 'application/octet-stream' }), `${state.meta.id || 'song'}.gp5`);
});
function download(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  link.click();
  URL.revokeObjectURL(link.href);
  setStatus(`Gespeichert: ${name}`);
}

const exportGp5 = () => gp5(state.meta, state.notes, state.chords);

function exportJson() {
  return toJson(
    { ...state.meta, maqam: state.notes.length ? findMaqam(state.notes, state.meta).name : undefined },
    state.notes.map((n) => ({ t: n.t, s: n.s, f: n.f, d: n.d, finger: n.finger, b: n.b, bend: n.bend })),
    state.chords,
    state.backing,
  );
}
window.yallaStudio = { state, exportJson, exportGp5 }; // for automated tests

// ---------------------------------------------------------------- page

/** A short record of what happened, shown under the progress. */
let steps = [];
function diagnose(reset, step) {
  if (reset) steps = [];
  steps.push(step);
  $('diagnostics').textContent = steps.join(' → ');
}

function browser() {
  const ua = navigator.userAgent;
  const name = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const version = (ua.match(/(?:Edg|Firefox|Chrome|Version)\/(\d+)/) ?? [])[1] ?? '';
  const device = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Linux';
  return `${name} ${version} (${device}) · Studio ${VERSION.replace('?v=', '') || 'dev'}`;
}

/** When the current step started, for the running clock. */
let progressSince = 0, progressClock = null;

function showProgress(text, fraction) {
  if ($('progress').hidden) {
    $('progress-text').classList.remove('error');
    progressSince = Date.now();
    progressClock = setInterval(tickProgress, 1000);
  }
  $('progress').hidden = false;
  $('progress-text').textContent = text;
  $('progress-bar').style.width = `${Math.max(2, Math.round(fraction * 100))}%`;
  $('progress-bar').dataset.fraction = fraction;
  tickProgress();
}
function tickProgress() {
  const seconds = Math.round((Date.now() - progressSince) / 1000);
  $('progress-time').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  // Tell a slow start from a hang.
  $('progress-hint').hidden = !(seconds > 20 && +$('progress-bar').dataset.fraction < 0.05);
}
const hideProgress = () => {
  $('progress').hidden = true;
  clearInterval(progressClock);
};
$('cancel').addEventListener('click', () => {
  cancelRecognition?.();
  hideProgress();
  setStatus('Abgebrochen');
});
addEventListener('unhandledrejection', (e) => {
  if (!$('progress').hidden && !e.reason?.cancelled) {
    hideProgress();
    alert('Fehler bei der Notenerkennung:\n' + (e.reason?.message ?? e.reason));
  }
});

function openEditor(status, origin = null) {
  state.origin = origin;
  $('saved').hidden = true;
  showStart(false);
  showYoutube(false);
  $('to-app').textContent = origin?.kind === 'app' ? '➕ In der App übernehmen' : '➕ In die App';
  hideProgress();
  $('drop').hidden = true;
  $('editor').hidden = false;
  $('save-json').disabled = false;
  $('save-gp5').disabled = false;
  $('to-app').disabled = false;
  writeMeta();
  showMaqam();
  state.selected = -1;
  state.selectedChord = -1;
  state.scroll = 0;
  state.playhead = 0;
  resize();
  inspect();
  setStatus(status);
}

const setStatus = (text) => { $('status').textContent = text; };

function writeMeta() {
  $('title').value = state.meta.title;
  $('artist').value = state.meta.artist;
  $('song-id').value = state.meta.id;
  $('bpm').value = state.meta.bpm;
  $('beats-per-bar').value = state.meta.beatsPerBar;
  $('requantize').disabled = !state.detected;
  writeArrange();
  writeBacking();
}

// How the app accompanies the song: saved in its file, played by the app.
for (const [value, label] of Object.entries(BACKING_GUITARS)) $('backing-guitar').append(new Option(label, value));
for (const [value, label] of Object.entries(BACKING_RHYTHMS)) $('backing-rhythm').append(new Option(label, value));
function writeBacking() {
  $('backing-guitar').value = state.backing.guitar;
  $('backing-rhythm').value = state.backing.rhythm;
  $('backing-darbuka').checked = state.backing.darbuka;
}
for (const id of ['backing-guitar', 'backing-rhythm', 'backing-darbuka']) {
  $(id).addEventListener('change', () => {
    state.backing = {
      guitar: $('backing-guitar').value, rhythm: $('backing-rhythm').value, darbuka: $('backing-darbuka').checked,
    };
    state.edited = true;
    setStatus('Begleitung geändert · „In die App“ oder JSON speichern, dann spielt die App sie so');
  });
}
function writeArrange() {
  $('bpm').value = state.meta.bpm;
  $('arrange').hidden = !state.detected;
  $('mode').value = state.arrange.mode;
  $('simplify').value = state.arrange.simplify;
  $('transpose').value = state.arrange.transpose;
}
function readMeta() {
  state.meta.title = $('title').value.trim();
  state.meta.artist = $('artist').value.trim();
  state.meta.id = slug($('song-id').value || state.meta.title);
  $('song-id').value = state.meta.id;
  state.meta.beatsPerBar = +$('beats-per-bar').value;
}
$('title').addEventListener('input', () => {
  if (!$('song-id').dataset.touched) $('song-id').value = slug($('title').value);
  state.edited = true;
});
$('song-id').addEventListener('input', () => { $('song-id').dataset.touched = '1'; });
$('artist').addEventListener('input', () => { state.edited = true; });
$('beats-per-bar').addEventListener('change', () => { readMeta(); draw(); });
$('bpm').addEventListener('change', () => {
  const bpm = +$('bpm').value;
  if (!(bpm >= 30 && bpm <= 260)) return writeMeta();
  // The recording stays where it is: tick 0 keeps its time, the grid
  // spacing changes. "Raster neu berechnen" fits the notes to it again.
  state.meta.bpm = bpm;
  draw();
});
$('requantize').addEventListener('click', () => {
  if (!state.detected) return;
  if (state.edited && !confirm('Die Noten werden neu aus der Aufnahme berechnet, deine Korrekturen gehen verloren. Weiter?')) return;
  change(() => {
    state.notes = chart({ refit: true });
  });
  setStatus(`Neu berechnet mit ${state.meta.bpm} BPM`);
});

// Recognition mode, simplifying and transposing: the notes come anew from
// what was heard, which an undo brings back.
for (let k = -12; k <= 12; k++) {
  const label = k === 0 ? '0 (Original)' : `${k > 0 ? '+' : '−'}${Math.abs(k)}${Math.abs(k) === 12 ? ' (Oktave)' : ''}`;
  $('transpose').append(new Option(label, k));
}
for (const id of ['mode', 'simplify', 'transpose']) $(id).addEventListener('change', rearrange);
function rearrange() {
  if (!state.detected) return;
  const before = state.arrange;
  const next = { mode: $('mode').value, simplify: +$('simplify').value, transpose: +$('transpose').value };
  let tempoText = '';
  change(() => {
    state.arrange = next;
    if (next.mode !== before.mode && !state.song) {
      // Another melody may sit on another grid (a whole song's grid comes
      // from its beat, whatever the melody).
      const tempo = detectTempo(pickMelody(state.detected, next.mode, { quick: state.quick }), { ticksPerBeat: 4, heard: state.heardTempo });
      if (tempo.bpm !== state.meta.bpm) tempoText = ` · Tempo ${tempo.bpm} BPM`;
      state.meta.bpm = tempo.bpm;
      state.offset = tempo.offset;
    }
    state.notes = chart();
    const shift = next.transpose - before.transpose;
    // Chords the Studio chose are chosen anew for the new notes.
    if (shift && !state.chordsAuto) state.chords = state.chords.map((c) => ({ ...c, name: transposeChord(c.name, shift) }));
    state.selected = -1;
  });
  writeArrange();
  setStatus(`${state.notes.length} Noten${tempoText}`);
}
for (const [id, step] of [['shift-left', -1], ['shift-right', 1]]) {
  $(id).addEventListener('click', () => {
    if (step < 0 && state.notes.some((n) => n.t === 0)) return setStatus('Die erste Note ist schon am Anfang.');
    change(() => { for (const n of state.notes) n.t += step; });
    // The recording moves with the notes, so they still line up.
    state.offset -= step * tickSeconds();
    draw();
  });
}

// ---------------------------------------------------------------- editing

/** A song without chords gets them from its maqam, as soon as it is opened:
 * returns a note for the status line, empty when the song had chords. */
function autoChords() {
  state.chordsAuto = false;
  if (state.chords.length || !state.notes.length) return '';
  state.chords = suggestChords(state.notes, state.meta);
  state.chordsAuto = true;
  return ` · Maqam ${findMaqam(state.notes, state.meta).name}, ${state.chords.length} Akkorde vorgeschlagen`;
}

/** Chords the Studio chose follow the notes, after recomputing, shifting or
 * editing them, until a chord is changed by hand. */
function followNotes(chordsBefore) {
  if (!state.chordsAuto) return;
  if (JSON.stringify(state.chords) !== chordsBefore) state.chordsAuto = false;
  else state.chords = suggestChords(state.notes, state.meta);
}

/** The maqam the melody is heard in, next to the chord buttons. */
function showMaqam() {
  $('maqam').textContent = state.notes.length ? `Maqam: ${findMaqam(state.notes, state.meta).name}` : '';
}

function setNotes(notes) {
  // An open string cannot be bent.
  for (const n of notes) if (n.b != null) Object.assign(n, bendable(n));
  state.notes = notes.sort((a, b) => a.t - b.t || a.s - b.s);
  refinger();
}

/** Fingers left on automatic follow the one-finger-per-fret rule again. */
function refinger() {
  const auto = severalAtOnce(state.notes) ? gripFingers(state.notes) : assignFingers(state.notes.map((n) => n.f));
  state.notes.forEach((n, i) => { if (n.fingerAuto) n.finger = auto[i]; });
}

/** Applies an edit so that it can be undone. */
const snapshot = () => JSON.stringify({
  notes: state.notes, chords: state.chords, chordsAuto: state.chordsAuto, selected: state.selected, selectedChord: state.selectedChord,
  arrange: state.arrange, bpm: state.meta.bpm, ticksPerBeat: state.meta.ticksPerBeat, offset: state.offset,
});

function change(edit) {
  undo.push(snapshot());
  if (undo.length > 200) undo.shift();
  redo.length = 0;
  const selectedNote = state.notes[state.selected];
  const chord = state.chords[state.selectedChord];
  const chordsBefore = JSON.stringify(state.chords);
  edit();
  setNotes(state.notes);
  followNotes(chordsBefore);
  state.chords.sort((a, b) => a.t - b.t);
  if (selectedNote) state.selected = state.notes.indexOf(selectedNote);
  if (chord) state.selectedChord = state.chords.indexOf(chord);
  state.edited = true;
  showMaqam();
  inspect();
  draw();
}
function restore(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  const saved = JSON.parse(from.pop());
  state.notes = saved.notes;
  state.chords = saved.chords ?? [];
  state.chordsAuto = saved.chordsAuto ?? false;
  state.selected = Math.min(saved.selected, state.notes.length - 1);
  state.selectedChord = Math.min(saved.selectedChord ?? -1, state.chords.length - 1);
  state.arrange = saved.arrange;
  state.meta.bpm = saved.bpm;
  state.meta.ticksPerBeat = saved.ticksPerBeat;
  state.offset = saved.offset;
  writeArrange();
  state.edited = true;
  showMaqam();
  inspect();
  draw();
}

const selected = () => state.notes[state.selected];

function inspect() {
  const n = selected(), c = state.chords[state.selectedChord];
  $('inspector-empty').hidden = !!(n || c);
  $('inspector-fields').hidden = !n;
  $('chord-fields').hidden = !c;
  if (c) {
    const parts = parseChord(c.name);
    $('chord-name').textContent = c.name;
    $('c-root').value = parts.root;
    $('c-quality').value = parts.quality;
    $('c-bass').value = parts.bass ?? '';
    $('c-tick').value = c.t;
    $('c-length').value = c.d;
  }
  if (!n) return;
  $('note-name').textContent = noteName(midiOf(n.s, n.f)) + (n.b ? ` ⤴ ${bendText(n.b)}` : '');
  $('f-string').value = n.s;
  $('f-fret').value = n.f;
  $('f-tick').value = n.t;
  $('f-length').value = n.d;
  $('f-finger').value = n.fingerAuto ? 'auto' : n.finger;
  $('f-bend').value = n.b ?? '';
  $('f-bend-how').value = n.bend ?? 'up';
  $('f-bend-how').disabled = !n.b;
}

const field = (id, apply) => $(id).addEventListener('change', () => {
  const n = selected();
  if (!n) return;
  const value = $(id).value;
  change(() => apply(n, value));
});
field('f-string', (n, v) => { n.s = +v; });
field('f-fret', (n, v) => { n.f = Math.max(0, Math.min(24, Math.round(+v || 0))); });
field('f-tick', (n, v) => { n.t = Math.max(0, Math.round(+v || 0)); });
field('f-length', (n, v) => { n.d = Math.max(1, Math.round(+v || 1)); });
field('f-finger', (n, v) => {
  n.fingerAuto = v === 'auto';
  if (!n.fingerAuto) n.finger = +v;
});
field('f-bend', (n, v) => { n.b = +v || null; n.bend = n.b ? n.bend ?? 'up' : null; });
field('f-bend-how', (n, v) => { if (n.b) n.bend = v; });
$('delete').addEventListener('click', () => deleteSelected());
$('other-position').addEventListener('click', () => otherPosition(1));

function deleteSelected() {
  if (!selected()) return;
  change(() => { state.notes.splice(state.selected, 1); });
  state.selected = Math.min(state.selected, state.notes.length - 1);
  inspect();
  draw();
}

/** Moves the note to the next string that plays the same pitch. */
function otherPosition(direction) {
  const n = selected();
  if (!n) return;
  const options = positions(midiOf(n.s, n.f)).filter((o) => o.f > 0 || !n.b);
  if (options.length < 2) return setStatus('Diesen Ton gibt es nur an einer Stelle.');
  const i = options.findIndex((o) => o.s === n.s);
  const next = options[(i + direction + options.length) % options.length];
  change(() => { n.s = next.s; n.f = next.f; });
}

function addNote(t, s) {
  const before = [...state.notes].reverse().find((n) => n.t <= t);
  const note = { t, s, f: before && before.s === s ? before.f : 0, d: state.meta.ticksPerBeat, finger: null, fingerAuto: true };
  change(() => { state.notes.push(note); });
  state.selected = state.notes.indexOf(note);
  inspect();
  draw();
}

// ---------------------------------------------------------------- chords

const QUALITY_LABELS = {
  '': 'Dur', m: 'Moll', 7: '7', maj7: 'maj7', m7: 'm7', 6: '6', m6: 'm6', dim: 'dim (vermindert)',
  aug: 'aug (übermäßig)', sus2: 'sus2', sus4: 'sus4', add9: 'add9', 9: '9', 5: '5 (Powerchord)',
};
for (const [i, name] of ROOT_NAMES.entries()) {
  $('c-root').add(new Option(name, i));
  $('c-bass').add(new Option(name, i));
}
$('c-bass').add(new Option('wie Grundton', ''), 0);
for (const q of Object.keys(CHORD_QUALITIES)) $('c-quality').add(new Option(QUALITY_LABELS[q] ?? q, q));

const selectedChord = () => state.chords[state.selectedChord];
const chordField = (id, apply) => $(id).addEventListener('change', () => {
  const c = selectedChord();
  if (c) change(() => apply(c, $(id).value));
});
const rename = (c) => {
  const bass = $('c-bass').value;
  c.name = chordName(+$('c-root').value, $('c-quality').value, bass === '' ? null : +bass);
};
chordField('c-root', rename);
chordField('c-quality', rename);
chordField('c-bass', rename);
chordField('c-tick', (c, v) => { c.t = Math.max(0, Math.round(+v || 0)); });
chordField('c-length', (c, v) => { c.d = Math.max(1, Math.round(+v || 1)); });
$('c-delete').addEventListener('click', () => deleteChord());

function deleteChord() {
  if (!selectedChord()) return;
  change(() => { state.chords.splice(state.selectedChord, 1); });
  state.selectedChord = -1;
  inspect();
  draw();
}

/** A new chord on the beat at [tick]: as long as a bar, or up to the next
 * chord; the chord before it, or the key's tonic, to start from. */
function addChord(tick) {
  const { ticksPerBeat, beatsPerBar } = state.meta;
  const t = Math.floor(tick / ticksPerBeat) * ticksPerBeat;
  if (state.chords.some((c) => c.t <= t && t < c.t + c.d)) return;
  const next = state.chords.find((c) => c.t > t);
  const before = [...state.chords].reverse().find((c) => c.t < t);
  const suggested = suggestChords(state.notes, state.meta).find((c) => c.t <= t && t < c.t + c.d);
  const chord = {
    t,
    d: Math.max(1, Math.min(ticksPerBeat * beatsPerBar, (next?.t ?? Infinity) - t)),
    name: suggested?.name ?? before?.name ?? 'C',
  };
  change(() => { state.chords.push(chord); });
  state.selected = -1;
  state.selectedChord = state.chords.indexOf(chord);
  inspect();
  draw();
}

// Strings and fingers chosen anew by Rooney's shift rules; hand-set fingers
// go back to automatic.
$('refinger-tab').addEventListener('click', () => {
  if (!state.notes.length) return;
  let moved = 0;
  change(() => {
    const tab = severalAtOnce(state.notes)
      ? gripTab(state.notes.map((n) => ({ tick: n.t, midi: midiOf(n.s, n.f), length: n.d })))
      : fingerTab(state.notes);
    // A grip no hand can hold stays as it is.
    if (tab.length !== state.notes.length) return;
    state.notes.forEach((n, i) => {
      if (n.s !== tab[i].s) moved++;
      Object.assign(n, { s: tab[i].s, f: tab[i].f, d: tab[i].d ?? n.d, fingerAuto: true });
    });
  });
  setStatus(moved ? `${moved} Noten auf eine andere Saite gelegt, Finger neu gewählt` : 'Finger neu gewählt, keine Saite geändert');
});

$('suggest-chords').addEventListener('click', () => {
  if (!state.notes.length) return;
  if (state.chords.length && !confirm('Die vorhandenen Akkorde werden durch Vorschläge ersetzt. Weiter?')) return;
  change(() => { state.chords = suggestChords(state.notes, state.meta); });
  state.chordsAuto = true;
  state.selectedChord = -1;
  inspect();
  draw();
  setStatus(`${state.chords.length} Akkorde nach Maqam ${findMaqam(state.notes, state.meta).name} vorgeschlagen, bitte anhören und anpassen`);
});

document.addEventListener('keydown', (e) => {
  if ($('editor').hidden || e.target.matches('input, select')) return;
  const c = selectedChord();
  if (c && !(e.ctrlKey || e.metaKey) && e.key !== ' ' && e.key !== 'Tab') {
    const beat = state.meta.ticksPerBeat;
    const edits = {
      ArrowLeft: () => { c.t = Math.max(0, c.t - beat); },
      ArrowRight: () => { c.t += beat; },
      '[': () => { c.d = Math.max(1, c.d - beat); },
      ']': () => { c.d += beat; },
    };
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteChord(); }
    else if (edits[e.key]) { e.preventDefault(); change(edits[e.key]); reveal(c.t); }
    e.stopImmediatePropagation();
  }
}, true);

document.addEventListener('keydown', (e) => {
  if ($('editor').hidden || e.target.matches('input, select')) return;
  const n = selected();
  const key = e.key;
  if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? restore(redo, undo) : restore(undo, redo); }
  if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'y') { e.preventDefault(); return restore(redo, undo); }
  if (key === ' ') { e.preventDefault(); return togglePlay(); }
  if (key === 'Tab') {
    e.preventDefault();
    if (!state.notes.length) return;
    state.selected = (state.selected + (e.shiftKey ? -1 : 1) + state.notes.length) % state.notes.length;
    state.selectedChord = -1;
    reveal(selected().t);
    inspect();
    return draw();
  }
  if (!n) return;
  const edits = {
    ArrowLeft: () => { if (n.t > 0) n.t--; },
    ArrowRight: () => { n.t++; },
    '[': () => { if (n.d > 1) n.d--; },
    ']': () => { n.d++; },
    a: () => { n.fingerAuto = true; },
    // Half a tone, a whole one, one and a half, none.
    b: () => { n.b = { 1: 2, 2: 3, 3: null }[n.b ?? 0] ?? (n.b ? null : 1); n.bend = n.b ? n.bend ?? 'up' : null; },
  };
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    e.preventDefault();
    if (e.altKey) return otherPosition(key === 'ArrowUp' ? -1 : 1);
    return change(() => { n.f = Math.max(0, Math.min(24, n.f + (key === 'ArrowUp' ? 1 : -1))); });
  }
  if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); return deleteSelected(); }
  if (/^[0-4]$/.test(key)) return change(() => { n.finger = +key; n.fingerAuto = false; });
  if (edits[key]) { e.preventDefault(); change(edits[key]); reveal(n.t); }
});

// ---------------------------------------------------------------- drawing

const canvas = $('canvas');
const g = canvas.getContext('2d');
const layout = { left: 34, wave: 64, chords: 100, top: 136, gap: 34 };
const stringY = (s) => layout.top + (s - 1) * layout.gap;
const x = (tick) => layout.left + (tick - state.scroll) * state.zoom;
const tickAt = (px) => (px - layout.left) / state.zoom + state.scroll;
let peaks = null;

function resize() {
  const ratio = devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * ratio;
  canvas.height = canvas.clientHeight * ratio;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  peaks = null;
  draw();
}
addEventListener('resize', () => { if (!$('editor').hidden) resize(); });

const lastTick = () => Math.max(
  state.notes.reduce((m, n) => Math.max(m, n.t + n.d), 0),
  state.chords.reduce((m, c) => Math.max(m, c.t + c.d), 0),
) + state.meta.ticksPerBeat * state.meta.beatsPerBar;
const visibleTicks = () => (canvas.clientWidth - layout.left) / state.zoom;

function updateScrollbar() {
  const s = $('scroll');
  s.max = Math.max(0, Math.ceil(lastTick() - visibleTicks() + 4));
  s.value = state.scroll;
}
$('scroll').addEventListener('input', (e) => { state.scroll = +e.target.value; draw(); });
$('zoom').addEventListener('input', (e) => { state.zoom = +e.target.value; peaks = null; draw(); });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  state.scroll = Math.max(0, Math.min(+$('scroll').max, state.scroll + delta / state.zoom));
  draw();
}, { passive: false });

/** Keeps [tick] on screen. */
function reveal(tick) {
  const visible = visibleTicks();
  if (tick < state.scroll + 2 || tick > state.scroll + visible - 4) {
    state.scroll = Math.max(0, tick - visible / 3);
  }
}

/** Loudest sample per pixel column of the recording, for the waveform. */
function wavePeaks(width) {
  if (!state.audio) return null;
  const data = state.audio.getChannelData(0), rate = state.audio.sampleRate;
  const perTick = tickSeconds() * rate;
  const out = new Float32Array(width);
  for (let px = 0; px < width; px++) {
    const from = Math.floor((state.offset + tickAt(px) * tickSeconds()) * rate);
    const to = from + Math.max(1, Math.floor(perTick / state.zoom));
    let max = 0;
    for (let i = Math.max(0, from); i < Math.min(data.length, to); i++) max = Math.max(max, Math.abs(data[i]));
    out[px] = max;
  }
  return out;
}

function draw() {
  if ($('editor').hidden) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  g.clearRect(0, 0, w, h);
  updateScrollbar();
  const { ticksPerBeat, beatsPerBar } = state.meta;
  const bar = ticksPerBeat * beatsPerBar;
  const first = Math.floor(state.scroll), last = Math.ceil(state.scroll + visibleTicks());

  // Beats and bars.
  for (let t = Math.floor(first / ticksPerBeat) * ticksPerBeat; t <= last; t += ticksPerBeat) {
    if (t < 0) continue;
    const isBar = t % bar === 0;
    g.strokeStyle = isBar ? 'rgba(242,202,80,.55)' : 'rgba(255,255,255,.07)';
    g.lineWidth = isBar ? 1.5 : 1;
    g.beginPath();
    g.moveTo(x(t), 6);
    g.lineTo(x(t), stringY(6) + 14);
    g.stroke();
    if (isBar) {
      g.fillStyle = '#d0c5af';
      g.font = '11px system-ui';
      g.fillText(String(t / bar + 1), x(t) + 3, layout.wave + 18);
    }
  }

  // The recording, lined up with the grid.
  if (state.audio) {
    if (!peaks || peaks.scroll !== state.scroll || peaks.width !== w) {
      peaks = { data: wavePeaks(w), scroll: state.scroll, width: w };
    }
    const mid = layout.wave / 2 + 4;
    g.fillStyle = 'rgba(208,197,175,.45)';
    for (let px = layout.left; px < w; px++) {
      const a = Math.min(1, peaks.data[px] * 1.6) * (layout.wave / 2 - 4);
      g.fillRect(px, mid - a, 1, 2 * a || 1);
    }
  }

  // The chord lane.
  g.fillStyle = '#d0c5af';
  g.font = 'bold 11px system-ui';
  g.fillText('Akk.', 2, layout.chords + 4);
  g.strokeStyle = 'rgba(255,255,255,.08)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(layout.left - 6, layout.chords);
  g.lineTo(w, layout.chords);
  g.stroke();
  state.chords.forEach((c, i) => {
    if (c.t + c.d < first - 1 || c.t > last + 1) return;
    const x0 = x(c.t) + 1, x1 = Math.max(x(c.t + c.d) - 2, x0 + 30);
    const chosen = i === state.selectedChord;
    g.fillStyle = chosen ? 'rgba(242,202,80,.3)' : 'rgba(242,202,80,.12)';
    roundRect(x0, layout.chords - 13, x1 - x0, 26, 8);
    g.fill();
    g.strokeStyle = chosen ? '#f2ca50' : 'rgba(242,202,80,.55)';
    g.lineWidth = chosen ? 2.5 : 1;
    g.stroke();
    g.fillStyle = '#f2ca50';
    g.font = 'bold 14px system-ui';
    g.fillText(c.name, x0 + 7, layout.chords + 5);
  });

  // Strings.
  for (let s = 1; s <= 6; s++) {
    g.strokeStyle = s >= 4 ? '#b8925a' : '#9a9a9a';
    g.lineWidth = 1 + (s - 1) * 0.3;
    g.beginPath();
    g.moveTo(layout.left - 6, stringY(s));
    g.lineTo(w, stringY(s));
    g.stroke();
    g.fillStyle = '#d0c5af';
    g.font = 'bold 13px system-ui';
    g.fillText(STRING_NAMES[s - 1], 10, stringY(s) + 4);
  }

  // Notes, colored by finger like in the app.
  state.notes.forEach((n, i) => {
    if (n.t + n.d < first - 1 || n.t > last + 1) return;
    const x0 = x(n.t) + 1, x1 = Math.max(x(n.t + n.d) - 2, x0 + 20), y = stringY(n.s);
    g.fillStyle = FINGER_COLORS[n.finger ?? 0];
    g.globalAlpha = i === state.selected ? 1 : 0.85;
    roundRect(x0, y - 11, x1 - x0, 22, 11);
    g.fill();
    g.globalAlpha = 1;
    if (i === state.selected) {
      g.strokeStyle = '#f2ca50';
      g.lineWidth = 3;
      roundRect(x0 - 2, y - 13, x1 - x0 + 4, 26, 13);
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.font = 'bold 13px system-ui';
    g.fillText(String(n.f), x0 + 7, y + 5);
    if (n.b) drawBend(n, x0 + (n.f < 10 ? 17 : 24), y);
  });

  // Handles at both ends of the selection, to drag its length.
  const box = selectedBox();
  if (box) {
    for (const [edge, dir] of [[box.x0 - HANDLE, -1], [box.x1, 1]]) {
      g.fillStyle = '#f2ca50';
      roundRect(edge, box.y - 13, HANDLE, 26, 3);
      g.fill();
      g.fillStyle = '#241a00';
      const mid = edge + HANDLE / 2;
      g.beginPath();
      g.moveTo(mid + dir * 2.5, box.y);
      g.lineTo(mid - dir * 1.5, box.y - 4);
      g.lineTo(mid - dir * 1.5, box.y + 4);
      g.closePath();
      g.fill();
    }
  }

  // Playhead.
  const px = x(state.playhead);
  if (px >= layout.left) {
    g.strokeStyle = '#f2ca50';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(px, 0);
    g.lineTo(px, h);
    g.stroke();
  }
}

/** A bend as tabs show it: an arrow up from the fret to how far, in tones; down again, or only down. */
function drawBend(n, x0, y) {
  const top = y - 19;
  g.strokeStyle = g.fillStyle = '#ffe9a8';
  g.lineWidth = 1.6;
  const arrow = (from, x1, y0, y1) => {
    const way = Math.sign(y1 - y0);
    g.beginPath();
    g.moveTo(from, y0);
    g.quadraticCurveTo(x1, y0, x1, y1 - way * 3);
    g.stroke();
    g.beginPath();
    g.moveTo(x1, y1 + way * 2);
    g.lineTo(x1 - 3.5, y1 - way * 4);
    g.lineTo(x1 + 3.5, y1 - way * 4);
    g.closePath();
    g.fill();
  };
  if (n.bend !== 'down') arrow(x0, x0 + 8, y, top + 4);
  if (n.bend !== 'up') arrow(x0 + 8, x0 + 18, top + 2, y + 3);
  g.font = 'bold 11px system-ui';
  g.fillText(bendText(n.b), x0 + 12, top + 1);
}

function roundRect(x0, y0, width, height, r) {
  g.beginPath();
  g.roundRect(x0, y0, width, height, Math.min(r, width / 2));
}

// Clicks: select a note, drag it along, or place the playhead; a double
// click on a string adds a note there.
let drag = null;
/** The selected note's or chord's span on screen, where its handles are. */
function selectedBox() {
  const n = selected(), c = selectedChord();
  if (n) return { item: n, x0: x(n.t) + 1, x1: Math.max(x(n.t + n.d) - 2, x(n.t) + 21), y: stringY(n.s), step: 1 };
  if (c) return { item: c, x0: x(c.t) + 1, x1: Math.max(x(c.t + c.d) - 2, x(c.t) + 31), y: layout.chords, step: state.meta.ticksPerBeat, chord: true };
  return null;
}
/** Which handle of the selection is under the pointer: 'start', 'end' or none. */
function handleAt(px, py, touch) {
  const box = selectedBox();
  if (!box || Math.abs(py - box.y) > (touch ? 22 : 15)) return null;
  const reach = touch ? 16 : 9;
  if (Math.abs(px - box.x1 - HANDLE / 2) <= reach) return { ...box, edge: 'end' };
  if (Math.abs(px - box.x0 + HANDLE / 2) <= reach) return { ...box, edge: 'start' };
  return null;
}
const HANDLE = 10;

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus();
  const { px, py } = point(e);
  const handle = handleAt(px, py, e.pointerType === 'touch');
  if (handle) {
    const it = handle.item;
    drag = { resize: handle.edge, startTick: tickAt(px), note: it, from: it.t, fromD: it.d, step: handle.step, moved: false, chord: handle.chord };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  const hit = noteAt(px, py), chordHit = chordAt(px, py);
  if (hit >= 0) {
    state.selected = hit;
    state.selectedChord = -1;
    drag = { startTick: tickAt(px), note: state.notes[hit], from: state.notes[hit].t, moved: false };
    canvas.setPointerCapture(e.pointerId);
  } else if (chordHit >= 0) {
    state.selectedChord = chordHit;
    state.selected = -1;
    const chord = state.chords[chordHit];
    drag = { startTick: tickAt(px), note: chord, from: chord.t, moved: false, chord: true };
    canvas.setPointerCapture(e.pointerId);
  } else {
    state.selected = -1;
    state.selectedChord = -1;
    state.playhead = Math.max(0, Math.round(tickAt(px)));
  }
  inspect();
  draw();
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) {
    const { px, py } = point(e);
    canvas.style.cursor = handleAt(px, py, e.pointerType === 'touch') ? 'ew-resize'
      : noteAt(px, py) >= 0 || chordAt(px, py) >= 0 ? 'grab' : '';
    return;
  }
  if (drag.resize) {
    // Lengthen or shorten from either end; the other end stays.
    const step = drag.step;
    const by = step * Math.round((tickAt(point(e).px) - drag.startTick) / step);
    const it = drag.note;
    let t = drag.from, d = drag.fromD;
    if (drag.resize === 'end') d = Math.max(step, drag.fromD + by);
    else {
      t = Math.min(drag.from + drag.fromD - step, Math.max(0, drag.from + by));
      d = drag.from + drag.fromD - t;
    }
    if (t !== it.t || d !== it.d) {
      if (!drag.moved) {
        undo.push(snapshot());
        redo.length = 0;
        drag.moved = true;
      }
      it.t = t;
      it.d = d;
      if (!drag.chord) inspect();
      draw();
    }
    return;
  }
  // Chords move by whole beats, notes by steps.
  const step = drag.chord ? state.meta.ticksPerBeat : 1;
  const t = Math.max(0, drag.from + step * Math.round((tickAt(point(e).px) - drag.startTick) / step));
  if (t !== drag.note.t) {
    if (!drag.moved) {
      undo.push(snapshot());
      redo.length = 0;
      drag.moved = true;
    }
    drag.note.t = t;
    draw();
  }
});
canvas.addEventListener('pointerup', () => {
  if (drag?.moved && drag.chord) {
    state.chords.sort((a, b) => a.t - b.t);
    state.selectedChord = state.chords.indexOf(drag.note);
    state.chordsAuto = false;
    state.edited = true;
    inspect();
    draw();
  } else if (drag?.moved) {
    const note = drag.note;
    setNotes(state.notes);
    followNotes(JSON.stringify(state.chords));
    state.selected = state.notes.indexOf(note);
    state.edited = true;
    showMaqam();
    inspect();
    draw();
  }
  drag = null;
});
canvas.addEventListener('dblclick', (e) => {
  const { px, py } = point(e);
  if (noteAt(px, py) >= 0 || chordAt(px, py) >= 0) return;
  if (Math.abs(py - layout.chords) <= 15) return addChord(Math.max(0, tickAt(px)));
  const s = Math.round((py - layout.top) / layout.gap) + 1;
  if (s >= 1 && s <= 6) addNote(Math.max(0, Math.round(tickAt(px) - 0.5)), s);
});

function point(e) {
  const r = canvas.getBoundingClientRect();
  return { px: e.clientX - r.left, py: e.clientY - r.top };
}
function chordAt(px, py) {
  if (Math.abs(py - layout.chords) > 15) return -1;
  return state.chords.findIndex((c) => px >= x(c.t) && px <= Math.max(x(c.t + c.d) - 2, x(c.t) + 30));
}
function noteAt(px, py) {
  for (let i = state.notes.length - 1; i >= 0; i--) {
    const n = state.notes[i];
    const x0 = x(n.t), x1 = Math.max(x(n.t + n.d) - 2, x0 + 20);
    if (px >= x0 && px <= x1 && Math.abs(py - stringY(n.s)) <= 13) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- playing

$('play').addEventListener('click', () => togglePlay());

const plucks = new Map();
/** Karplus-Strong plucked string, as in the app. */
function pluck(midi) {
  if (plucks.has(midi)) return plucks.get(midi);
  const c = audioContext(), rate = c.sampleRate;
  const buffer = c.createBuffer(1, Math.round(rate * 2), rate);
  const out = buffer.getChannelData(0);
  const period = Math.max(2, Math.round(rate / hz(midi)));
  const line = Array.from({ length: period }, () => Math.random() * 2 - 1);
  for (let i = 1; i < period; i++) line[i] = 0.6 * line[i] + 0.4 * line[i - 1];
  for (let i = 0; i < out.length; i++) {
    const j = i % period;
    out[i] = 0.35 * line[j];
    line[j] = 0.996 * 0.5 * (line[j] + line[(j + 1) % period]);
  }
  plucks.set(midi, buffer);
  return buffer;
}

function togglePlay() {
  if (state.playing) return stop();
  // On an iPhone the silent switch mutes web audio unless the page says it
  // plays music (Safari 17 and later).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not offered */ }
  const c = audioContext();
  c.resume();
  const speed = +$('speed').value;
  const start = c.currentTime + 0.08;
  const sources = [];
  if ($('hear-audio').checked && state.audio) {
    if (speed === 1) {
      const src = c.createBufferSource();
      src.buffer = state.audio;
      src.connect(c.destination);
      const at = state.offset + state.playhead * tickSeconds();
      if (at < state.audio.duration) {
        src.start(start + Math.max(0, -at), Math.max(0, at));
        sources.push(src);
      }
    } else {
      setStatus('Die Aufnahme spielt nur bei 100 % mit.');
    }
  }
  if ($('hear-notes').checked) {
    const loud = loudnessOf(state.notes, state.meta.ticksPerBeat);
    for (const [i, n] of state.notes.entries()) {
      if (n.t + n.d <= state.playhead) continue;
      const when = start + (n.t - state.playhead) * tickSeconds() / speed;
      const src = c.createBufferSource();
      src.buffer = pluck(midiOf(n.s, n.f));
      if (n.b) {
        // The string pulled, from where the playhead is.
        const curve = bendCurve(n, (n.d * tickSeconds()) / speed), gone = Math.max(0, start - when);
        const at = (t) => {
          const k = Math.max(1, curve.findIndex(([x]) => x >= t)), [[x0, y0], [x1, y1]] = [curve[k - 1], curve[k]];
          return y0 + (x1 > x0 ? Math.min(1, (t - x0) / (x1 - x0)) : 1) * (y1 - y0);
        };
        src.playbackRate.setValueAtTime(2 ** (at(gone) / 12), Math.max(start, when));
        for (const [t, up] of curve) if (t > gone) src.playbackRate.linearRampToValueAtTime(2 ** (up / 12), when + t);
      }
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.9 * loud[i], Math.max(start, when));
      gain.gain.setTargetAtTime(0, Math.max(start, when) + n.d * tickSeconds() / speed, 0.04);
      src.connect(gain).connect(c.destination);
      src.start(Math.max(start, when), Math.max(0, start - when));
      sources.push(src);
    }
  }
  if ($('hear-chords').checked) {
    for (const ch of state.chords) {
      if (ch.t + ch.d <= state.playhead) continue;
      const parts = parseChord(ch.name);
      if (!parts) continue;
      const when = Math.max(start, start + (ch.t - state.playhead) * tickSeconds() / speed);
      const end = start + (ch.t + ch.d - state.playhead) * tickSeconds() / speed;
      // Soft keys between G3 and F#4 and the bass note below, as in the app.
      const tones = chordTones(parts).map((pc) => 55 + ((pc - 55) % 12 + 12) % 12);
      const bass = 40 + (((parts.bass ?? parts.root) - 40) % 12 + 12) % 12;
      for (const [midi, level] of [...tones.map((m) => [m, 0.07]), [bass, 0.12]]) {
        const osc = c.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = hz(midi);
        const gain = c.createGain();
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(level, when + 0.01);
        gain.gain.setTargetAtTime(level * 0.5, when + 0.02, 0.4);
        gain.gain.setTargetAtTime(0, end, 0.05);
        osc.connect(gain).connect(c.destination);
        osc.start(when);
        osc.stop(end + 0.4);
        sources.push(osc);
      }
    }
  }
  state.playing = { sources, start, from: state.playhead, speed };
  $('play').textContent = '⏸';
  requestAnimationFrame(follow);
}

function stop() {
  for (const src of state.playing.sources) { try { src.stop(); } catch { /* already ended */ } }
  state.playing = null;
  $('play').textContent = '▶';
  draw();
}

function follow() {
  if (!state.playing) return;
  const { start, from, speed } = state.playing;
  state.playhead = from + Math.max(0, audioContext().currentTime - start) * speed / tickSeconds();
  if (state.playhead > lastTick()) return stop();
  reveal(state.playhead);
  draw();
  requestAnimationFrame(follow);
}

document.addEventListener('visibilitychange', () => { if (document.hidden && state.playing) stop(); });
addEventListener('beforeunload', (e) => {
  if (state.edited || recording() || (rec.blob && !rec.converted)) e.preventDefault();
});

// ---------------------------------------------------------------- YouTube

// A song from YouTube or an Instagram reel: the link's video plays here,
// embedded, and the Studio fetches its sound from its helper (server/),
// which downloads it, sends it and deletes it at once. It is then read
// like an audio file: a whole song, or one instrument alone (a reel of
// someone playing the guitar).
const yt = { id: null, site: 'youtube', fetching: null, sound: null };
const SITE = { youtube: 'YouTube', instagram: 'Instagram' };

$('open-youtube').addEventListener('click', () => showYoutube(true));
$('yt-mode').addEventListener('change', showBeta);
$('yt-close').addEventListener('click', () => showYoutube(false));
$('yt-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  // Only the video first: what is to be heard is chosen, then the sound fetched.
  if (await loadVideo($('yt-link').value)) {
    $('yt-video').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    $('yt-mode').focus();
  }
});
$('yt-get').addEventListener('click', () => {
  // A browser known to block the helper needs its window, and opens it only on a click.
  if (windowNeeded() && !yt.fetching && yt.id && yt.sound?.step === 'wake') soundWindow();
  else getAudio();
});
$('yt-window').addEventListener('click', () => soundWindow());
window.addEventListener('message', (event) => soundArrived(event));
// When the server may not fetch the video, the reel saved or screen-recorded
// on the phone is read the same way.
$('yt-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  ytError('');
  await openAudio(file, { asked: true, mode: $('yt-mode').value, meta: videoMeta(), precise: $('yt-precise').checked });
});
$('cancel').addEventListener('click', () => yt.fetching?.abort());

/** Says that a band is still read poorly, where one is chosen. */
function showBeta() {
  $('yt-beta').hidden = !['band', 'song'].includes($('yt-mode').value);
}

function showYoutube(shown, site = null) {
  if (site) $('yt-link').placeholder = site === 'instagram' ? 'https://www.instagram.com/reel/…' : 'https://youtu.be/…';
  if (!shown) yt.fetching?.abort();
  $('youtube').hidden = !shown;
  document.body.classList.toggle('starting', shown);
  if (shown) {
    // Asleep it needs a minute: it wakes while the link is pasted.
    awake(audioUrl('', { search: location.search }).replace(/\/audio.*$/, '')).catch(() => {});
    showStart(false);
    document.body.classList.add('starting');
    $('youtube').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (!yt.id) $('yt-link').focus();
  }
}

function ytError(text) {
  $('yt-error').textContent = text;
  $('yt-error').hidden = !text;
}

/** Embeds the video [link] names and fills in its title and artist; false when it names none. */
async function loadVideo(link) {
  const video = videoOf(link);
  if (!video) {
    ytError('Das ist kein YouTube- oder Instagram-Link. Kopiere die Adresse des Videos (youtube.com/watch?v=…, youtu.be/… oder instagram.com/reel/…) und füge sie hier ein.');
    return false;
  }
  ytError('');
  const { id, site } = video;
  if (yt.id === id) return true;
  yt.fetching?.abort();
  Object.assign(yt, { id, site });
  fetchSound();
  $('yt-frame').src = site === 'instagram'
    // A share link cannot be embedded; its sound comes all the same.
    ? (id.startsWith('share/') ? 'about:blank' : `https://www.instagram.com/reel/${id}/embed/`)
    : `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0`;
  $('yt-frame').title = `${SITE[site]}-Video`;
  $('yt-frame').parentElement.classList.toggle('portrait', site === 'instagram');
  $('yt-frame').parentElement.hidden = id.startsWith('share/');
  $('yt-video').hidden = false;
  $('yt-other').hidden = true;
  $('yt-title').value = $('yt-artist').value = '';
  $('yt-state').textContent = '';
  // What the Studio reads well: a guitar alone.
  $('yt-mode').value = 'lead';
  showBeta();
  // Instagram tells no title without an account: it is typed in.
  if (site === 'instagram') return true;
  try {
    const watch = `https://www.youtube.com/watch?v=${id}`;
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`);
    if (yt.id !== id || !response.ok) return true;
    const info = await response.json();
    const song = songOfVideo(info.title, info.author_name);
    if (!$('yt-title').value) $('yt-title').value = song.title;
    if (!$('yt-artist').value) $('yt-artist').value = song.artist;
  } catch {
    // Offline or blocked: the title is typed in by hand.
  }
  return true;
}

/** The song's title, artist and file id, as typed in or found. */
function videoMeta() {
  const title = $('yt-title').value.trim();
  const named = slug(title);
  return {
    title,
    artist: $('yt-artist').value.trim(),
    id: named !== 'song' ? named : `${yt.site === 'instagram' ? 'ig' : 'yt'}-${(yt.id ?? 'video').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  };
}

/**
 * Starts fetching the sound of the video shown, before it is asked for: while
 * the mode is chosen it is on its way. Keeps the one fetch per video; a
 * failed one is begun anew when asked for.
 */
function fetchSound() {
  const { id, site } = yt;
  if (yt.sound?.id === id && !yt.sound.failed) return yt.sound;
  yt.sound?.stop.abort();
  const sound = (yt.sound = { id, stop: new AbortController(), step: 'wake', failed: false, since: Date.now() });
  // The sound may also come through its own window ([soundArrived]): the first one counts.
  const quit = new AbortController();
  sound.stop.signal.addEventListener('abort', () => quit.abort(sound.stop.signal.reason), { once: true });
  const slow = setTimeout(() => { if (yt.sound === sound) $('yt-other').hidden = false; }, 12_000);
  sound.blob = new Promise((done, fail) => {
    sound.deliver = (blob) => { done(blob); quit.abort(); };
    soundFrom(audioUrl(id, { search: location.search, site }), {
      signal: quit.signal,
      say: (step) => {
        sound.step = step;
        if (step === 'fetch') windowNeeded(false); // the helper answers this page
        sound.changed?.();
      },
    }).then(done, fail);
  }).finally(() => clearTimeout(slow));
  sound.blob.then((blob) => {
    if (yt.sound === sound && !yt.fetching) $('yt-state').textContent = `Ton ist da · ${(blob.size / 1e6).toFixed(1)} MB`;
    if (yt.sound === sound) $('yt-other').hidden = true;
  }, (error) => {
    sound.failed = true;
    // With a reason from the helper (a private reel) another way to it helps nothing.
    if (yt.sound === sound && !error.final && !sound.stop.signal.aborted) $('yt-other').hidden = false;
  });
  return sound;
}

/** Whether this browser got its last sound through the helper's window only; [set] remembers it. */
function windowNeeded(set) {
  try {
    if (set !== undefined) set ? localStorage.setItem('yalla-sound-window', '1') : localStorage.removeItem('yalla-sound-window');
    return localStorage.getItem('yalla-sound-window') === '1';
  } catch {
    return false; // storage forbidden
  }
}

/**
 * Fetches the sound through a window of the helper's own: a browser that keeps
 * this page from asking another server still opens it.
 */
function soundWindow() {
  if (!yt.id) return;
  const url = audioUrl(yt.id, { search: location.search, site: yt.site }).replace(/\/audio\?/, '/fenster?');
  const opened = window.open(url, 'yalla-ton', 'width=440,height=420');
  if (!opened) return ytError('Der Browser hat das Fenster blockiert. Bitte Pop-ups für diese Seite erlauben.');
  ytError('');
  yt.window = { opened, id: yt.id, origin: new URL(url).origin };
  $('yt-state').textContent = 'Warte auf den Ton aus dem Fenster …';
}

/** Takes the sound the helper's window hands over, and goes on as if fetched here. */
function soundArrived({ source, origin, data }) {
  const from = yt.window;
  if (!from || source !== from.opened || origin !== from.origin || data?.yalla !== 'sound' || from.id !== yt.id) return;
  yt.window = null;
  if (!(data.sound instanceof ArrayBuffer) || !data.sound.byteLength) {
    $('yt-state').textContent = '';
    return ytError(String(data.error || 'Das Fenster hat keinen Ton gebracht.'));
  }
  // The page's own way has not even reached the helper by now.
  windowNeeded(yt.sound?.step !== 'fetch');
  const blob = new Blob([data.sound], { type: String(data.type || 'audio/mp4') });
  if (yt.sound?.id === yt.id && !yt.sound.failed && yt.sound.deliver) yt.sound.deliver(blob);
  else yt.sound = { id: yt.id, stop: new AbortController(), step: 'fetch', failed: false, blob: Promise.resolve(blob) };
  $('yt-other').hidden = true;
  getAudio();
}

/** Takes the video's sound from the helper and reads it as a whole song. */
async function getAudio() {
  if (!yt.id || yt.fetching) return;
  if (state.edited && !confirm('Die aktuellen Änderungen gehen verloren. Weiter?')) return;
  const { site } = yt;
  const sound = fetchSound();
  const fetching = (yt.fetching = sound.stop);
  ytError('');
  $('yt-get').disabled = true;
  $('yt-state').textContent = 'Hole den Ton …';
  const show = sound.changed = () => showProgress(sound.step === 'wake'
    ? 'Wecke den Helfer-Server … (hat er geschlafen, dauert das etwa eine Minute)' : `Hole den Ton von ${SITE[site]} …`, sound.step === 'wake' ? 0.02 : 0.05);
  show();
  try {
    const blob = await sound.blob;
    const meta = videoMeta();
    const type = blob.type || 'audio/mp4';
    const file = new File([blob], `${meta.title || SITE[site]}.${type.includes('webm') ? 'webm' : 'm4a'}`, { type });
    $('yt-state').textContent = `Geholt · ${(blob.size / 1e6).toFixed(1)} MB`;
    yt.fetching = null;
    hideProgress();
    await openAudio(file, { asked: true, mode: $('yt-mode').value, meta, precise: $('yt-precise').checked });
  } catch (error) {
    hideProgress();
    const aborted = fetching.signal.aborted;
    ytError(aborted ? '' : error.message);
    $('yt-state').textContent = aborted ? 'Abgebrochen' : '';
  } finally {
    sound.changed = null;
    if (yt.fetching === fetching) yt.fetching = null;
    $('yt-get').disabled = false;
  }
}

// Last, once every button has its handler.
startWith(startOf(location.search));
