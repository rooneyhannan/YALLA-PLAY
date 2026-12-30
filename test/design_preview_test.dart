import 'demo_chart.dart';
import 'start_song.dart';
import 'dart:ui' as ui;
import 'test_fonts.dart';
import 'package:yalla_play/core/models/song.dart';
import 'package:yalla_play/features/game/presentation/game_screen.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/main.dart';
import 'package:yalla_play/features/home/presentation/main_screen.dart';

// Opt-in visual exports for reviewing the supplied Stitch design at two sizes.
// These are review images, not automatically accepted regression baselines.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadDesignFonts);
  const capture = bool.fromEnvironment('CAPTURE_PREVIEWS');
  testWidgets('Export the hand during a position shift', skip: !capture, (
    tester,
  ) async {
    final program = await tester.runAsync(
      () => ui.FragmentProgram.fromAsset('shaders/guitar_layers.frag'),
    );
    final instrument = (await tester.runAsync(loadGuitarView))!;
    addTearDown(instrument.dispose);
    final skin = program!.fragmentShader();
    final rear = program.fragmentShader();
    addTearDown(rear.dispose);
    addTearDown(skin.dispose);
    final poses = HandPose.sequence([
      for (final k in [1, 3, 1]) (position: 1, finger: k, string: 2),
    ]);
    final overlap = HandPose.sequence([
      for (final k in [1, 3, 4]) (position: 1, finger: k, string: 2),
    ]);
    final cross = HandPose.sequence([
      (position: 1, finger: 3, string: 4),
      (position: 1, finger: 1, string: 2),
    ]);
    final melody = HandPose.sequence([
      (position: 1, finger: 1, string: 3),
      (position: 1, finger: 3, string: 2),
      (position: 1, finger: 0, string: 6),
      (position: 1, finger: 0, string: 1),
    ]);
    for (final (name, camera, pose) in [
      ('angle-close', 3.0, HandPose.at((position: 3, string: 2, finger: 2))),
      ('angle-wide', 3.0, HandPose.at((position: 3, string: 2, finger: 2))),
      ('angle-nut', 1.0, HandPose.at((position: 1, string: 2, finger: 2))),
      ('angle-high', 12.0, HandPose.at((position: 12, string: 4, finger: 2))),
      ('zoom-out', 1.0, overlap.last),
      ('zoom-in', 1.0, overlap.last),
      ('zoom-high', 18.0, HandPose.at((position: 21, string: 6, finger: 4))),
      ('hold-34', 1.0, overlap.last),
      ('hold-cross', 1.0, cross.last),
      ('hold-down', 1.0, poses.last),
      ('hold-up', 1.0, HandPose.blend(overlap[1], overlap.last, .2, release: .35)),
      ('1-1-1', 1.0, poses.first),
      for (var fret = 1; fret <= 5; fret++)
        for (var string = 1; string <= 6; string++)
          (
            'f$fret-s$string',
            1.0,
            HandPose.at((
              position: fret == 5 ? 2 : 1,
              finger: fret == 5 ? 4 : fret,
              string: string,
            )),
          ),
      ('1-1-3', 1.0, poses[1]),
      ('release', 1.0, HandPose.blend(poses[1], poses.last, .5)),
      // Compare all four fingertip and string tints on the same wire.
      for (var finger = 1; finger <= 4; finger++)
        ('pulse-finger-$finger', 1.0,
          HandPose.at((position: 1, finger: finger, string: 3))),
      ('pulse-fretted', 1.0, melody[1]),
      ('pulse-onset', 1.0, melody[2]),
      ('pulse-bass', 1.0, melody[2]),
      ('pulse-dim', 1.0, melody[2]),
      ('after-pulse', 1.0, melody[2]),
      ('pulse-treble', 1.0, melody[3]),
      ('pulse-vector', 1.0, melody[2]),
      ('pulse-wide', 1.0, melody[2]),
      ('open', 1.0, HandPose.at((position: 1, finger: 0, string: 2))),
      ('vector', 1.0, poses[1]),
      ('index-treble', 1.0, HandPose.at((position: 1, finger: 1, string: 1))),
      ('middle-bass', 4.0, HandPose.at((position: 4, finger: 2, string: 6))),
      ('7-5-4', 5.0, HandPose.at((position: 7, finger: 4, string: 4))),
      ('7-7-3', 7.0, HandPose.at((position: 7, finger: 3, string: 5))),
    ]) {
      const key = ValueKey('hand-preview');
      await tester.pumpWidget(
        Center(
          child: RepaintBoundary(
            key: key,
            child: CustomPaint(
              size: const Size(780, 540),
              painter: HandPainter(
                pose,
                1,
                camera,
                name.endsWith('vector') ? null : skin,
                light: name.startsWith('pulse-') ? (
                  string: pose.string.round(),
                  finger: pose.pressure.indexOf(1) + 1,
                  phase: switch (name) {
                    'pulse-onset' => 0.0,
                    'pulse-dim' => .78,
                    _ => .083 / stringPulseSeconds,
                  },
                ) : null,
                instrument: instrument,
                rear: rear,
                zoom: name == 'zoom-in'
                    ? PlayerView.maxZoom
                    : name == 'angle-wide'
                    ? .5
                    : name == 'angle-nut'
                    ? .34
                    : name.startsWith('zoom-') || name == 'pulse-wide'
                    ? PlayerView.minZoom
                    : 1,
              ),
            ),
          ),
        ),
      );
      await expectLater(
        find.byKey(key),
        matchesGoldenFile('previews/hand-$name.png'),
      );
    }
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('Export bent notes', skip: !capture, (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        debugShowCheckedModeBanner: false,
        home: GameScreen(song: songs.first, chart: bendChart),
      ),
    );
    await startSong(tester);
    await tester.pump(const Duration(milliseconds: 3100));
    await tester.pump(const Duration(milliseconds: 500));
    await expectLater(
      find.byType(MaterialApp),
      matchesGoldenFile('previews/bends.png'),
    );
    await tester.pumpWidget(const SizedBox());
  });

  for (final device in [
    ('mobile', const Size(390, 844)),
    ('desktop', const Size(1440, 900)),
  ]) {
    testWidgets('Export ${device.$1} design previews', skip: !capture, (
      tester,
    ) async {
      tester.view.physicalSize = device.$2;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(const YallaGuitarApp());
      await tester.pumpAndSettle();
      final context = tester.element(find.byType(MainScreen));
      await tester.runAsync(() async {
        for (final name in [
          's1_1',
          's1_2',
          's1_3',
          's1_4',
          's1_5',
          's1_6',
          's1_7',
          's2_2',
          's3_1',
          's3_2',
          's3_3',
          's3_4',
        ]) {
          await precacheImage(AssetImage('assets/design/$name.png'), context);
        }
      });
      for (final tab in [0, 2, 3]) {
        await tester.tap(find.byKey(ValueKey('nav-$tab')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await expectLater(
          find.byType(MainScreen),
          matchesGoldenFile('previews/${device.$1}-$tab.png'),
        );
        if (device.$1 == 'mobile' && (tab == 0 || tab == 2)) {
          final scroll = find.byKey(
            PageStorageKey(tab == 0 ? 'dashboard' : 'songs'),
          );
          await tester.drag(scroll, const Offset(0, -620));
          await tester.pumpAndSettle();
          await expectLater(
            find.byType(MainScreen),
            matchesGoldenFile('previews/mobile-$tab-details.png'),
          );
          if (tab == 2) {
            await tester.drag(scroll, const Offset(0, -620));
            await tester.pumpAndSettle();
            await expectLater(
              find.byType(MainScreen),
              matchesGoldenFile('previews/mobile-$tab-artists.png'),
            );
          }
          await tester.drag(scroll, const Offset(0, 2500));
          await tester.pumpAndSettle();
        }
      }
      await tester.tap(find.byKey(const ValueKey('nav-0')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('daily-start')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 500));
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('previews/${device.$1}-game.png'),
      );
      if (device.$1 == 'mobile') {
        await tapStep(tester, 'game-start-preview');
        await expectLater(find.byType(MaterialApp), matchesGoldenFile('previews/headphones.png'));
        await tapStep(tester, 'intro-next');
        await expectLater(find.byType(MaterialApp), matchesGoldenFile('previews/ball-guide.png'));
        await tapStep(tester, 'intro-start');
        await tester.pump(const Duration(milliseconds: 3100));
        await tester.pump(const Duration(milliseconds: 900));
        await tester.pump(const Duration(milliseconds: 200));
        // A fake pump advances the song clock, but image decoding and
        // shader loading need real event-loop turns. Hold the song still.
        HandPainter hand() =>
            tester
                    .widget<CustomPaint>(
                      find.byKey(const ValueKey('finger-hand')),
                    )
                    .painter!
                as HandPainter;
        for (var attempt = 0; attempt < 150; attempt++) {
          if (hand().instrument != null && hand().shader != null) break;
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 25)),
          );
          await tester.pump();
        }
        expect(hand().instrument, isNotNull);
        expect(hand().shader, isNotNull);
        for (final size in [const Size(390, 844), const Size(486, 878)]) {
          tester.view.physicalSize = size;
          await tester.pump();
          expect(hand().instrument, isNotNull);
          await expectLater(
            find.byType(MaterialApp),
            matchesGoldenFile('previews/portrait-${size.width.round()}.png'),
          );
        }
      }
      await tester.pumpWidget(const SizedBox());
    });
  }
}
