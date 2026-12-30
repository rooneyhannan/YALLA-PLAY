import 'start_song.dart';
import 'test_fonts.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/core/models/song.dart';
import 'package:yalla_play/main.dart';
import 'package:yalla_play/features/game/presentation/game_screen.dart';

import 'demo_chart.dart';

/// Opening a song reads its chart file: real I/O, which the test's fake
/// clock does not wait for.
Future<void> chartLoaded(WidgetTester tester) async {
  await tester.pump();
  for (var i = 0; i < 50; i++) {
    if (find.byType(GameScreen).evaluate().isNotEmpty) break;
    await tester.runAsync(
      () => Future<void>.delayed(Duration(milliseconds: 20)),
    );
    await tester.pump();
  }
  await tester.pump(const Duration(milliseconds: 400));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadDesignFonts);
  testWidgets('Every main tab fits mobile and desktop sizes', (tester) async {
    for (final size in [
      const Size(320, 568),
      const Size(390, 844),
      const Size(1440, 900),
    ]) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      await tester.pumpWidget(const YallaGuitarApp());
      await tester.pumpAndSettle();
      expect(find.bySemanticsLabel('azef'), findsOneWidget);
      expect(find.byKey(const ValueKey('nav-1')), findsNothing);
      expect(find.text('تعلم'), findsNothing);
      for (final tab in [0, 2, 3]) {
        await tester.tap(find.byKey(ValueKey('nav-$tab')));
        await tester.pumpAndSettle();
        expect(
          tester.takeException(),
          isNull,
          reason: 'Layout of tab $tab at $size',
        );
      }
      await tester.pumpWidget(const SizedBox());
    }
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
  });

  testWidgets('A library song opens guitar preview; pause and restart work', (
    tester,
  ) async {
    await tester.pumpWidget(const YallaGuitarApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('nav-2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('song-badak')));
    await chartLoaded(tester);
    expect(find.byType(GameScreen), findsOneWidget);
    expect(find.text('بعدك على بالي'), findsWidgets);
    expect(find.byKey(const ValueKey('song-cover')), findsOneWidget);
    expect(find.byKey(const ValueKey('song-history')), findsNothing);
    expect(find.byKey(const ValueKey('guitar-board')), findsNothing);
    expect(find.byKey(const ValueKey('game-headphones-tip')), findsNothing);
    expect(find.byKey(const ValueKey('game-ball-tip')), findsNothing);
    for (final id in ['game-start', 'game-start-practice', 'game-start-preview']) {
      expect(find.byKey(ValueKey(id)), findsOneWidget);
    }
    double progress() => tester
        .widget<LinearProgressIndicator>(
          find.byKey(const ValueKey('session-progress')),
        )
        .value!;
    // Nothing moves until the player starts; then a 3-2-1 countdown.
    await tester.pump(const Duration(seconds: 1));
    await tapStep(tester, 'game-start-preview');
    expect(find.byKey(const ValueKey('game-headphones-tip')), findsOneWidget);
    expect(find.byKey(const ValueKey('game-ball-tip')), findsNothing);
    await tapStep(tester, 'intro-next');
    expect(find.byKey(const ValueKey('game-headphones-tip')), findsNothing);
    expect(find.byKey(const ValueKey('game-ball-tip')), findsOneWidget);
    expect(find.byKey(const ValueKey('game-countdown')), findsNothing);
    await tester.binding.handlePopRoute();
    await tester.pump();
    expect(find.byKey(const ValueKey('game-headphones-tip')), findsOneWidget);
    await tapStep(tester, 'intro-back');
    expect(find.byKey(const ValueKey('song-cover')), findsOneWidget);
    await startSong(tester);
    expect(find.byKey(const ValueKey('guitar-board')), findsOneWidget);
    expect(progress(), 0);
    expect(find.byKey(const ValueKey('game-countdown')), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 3100));
    expect(progress(), 0);
    await tester.pump(const Duration(seconds: 1));
    expect(progress(), greaterThan(0));
    await tester.tap(find.byKey(const ValueKey('game-toggle')));
    await tester.pump();
    final paused = progress();
    await tester.pump(const Duration(seconds: 3));
    expect(progress(), paused);
    await tester.tap(find.byKey(const ValueKey('game-restart')));
    await tester.pump();
    expect(progress(), 0);
    await tester.tap(find.byKey(const ValueKey('game-back')));
    await tester.pumpAndSettle();
    expect(find.byType(GameScreen), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'Playback advances by elapsed time, independently of frame count',
    (tester) async {
      await tester.pumpWidget(const YallaGuitarApp());
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('daily-start')));
      await chartLoaded(tester);
      await startSong(tester, 'game-start-preview');
      await tester.pump(const Duration(milliseconds: 3100));
      await tester.tap(find.byKey(const ValueKey('game-restart')));
      await tester.pump();
      double progress() => tester
          .widget<LinearProgressIndicator>(
            find.byKey(const ValueKey('session-progress')),
          )
          .value!;
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final tenFrames = progress();
      await tester.tap(find.byKey(const ValueKey('game-restart')));
      await tester.pump();
      for (var i = 0; i < 100; i++) {
        await tester.pump(const Duration(milliseconds: 10));
      }
      expect(progress(), closeTo(tenFrames, .000001));
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('Paper layout leaves tempo and the playback clock coupled', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(486, 878);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        home: GameScreen(song: songs.first, chart: demoChart),
      ),
    );
    await startSong(tester, 'game-start-preview');
    await tester.pump(const Duration(milliseconds: 3100));
    final board = tester.getRect(find.byKey(const ValueKey('guitar-board')));
    expect(board.top, lessThan(10));
    expect(board.bottom, closeTo(260, 10));
    expect(
      tester.getCenter(find.byKey(const ValueKey('game-toggle'))).dx,
      closeTo(243, .1),
    );
    expect(
      tester.getCenter(find.byKey(const ValueKey('hand-zoom'))).dy,
      closeTo(708, 16),
    );
    double progress() => tester
        .widget<LinearProgressIndicator>(
          find.byKey(const ValueKey('session-progress')),
        )
        .value!;
    await tester.pump(const Duration(milliseconds: 300));
    final normal = progress();
    expect(normal, greaterThan(0));
    await tester.tap(find.byType(DropdownButton<double>));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(find.text('0.5×').last);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('${(demoChart.bpm * .5).round()} BPM'), findsOneWidget);
    final start = progress();
    await tester.pump(const Duration(milliseconds: 300));
    expect(progress() - start, closeTo(normal * .5, .000001));
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('The play screen fits phones upright and sideways', (
    tester,
  ) async {
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    for (final size in [
      const Size(390, 844),
      const Size(320, 568),
      const Size(360, 640),
      const Size(844, 390),
    ]) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      await tester.pumpWidget(
        MaterialApp(
          home: GameScreen(song: songs.first, chart: demoChart),
        ),
      );
      await tester.ensureVisible(
        find.byKey(const ValueKey('game-start-preview')),
      );
      await tester.pump();
      await startSong(tester, 'game-start-preview');
      await tester.pump(const Duration(milliseconds: 3100));
      await tester.pump(const Duration(seconds: 2));
      expect(tester.takeException(), isNull, reason: 'Layout at $size');
      expect(find.byKey(const ValueKey('finger-hand')), findsOneWidget);
      expect(find.byKey(const ValueKey('finger-label')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('A bent note says how far to pull the string', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        home: GameScreen(song: songs.first, chart: bendChart),
      ),
    );
    await startSong(tester, 'game-start-preview');
    await tester.pump(const Duration(milliseconds: 3100));
    String label() =>
        tester.widget<Text>(find.byKey(const ValueKey('finger-label'))).data!;
    expect(label(), contains('شدّ الوتر درجة كاملة'));
    // On to the second note, pulled up and let down again.
    for (var i = 0; i < 100 && !label().contains('نصف درجة'); i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(label(), contains('شدّ الوتر نصف درجة ثم أرجعه'));
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
  });
}
