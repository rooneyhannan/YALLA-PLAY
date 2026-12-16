import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

void main() {
  test('elevated view keeps contact inside the pad and above the next string', () {
    final view = NeckView(5, 5);
    for (var i = 0; i < 4; i++) {
      final radius = [24.5, 25.5, 24.0, 20.5][i];
      for (var s = 1; s <= 6; s++) {
        final pose = HandPose.at((position: 5, string: s, finger: i + 1));
        final target = pose.fingertip(i, view);
        final pad = NeckView.padCenter(target, radius, 0);
        final crown = pad.dy - .79 * radius / math.cos(NeckView.elevation);
        final dip = NeckView.distalJoint(target, radius, 1, 0);
        final projected = (dip.dy - pad.dy) * math.cos(NeckView.elevation);
        expect(projected, greaterThan(radius));
        expect(dip.dx, target.dx);
        expect(NeckView.project(target, 0), target);
        expect(pad.dx, view.contactX(i));
        expect(target.dy, HandPainter.stringY(s.toDouble()));
        expect(target.dy - crown, inExclusiveRange(8, 13));
        expect(pad.dy, greaterThan(target.dy));
        expect(pose.contactLight(i), 1);
      }
    }
  });

  test('the fingertip turns away from the raised joint during a lift', () {
    const target = Offset(221, 110);
    final vertical = math.cos(NeckView.elevation);
    for (final r in [20.5, 24.0, 24.5, 25.5]) {
      for (final lateral in [-3.0, 0.0, 6.0]) {
        var previous = 0.0;
        for (final down in [0.0, .25, .50, .75, 1.0]) {
          final pad = NeckView.padCenter(target, r, (1 - down) * 21);
          final dip = NeckView.distalJoint(target, r, down, lateral);
          final k = NeckView.foreshortening(r, down, lateral);
          final shaft = Offset(dip.dx - pad.dx, (dip.dy - pad.dy) * vertical);
          expect(shaft.dy, greaterThan(0));
          expect(k, inExclusiveRange(.45, .60));
          expect(k, greaterThan(previous));
          previous = k;
          final pitch = math.sqrt(1 - k*k);
          final center = .57 * shaft.distance - .76 * r * pitch;
          final half = .555 * r * k;
          expect(center - half, greaterThan(-.79 * r));
          expect(center + half, lessThan(shaft.distance - .21 * r));
          if (down == 1) {
            expect((pad.dy - target.dy) * vertical + center - half,
                greaterThan(0));
          }
        }
      }
    }
  });

  test('only an active contact lights, including holds and string crossings', () {
    final poses = HandPose.sequence([
      for (final k in [1, 3, 1, 0]) (position: 1, string: 2, finger: k),
    ]);
    List<double> lights(HandPose p) => List<double>.generate(4, p.contactLight);
    expect(lights(poses.first.prepare(poses[1])), [1, 0, 0, 0]);
    expect(lights(poses[1]), [0, 0, 1, 0]);
    expect(lights(poses.last), [0, 0, 0, 0]);
    final other = HandPose.at((position: 1, finger: 1, string: 6));
    expect(lights(HandPose.blend(poses.first, other, .5)), [0, 0, 0, 0]);
    for (final t in [.1, .3, .5, .7, .9]) {
      final mid = HandPose.blend(poses.first, poses[1], t);
      expect(lights(mid).where((w) => w > 0).length, lessThanOrEqualTo(1));
    }
  });

  test('1-3-1 anchors the index while the ring and pinky curl', () {
    final poses = HandPose.sequence([
      for (final k in [1,3,1]) (position: 1, string: 2, finger: k),
    ]);
    final view = NeckView(1,1);
    expect(poses[1].pressure, [0,0,1,0]);
    expect(poses[1].contacts.map((c) => c.down), [1,0,1,0]);
    expect(poses[2].contacts.map((c) => c.down), [1,0,0,0]);
    for (var j = 0; j < 2; j++) {
      for (final t in [0.0, .25, .5, .75, 1.0]) {
        final p = HandPose.blend(poses[j], poses[j+1], t);
        expect(p.fingertip(0, view), poses.first.fingertip(0, view));
      }
    }
    expect(poses[1].fingertip(3, view).dy,
        greaterThan(poses.first.fingertip(3, view).dy));
    expect(poses.last.fingertip(3, view), poses.first.fingertip(3, view));
    expect(poses[1].fingertip(2,view), Offset(view.contactX(2), HandPainter.stringY(2)));
  });

  test('a nearby string keeps its own anchor, open only clears its string', () {
    final poses = HandPose.sequence([
      (position: 3, string: 3, finger: 1),
      (position: 3, string: 2, finger: 3),
      (position: 3, string: 2, finger: 0),
      (position: 3, string: 3, finger: 1),
    ]);
    final view = NeckView(3,3);
    for (final p in poses) {
      expect(p.fingertip(0, view), Offset(view.contactX(0), HandPainter.stringY(3)));
    }
    expect(poses[2].contacts.map((c) => c.down), [1,0,0,0]);
    expect(poses[2].pressure, [0,0,0,0]);
  });

  test('unused fingers relax and a break cancels even a useful hold', () {
    final stops = [
      for (final k in [1, 3, 1]) (position: 1, string: 2, finger: k),
    ];
    for (final poses in [
      HandPose.sequence(stops.take(2)),
      HandPose.sequence(stops, breaks: {2}),
    ]) {
      expect(poses[1].contacts.map((c) => c.down), [0,0,1,0]);
      final mid = HandPose.blend(poses[0], poses[1], .5);
      expect(mid.contacts[0].down, 0);
      expect(mid.contacts[0].tip, isNot(poses[1].contacts[0].tip));
      expect(HandPose.blend(mid, poses[0], 0), same(mid));
    }
  });

  test('only an available next finger gets ready without lighting up', () {
    final poses = HandPose.sequence([
      (position: 1, string: 2, finger: 1),
      (position: 1, string: 2, finger: 3),
      (position: 1, string: 2, finger: 1),
    ]);
    final a = poses.first, b = poses[1];
    final ready = a.prepare(b);
    for (final i in [0, 1, 3]) {
      expect(ready.contacts[i], a.contacts[i]);
    }
    expect(ready.contacts[2].down, 0);
    expect(ready.pressure, a.pressure);
    expect(ready.string, a.string);
    final target = b.contacts[2].tip;
    final distance = (a.contacts[2].tip - target).distance;
    expect((ready.contacts[2].tip - target).distance,
        inExclusiveRange(0, distance));
    expect(b.prepare(poses.last), same(b));
    for (final stop in [
      (position: 1, string: 2, finger: 0),
      (position: 7, string: 2, finger: 3),
      (position: 1, string: 6, finger: 4),
    ]) {
      expect(a.prepare(HandPose.at(stop)), same(a));
    }
  });

  test('rest follows the string group and a crossing lifts clear', () {
    final a = HandPose.at((position: 1, string: 1, finger: 3));
    final b = HandPose.at((position: 1, string: 6, finger: 3));
    expect(a.contacts[0].tip.dy, greaterThan(b.contacts[0].tip.dy));
    expect(a.contacts[3].tip.dy, greaterThan(a.contacts[0].tip.dy));
    final mid = HandPose.blend(a, b, .5);
    expect(mid.contacts[2].down, 0);
    expect(mid.contacts[2].tip.dy,
        greaterThan((a.contacts[2].tip.dy + b.contacts[2].tip.dy) / 2));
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
