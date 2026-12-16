import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

void main() {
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

  test('both outer fingers stay on screen during a shift in either direction', () {
    for (final follow in [1.0, 7.0, 19.0]) {
      for (var p = 1.0; p <= 22; p += .125) {
        final view = NeckView(p, follow);
        expect(view.contactX(0), lessThan(490));
        expect(view.contactX(3), greaterThan(30));
        for (var i = 0; i < 4; i++) {
          expect(view.contactX(i), inExclusiveRange(view.wire(p+i), view.wire(p+i-1)));
        }
      }
    }
    final atRest = NeckView(7, 7).center;
    expect(NeckView(7, 4).center, lessThan(atRest - 60));
    expect(NeckView(7, 10).center, greaterThan(atRest + 60));
  });

  test('joint maintains both link lengths', () {
    const root = (x: 210.0, y: 235.0, z: 8.0);
    const tip = (x: 180.0, y: 53.0, z: 0.0);
    final j = knuckle(root, tip, 103, -.2);
    for (final p in [root, tip]) {
      final dx = j.x - p.x, dy = j.y - p.y, dz = j.z - p.z;
      expect(math.sqrt(dx * dx + dy * dy + dz * dz), closeTo(103, .001));
    }
  });

  testWidgets('a shift interpolates then settles on the requested string', (tester) async {
    Future<void> draw(int position, int string) => tester.pumpWidget(
      MaterialApp(home: Center(child: SizedBox(
        width: 240, height: 153,
        child: FrettingHand(
          target: HandPose.at((position: position, string: string, finger: 3)),
          duration: const Duration(milliseconds: 100), glow: 1,
        ),
      ))),
    );
    HandPose read() => (tester.widget<CustomPaint>(
      find.byKey(const ValueKey('finger-hand')),
    ).painter! as HandPainter).pose;
    await draw(1, 6);
    await draw(8, 1);
    await tester.pump(const Duration(milliseconds: 50));
    expect(read().position, inExclusiveRange(1, 8));
    await tester.pump(const Duration(milliseconds: 60));
    final moving = tester.widget<CustomPaint>(
      find.byKey(const ValueKey('finger-hand'))).painter! as HandPainter;
    expect(moving.pose.position, 8);
    expect(moving.follow, lessThan(8));
    await tester.pumpAndSettle();
    final still = tester.widget<CustomPaint>(
      find.byKey(const ValueKey('finger-hand'))).painter! as HandPainter;
    expect(still.follow, 8);
    expect(read().position, 8);
    expect(read().string, 1);
  });
}
