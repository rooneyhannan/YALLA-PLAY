import 'dart:convert';

import 'package:flutter/services.dart';

import 'backing_style.dart';
import 'chord_symbol.dart';
import 'song_data.dart';

/// A note of a chart: when it starts, in ticks, and what to play.
class ChartNote {
  final int tick;
  final Note note;

  /// Finger of the fretting hand when the chart gives one: 1 index …
  /// 4 pinky, 0 open string. Otherwise the app works it out.
  final int? finger;
  const ChartNote(this.tick, this.note, {this.finger});
}

/// A chord of the backing: when it starts and how long it lasts, in ticks.
class ChartChord {
  final int tick, length;
  final ChordSymbol chord;
  const ChartChord(this.tick, this.length, this.chord);
}

/// A song's notes as Yalla Studio writes them: a `yalla-song/1` JSON file
/// in assets/songs/. See docs/song-format.md.
class SongChart {
  static const format = 'yalla-song/1';

  final String id, title, artist;
  final double bpm;

  /// Ticks are the smallest step of the song: [ticksPerBeat] of them make
  /// a beat, [beatsPerBar] beats a bar.
  final int ticksPerBeat, beatsPerBar;

  /// Ordered by tick.
  final List<ChartNote> notes;

  /// The backing's chords, ordered by tick; empty when the song leaves the
  /// backing to the app.
  final List<ChartChord> chords;

  /// How the backing plays: guitars, rhythm and darbuka.
  final BackingStyle backing;

  const SongChart({
    required this.id,
    required this.title,
    required this.artist,
    required this.bpm,
    required this.notes,
    this.chords = const [],
    this.ticksPerBeat = 4,
    this.beatsPerBar = 4,
    this.backing = const BackingStyle(),
  });

  /// Song ticks per second at normal speed.
  double get ticksPerSecond => bpm * ticksPerBeat / 60;

  /// Parses a chart, or throws a [FormatException] naming what is wrong.
  factory SongChart.fromJson(Map<String, dynamic> json) {
    T field<T>(Map<String, dynamic> map, String key, [T? fallback]) {
      final value = map[key] ?? fallback;
      if (value is! T) {
        throw FormatException('"$key" is missing or not a ${T.toString()}');
      }
      return value;
    }

    if (json['format'] != format) {
      throw FormatException('Not a $format file: ${json['format']}');
    }
    final notes = <ChartNote>[];
    for (final (i, raw) in field<List<dynamic>>(json, 'notes').indexed) {
      if (raw is! Map<String, dynamic>) {
        throw FormatException('Note ${i + 1} is not an object');
      }
      final s = field<int>(raw, 's'), f = field<int>(raw, 'f');
      final d = field<int>(raw, 'd');
      if (s < 1 || s > 6 || f < 0 || f > 24 || d < 1) {
        throw FormatException('Note ${i + 1} is out of range: $raw');
      }
      final finger = raw['finger'];
      if (finger != null && (finger is! int || finger < 0 || finger > 4)) {
        throw FormatException('Note ${i + 1} has an invalid finger: $finger');
      }
      final b = field<num>(raw, 'b', 0).toDouble();
      final bend = Bend.values.asNameMap()[field<String>(raw, 'bend', 'up')];
      if (bend == null ||
          (b != 0 &&
              (f == 0 || b < .5 || b > 4 || b * 2 != (b * 2).round()))) {
        throw FormatException('Note ${i + 1} has an invalid bend: $raw');
      }
      notes.add(
        ChartNote(
          field<int>(raw, 't'),
          Note(s, f, d, b: b, bend: bend),
          finger: finger as int?,
        ),
      );
    }
    if (notes.isEmpty) throw const FormatException('The song has no notes');
    final chords = <ChartChord>[];
    for (final (i, raw) in field<List<dynamic>>(json, 'chords', []).indexed) {
      if (raw is! Map<String, dynamic>) {
        throw FormatException('Chord ${i + 1} is not an object');
      }
      final name = field<String>(raw, 'name');
      final chord = ChordSymbol.tryParse(name);
      final d = field<int>(raw, 'd');
      if (chord == null) throw FormatException('Unknown chord "$name"');
      if (d < 1) throw FormatException('Chord ${i + 1} has no length');
      chords.add(ChartChord(field<int>(raw, 't'), d, chord));
    }
    chords.sort((a, b) => a.tick.compareTo(b.tick));
    notes.sort((a, b) => a.tick.compareTo(b.tick));
    return SongChart(
      id: field<String>(json, 'id'),
      title: field<String>(json, 'title'),
      artist: field<String>(json, 'artist', ''),
      bpm: field<num>(json, 'bpm').toDouble(),
      ticksPerBeat: field<int>(json, 'ticksPerBeat', 4),
      beatsPerBar: field<int>(json, 'beatsPerBar', 4),
      notes: notes,
      chords: chords,
      backing: BackingStyle.fromJson(json['backing']),
    );
  }

  static SongChart parse(String source) =>
      SongChart.fromJson(jsonDecode(source) as Map<String, dynamic>);

  /// Loads the chart `assets/songs/[id].json`. Read afresh each time: it
  /// is small, and a chart edited in the Studio shows on the next open.
  static Future<SongChart> load(String id, {AssetBundle? bundle}) async =>
      parse(
        await (bundle ?? rootBundle).loadString(
          'assets/songs/$id.json',
          cache: false,
        ),
      );
}
