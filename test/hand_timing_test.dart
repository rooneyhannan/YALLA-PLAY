import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/core/models/song.dart';
import 'package:yalla_play/core/theme/app_theme.dart';
import 'package:yalla_play/core/theme/forest.dart';
import 'package:yalla_play/features/game/data/song_chart.dart';
import 'package:yalla_play/features/game/data/song_data.dart';
import 'package:yalla_play/features/game/presentation/game_screen.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

import 'package:yalla_play/features/game/presentation/highway_painter.dart';

import 'test_fonts.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadDesignFonts);

  test('Visible note lookup preserves overlapping tails and rewinds', () {
    final notes = <GameNote>[
      const GameNote(Note(1, 1, 20), 0),
      for (var i = 1; i < 10000; i++) GameNote(const Note(2, 1, 1), i.toDouble()),
    ];
    final window = NoteWindow(notes);
    expect(window.firstAt(19), 0);
    expect(window.firstAt(20), 0);
    expect(window.firstAt(9950.25), 9950);
    expect(window.firstAt(10001), notes.length);
    expect(window.firstAt(-1), 0);
  });

  testWidgets('azef and cream controls in both player layouts', (tester) async {
    const chart = SongChart(id: 'ui', title: 'UI', artist: '', bpm: 120,
        notes: [ChartNote(0, Note(1, 1, 4))]);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    for (final size in [const Size(390, 844), const Size(1280, 720)]) {
      tester.view.physicalSize = size;
      await tester.pumpWidget(MaterialApp(theme: AppTheme.darkTheme,
        home: GameScreen(song: songs.first, chart: chart)));
      expect(find.bySemanticsLabel('azef'), findsOneWidget);
      expect(find.text('Yalla Guitar'), findsNothing);
      final start = tester.element(find.byKey(const ValueKey('game-start')));
      expect(Theme.of(start).colorScheme.primary, Forest.paper);
      expect(Theme.of(start).filledButtonTheme.style!.backgroundColor!.resolve({}), Forest.paper);
      final play = tester.widget<IconButton>(find.byKey(const ValueKey('game-toggle')));
      expect(play.style!.backgroundColor!.resolve({}), Forest.paper);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('120 display ticks advance the tab without rebuilding the controls',
      (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const chart = SongChart(id: 'frames', title: 'Frames', artist: '', bpm: 120,
        notes: [ChartNote(0, Note(1, 1, 4)), ChartNote(12, Note(2, 2, 4))]);
    await tester.pumpWidget(MaterialApp(home: GameScreen(song: songs.first, chart: chart)));
    await tester.tap(find.byKey(const ValueKey('game-start-preview')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 3100));
    final speed = find.byType(DropdownButton<double>);
    final slider = find.byKey(const ValueKey('hand-zoom'));
    final hand = find.byKey(const ValueKey('finger-hand'));
    final tempoWidget = tester.widget(speed);
    final zoomWidget = tester.widget(slider);
    final rect = tester.getRect(hand);
    HighwayPainter board() => tester.widget<CustomPaint>(
        find.byKey(const ValueKey('guitar-board'))).painter! as HighwayPainter;
    final start = board().currentTick;
    const frame = Duration(microseconds: 8333);
    for (var i = 1; i <= 120; i++) {
      await tester.pump(frame);
      expect(board().currentTick,
          closeTo(start + chart.ticksPerSecond * i * .008333, .000001));
    }
    expect(tester.widget(speed), same(tempoWidget));
    expect(tester.widget(slider), same(zoomWidget));
    await tester.pump(const Duration(milliseconds: 500));
    expect(tester.getRect(hand), rect);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('zoom can change while the song and finger animation continue', (tester) async {
    const chart = SongChart(
      id: 'lens', title: 'Zoom', artist: '', bpm: 120,
      notes: [
        ChartNote(0, Note(1, 1, 4), finger: 1),
        ChartNote(4, Note(2, 3, 4), finger: 3),
        ChartNote(8, Note(3, 2, 4), finger: 2),
      ],
    );
    await tester.pumpWidget(MaterialApp(
      home: GameScreen(song: songs.first, chart: chart),
    ));
    await tester.tap(find.byKey(const ValueKey('game-start-preview')));
    await tester.pump();
    HandPainter hand() => tester.widget<CustomPaint>(
        find.byKey(const ValueKey('finger-hand'))).painter! as HandPainter;
    final mountedHand = tester.state(find.byType(FrettingHand));
    expect(hand().zoom, PlayerView.minZoom);
    await tester.pump(const Duration(milliseconds: 3100));
    expect(hand().zoom,1);
    await tester.tap(find.byKey(const ValueKey('hand-zoom-in')));
    await tester.pump();
    expect(hand().zoom,closeTo(1.1,.001));
    await tester.pump(const Duration(milliseconds: 1060));
    await tester.pump(const Duration(milliseconds: 60));
    final moving = hand().pose.string;
    expect(moving,inExclusiveRange(1,2));
    await tester.drag(find.byKey(const ValueKey('hand-zoom')),const Offset(-140,0));
    await tester.pump();
    expect(hand().zoom,lessThan(1));
    expect(hand().pose.string,closeTo(moving,.001));
    await tester.pump(const Duration(milliseconds: 120));
    expect(hand().pose.string,2);
    expect(hand().zoom,lessThan(1));
    tester.widget<Slider>(find.byKey(const ValueKey('hand-zoom')))
        .onChanged!(PlayerView.minZoom);
    await tester.pump();
    expect(hand().zoom, PlayerView.minZoom);
    expect(tester.state(find.byType(FrettingHand)), same(mountedHand));
    await tester.tap(find.byKey(const ValueKey('hand-zoom-reset')));
    await tester.pump();
    expect(hand().zoom,1);
    expect(hand().pose.contactDepth(1), greaterThan(.99));
    await tester.pump(const Duration(milliseconds: 210));
    // At 1450 ms (well into the second note) the index is still planted.
    expect(hand().pose.contactDepth(1), 1);
    expect(hand().pose.contactDepth(3), 1);
    await tester.pump(const Duration(milliseconds: 80));
    expect(hand().pose.contactDepth(1), 1);
    // At 1550 ms the third grip starts. The old finger returns quickly,
    // with no jump, while the new finger keeps its 1695 ms landing.
    await tester.pump(const Duration(milliseconds: 20));
    expect(hand().pose.contactDepth(1), 1);
    await tester.pump(const Duration(milliseconds: 25));
    expect(hand().pose.contactDepth(1), inExclusiveRange(0, 1));
    expect(hand().pose.contactDepth(3), 1);
    await tester.pump(const Duration(milliseconds: 60));
    expect(hand().pose.contactDepth(1), 0);
    expect(hand().pose.contactDepth(3), 1);
    expect(hand().pose.contactDepth(2), lessThan(1));
    await tester.pump(const Duration(milliseconds: 65));
    expect(hand().pose.contactDepth(1), 0);
    expect(hand().pose.contactDepth(2), 1);
    await tester.pump(const Duration(seconds: 5));
    expect(tester.state(find.byType(FrettingHand)), same(mountedHand));
    expect(hand().showHand, isFalse);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('pulse starts on the beat, independent of grip and frame rate', (tester) async {
    const chart = SongChart(id: 'light', title: 'Light', artist: '', bpm: 120,
      notes: [
        ChartNote(0, Note(1, 3, 4), finger: 3),
        ChartNote(4, Note(6, 0, 4)),
        ChartNote(8, Note(2, 0, 4)),
        ChartNote(12, Note(2, 0, 8)),
      ],
    );
    await tester.pumpWidget(MaterialApp(
      home: GameScreen(song: songs.first, chart: chart),
    ));
    HandPainter read() => tester.widget<CustomPaint>(
        find.byKey(const ValueKey('finger-hand'))).painter! as HandPainter;
    Future<void> step(int ms) => tester.pump(Duration(milliseconds: ms));
    await tester.tap(find.byKey(const ValueKey('game-start-preview')));
    await tester.pump();
    await step(3100);
    await step(750);
    expect(read().light, (string: 1, finger: 3, phase: 0.0));
    await step(130);
    expect(read().light!.phase, closeTo(.13 / .76, .001));
    await step(140);
    expect(read().light!.phase, closeTo(.27 / .76, .001));
    expect(read().pose.contactDepth(3), 1);
    await step(220);
    expect(read().light!.string, 1); // The next grip does not steal the glow.
    expect(read().pose.wristString, 1);
    expect(read().pose.contactDepth(3), 0);
    await step(20);
    expect(read().light!.string, 6);
    expect(read().light!.phase, closeTo(.01 / .76, .001));
    await tester.tap(find.byKey(const ValueKey('game-toggle')));
    await tester.pump();
    expect(read().light, isNull);
    await step(500);
    expect(read().light, isNull);
    await tester.tap(find.byKey(const ValueKey('game-toggle')));
    await tester.pump();
    await step(80);
    expect(read().light, isNull);
    await step(420);
    expect(read().light!.string, 2);
    expect(read().light!.phase, closeTo(.01 / .76, .001));
    await step(300);
    expect(read().light!.phase, closeTo(.31 / .76, .001));
    await step(200);
    expect(read().light!.phase, closeTo(.01 / .76, .001));
    expect(read().pose.wristString, 1);
    await step(740);
    expect(read().light!.phase, closeTo(.75 / .76, .001));
    await step(20);
    expect(read().light, isNull);
    await tester.tap(find.byKey(const ValueKey('game-restart')));
    await tester.pump();
    expect(read().light, isNull);
    await step(760);
    expect(read().light!.phase, closeTo(.01 / .76, .001));
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('head and body survive returning to overview during playback',
      (tester) async {
    final instrument = (await tester.runAsync(loadGuitarView))!;
    addTearDown(instrument.dispose);
    final program = (await tester.runAsync(() =>
        ui.FragmentProgram.fromAsset('shaders/guitar_layers.frag')))!;
    final rear = program.fragmentShader(), front = program.fragmentShader();
    addTearDown(rear.dispose);
    addTearDown(front.dispose);
    // Render a close-up and reuse both shaders after a position shift.
    for (final (zoom, fret, vector) in [
      (1.0, 3, false), (.2, 12, false), (.2, 19, true),
    ]) {
      final pose = HandPose.at((position: fret, string: 4, finger: 1));
      final recorder = ui.PictureRecorder();
      HandPainter(pose, 1, fret.toDouble(), vector ? null : front,
          light: const (string: 4, finger: 1, phase: .32),
          rear: rear, instrument: instrument, zoom: zoom)
          .paint(Canvas(recorder), const Size(390, 270));
      final picture = recorder.endRecording();
      final pixels = (await tester.runAsync(() async {
        final image = await picture.toImage(390, 270);
        try {
          return await image.toByteData(format: ui.ImageByteFormat.rawRgba);
        } finally {
          image.dispose();
        }
      }))!;
      picture.dispose();
      // Look inside the frame as well as near its edge.
      for (final x in [4, 36, 355, 385]) {
        final offset = (20 * 390 + x) * 4;
        expect(pixels.getUint32(offset), 0x092920ff, reason: 'green at $zoom, x=$x');
      }
      if (zoom == 1) continue;
      // Count warm wood outside the playable neck.
      int wood(int x0, int y0, int w, int h) {
        var count = 0;
        for (var y = y0; y < y0 + h; y++) {
          for (var x = x0; x < x0 + w; x++) {
            final offset = (y * 390 + x) * 4;
            if (pixels.getUint8(offset) > pixels.getUint8(offset + 2) + 35) count++;
          }
        }
        return count;
      }
      expect(wood(28,110,46,22), greaterThan(150), reason: 'headstock');
      expect(wood(310,125,35,48), greaterThan(900), reason: 'body');
    }
  });

  testWidgets('the hand settles before the beat and keeps fast notes visible',
      (tester) async {
    const chart = SongChart(
      id: 'timing', title: 'Timing', artist: '', bpm: 120,
      notes: [
        ChartNote(0, Note(1, 1, 4), finger: 1),
        ChartNote(4, Note(2, 3, 4), finger: 3),
        ChartNote(8, Note(3, 2, 1), finger: 2),
        ChartNote(9, Note(4, 7, 4), finger: 1),
      ],
    );
    await tester.pumpWidget(MaterialApp(
      home: GameScreen(song: songs.first, chart: chart),
    ));
    await tester.tap(find.byKey(const ValueKey('game-start-preview')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 3100));

    int? fret() {
      final canvas = tester.widget<CustomPaint>(
        find.byKey(const ValueKey('finger-hand')),
      );
      final hand = canvas.painter! as HandPainter;
      return PlayerView(hand.pose, hand.follow).contact?.fret;
    }
    FrettingHand guide() => tester.widget<FrettingHand>(find.byType(FrettingHand));

    // At 8 ticks/s with a 6-tick count-in the second note lands at 1250 ms.
    await tester.pump(const Duration(milliseconds: 1000));
    expect(fret(), 1);
    await tester.pump(const Duration(milliseconds: 60));
    expect(guide().target.string, 2);
    expect(guide().duration.inMilliseconds, inInclusiveRange(134, 136));
    await tester.pump(const Duration(milliseconds: 70));
    expect(fret(), isNull);
    await tester.pump(const Duration(milliseconds: 75));
    expect(fret(), 3); // 1205 ms, still 45 ms before the note.
    await tester.pump(const Duration(milliseconds: 45));
    expect(fret(), 3);

    // Just 125 ms between the third and fourth notes. Keep the third
    // through its beat and allow only a short lead for the position shift.
    await tester.pump(const Duration(milliseconds: 410));
    await tester.pump(const Duration(milliseconds: 90));
    expect(fret(), 2);
    await tester.pump(const Duration(milliseconds: 65));
    expect(guide().duration.inMilliseconds, inInclusiveRange(40, 42));
    await tester.pump(const Duration(milliseconds: 50));
    expect(fret(), 7);
    await tester.pumpWidget(const SizedBox());
  });
}
