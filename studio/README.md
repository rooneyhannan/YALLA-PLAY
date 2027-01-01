# Yalla Studio

Turns a guitar recording into a song file for the Yalla Guitar app.

Open <https://rooneyhannan.github.io/YALLA-PLAY/studio/> in a desktop browser:

1. **Aufnahme öffnen**: an MP3/WAV/M4A. Choose what plays: a **guitar alone**, one note
   after another or several strings at once, is what the Studio reads well and what it opens with. A solo over a
   band and a whole song (*Ganzer Song*) are marked as beta: there the notes are often wrong, and the page says so,
   also when it hears a backing though a guitar alone was chosen.
   **Ganzer Song** first listens to the whole recording (`analysis.js`, a few seconds, on a
   phone too) and finds what the melody is read against:
   - the **beat**: the tempo the onsets repeat with (all of them and those of kick, snare,
     bass and chords; with the half bar and the bar repeating too; against 2/3, 3/4, 4/3 and 3/2 of it by the half beat, for
     strumming accents every third stroke, and by how closely the onsets lie on eighths and sixteenths), then each beat on the
     strong onsets about one beat apart (dynamic programming, after Ellis; the tempo is measured to a
     tenth of a BPM first, so that they can keep to it), or halfway between those
     where the bass and the chords change more (`onTheBeat`): strumming is as strong on the off-beats. A clear swing tells too: its off-beats come late;
   - the **bars**: 3 or 4 beats, and where they begin: chords change and the bass strikes
     mostly on the one (3/4 only where that is clear);
   - the **key**: the maqam scale (Ajam, Nahawand, Kurd, Hijaz) that fits what sounds, its
     tonic where the bass stays and ends; quarter tones count as their nearest semitone;
   - the **hook**, the song's signature: the stretch of 4, 8 or 16 bars that comes back most,
     with the same chords and melody (chroma, bar by bar), louder than the rest and beginning
     where something new begins. A chorus of two equal halves grows to both.
   A dialog shows up to three such parts (▶ to listen) and *Ganzes Lied*; **½ Tempo**,
   **2× Tempo** and the metre put the analysis right if it counted wrong. Only the part
   chosen is recognised note by note, **every time it comes** in the song (up to four),
   and `melody.js` reads its melody out of all of them, the chosen one first:
   - the occurrences are lined up by their notes (a beat counted half a beat off or a
     little too fast in one of them does not matter) and laid over each other: what
     sounds the same each time is the melody, what comes once is accompaniment or a
     mishearing;
   - of notes sounding in octaves (a string section, an overtone) the upper is the line;
   - then the line most like a melody is chosen among what was heard (dynamic
     programming over where notes start and how long they last): it stays in the song's
     maqam, moves mostly by steps (leaps cost more the larger they are), starts on the
     beat or the eighth, lasts an eighth, a quarter, a half …, does not strike the same
     pitch again where a held note goes on, keeps to its register; a second pass follows
     the motifs the first found (the same rhythm and steps where a bar comes again, also
     moved to another degree). No note is added that was not heard;
   - a melody whose notes fall between the beats moves half a beat.
   The melody may be a voice, strings, an oud, a synth: whatever carries the line.
   *Ganzes Lied* reads the whole song the same way, along its beats.
   Recordings made with 🎙 are read as one voice without a fixed beat (`single`), as a whole.
   Their tempo comes from the notes (`detectTempo`), or from the sound (`tempoOf`) where the notes sit on that about as well.
   Basic Pitch (Spotify,
   runs in the browser) finds the notes; the Studio keeps the melody, finds the tempo,
   puts the notes on the grid and chooses strings, frets and fingers: every shift with
   the same finger (index, else ring, else middle, the pinky only as a last resort), as
   few shifts as possible, a note moved to another string where that saves one.
   **Saiten & Finger neu** does the same for a song that is already open.
   In the editor, **Erkennung**, **Vereinfachen** (grace notes off, or strongly: short
   notes and repeats too) and **Transponieren** (folded by octaves into the guitar)
   compute the notes anew from what was heard; Ctrl+Z undoes it.
2. Correct the tab: click a note to edit it, drag it along, drag the yellow handles at its ends to make it longer or shorter (chords too, by beats), double-click a string to add
   one; the waveform above shows where the recording plays. Play back the recording,
   the notes or both.
   A song that comes in without chords gets them at once from its maqam: the
   melody's scale and final note give Ajam, Nahawand, Kurd or Hijaz on a tonic
   (shown next to **Akkorde vorschlagen**), and each bar the maqam's triad that
   holds most of it. These chords follow the notes when they are computed anew or
   shifted, until a chord is changed by hand. Maqamat with quarter tones sound on frets like their nearest
   relative (Rast like Ajam, Bayati like Kurd or Nahawand) and are found as that.
3. **JSON speichern**: a `yalla-song/1` file (see `docs/song-format.md`) for
   `assets/songs/`.

**🎙 Aufnehmen** records straight from the microphone (echo cancelling, noise suppression and
automatic gain are off, so the guitar sounds as it is): a level meter, a choice of input, an
optional three-second count-in, then ● to start and ■ to stop. Listen back, and **OK, umwandeln**
recognises it like an opened file; **Neu aufnehmen** tries again, **Aufnahme speichern** keeps the
raw recording (WebM, or M4A on Safari). Recordings stop by themselves after 15 minutes.
A microphone also hears the guitar body boom at each pluck (around A2) and open bass strings ringing
along; `single` drops those: a low note just after the pluck of a much higher one, the same low
pitch coming with the plucks of many different notes, and quiet notes far under the tune.

Before recognition the recording is high-passed at 65 Hz (rumble under the low E string) and brought
to full level. The Studio also measures in the recording how sharply the sound rises where each note
starts (`withAttacks`): a pluck rises by 7 dB or more, a string swelling as it rings (or a phone
turning its volume up as it fades) by 3 dB or less. The same note again without a pluck is the string
ringing on and lengthens the note before, instead of becoming a new one.

**➕ In die App** puts the song into the Yalla Guitar app's library, under *أغانيّ* ("my songs"),
with no new release of the app: the Studio and the app are served from the same site and so share this
browser's storage (`localStorage`, key `yalla.mySongs`, a JSON list of `yalla-song/1` songs; a song
saved again moves to the end, and the app shows the last first). The song is there on this device and
in this browser; the app removes it with the bin on its card. A song for everyone still goes into
`assets/songs/`. After saving, **← Zur Songseite** leads to the app's song page (`../?tab=songs`), as the
**← Songs** button at the top always does.

**Opened from the app.** The plus button on the app's song page („أضف أغنية“) opens the Studio at
`studio/?start=<way>`, and the Studio goes straight to that step (`startOf` in `transcribe.js`):
`record` opens the recorder and the microphone; `audio`, `gp` and `json` ask for the file at once,
or, since a browser opens a file dialog only on a tap, show one big button that does; `youtube` and
`instagram` open the link panel. `score` (MusicXML/PDF) is known but not ready: the app shows it greyed out as coming
soon, and a link to it says so. To offer it, make it `ready` in `START_WAYS` (and `available` in the
app's `StudioStart`, `lib/features/song_library/data/studio_link.dart`).

**▶ YouTube-Link** takes a video's address (watch, youtu.be, shorts, embed, live, or the bare id:
`youtubeId`) and plays the video embedded (`youtube-nocookie.com`). Title and artist come from YouTube's
oEmbed (`songOfVideo`: „Artist - Title (Official Video)“ gives both, without the noise in brackets; else
the channel is the artist) and can be corrected. Its sound comes from the Studio's helper in `server/`
(`AUDIO_SERVER`, on Render.com, see `render.yaml`): `GET /audio?v=<id>` downloads the audio stream with
yt-dlp (M4A/AAC where there is one, which every browser decodes), sends it and deletes it at once. The
Studio reads it as *Ganzer Song*, with the video's title and artist. The helper answers only the Yalla
pages (CORS), refuses videos over 15 minutes and livestreams, and runs two downloads at most at once.
On Render's free plan it sleeps after 15 idle minutes, and the first song then takes about a minute. The Studio
wakes it as soon as the panel opens (`awake`: short questions again and again, since a request sent to a sleeping
server can hang) and fetches the sound as soon as a link is loaded, before the button is pressed (`soundFrom`).
To try another helper, such as one running on this computer (`PORT=8099 python3 server/server.py`),
open the Studio with `?server=http://localhost:8099`. Its tests: `python3 -m unittest discover -s server`.

**Instagram reels** go through the same panel: a reel's address (`instagram.com/reel/…`, `/reels/`, `/p/`,
`/tv/`, with `?igsh=` and the like: `instagramId`, both kinds by `videoOf`) plays as Instagram's embed, and
the helper's `GET /audio?ig=<shortcode>` fetches its sound. Instagram gives no title without an account,
so it is typed in, and the panel's „Was ist zu hören?“ starts at a guitar alone, one note after another. That mode (`lead`), shown a
second time as *Solo oder Riff über einer Band*, reads a tune with or without a backing: the beat and
bars come from the whole recording (as for a song), then `leadLine` (`sung.js`) takes the highest line above
the bass and chords (notes a fifth or more under where the upper fifth of the notes lies go, then a skyline)
and puts its onsets on the nearest eighth of the beats, on sixteenths where the tune mostly runs that quick or two would share an eighth. A note struck clearly over its octave in the bass stays, and one struck again is two.
Where chords are strummed, the guitar network misses too many notes to be taken itself. There `mendedNotes` (`ear.js`)
puts Basic Pitch's notes right: a quiet one the network does not hear goes, one it is sure of comes in. It starts from
all strokes (`strummedNotes`), for the steps that clean a picked tab take real notes from a strummed one. Settings chosen
on ten GuitarSet accompaniments (76.7 with Basic Pitch alone, 84.6 now), then measured on six others that take this way: +1.3.
A note the network is less sure of (from .3) counts too where Basic Pitch heard it at that moment, however softly.
Many more notes in the network alone are chords struck quickly; a band also leaves many of Basic Pitch's own unconfirmed
(over half, against a fifth), and is left alone. So are strings picked one by one, by both hearings.
Fingerstyle is written on sixteenths; where the guitar network hears hammer-ons and pull-offs quicker than that
(`finestGrid`), the song counts eight steps a beat (`ticksPerBeat` 8). Those quick notes, a step away from one that
counts, are believed from .45 on (`betterNotes`). A melody (`single`) is written the same way (`quantize` with
`quick`), and notes 45 ms apart are two there, not one: the „Türkischer Marsch“ reel 96.9 → 98.3. On „Snow (Hey Oh)“: 98.6 instead of 97.5, all on the right string.
On the reel DeepFret was compared with, it finds 87 % of DeepFret's notes in order (the earlier `single` found 70 %). Instagram often refuses servers (a login asked, or HTTP 429 „Too Many Requests“): then
the helper says so, and *📁 Stattdessen Video-/Audiodatei öffnen* reads the reel saved or screen-recorded on
the phone with the mode chosen. With a cookies file of an Instagram account (Netscape format) as a Render
secret file named `cookies.txt` (or one named by the environment variable `COOKIES_FILE`), yt-dlp sends it along.
Before it, and before `single`, `withoutEchoes` drops notes that neither get louder where they start
(`withRises`) nor are plucked there (`withAttacks`): strings and backing ringing on.

**Several strings at once** (`fingerstyle`, `fingerstyle.js`) is for a guitar playing bass, chords and
tune together. `strokes` keeps what Basic Pitch heard but for faint notes, overtones and strings ringing on (`withRises`: a pitch that does
not get louder beside or just off another string's stroke was not struck, nor was the octave under a note that
rises far less than it; the note before lasts on),
`inRhythm` drops what swells
between the beats of a piece whose clear strokes all lie on them (or on eighths), `fingerstyle` puts notes struck within 50 ms on one step of the recording's own beats, and `gripTab` finds the
strings: every pitch of a stroke on its own string, within four frets, the hand moving little, open strings and
low frets preferred, up to fret 19. In a picked piece a note goes when the overtones only it has do not get louder or do not stand out (`withOwn`), and by them a string too faint for the first hearing fills a gap or joins the chord struck with it (`withFaint`); a chord struck again within two seconds lends the inner strings one stroke lacks. Which string it was also shows in the sound (`withStrings`, `timbre.js`): the overtones of a stiff string lie above
whole multiples of its pitch, the more the thicker it is and the higher up it is fretted. `gripTab` weighs that against the hand, for two sets of steel
strings and one of nylon, and takes the one that fits the whole piece best. A pitch no hand reaches goes, inner notes first. *Vereinfachen* keeps three notes of a stroke,
then the bass and the top only. The Studio (`loudnessOf`) and the
app (`melodyLoudness`) play the tune on top loudest and what lies under it softer. The app shows such songs; its microphone still judges one note at a time.
A guitar alone, one note after another, may still be the strings of a chord picked one by one, ringing over each other:
where hardly two are struck at once but far more sounds than one line, or many strokes fall outside it (`pickedOver`), the Studio
reads the recording this way by itself and says so. So it does where whole chords are struck between the notes of a melody,
with no backing under it (`chordsBetween`).
On five GuitarSet accompaniments 60 to 89 % of the notes are found and 75 to 96 % of those written are right.

`lead` and `single` are heard twice on the device: as recorded, and stretched to twice
the length at the same pitch (`slow.js`, a phase vocoder). The slow hearing times notes better but takes notes of
the backing for the tune; `agreeing` (`transcribe.js`) keeps its notes only where the normal hearing has them too.
On the first 20 s of that reel, against DeepFret's 63 notes: normal 54 right and 7 wrong, slow alone 48 and 27,
both together 57 and 7. That is one reel.

A guitar alone is heard a third time, by a network trained on guitar recordings (`ear.js`, `ear.worker.js`;
guitar-gaps by Riley et al., MIT, see `models/guitar/NOTICE.md`; 21 MB, loaded once and kept in the browser's cache).
It hears single notes and picked strings more exactly than Basic Pitch, but misses many of the chords in fast strumming, and over a band it
hears the band. `betterNotes` therefore compares its notes with the ones read out of Basic Pitch's: they are written
where they confirm at least four in five of those and add fewer than two in five of their own; else all stays as described
here. A note only the network has must be surer than one both have. Taken, they are written as heard, without the filters made for Basic Pitch (`strokes`, `inRhythm`, `withoutGhosts`, `withFaint`);
rhythm, strings and fingers are found the same way. It runs on the graphics card (WebGPU) when that answers a short trial
right and fast, else on up to four of the processor's cores (two on a phone), at the same time as Basic Pitch.
Where it cannot run, the Studio works without it.

Where a guitar plays alone, its strings ring on over the next notes: the highest note sounding is then not the one
plucked. `pluckedLine` (`transcribe.js`) therefore reads the strokes instead, as the best path through them, and
`hasBacking` tells whether there is a backing, by the loud notes a sixth or more under the line. `lead`
uses it without a backing, on sixteenths; `single` always. A pluck that Basic Pitch hears as two, a very short
one and the rest of it, becomes one again (`inOnePiece`). On a 51 s reel with its tab in the
picture (146 notes, Basic Pitch hears all of them) `lead` went from 82 right notes to 146.
`bench/bench.mjs` measures the melody on every recording whose right notes are known (they are not in this
repository), and shows what a change makes better or worse.

**🎼 Guitar Pro öffnen** (or dropping a file) reads a Guitar Pro 7/8 file (`.gp`: a ZIP archive with
`Content/score.gpif`, XML) with `gpread.js`. A file with several guitar tracks asks which one.
The track's tune (the highest note of each beat), fingers, chord diagrams' names and tempo come in;
grace notes, muted notes and drums are left out, repeats are read as written. Standard tuning without
capo keeps the file's strings and frets; another tuning or a capo is laid out anew for standard tuning.
The grid is sixteenths, or finer where triplets need it. Older formats (`.gpx`, `.gp3`–`.gp5`) are not read.

**📚 Song aus der App** lists the app's songs: the ones it ships with (found through the web build's
`assets/AssetManifest.bin.json`, loaded from `assets/assets/songs/`) and the ones added from here. Open one,
choose its chords (one per bar: double-click the chord lane), and **➕ In der App übernehmen** keeps the song
so in this browser's storage (key `yalla.songEdits`, a JSON object from the song's id to the changed song):
the app then plays it with these chords on this device. **↺ Original** in the list drops the change. To
change a song for everyone, save it as JSON and put it into `assets/songs/`.

**📋 Analyse-Bericht** shows what the Studio found (tempo, how steady, metre, first downbeat, key,
the hook suggestions with their bars and times, how many notes were heard and kept, the steps
taken) as text to copy and send back with what was wrong. For a hook it adds the melody as read
and as it stands in the editor now, one bar a line (`tick:note/length`), and the raw data: the
notes Basic Pitch heard in every occurrence and the beats under them, deflated and in base64
(`yalla-raw/2`), with what Basic Pitch heard frame by frame. Correct the melody in the editor before copying, and the report carries the
truth beside what was heard; `node studio/test/raw.mjs report.txt` reads it again without the
audio, and scores the reading against the notes in the editor. Reports sent back from real
songs go to `test/reports/`: `reports.test.mjs` holds the reader to the corrected melody of
each. The grid of each occurrence follows the beats heard, not one steady tempo.

**JSON öffnen** loads a song file again for editing.

**Guitar Pro** saves the tab as it stands as a Guitar Pro 5 file (`.gp5`), which Guitar Pro 5–8,
TuxGuitar, MuseScore and Songsterr open: one guitar track in standard tuning with frets, fingers,
the chords over the beats and the key signature. Held notes go on as tied notes. Titles are written
in plain letters (Arabic spelt in Latin ones), as the format has no Unicode.

- `transcribe.js`: melody, tempo, grid, tab and fingers; pure functions.
- `analysis.js`: a whole song's beat, bars, key and hooks from its samples (FFT, onsets,
  chroma); pure functions. `test/synth.mjs` makes up songs with known answers for its tests
  (pop in D minor, a waltz in G, Hijaz over maqsum).
- `melody.js`: the melody of a hook from what Basic Pitch heard in its occurrences; pure
  functions. `test/melodies.mjs` makes up songs whose melody is hard to hear out (strings
  in octaves over qanun, a voice over piano, a synth riff over strummed chords), and
  `test/basic_pitch_hooks.json` holds what Basic Pitch heard in their hooks, with their
  true melodies: `melody.test.mjs` measures the reading against them (F1 0.94 on average,
  against 0.6–0.85 for the loudest line). Besides the notes, the reader takes what the
  model heard frame by frame (how likely each pitch sounds and starts): notes shorter than
  Basic Pitch's minimum (about 127 ms, longer than a sixteenth at 104 BPM) or too quiet to
  pass its thresholds still count there. `test/posteriors_maqam.json.gz` holds them for
  the sung maqam hooks (`basic_pitch_maqam.json`).
- `structure.js` (not yet used by the page): the melody as phrases and motifs. It leaves
  out a singer's ornaments (`simplify`), moves notes outside the maqam to its scale
  (`inMaqam`: a slide into the next note becomes that note; Nahawand's raised seventh stays
  only on the way up), names each bar's motif (A, B, A-1 for A a degree lower), and with
  what was heard (`readMelody(...).evidence`) writes a motif like its repeat where the
  reading missed notes and nothing heard speaks against it. `polish` reads the written
  melody over: phrases of four, two or one bar that sound alike were most likely the same,
  so the version that fits what was heard and sounds most like a melody (`melodyScore`: in
  the maqam, by steps, on the beats, a phrase coming to rest on the tonic) is written in
  every place. `rhythms` does the same for rhythm alone: a rhythm (quarter, quarter, four
  eighths …) that comes again with other notes is written the same in each bar, each bar
  keeping its own notes. `structure.test.mjs`.
- `bend.js`: bent strings. For each note heard outside a chord, or an octave and more above
  what is struck with it (a tune over its bass), `pitchTrack` follows the
  pitch every 10 ms over its overtones; `glides` keeps what passes everything between two
  pitches (a hammer-on, a slide over the frets or the next note jumps). `findBends` needs the
  sound, `withBends` gives the bent note at the pitch fretted with `b` (semitones) and `bend`
  (`up`, `release`, `down`), `bendsWritten` puts it on the written tab. Not for a guitar over
  a band, where voices glide too. Checked on GuitarSet's solos with 60 notes pulled up by
  computer: 36 of the 42 whose note was heard, all by the right distance, 3 false ones among
  834 notes; 6 among 5200 notes of recordings without marked bends. The first real ones, six of a
  reel with a second guitar, are all found: `bendsHeard` searches among the guitar network's notes too,
  which hears a quick bend's first pitch. Over a band most are still missed. In the editor <kbd>B</kbd> or **Bending** sets one by hand.
- `gpread.js`: the `.gp` reader (ZIP, a small XML reader, the score, one track as a song).
- `guitarpro.js`: the `.gp5` writer, byte for byte as PyGuitarPro writes version 5.10
  (`test/*.gp5` are its reference files).
- `studio.js`: the page. `transcribe.worker.js`: Basic Pitch in a worker on WebAssembly (no graphics card needed), falling back to the processor.
- `vendor/`: Basic Pitch and its model (Apache 2.0).
- Tests: `node --test 'studio/test/*.test.mjs'`.

## Gesang: the melody sung (voice.js, sung.js)

With **🎤 Melodie aus dem Gesang** ticked in the hook dialog, the chosen hook is
read from the singing voice, all on the device (`voice.worker.js`):

1. **Separation**: UVR-MDX-NET-Voc_FT (`models/voice/vocals.onnx`) takes the voice
   out of the mix at 44.1 kHz. Its spectra (n_fft 7680, hop 1024, 3072 bins, 256
   frames a piece) are made in `voice.js` (`separate`, a mixed-radix FFT); the
   result equals UVR's Python inference to 130 dB.
2. **Notes**: ROSVOT, exported to ONNX in pieces (`rmvpe`, `mel`, `rwbd`,
   `rosvot`, `pitch`); the pitch curve, the boundary rules (`regulate`) and the
   note decoding are in `voice.js` (`singNotes`), the same steps as ROSVOT's
   `inference/rosvot.py`. On the same input it gives the same notes as ROSVOT
   in PyTorch. At most about 20 s at a time (as trained), longer is cut at the
   quietest moment (`cutAtRests`).
3. **Basic Pitch** on the voice alone: the highest voice of a choir and what is
   heard on the beat grid (`readMelody` evidence).
4. **Writing** (`sung.js`, `writeSung`): onto the beat grid; where a choir sings
   in two voices the upper one (a note a few semitones over the one read, most
   of its length); sung legato (a gap under a beat closes); then `simplify`
   (repeats kept), `inMaqam`, `polish` (alike phrases the same), `rhythms`
   (a rhythm coming again with other notes the same) and `structure`.

The models (182 MB, loaded once and kept in the browser's cache `yalla-voice-1`)
are stored smaller than exported: float16 weights (ROSVOT, separation) and per
channel int8 (RMVPE, cut in two files under 50 MB); see `models/voice/NOTICE.md`.
On one WebAssembly thread a 50 s hook takes about four minutes on a laptop; with
WebGPU (where the browser offers it) the separation runs on the graphics card.
