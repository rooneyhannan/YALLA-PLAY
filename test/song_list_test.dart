import 'dart:convert';

import 'test_fonts.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/core/models/song.dart';
import 'package:yalla_play/features/game/presentation/game_screen.dart';
import 'package:yalla_play/features/song_library/data/library_sections.dart';
import 'package:yalla_play/features/song_library/data/my_songs.dart';
import 'package:yalla_play/features/song_library/data/studio_link.dart';
import 'package:yalla_play/main.dart';

/// A song as Yalla Studio stores it for the app.
Map<String, Object> _studioSong(String id, String title, {String? genre}) => {
  'format': 'yalla-song/1',
  'id': id,
  'title': title,
  'artist': 'أنا',
  'genre': ?genre,
  'bpm': 100,
  'ticksPerBeat': 4,
  'beatsPerBar': 4,
  'notes': [
    {'t': 0, 's': 1, 'f': 0, 'd': 4},
  ],
};

Song _song(
  String id, {
  String artist = 'أ',
  String category = 'طرب',
  String difficulty = 'مبتدئ',
}) => Song(
  id: id,
  title: id,
  artist: artist,
  category: category,
  difficulty: difficulty,
  image: 's1_2.png',
  chart: id,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadDesignFonts);

  /// What the Studio has put in this browser's storage.
  var stored = <String, String>{};
  setUp(() {
    stored = {};
    MySongs.read = (key) => stored[key];
    MySongs.write = (key, value) => stored[key] = value;
  });
  void storeMine(List<Map<String, Object>> list) =>
      stored[MySongs.key] = jsonEncode(list);

  Future<void> openSongs(WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(const YallaGuitarApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('nav-2')));
    await tester.pumpAndSettle();
  }

  Finder section(String id) => find.byKey(ValueKey('section-$id'));

  /// Scrolls the page, not one of its rows, until [id] is in view.
  Future<void> scrollTo(WidgetTester tester, String id, double by) =>
      tester.scrollUntilVisible(
        section(id),
        by,
        scrollable: find
            .descendant(
              of: find.byKey(const PageStorageKey('songs')),
              matching: find.byType(Scrollable),
            )
            .first,
      );

  test('the library holds only Arabic songs, each with its chart', () {
    final latin = RegExp('[A-Za-z]');
    expect(songs.map((s) => s.id), ['badak', 'lamma-bada', 'bint-shalabiya']);
    for (final song in songs) {
      expect(latin.hasMatch(song.title), isFalse, reason: song.title);
      expect(latin.hasMatch(song.artist), isFalse, reason: song.artist);
      expect(song.chart, isNotNull, reason: song.title);
    }
  });

  test('genres, levels and artists come from the songs there are', () {
    final library = Library.of(
      songs: [
        _song('a', artist: 'فيروز', difficulty: 'متقدم'),
        _song('b', artist: 'زياد', category: 'جاز'),
        _song('c', artist: 'فيروز', category: '', difficulty: ''),
      ],
      mine: const [],
    );
    expect(library.genres.map((g) => g.name), ['طرب', 'جاز']);
    expect(library.artists.map((g) => g.name), ['فيروز', 'زياد']);
    expect(library.artists.first.songs.map((s) => s.id), ['a', 'c']);
    // Levels from easy to hard, whatever order the songs come in.
    expect(library.levels.map((g) => g.name), ['مبتدئ', 'متقدم']);
    expect(library.recent, isEmpty);
    expect(library.favorites, isEmpty);
  });

  test('songs from the Studio come first, the latest first, and count', () {
    final mine = MySongs.parse(
      jsonEncode([
        _studioSong('one', 'واحد'),
        _studioSong('two', 'اثنان', genre: 'بوب'),
      ]),
    );
    final library = Library.of(
      songs: songs,
      mine: mine,
      recent: ['badak', 'gone', 'mine-one'],
      favorites: {'mine-two', 'gone'},
    );
    expect(library.mine.map((s) => s.id), ['mine-two', 'mine-one']);
    expect(library.all.first.id, 'mine-two');
    expect(library.all, hasLength(5));
    expect(library.recent.map((s) => s.id), ['badak', 'mine-one']);
    expect(library.favorites.map((s) => s.id), ['mine-two']);
    expect(library.genres.map((g) => g.name), ['بوب', 'طرب', 'كلاسيكي']);
    expect(library.artists.first.name, 'أنا');
  });

  test('a count of songs reads as Arabic says it', () {
    expect(songCount(1), 'أغنية واحدة');
    expect(songCount(2), 'أغنيتان');
    expect(songCount(3), '3 أغانٍ');
    expect(songCount(11), '11 أغنية');
  });

  testWidgets('available filters and full-width rows follow the RTL design', (
    tester,
  ) async {
    await openSongs(tester);
    for (final empty in ['recent', 'favorites', 'mine']) {
      expect(section(empty), findsNothing, reason: empty);
    }
    expect(section('all'), findsOneWidget);
    expect(section('artists'), findsOneWidget);
    expect(
      tester
          .widget<ListView>(find.byKey(const ValueKey('row-artists')))
          .scrollDirection,
      Axis.horizontal,
    );
    // Made from the songs: no jazz, no artist without songs.
    expect(find.byKey(const ValueKey('genres-طرب')), findsOneWidget);
    expect(find.byKey(const ValueKey('genres-كلاسيكي')), findsOneWidget);
    expect(find.byKey(const ValueKey('genres-جاز')), findsNothing);
    expect(find.byKey(const ValueKey('levels-متقدم')), findsNothing);
    expect(find.byKey(const ValueKey('artists-فيروز')), findsOneWidget);
    expect(find.byKey(const ValueKey('artists-أم كلثوم')), findsNothing);
    expect(find.text('غير متوفرة بعد', findRichText: true), findsNothing);
    await scrollTo(tester, 'all', -100);
    // Library entries now run vertically with the cover at the right.
    final first = tester.getTopRight(find.byKey(const ValueKey('song-badak')));
    final second = tester.getTopRight(
      find.byKey(const ValueKey('song-lamma-bada')),
    );
    expect(first.dx, second.dx);
    expect(first.dy, lessThan(second.dy));
    expect(first.dx, closeTo(390 - 16, 1));
    expect(
      tester.getSize(find.byKey(const ValueKey('song-badak'))).width,
      390 - 32,
    );
  });

  testWidgets('level, genre and favourite chips filter the song list', (
    tester,
  ) async {
    await openSongs(tester);
    Future<void> tap(String id) async {
      final chip = find.byKey(ValueKey(id));
      await tester.ensureVisible(chip);
      await tester.pumpAndSettle();
      await tester.tap(chip);
      await tester.pumpAndSettle();
    }

    await tap('levels-متوسط');
    expect(find.byKey(const ValueKey('song-lamma-bada')), findsOneWidget);
    expect(find.byKey(const ValueKey('song-badak')), findsNothing);
    await tap('genres-طرب');
    expect(find.byKey(const ValueKey('song-lamma-bada')), findsNothing);
    await tap('favorite-all-badak');
    await tap('favorites');
    expect(find.byKey(const ValueKey('song-badak')), findsOneWidget);
    expect(find.byKey(const ValueKey('song-bint-shalabiya')), findsNothing);
    await tap('all');
    expect(find.byKey(const ValueKey('song-bint-shalabiya')), findsOneWidget);
  });

  testWidgets(
    'dashboard shortcuts reach the original tuner, Studio and songs',
    (tester) async {
      await tester.pumpWidget(const YallaGuitarApp());
      await tester.pumpAndSettle();
      Finder keyed(String id) => find.byKey(ValueKey(id));
      expect(
        tester.getCenter(keyed('nav-3')).dx,
        lessThan(tester.getCenter(keyed('nav-2')).dx),
      );
      expect(
        tester.getCenter(keyed('nav-2')).dx,
        lessThan(tester.getCenter(keyed('nav-0')).dx),
      );
      await tester.tap(keyed('home-tuner'));
      await tester.pumpAndSettle();
      expect(keyed('tuner-listen'), findsOneWidget);
      await tester.tap(find.byTooltip('العودة للرئيسية'));
      await tester.pumpAndSettle();
      await tester.tap(keyed('quick-import'));
      await tester.pumpAndSettle();
      expect(keyed('add-song-sheet'), findsOneWidget);
      Navigator.of(tester.element(keyed('add-song-sheet'))).pop();
      await tester.pumpAndSettle();
      await tester.ensureVisible(keyed('home-songs'));
      await tester.pumpAndSettle();
      await tester.tap(keyed('home-songs'));
      await tester.pumpAndSettle();
      expect(keyed('song-search'), findsOneWidget);
    },
  );

  testWidgets('a heading opens the whole section', (tester) async {
    await openSongs(tester);
    await tester.tap(find.byKey(const ValueKey('section-all-all')));
    await tester.pumpAndSettle();
    for (final song in songs) {
      expect(find.byKey(ValueKey('collection-${song.id}')), findsOneWidget);
    }
    await tester.tapAt(const Offset(200, 20));
    await tester.pumpAndSettle();
    await scrollTo(tester, 'artists', 100);
    await tester.tap(find.byKey(const ValueKey('section-artists-all')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('group-artists-فيروز')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('collection-badak')), findsOneWidget);
    expect(find.byKey(const ValueKey('collection-lamma-bada')), findsNothing);
  });

  testWidgets('favourites and songs played show in their own rows', (
    tester,
  ) async {
    await openSongs(tester);
    await tester.tap(find.byKey(const ValueKey('favorite-all-bint-shalabiya')));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const ValueKey('favorites-bint-shalabiya')),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const ValueKey('song-lamma-bada')));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(GameScreen), findsOneWidget);
    Navigator.of(tester.element(find.byType(GameScreen))).pop();
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('recent-lamma-bada')), findsOneWidget);
    // Played last, so first; favourites under it.
    expect(
      tester.getTopLeft(section('recent')).dy,
      lessThan(tester.getTopLeft(section('favorites')).dy),
    );
  });

  testWidgets('songs from the Studio show under mine and can be removed', (
    tester,
  ) async {
    storeMine([
      _studioSong('old', 'قديمة'),
      _studioSong('new', 'جديدة', genre: 'بوب'),
    ]);
    await openSongs(tester);
    expect(section('mine'), findsOneWidget);
    expect(
      tester.getTopLeft(section('mine')).dy,
      lessThan(tester.getTopLeft(section('all')).dy),
    );
    // The latest on the right, where the row begins.
    expect(
      tester.getTopRight(find.byKey(const ValueKey('mine-mine-new'))).dx,
      greaterThan(
        tester.getTopRight(find.byKey(const ValueKey('mine-mine-old'))).dx,
      ),
    );
    await scrollTo(tester, 'all', 100);
    expect(find.byKey(const ValueKey('genres-بوب')), findsOneWidget);
    await scrollTo(tester, 'mine', -100);
    await tester.tap(find.byKey(const ValueKey('remove-mine-new')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('remove-song-confirm')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('mine-mine-new')), findsNothing);
    expect(find.byKey(const ValueKey('genres-بوب')), findsNothing);
    expect(MySongs.all().map((s) => s.id), ['mine-old']);
  });

  testWidgets('search finds songs from the Studio too', (tester) async {
    storeMine([_studioSong('mine', 'لحني')]);
    await openSongs(tester);
    await tester.tap(find.byKey(const ValueKey('song-search')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'لحن');
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('search-mine-mine')), findsOneWidget);
    expect(find.byKey(const ValueKey('search-badak')), findsNothing);
  });

  testWidgets('the plus button opens the Studio at the step chosen', (
    tester,
  ) async {
    final opened = <String>[];
    final open = StudioLink.open;
    StudioLink.open = opened.add;
    addTearDown(() => StudioLink.open = open);
    await openSongs(tester);
    for (final way in StudioStart.values) {
      await tester.tap(find.byKey(const ValueKey('add-song')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('add-song-sheet')), findsOneWidget);
      final option = find.byKey(ValueKey('add-${way.name}'));
      expect(option, findsOneWidget);
      await tester.tap(option);
      await tester.pumpAndSettle();
      if (!way.available) {
        // Coming soon: greyed out, and it stays.
        expect(find.text('قريباً'), findsOneWidget);
        await tester.tapAt(const Offset(200, 20));
        await tester.pumpAndSettle();
      }
      expect(find.byKey(const ValueKey('add-song-sheet')), findsNothing);
    }
    expect(opened, [
      'studio/?start=record',
      'studio/?start=audio',
      'studio/?start=gp',
      'studio/?start=json',
      'studio/?start=youtube',
      'studio/?start=instagram',
    ]);
  });
}
