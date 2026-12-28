import 'dart:convert';

import 'my_songs_store_stub.dart'
    if (dart.library.js_interop) 'my_songs_store_web.dart' as store;

typedef Attempt = ({int hits, int total, bool practice});

/// One local summary per song. No audio, timestamps or individual notes.
class PracticeHistory {
  final String? Function(String) read;
  final void Function(String, String) write;

  const PracticeHistory({this.read = store.read, this.write = store.write});

  String _key(String id) => 'azef.lastAttempt.v1.$id';

  Attempt? last(String id, int total) {
    try {
      final raw = read(_key(id));
      if (raw == null) return null;
      if (jsonDecode(raw) case
          {'total': int count, 'hits': int hits, 'practice': bool practice}) {
        if (count == total && hits > 0 && hits <= total) {
          return (hits: hits, total: total, practice: practice);
        }
      }
    } catch (_) {
      // Disabled storage or a damaged record must never block the song.
    }
    return null;
  }

  void save(String id, Attempt attempt) {
    if (attempt.hits <= 0 || attempt.hits > attempt.total) return;
    try {
      write(_key(id), jsonEncode({
        'hits': attempt.hits, 'total': attempt.total, 'practice': attempt.practice,
      }));
    } catch (_) {
      // The player also works in a browser with storage blocked or full.
    }
  }
}
