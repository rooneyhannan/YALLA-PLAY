import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../../core/models/song.dart';
import '../../game/data/song_chart.dart';
import 'my_songs_store_stub.dart'
    if (dart.library.js_interop) 'my_songs_store_web.dart'
    as store;

/// Songs added from Yalla Studio with "In die App": kept in this browser's
/// storage, which the Studio shares with the app (both are served from the
/// same site), so they need no new release of the app.
class MySongs {
  /// The storage key: a JSON list of `yalla-song/1` songs.
  static const key = 'yalla.mySongs';

  /// The library's section with these songs.
  static const category = 'أغانيّ';

  /// Changes whenever the Studio adds a song or one is removed.
  static final ValueNotifier<int> changes = _watch();

  static ValueNotifier<int> _watch() {
    final notifier = ValueNotifier(0);
    store.onChange(() => notifier.value++);
    return notifier;
  }

  /// Reads and writes this browser's storage; a test puts its own here.
  @visibleForTesting
  static String? Function(String key) read = store.read;
  @visibleForTesting
  static void Function(String key, String value) write = store.write;

  /// The songs from the Studio, in the order they were added.
  static List<Song> all() => parse(read(key));

  /// The songs in [source]; entries that are not valid songs are left out.
  static List<Song> parse(String? source) {
    if (source == null || source.isEmpty) return const [];
    final Object? list;
    try {
      list = jsonDecode(source);
    } on FormatException {
      return const [];
    }
    if (list is! List) return const [];
    final songs = <Song>[];
    for (final entry in list) {
      if (entry is! Map<String, dynamic>) continue;
      final SongChart chart;
      try {
        chart = SongChart.fromJson(entry);
      } on FormatException {
        continue;
      }
      String text(String key) => switch (entry[key]) {
        final String value => value.trim(),
        _ => '',
      };
      songs.add(
        Song(
          id: 'mine-${chart.id}',
          title: chart.title.isEmpty ? chart.id : chart.title,
          artist: chart.artist,
          category: text('genre'),
          difficulty: text('difficulty'),
          image: 's1_2.png',
          source: jsonEncode(entry),
        ),
      );
    }
    return songs;
  }

  /// Removes the song with this app [id] from the device.
  static void remove(String id) {
    final source = read(key);
    if (source == null) return;
    final list = jsonDecode(source);
    if (list is! List) return;
    list.removeWhere((e) => e is Map && 'mine-${e['id']}' == id);
    write(key, jsonEncode(list));
    changes.value++;
  }
}

/// Changes made in Yalla Studio to the songs the app ships with: kept in
/// this browser's storage like [MySongs], and played instead of the song's
/// own chart on this device.
class SongEdits {
  /// The storage key: a JSON object from a chart's id to the song as
  /// changed in the Studio, a `yalla-song/1` song.
  static const key = 'yalla.songEdits';

  /// The chart [id] as changed in the Studio, or null when it was not.
  static String? of(String id) => find(store.read(key), id);

  /// The song for [id] in [source], as JSON text; null when there is none
  /// or it is not a valid song.
  static String? find(String? source, String id) {
    if (source == null || source.isEmpty) return null;
    final Object? edits;
    try {
      edits = jsonDecode(source);
    } on FormatException {
      return null;
    }
    if (edits is! Map<String, dynamic>) return null;
    final entry = edits[id];
    if (entry is! Map<String, dynamic>) return null;
    try {
      SongChart.fromJson(entry);
    } on FormatException {
      return null;
    }
    return jsonEncode(entry);
  }
}
