class Song {
  final String id;
  final String title;
  final String artist;

  /// The song's genre, such as طرب; empty when it has none.
  final String category;
  final String image;

  /// How hard the song is, such as مبتدئ; empty when nobody said.
  final String difficulty;
  final bool isPremium;

  /// Name of the song's chart in assets/songs/, when it has one.
  final String? chart;

  /// The chart itself, a `yalla-song/1` JSON text, for a song added from
  /// Yalla Studio on this device.
  final String? source;
  const Song({
    required this.id,
    required this.title,
    required this.artist,
    required this.category,
    required this.image,
    this.difficulty = 'مبتدئ',
    this.isPremium = false,
    this.chart,
    this.source,
  }) : assert(chart != null || source != null, 'a song needs its chart');
}

/// The app's songs, all Arabic, each with a chart of its own in
/// assets/songs/. The library shows only these and the songs added from
/// Yalla Studio: every song in it can be played.
const songs = <Song>[
  Song(
    id: 'badak',
    title: 'بعدك على بالي',
    artist: 'فيروز',
    category: 'طرب',
    image: 's1_2.png',
    chart: 'badak',
  ),
  Song(
    id: 'lamma-bada',
    title: 'لما بدا يتثنى',
    artist: 'موشح تراثي',
    category: 'كلاسيكي',
    image: 's2_2.png',
    difficulty: 'متوسط',
    isPremium: true,
    chart: 'lamma-bada',
  ),
  Song(
    id: 'bint-shalabiya',
    title: 'البنت الشلبية',
    artist: 'فيروز',
    category: 'طرب',
    image: 's1_4.png',
    chart: 'bint-shalabiya',
  ),
];
