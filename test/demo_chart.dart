import 'dart:io';

import 'package:yalla_play/features/game/data/song_chart.dart';
import 'package:yalla_play/features/game/data/song_data.dart';

/// The chart the app ships, read the way tests can: straight from disk.
final demoChart = SongChart.parse(
  File('assets/songs/badak.json').readAsStringSync(),
);

/// Its notes, one after another.
final List<Note> rawSongData = [for (final n in demoChart.notes) n.note];

/// A short line of bent notes, a plain one in between.
final bendChart = SongChart.parse('''
  {"format": "yalla-song/1", "id": "bends", "title": "Bends", "bpm": 60,
   "notes": [{"t": 0, "s": 3, "f": 7, "d": 8, "b": 2},
             {"t": 8, "s": 3, "f": 7, "d": 8, "b": 1, "bend": "release"},
             {"t": 16, "s": 2, "f": 8, "d": 8},
             {"t": 24, "s": 1, "f": 12, "d": 8, "b": 3, "bend": "down"}]}''');
