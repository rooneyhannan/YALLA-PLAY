import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

void main() {
  double length(Joint a, Joint b) {
    final x = b.x-a.x, y = b.y-a.y, z = b.z-a.z;
    return math.sqrt(x*x+y*y+z*z);
  }

  double bend(Joint a, Joint b, Joint c) {
    final u = length(a,b), v = length(b,c), d = length(a,c);
    return math.acos(((d*d-u*u-v*v)/(2*u*v)).clamp(-1.0,1.0))*180/math.pi;
  }

  double projected(Joint a, Joint b) {
    final x = b.x - a.x;
    final y = (b.y-a.y)*math.cos(NeckView.elevation) +
        (b.z-a.z)*math.sin(NeckView.elevation);
    return math.sqrt(x*x+y*y);
  }

  HandRig check(HandPose pose, double follow) {
    final view = NeckView(pose.position, follow);
    final rig = HandRig(pose,view);
    expect(pose.pressure.where((p) => p > 0).length, lessThanOrEqualTo(1));
    for (var i = 0; i < 4; i++) {
      final f = rig.fingers[i];
      final (a,b,c) = HandRig.lengths[i];
      expect(length(f.root,f.pip),closeTo(a,1e-7));
      expect(length(f.pip,f.dip),closeTo(b,1e-7));
      expect(length(f.dip,f.pad),closeTo(c,1e-7));
      expect(projected(f.pip,f.dip), closeTo(b, 1e-7));
      final lift = 1-pose.pressure[i];
      expect(f.pad.z-.79*f.radius, inInclusiveRange(16*lift-1e-7,25*lift+1e-7));
      if (pose.pressure[i] == 1) {
        expect(rig.wrist.dx+f.pad.x,closeTo(view.contactX(i),1e-7));
        expect(rig.wrist.dy+f.pad.y,closeTo(HandPainter.stringY(pose.string),1e-7));
      }
    }
    return rig;
  }

  test('five frets on all strings keep each phalanx rigid and open the joints', () {
    for (var fret = 1; fret <= 5; fret++) {
      final finger = math.min(4,fret);
      var pip = 180.0, dip = 180.0;
      for (var s = 1; s <= 6; s++) {
        final stop = handStops([(fret: fret, string: s, finger: finger)]).single;
        final pose = HandPose.at(stop);
        final rig = check(pose,1);
        final f = rig.fingers[finger-1];
        final p = bend(f.root,f.pip,f.dip), d = bend(f.pip,f.dip,f.pad);
        expect(p,lessThan(pip));
        expect(d,lessThan(dip));
        pip = p;
        dip = d;
        if (s == 6) {
          expect(p,inExclusiveRange(3,18));
          expect(d,inExclusiveRange(3,18));
        }
      }
    }
  });

  test('visible outer links shorten towards the treble strings', () {
    for (var i = 0; i < 4; i++) {
      var lastBase = 0.0, lastTip = 0.0;
      for (var s = 1; s <= 6; s++) {
        final rig = check(HandPose.at((position: 1,string: s,finger: i+1)),1);
        final f = rig.fingers[i];
        final base = projected(f.root,f.pip) - 20;
        final middle = projected(f.pip,f.dip);
        final tip = projected(f.dip,f.pad) + .79*f.radius;
        expect(base,greaterThan(lastBase));
        expect(tip,greaterThan(lastTip));
        expect(tip,lessThan(middle));
        if (s == 6) {
          expect(base,closeTo(middle,.5));
        } else {
          expect(base,lessThan(middle));
        }
        lastBase = base;
        lastTip = tip;
      }
    }
  });

  test('the previous finger clears during the approach, never after landing', () {
    for (final string in [2,4,6]) {
      final grips=HandPose.sequence([
        (position:1,string:2,finger:1),
        (position:1,string:string,finger:3),
        (position:1,string:string,finger:4),
        (position:1,string:1,finger:0),
      ]);
      for (var i=1;i<grips.length;i++) {
        final a=grips[i-1], b=grips[i];
        final old=a.pressure.indexOf(1)+1;
        final during=HandPose.blend(a,b,.25);
        expect(during.contactDepth(old),inExclusiveRange(0,1));
        expect(HandPose.blend(a,b,.6).contactDepth(old),0);
        expect(b.contactDepth(old),0);
        expect(b.pressure.reduce((x,y)=>x+y), i==3 ? 0 : 1);
        for(final t in [.0,.25,.5,.75,1.0]) {
          check(HandPose.blend(a,b,t),1);
        }
      }
    }
  });

  test('overview slopes down 45 degrees and close framing is unchanged', () {
    final pose=HandPose.at((position:1,string:2,finger:2));
    for(final size in [const Size(390,370),const Size(520,360),const Size(380,180)]) {
      Offset axis(double x)=>PlayerView.tilt(Offset(x,166));
      var previous=0.0;
      for(final zoom in [1.7,1.0,.8,.55,.35,.2]) {
        final scene=PlayerView(pose,1,zoom:zoom);
        final camera=GuitarCamera(scene,size);
        expect(camera.angle,greaterThanOrEqualTo(previous));
        previous=camera.angle;
        if(zoom>=1) {
          expect(camera.angle,0);
          expect(camera.eye,scene.eye);
        } else if(zoom==.2) {
          final start=camera.project(axis(-400),size);
          final end=camera.project(axis(2020),size);
          expect((end-start).direction,closeTo(math.pi/4,1e-6));
          expect((Offset.zero & size).contains(start),true);
          expect((Offset.zero & size).contains(end),true);
        }
      }
    }
  });

  test('release before a shift, wide reach or reuse on another string', () {
    for (final targets in [
      [(position:5,string:3,finger:1),(position:7,string:3,finger:1)],
      [(position:5,string:3,finger:1),(position:7,string:3,finger:2)],
      [(position:1,string:6,finger:4),(position:1,string:1,finger:1)],
      [(position:1,string:1,finger:1),(position:1,string:5,finger:4)],
      [(position:1,string:3,finger:2),(position:1,string:4,finger:2)],
    ]) {
      final pair = HandPose.sequence(targets);
      expect(HandPose.blend(pair.first,pair.last,.5)
          .contactDepth(targets.first.finger),lessThan(.001));
      expect([for (var k=1; k<=4; k++) pair.last.contactDepth(k)],
          pair.last.pressure);
    }
  });

  test('repeated notes preserve the pad but do not accumulate older holds', () {
    final p = HandPose.sequence([
      for (final k in [1,3,3,1]) (position: 1, string: 2, finger: k),
    ]);
    expect(HandPose.blend(p[1],p[2],.5).contactDepth(3),1);
    expect(p[2].contactDepth(1),0);
    expect(p.last.contactDepth(3),0);
  });

  test('index returns after the higher fret without a residual hold', () {
    final poses = HandPose.sequence([
      for (final k in [1,3,1,0]) (position: 1, string: 2, finger: k),
    ]);
    expect(poses[1].pressure,[0,0,1,0]);
    expect(poses[2].pressure,[1,0,0,0]);
    for (final p in poses) {
      check(p,1);
    }
    final left = check(poses[1],1), right = check(poses[0],1);
    expect(left.fingers[1].pad.x,lessThan(right.fingers[1].pad.x));
  });

  test('crossing six strings lifts clear even during an interrupted shift', () {
    for (var i = 1; i <= 4; i++) {
      final a = HandPose.at((position: 1, string: 1, finger: i));
      final b = HandPose.at((position: 11, string: 6, finger: i));
      final c = HandPose.at((position: 3, string: 3, finger: 5-i));
      final mid = HandPose.blend(a,b,.5);
      expect(mid.pressure,[0,0,0,0]);
      expect(HandPose.blend(mid,c,0),same(mid));
      for (var step = 0; step <= 16; step++) {
        final moving = HandPose.blend(a,b,step/16);
        check(moving,1);
        check(HandPose.blend(moving,c,.35),11);
      }
    }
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

  test('little finger gradually reveals its base on strings 4, 5 and 6', () {
    double span(PlayerDigit f) => (f.pad-f.dip).distance+(f.dip-f.pip).distance;
    double previous = 0;
    for (var string = 1; string <= 6; string++) {
      PlayerView show(int finger) => PlayerView(
          HandPose.at((position:1,string:string,finger:finger)),1);
      final active = show(4), relaxed = show(3);
      final pinky = active.fingers[3];
      expect(span(pinky)/span(active.fingers[1]), inExclusiveRange(.51,.55));
      expect(span(pinky), closeTo(span(relaxed.fingers[3]),1e-6));
      expect(relaxed.pinkyBase, relaxed.fingers[3].pip);
      final visible = (pinky.pip-active.pinkyBase).distance;
      if (string <= 3) {
        expect(visible,0);
      } else if (string == 4) {
        expect(visible,inExclusiveRange(7,11));
      } else {
        expect(visible,greaterThan(previous+10));
      }
      if (string == 6) {
        expect(visible,closeTo(37.17,.1));
      }
      previous = visible;
    }
    final pair = HandPose.sequence([
      (position:1,string:6,finger:4), (position:1,string:3,finger:3),
    ]);
    final a = PlayerView(pair.first,1), b = PlayerView(pair.last,1);
    final relaxed = PlayerView(HandPose.at((position:1,string:3,finger:3)),1);
    expect(b.pinkyBase,relaxed.pinkyBase);
    expect(b.fingers[3].pad,relaxed.fingers[3].pad);
    final mid = PlayerView(HandPose.blend(pair.first,pair.last,.5),1);
    expect(mid.fingers[3].pad.dy,inExclusiveRange(b.fingers[3].pad.dy,a.fingers[3].pad.dy));
    expect(b.fingers[3].pressure,0);
  });

  test('player sees the high E beyond the bass E and the index on the left', () {
    for (var fret=1; fret<=5; fret++) {
      final i=math.min(fret,4)-1;
      for (var string=1; string<=6; string++) {
        final pose=HandPose.at((position:fret-i, string:string, finger:i+1));
        final s=PlayerView(pose,1);
        final pad=s.fingers[i];
        final hit=s.contact!;
        expect(hit.fret,fret);
        expect(hit.point.dy-.091*(hit.point.dx-260),closeTo(s.contactY,1e-6));
        expect((hit.point-PlayerView.tilt(pad.pad)).distance,lessThan(.72*pad.radius));
        final pinky=s.fingers[3], ring=s.fingers[2];
        expect(pinky.pad.dx-ring.pad.dx,inExclusiveRange(34,41));
        double span(PlayerDigit f) => (f.pad-f.dip).distance+(f.dip-f.pip).distance;
        expect(span(pinky),lessThan(.8*span(ring)));
        expect(s.contactY, 132+13.6*(string-1));
        expect(s.contactY-pad.pad.dy,closeTo(.48*pad.radius,1e-6));
        double wire(int n)=>PlayerView.screenX(
            s.origin+510-s.view.wire(n.toDouble()),s.contactY);
        expect(pad.pad.dx,inExclusiveRange(wire(fret-1),wire(fret)));
        for(var j=0;j<4;j++) {
          final f=s.fingers[j];
          expect(f.pressure,j==i?1.0:0.0);
          expect(f.pip.dy,lessThan(f.dip.dy));
          expect(f.dip.dy,lessThan(f.pad.dy));
          if(j>0) expect(f.pad.dx,greaterThan(s.fingers[j-1].pad.dx));
        }
      }
    }
  });

  test('fret numbers follow both wires throughout a camera change', () {
    for (final position in [1, 2, 5, 9, 12, 16]) {
      for (final offset in [-1.0, -.5, .0, .35, 1.1]) {
        final pose = HandPose.at((position: position, string: 3, finger: 4));
        final s = PlayerView(pose, position + offset);
        final labels = s.labels.toList();
        expect(labels.map((label) => label.fret), contains(position + 3));
        if (position == 1 && offset == 0) {
          expect(labels.map((e) => e.fret), orderedEquals([1, 2, 3, 4, 5, 6, 7]));
        }
        double x(int fret) => PlayerView.screenX(
            s.origin + 510 - s.view.wire(fret.toDouble()), 223);
        for (final entry in labels) {
          final middle = (x(entry.fret - 1) + x(entry.fret)) / 2;
          expect(entry.center.dx, closeTo(middle, 1e-6));
          expect(entry.center.dy, closeTo(239 + .091 * (middle - 260), 1e-6));
        }
      }
    }
  });

  test('the marker disappears during a release and on open strings', () {
    final a=HandPose.at((position:1,string:1,finger:4));
    final b=HandPose.at((position:9,string:6,finger:2));
    final open=HandPose.at((position:9,string:6,finger:0));
    for(final follow in [1.0,4.0,9.0]) {
      expect(PlayerView(open,follow).contact,isNull);
      for(final u in [.12,.5,.75,.98]) {
        expect(PlayerView(HandPose.blend(a,b,u),follow).contact,isNull);
      }
      expect(PlayerView(b,follow).contact!.fret,10);
    }
  });

  test('zoom keeps the active fret and its marker visible during shifts', () {
    for (final zoom in [.2,.25,.3,.35,.4,.51,.65,.82,1.0,1.36,1.7]) {
      for (var fret=1; fret<=24; fret++) {
        for (final finger in {1, math.min(4,fret)}) {
          final position = fret-finger+1;
          for (final delta in [-3.0,3.0]) {
            final pose = HandPose.at((position:position,string:6,finger:finger));
            final scene = PlayerView(pose,position+delta,zoom:zoom);
            final point = scene.project(scene.contact!.point);
            expect(point.dx,inExclusiveRange(12,508));
            expect(point.dy,inExclusiveRange(12,348));
            expect(scene.labels.map((e)=>e.fret),contains(fret));
            if (zoom == PlayerView.minZoom) {
              expect(scene.view.camera,1);
              for (final n in [0.0,24.0]) {
                final x=scene.origin+510-scene.view.wire(n);
                for (final y in [126.0,223.0]) {
                  final wire=PlayerView.tilt(Offset(PlayerView.screenX(x,y,PlayerView.perspective(zoom)),y));
                  expect(scene.viewport.contains(wire),isTrue);
                }
              }
            }
          }
        }
      }
    }
  });

  testWidgets('the bundled player view has the calibrated aspect ratio', (tester) async {
    final image = (await tester.runAsync(loadGuitarView))!;
    addTearDown(image.dispose);
    expect(image.width * 7, image.height * 16);
  });

  test('wire inclination changes across the player view and blends at overview', () {
    double lean(double x, double zoom) {
      final depth = PlayerView.perspective(zoom);
      return PlayerView.screenX(x, 200, depth) - PlayerView.screenX(x, 132, depth);
    }
    for (final zoom in [.5, 1.0, 1.7]) {
      expect(lean(90, zoom), lessThan(-25));
      expect(lean(502, zoom), closeTo(0, .02));
      expect(lean(900, zoom), greaterThan(25));
    }
    expect(lean(90, .2), closeTo(lean(900, .2), 1e-6));
    expect(lean(90, .35), closeTo((lean(90, .2) + lean(90, .5)) / 2, 1e-6));
  });

  test('six straight string runs meet the saddle and all 24 fret contacts', () {
    for (final zoom in [.2, .5, 1.0, 1.7]) {
      for (var fret = 1; fret <= 24; fret++) {
        final finger = math.min(fret, 4);
        final position = fret - finger + 1;
        for (var string = 1; string <= 6; string++) {
          final pose = HandPose.at((
            position: position, string: string, finger: finger,
          ));
          final scene = PlayerView(pose, position.toDouble(), zoom: zoom);
          final layout = StringLayout(scene);
          final row = scene.contactY;
          final start = layout.board(layout.nut, row);
          final end = PlayerView.tilt(Offset(
            layout.world(StringLayout.scaleLength), layout.centerY + layout.heightScale * (string - 3.5) * 24,
          ));
          final hit = layout.marker(scene.contact!.point, row);
          final fraction = (hit.dx - start.dx) / (end.dx - start.dx);
          expect(fraction, inExclusiveRange(0, 1));
          expect(hit.dy, closeTo(start.dy + fraction * (end.dy - start.dy), 1e-6));
          expect(start.dx, closeTo(layout.nut + layout.nutSlope * (row - 166), 1e-6));
          expect(start.dy - .091 * (start.dx - 260),
              closeTo(layout.centerY + layout.heightScale * (string - 3.5) * 14.94, 1e-6));
          final index = finger - 1;
          final pad = layout.finger(scene.fingers[index], string.toDouble(), index);
          expect((PlayerView.tilt(pad.pad) - hit).distance, lessThan(pad.radius));
          expect(scene.viewport.contains(hit), isTrue);
        }
      }
    }
  });

  test('index and ring are a little shorter than the middle finger', () {
    for (var string = 1; string <= 6; string++) {
      final fingers = PlayerView(HandPose.at(
          (position:1,string:string,finger:2)),1).fingers;
      double span(int i) {
        final d = fingers[i];
        return (d.pad-d.dip).distance+(d.dip-d.pip).distance;
      }
      for (final i in [0,2]) {
        expect(span(i)/span(1),inExclusiveRange(.86,.95));
        expect(span(i),greaterThan(span(3)));
      }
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
