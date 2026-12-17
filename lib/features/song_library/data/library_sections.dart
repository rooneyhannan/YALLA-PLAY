import '../../../core/models/song.dart';

/// Songs that share a genre, a level or an artist.
typedef SongGroup = ({String name, List<Song> songs});

/// The levels in the order they get harder; others come after them.
const levelOrder = ['مبتدئ', 'متوسط', 'متقدم'];

/// What the song page shows, made from the songs there are: a section or
/// group that would be empty is not there at all.
class Library {
  /// The songs added from Yalla Studio, the latest first.
  final List<Song> mine;

  /// Every song, the player's own first.
  final List<Song> all;

  /// The songs played lately, the latest first, and the player's favourites.
  final List<Song> recent, favorites;

  final List<SongGroup> genres, levels, artists;

  Library._(
    this.mine,
    this.all,
    this.recent,
    this.favorites,
    this.genres,
    this.levels,
    this.artists,
  );

  /// The library of the app's [songs] and the songs from the Studio, [mine]
  /// in the order they were added; [recent] and [favorites] are song ids,
  /// and ids of songs that are gone are left out.
  factory Library.of({
    required List<Song> songs,
    required List<Song> mine,
    Iterable<String> recent = const [],
    Iterable<String> favorites = const [],
  }) {
    final latest = mine.reversed.toList();
    final all = [...latest, ...songs];
    final byId = {for (final s in all) s.id: s};
    final favored = favorites.toSet();
    final levels = groupBy(all, (s) => s.difficulty)
      ..sort((a, b) => _rank(a.name).compareTo(_rank(b.name)));
    return Library._(
      latest,
      all,
      [for (final id in recent) ?byId[id]],
      all.where((s) => favored.contains(s.id)).toList(),
      groupBy(all, (s) => s.category),
      levels,
      groupBy(all, (s) => s.artist),
    );
  }

  static int _rank(String level) {
    final i = levelOrder.indexOf(level);
    return i < 0 ? levelOrder.length : i;
  }
}

/// [songs] grouped by [key], the groups in the order their first song comes;
/// songs whose key is empty are in none.
List<SongGroup> groupBy(Iterable<Song> songs, String Function(Song) key) {
  final groups = <String, List<Song>>{};
  for (final song in songs) {
    final name = key(song).trim();
    if (name.isNotEmpty) (groups[name] ??= []).add(song);
  }
  return [for (final e in groups.entries) (name: e.key, songs: e.value)];
}

/// „n songs“ in Arabic, with the noun in the form the number asks for.
String songCount(int n) => switch (n) {
  1 => 'أغنية واحدة',
  2 => 'أغنيتان',
  >= 3 && <= 10 => '$n أغانٍ',
  _ => '$n أغنية',
};
