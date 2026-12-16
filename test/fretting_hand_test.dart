import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

void main() {
  test(
    'the pressing fingertip of the picture lands on its fret and string',
    () {
      for (var position = 1; position <= 12; position++) {
        for (var s = 1; s <= 6; s++) {
          for (var finger = 1; finger <= 4; finger++) {
            final pose = HandPose.at((
              position: position,
              string: s,
              finger: finger,
            ));
            final view = NeckView(pose.position, pose.position);
            final layers = handLayers(pose, view);
            expect(
              layers.fold<double>(0, (a, l) => a + l.opacity),
              closeTo(1, 1e-9),
            );
            for (final layer in layers) {
              final sprite = HandSprite.all[layer.sprite];
              expect(sprite.finger, finger);
              final rect = HandPainter.pictureRect(layer);
              final tip = rect.topLeft + sprite.contact * layer.scale;
              final target = HandPainter.onScreen(
                Offset(
                  view.contactX(finger - 1),
                  HandPainter.stringY(s.toDouble()),
                ),
              );
              expect((tip - target).distance, lessThan(1e-6));
            }
          }
        }
      }
    },
  );

  test(
    'ring and little finger reach the bass strings with the far picture',
    () {
      HandLayer only(int finger, int string) {
        final pose = HandPose.at((position: 1, string: string, finger: finger));
        return handLayers(pose, NeckView(1, 1)).single;
      }

      expect(HandSprite.all[only(3, 1).sprite].name, 'f3');
      expect(HandSprite.all[only(3, 6).sprite].name, 'f3_low');
      expect(HandSprite.all[only(4, 2).sprite].name, 'f4');
      expect(HandSprite.all[only(4, 5).sprite].name, 'f4_low');
      expect(HandSprite.all[only(1, 6).sprite].name, 'f1');
    },
  );

  test('an open string shows the resting hand without a lit finger', () {
    final pose = HandPose.at((position: 3, string: 2, finger: 0));
    final layers = handLayers(pose, NeckView(3, 3));
    expect(layers.single.press, 0);
    expect(layers.single.opacity, 1);
  });

  test('pictures cross-fade while the hand moves to another finger', () {
    final a = HandPose.at((position: 1, string: 1, finger: 1));
    final b = HandPose.at((position: 5, string: 4, finger: 2));
    final mid = HandPose.blend(a, b, .5);
    final layers = handLayers(mid, NeckView(mid.position, mid.position));
    expect(layers.length, 2);
    expect(layers.fold<double>(0, (a, l) => a + l.opacity), closeTo(1, 1e-9));
    expect(mid.pressure, [0, 0, 0, 0]);
  });

  test('open strings preserve the last position and release all fingers', () {
    final stops = handStops([
      (fret: 7, string: 3, finger: 2),
      (fret: 0, string: 1, finger: 0),
      (fret: 10, string: 4, finger: 2),
    ]);
    expect(stops.map((s) => s.position), [6, 6, 9]);
    expect(HandPose.at(stops[1]).pressure, [0, 0, 0, 0]);
    expect(HandPose.at(stops.last).pressure, [0, 1, 0, 0]);
  });

  test(
    'both outer fingers stay on screen during a shift in either direction',
    () {
      for (final follow in [1.0, 7.0, 19.0]) {
        for (var p = 1.0; p <= 22; p += .125) {
          final view = NeckView(p, follow);
          expect(view.contactX(0), lessThan(490));
          expect(view.contactX(3), greaterThan(30));
          for (var i = 0; i < 4; i++) {
            expect(
              view.contactX(i),
              inExclusiveRange(view.wire(p + i), view.wire(p + i - 1)),
            );
          }
        }
      }
    },
  );

  testWidgets('a shift interpolates then settles on the requested string', (
    tester,
  ) async {
    Future<void> draw(int position, int string) => tester.pumpWidget(
      MaterialApp(
        home: Center(
          child: SizedBox(
            width: 240,
            height: 153,
            child: FrettingHand(
              target: HandPose.at((
                position: position,
                string: string,
                finger: 3,
              )),
              duration: const Duration(milliseconds: 100),
              glow: 1,
            ),
          ),
        ),
      ),
    );
    HandPainter painter() =>
        tester
                .widget<CustomPaint>(find.byKey(const ValueKey('finger-hand')))
                .painter!
            as HandPainter;
    await draw(1, 6);
    await draw(8, 1);
    await tester.pump(const Duration(milliseconds: 50));
    expect(painter().pose.position, inExclusiveRange(1, 8));
    await tester.pump(const Duration(milliseconds: 60));
    expect(painter().pose.position, 8);
    expect(painter().follow, lessThan(8));
    await tester.pumpAndSettle();
    expect(painter().follow, 8);
    expect(painter().pose.string, 1);
  });
}
