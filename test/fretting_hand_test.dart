import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

void main() {
  test('1-3-1 keeps the index planted and leaves the other fingers still', () {
    final poses = HandPose.sequence([
      for (final k in [1,3,1]) (position: 1, string: 2, finger: k),
    ]);
    final view = NeckView(1,1);
    expect(poses[1].pressure, [0,0,1,0]);
    expect(poses[1].contacts.map((c) => c.down), [1,0,1,0]);
    expect(poses[2].contacts.map((c) => c.down), [1,0,0,0]);
    for (final i in [0,1,3]) {
      for (var j = 0; j < 2; j++) {
        for (final t in [0.0, .25, .5, .75, 1.0]) {
          final p = HandPose.blend(poses[j], poses[j+1], t);
          expect(p.fingertip(i, view), poses.first.fingertip(i, view));
        }
      }
    }
    expect(poses[1].fingertip(2,view), Offset(view.contactX(2), HandPainter.stringY(2)));
  });

  test('a nearby string keeps its own anchor, open only clears its string', () {
    final poses = HandPose.sequence([
      (position: 3, string: 3, finger: 1),
      (position: 3, string: 2, finger: 3),
      (position: 3, string: 2, finger: 0),
    ]);
    final view = NeckView(3,3);
    for (final p in poses) {
      expect(p.fingertip(0, view), Offset(view.contactX(0), HandPainter.stringY(3)));
    }
    expect(poses.last.contacts.map((c) => c.down), [1,0,0,0]);
    expect(poses.last.pressure, [0,0,0,0]);
  });

  test('release the pinky before reaching across the neck and reset on shift', () {
    final poses = HandPose.sequence([
      (position: 1, string: 6, finger: 4),
      (position: 1, string: 1, finger: 1),
      (position: 6, string: 1, finger: 3),
    ]);
    expect(HandPose.blend(poses.first, poses[1], .5).contacts[3].down, 0);
    expect(poses[1].contacts.map((c) => c.down), [1,0,0,0]);
    expect(poses[2].contacts.map((c) => c.down), [0,0,1,0]);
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
