import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

/// One color per finger of the fretting hand, 0 = open string, 1 = index
/// … 4 = pinky. Green, yellow and red are left for the verdicts.
const fingerColors = <Color>[
  Color(0xFF9AA0A6),
  Color(0xFF4F8BFF),
  Color(0xFF3ED8E8),
  Color(0xFFA27BFF),
  Color(0xFFE860C0),
];

const fingerNames = ['وتر مفتوح', 'السبابة', 'الوسطى', 'البنصر', 'الخنصر'];

/// One stop per note. The capo-side edge is on the right, facing the player.
typedef HandStop = ({int position, int string, int finger});

List<HandStop> handStops(Iterable<({int fret, int string, int finger})> tab) {
  var position = 1;
  final result = <HandStop>[];
  for (final n in tab) {
    final finger = n.fret == 0 ? 0 : math.max(1, math.min(n.fret, n.finger));
    if (finger > 0) position = n.fret - finger + 1;
    result.add((position: position, string: n.string, finger: finger));
  }
  return result;
}

/// Offset from the finger's fret in X and absolute neck coordinate in Y.
/// Keeping the projected tip independent of pressure also lets an interrupted
/// release resume from its actual position rather than snapping to rest.
typedef Contact = ({Offset tip, double down});

class HandPose {
  final double position;
  final double string;
  final List<double> pressure; // Only the sounding finger lights up.
  final List<Contact> contacts;
  const HandPose._(this.position, this.string, this.pressure, this.contacts);

  factory HandPose.at(HandStop stop) => sequence([stop]).single;

  // A loose arch follows the string group, not every fret change. The
  // little finger folds inward farthest, especially beside a bent ring.
  static Offset _rest(int i, HandStop stop) {
    final across = (3.5 - stop.string) * 12.0;
    final active = stop.finger - 1;
    final neighbor = active >= 0 && (active - i).abs() == 1;
    final curl = neighbor ? const [2.0, 4.0, 6.0, 12.0][i] : 0.0;
    final inward = const [-10.0, -4.0, 4.0, 14.0][i];
    return Offset(
      inward + (i < 2 ? -.2 : .3) * curl,
      const [113.0, 110.0, 121.0, 150.0][i] + across + curl,
    );
  }

  /// Keep an anchor only if that exact note returns within two steps,
  /// and every intervening grip can still be played. Breaks are indexed
  /// by the note AFTER the gap. Seeking yields the same grip as playback.
  static List<HandPose> sequence(Iterable<HandStop> stops,
      {Set<int> breaks = const <int>{}}) {
    final notes = stops.toList(growable: false);
    final held = List<int>.filled(4, 0);
    final poses = <HandPose>[];

    bool canKeep(int index, int finger, int string) {
      final current = notes[index];
      if (breaks.contains(index) || notes[index - 1].position != current.position) {
        return false;
      }
      for (var j = index; j <= index + 2 && j < notes.length; j++) {
        final n = notes[j];
        if (breaks.contains(j) || n.position != current.position) return false;
        if (n.finger == finger) return n.string == string;
        final gap = (string - n.string).abs();
        if (gap == 0 && finger > n.finger) return false;
        if (gap > 2 || (gap == 2 && n.finger != 0 &&
            (finger - n.finger).abs() == 3)) {
          return false;
        }
      }
      return false;
    }

    for (var index = 0; index < notes.length; index++) {
      final stop = notes[index];
      for (var i = 0; i < 4; i++) {
        if (stop.finger == i + 1) {
          held[i] = stop.string;
        } else if (held[i] != 0 && !canKeep(index, i + 1, held[i])) {
          held[i] = 0;
        }
      }
      poses.add(HandPose._(
        stop.position.toDouble(), stop.string.toDouble(),
        [for (var i = 1; i <= 4; i++) i == stop.finger ? 1.0 : 0.0],
        [
          for (var i = 0; i < 4; i++)
            if (held[i] == 0)
              (tip: _rest(i, stop), down: 0.0)
            else
              (tip: Offset(0, HandPainter.stringY(held[i].toDouble())), down: 1.0),
        ],
      ));
    }
    return poses;
  }

  /// Only a free finger may approach the next note. Keep the current
  /// string, light and physical contacts intact until the note changes.
  HandPose prepare(HandPose next) {
    final i = next.pressure.indexOf(1.0);
    if (i < 0 || next.position != position || contacts[i].down > 0 ||
        (next.string - string).abs() > 2) {
      return this;
    }
    final ready = List<Contact>.of(contacts);
    ready[i] = (
      tip: Offset.lerp(contacts[i].tip, next.contacts[i].tip, .55)!,
      down: 0.0,
    );
    return HandPose._(position, string, pressure, ready);
  }

  static HandPose blend(HandPose a, HandPose b, double t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    double mix(double x, double y) => x + (y - x) * t;
    Contact move(int i) {
      final from = a.contacts[i], to = b.contacts[i];
      final shifting = a.position != b.position;
      if (from == to && !shifting) return from;
      final crossing = from.down > 0 && to.down > 0 &&
          (shifting || from.tip != to.tip);
      final arc = 4 * t * (1 - t);
      final change = (from.down - to.down).abs();
      // Lift early. The visible fingertip continues curling after it
      // leaves the string, while a landing settles at the end of the arc.
      final double down;
      if (crossing) {
        down = from.down * math.max(0.0, 1 - 3 * t) +
            to.down * math.max(0.0, 3 * t - 2);
      } else if (to.down == 0) {
        down = from.down * math.max(0.0, 1 - 2 * t);
      } else {
        down = mix(from.down, to.down);
      }
      final lift = arc * (crossing ? 1.0 : change);
      final tip = Offset.lerp(from.tip, to.tip, t)! +
          Offset(i < 2 ? -2.0 : 3.0, i == 3 ? 10.0 : 6.0) * lift;
      return (tip: tip, down: down);
    }
    return HandPose._(
      mix(a.position, b.position), mix(a.string, b.string),
      [for (var i = 0; i < 4; i++) mix(a.pressure[i], b.pressure[i])],
      [for (var i = 0; i < 4; i++) move(i)],
    );
  }

  double contactLight(int i) {
    final weight = math.min(pressure[i], contacts[i].down);
    final error = (contacts[i].tip.dy - HandPainter.stringY(string)).abs();
    // Suppress a second marker during crossfades and avoid showing a
    // contact between strings when a finger is travelling.
    if (weight <= .5 || error >= 3) return 0;
    return (2 * weight - 1) * (1 - error / 3);
  }

  Offset fingertip(int i, NeckView view) =>
      Offset(view.contactX(i), 0) + contacts[i].tip;
}

class _Reach extends Tween<HandPose> {
  _Reach(HandPose pose) : super(begin: pose, end: pose);

  @override
  HandPose lerp(double t) => HandPose.blend(begin!, end!, t);
}

/// Hand and camera take separate paths. A fast change of target interrupts
/// each tween at its displayed value, even during a previous shift.
class FrettingHand extends StatefulWidget {
  final HandPose target;
  final double glow;
  final Duration duration;
  const FrettingHand({
    super.key,
    required this.target,
    required this.glow,
    required this.duration,
  });

  @override
  State<FrettingHand> createState() => _FrettingHandState();
}

class _FrettingHandState extends State<FrettingHand> {
  ui.FragmentShader? _skin;

  @override
  void initState() {
    super.initState();
    _loadSkin();
  }

  Future<void> _loadSkin() async {
    try {
      final program = await ui.FragmentProgram.fromAsset('shaders/fretting_hand.frag');
      if (mounted) setState(() => _skin = program.fragmentShader());
    } catch (error) {
      // Retain the same pose and timing on devices without runtime effects.
      debugPrint('Using vector hand: $error');
    }
  }

  @override
  void dispose() {
    _skin?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final instant = MediaQuery.disableAnimationsOf(context);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(end: widget.target.position),
      duration: instant ? Duration.zero : const Duration(milliseconds: 365),
      curve: const Interval(.16, 1, curve: Curves.easeInOutCubic),
      builder: (context, camera, _) => TweenAnimationBuilder<HandPose>(
        tween: _Reach(widget.target),
        duration: instant ? Duration.zero : widget.duration,
        curve: Curves.easeInOut,
        builder: (context, pose, _) => CustomPaint(
          key: const ValueKey('finger-hand'),
          size: Size.infinite,
          painter: HandPainter(pose, widget.glow, camera, _skin),
        ),
      ),
    );
  }
}

/// Three-dimensional joint coordinates, in the neck's local frame.
/// Z points towards the viewer. The string plane is z = 0.
typedef Joint = ({double x, double y, double z});

/// Two-link inverse kinematics. Bend out towards the player, with a
/// slight lateral fan. Both segments have length [length].
Joint knuckle(Joint root, Joint tip, double length, double fan) {
  final dx = tip.x - root.x, dy = tip.y - root.y, dz = tip.z - root.z;
  final d2 = dx * dx + dy * dy + dz * dz;
  final dot = (fan * dx + dz) / math.max(.001, d2);
  final x = fan - dot * dx, y = -dot * dy, z = 1 - dot * dz;
  final scale = math.sqrt(math.max(0.0, length * length - d2 / 4) /
      math.max(.001, x * x + y * y + z * z));
  return (
    x: (root.x + tip.x) / 2 + x * scale,
    y: (root.y + tip.y) / 2 + y * scale,
    z: (root.z + tip.z) / 2 + z * scale,
  );
}

/// At the nut the camera stops. Higher up the neck it trails the wrist by
/// at most a little over one fret, keeping the outer fingertips on screen.
class NeckView {
  final double position;
  final double camera;
  NeckView(this.position, double follow)
      : camera = math.max(1.0, position - 1.14 -
            (position - follow).clamp(-1.14, 1.22).toDouble());

  // Orthographic view looking down onto the neck. Project
  // depth first, then foreshorten the complete scene once in paint().
  static const elevation = 32 * math.pi / 180;
  static final _parallax = math.tan(elevation);
  static Offset project(Offset xy, double z) => xy.translate(0, z * _parallax);

  // The target is where the underside of the pad meets the string.
  // Its rounded silhouette extends beyond that point in both directions.
  static Offset padCenter(Offset target, double radius, double clearance) =>
      project(target, clearance + .79 * radius);

  // Depth from the string plane to the knuckles. The projected wrist
  // stays near the same screen height as the camera moves above it.
  static const wristDepth = 51.0;

  // Orient the pad almost normal to the strings under load. A lifted
  // fingertip tucks a little further in, towards the palm.
  static double _lean(double down) => .16 * down - .115;
  static const _boneDepth = 1.91;
  static Offset distalJoint(Offset target, double radius, double down,
      double lateral) {
    final clearance = (1 - down) * 21;
    final lean = radius * _lean(down);
    return project(target.translate(lateral, lean), clearance + (.79 + _boneDepth) * radius);
  }

  // Physical and projected lengths share the same two endpoints.
  static double foreshortening(double radius, double down, double lateral) {
    final dy = _lean(down) * radius;
    final dz = _boneDepth * radius;
    final screenY = dy * math.cos(elevation) + dz * math.sin(elevation);
    return math.sqrt((lateral*lateral + screenY*screenY) /
        (lateral*lateral + dy*dy + dz*dz));
  }

  // Wire zero is the nut. Fret spacing decreases towards the body.
  double wire(double fret) => 510.0 - 80.0 *
      (1.0 - math.pow(2.0, -(fret - camera + 1) / 12)) /
      (1.0 - math.pow(2.0, -1 / 12));

  double contactX(int i) => wire(position + i) + 22;
  double get center => (contactX(0) + contactX(3)) / 2;
}

typedef _Digit = ({
  Offset target, Offset pad, double press, double radius, Offset pip, Offset dip,
  double projection,
});

class HandPainter extends CustomPainter {
  final HandPose pose;
  final double glow;
  final double follow;
  final ui.FragmentShader? shader;
  const HandPainter(this.pose, this.glow, this.follow, this.shader);

  static const _silver = Color(0xffbacbd9);
  static const _frame = Rect.fromLTWH(0, 0, 520, 360);
  static double stringY(double s) => 173 - (s - 1) * 21;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final scale = math.min(size.width / _frame.width, size.height / _frame.height);
    canvas.save();
    canvas.translate((size.width - _frame.width * scale) / 2,
        (size.height - _frame.height * scale) / 2);
    canvas.scale(scale);
    canvas.clipRRect(RRect.fromRectAndRadius(_frame, const Radius.circular(16)));
    canvas.drawRect(_frame, Paint()..shader = const RadialGradient(
      colors: [Color(0xff20313e), Color(0xff0b1118)],
      radius: .83,
    ).createShader(_frame));
    canvas.translate(260, 145);
    canvas.rotate(-.033);
    canvas.translate(-260, -145);

    final axis = stringY(3.5);
    canvas.translate(0, axis);
    canvas.scale(1, math.cos(NeckView.elevation));
    canvas.translate(0, -axis);
    final view = NeckView(pose.position, follow);
    // The wrist follows the position and camera only, never the active finger.
    final wrist = Offset(view.center + 5, 268);
    final base = NeckView.project(wrist, NeckView.wristDepth);
    final digits = [for (var i = 0; i < 4; i++) _digit(i, wrist, view)];
    var tint = const Color(0xffbe86ff);
    var amount = 0.0;
    for (var i = 0; i < 4; i++) {
      final p = pose.pressure[i];
      if (p <= 0) continue;
      amount += p;
      tint = Color.lerp(tint, fingerColors[i+1], p / amount)!;
    }
    _thumb(canvas, base);
    _neck(canvas, view);
    _strings(canvas, tint);
    // The string lies behind the arched finger. Only its contact marker
    // remains on top. Ground the pad with a soft shadow as it touches.
    for (var i = 0; i < digits.length; i++) {
      final down = pose.contacts[i].down;
      if (down > 0) {
        final f = digits[i];
        _halo(canvas, f.target, const Color(0xff030712), 1.9*f.radius, .52*down);
      }
    }
    _hand(canvas, base, digits, tint);
    for (var i = 0; i < 4; i++) {
      final digit = digits[i];
      if (digit.press > 0) {
        _halo(canvas, digit.target, fingerColors[i+1], 17, .18 * digit.press * glow);
        // Keep the glint on the actual string. Never mark a hovering,
        // crossing, or silently held finger as the next pluck.
        final alpha = pose.contactLight(i);
        if (alpha > 0) {
          final point = Offset(digit.target.dx, stringY(pose.string));
          canvas.drawCircle(point, 4.35, Paint()
            ..color = const Color(0xff081421).withValues(alpha: .58 * alpha));
          canvas.drawCircle(point, 2.8, Paint()
            ..color = Colors.white.withValues(alpha: .97 * alpha));
        }
      }
    }
    canvas.restore();
  }

  // Slightly oblique view across the knuckles. The string contacts stay
  // fixed in neck space as the palm recedes toward the wrist.
  static const _roots = [
    Offset(77, -6), Offset(25, -9), Offset(-28, -2), Offset(-76, 11),
  ];

  _Digit _digit(int i, Offset base, NeckView view) {
    final target = pose.fingertip(i, view);
    final root = base + _roots[i];
    final radius = const [24.5, 25.5, 24.0, 20.5][i];
    final down = pose.contacts[i].down;
    final clearance = (1 - down) * 21;
    final pad = NeckView.padCenter(target, radius, clearance);
    final joint = knuckle(
      (x: root.dx, y: root.dy, z: NeckView.wristDepth),
      (x: target.dx, y: target.dy, z: clearance),
      const [104.0, 113.0, 108.0, 98.0][i],
      const [.17, .18, .16, .14][i],
    );
    final bend = (joint.x - (root.dx + target.dx) * .5 + 5)
        .clamp(4.0, math.min(18.0, (root.dy - target.dy) * .14))
        .toDouble() * const [.74, .86, .75, .47][i];
    final lateral = .36 * bend + .065 * (root.dx - target.dx);
    final dip = NeckView.distalJoint(target, radius, down, lateral);

    // A curled finger seen from above foreshortens at the proximal
    // joint. Keep both hinges in order even on the nearest string.
    final projectedRoot = NeckView.project(root, NeckView.wristDepth);
    final span = projectedRoot.dy - dip.dy;
    final bow = math.min(.085 * span,
        NeckView.project(Offset.zero, joint.z - NeckView.wristDepth).dy);
    final pip = Offset(
      root.dx + .46 * (target.dx - root.dx) + bend,
      (projectedRoot.dy + .46 * (target.dy - root.dy) + bow)
          .clamp(dip.dy + .42 * span, projectedRoot.dy - .24 * span).toDouble(),
    );
    return (target: target, pad: pad, press: pose.pressure[i],
        radius: radius, pip: pip, dip: dip,
        projection: NeckView.foreshortening(radius, down, lateral));
  }

  void _hand(Canvas canvas, Offset base, List<_Digit> fingers, Color tint) {
    final skin = shader;
    if (skin == null) {
      _vectorHand(canvas, base, fingers, tint);
      return;
    }
    skin
      ..setFloat(0, base.dx)
      ..setFloat(1, base.dy)
      ..setFloat(2, tint.r)
      ..setFloat(3, tint.g)
      ..setFloat(4, tint.b);
    for (var i = 0; i < 4; i++) {
      final f = fingers[i];
      final k = 5 + 4*i;
      skin
        ..setFloat(k, f.pad.dx - base.dx)
        ..setFloat(k+1, f.pad.dy - base.dy)
        ..setFloat(k+2, f.press)
        ..setFloat(k+3, f.radius)
        ..setFloat(k+16, f.pip.dx - base.dx)
        ..setFloat(k+17, f.pip.dy - base.dy)
        ..setFloat(k+18, f.dip.dx - base.dx)
        ..setFloat(k+19, f.dip.dy - base.dy)
        ..setFloat(37 + 2*i, _roots[i].dx)
        ..setFloat(38 + 2*i, _roots[i].dy)
        ..setFloat(45 + i, f.projection);
    }
    skin.setFloat(49, math.cos(NeckView.elevation));
    canvas.drawRect(Rect.fromLTRB(base.dx - 195, 24, base.dx + 157, 380),
        Paint()..shader = skin);
  }

  void _thumb(Canvas canvas, Offset base) {
    // The thumb passes behind the neck. Only the pad and a sliver of
    // the thumb base beside the index finger remain visible.
    canvas.save();
    canvas.translate(base.dx, 0);
    final thumb = Path()
      ..moveTo(62, 82)
      ..cubicTo(62, 60, 43, 48, 57, 34)
      ..cubicTo(68, 23, 80, 29, 86, 38)
      ..cubicTo(96, 52, 118, 51, 125, 83)
      ..close();
    canvas.drawPath(thumb, Paint()..shader = ui.Gradient.radial(
      const Offset(59, 32), 52,
      const [Color(0xff657586), Color(0xff394755), Color(0xff1d2834)],
      const [0, .46, 1],
    ));
    final side = Path()
      ..moveTo(67, 176)
      ..lineTo(126, 176)
      ..cubicTo(136, 206, 117, 230, 91, 254)
      ..lineTo(66, 240)
      ..close();
    canvas.drawPath(side, Paint()..shader = ui.Gradient.linear(
      const Offset(93, 198), const Offset(128, 211),
      const [Color(0x001d2834), Color(0xc4313f4e), Color(0xc0576572)],
      const [0, .74, 1],
    ));
    canvas.restore();
  }

  void _neck(Canvas canvas, NeckView view) {
    final neck = Rect.fromLTRB(-25, 55, math.min(545.0, view.wire(0)+3), 186);
    // The top edge of the neck is visible from the higher viewpoint.
    final edge = Rect.fromLTRB(neck.left, neck.top - 11 * math.tan(NeckView.elevation),
        neck.right, neck.top);
    canvas.drawRect(edge, Paint()..shader = ui.Gradient.linear(
      edge.topCenter, edge.bottomCenter,
      const [Color(0xff26343e), Color(0xff475562), Color(0xff62707b)],
      const [0, .8, 1],
    ));
    canvas.drawRect(neck, Paint()..shader = ui.Gradient.linear(
      neck.topCenter, neck.bottomCenter,
      const [Color(0xff242e36), Color(0xff0a0f16), Color(0xff202731)],
      const [0, .45, 1],
    ));
    for (var n = view.camera.floor() - 1; n <= view.camera.ceil() + 8; n++) {
      final x = view.wire(n.toDouble());
      if (x >= -20 && x <= 535) {
        canvas.drawRect(Rect.fromLTRB(x-1.6,55,x+1.6,186), Paint()
          ..color = const Color(0xff85929d));
        canvas.drawLine(Offset(x-1,55),Offset(x-1,186),Paint()
          ..color = const Color(0xffc7d1d9)..strokeWidth = 1.2);
        if (n == 0) {
          canvas.drawRect(Rect.fromLTRB(x-3,55,x+4,186), Paint()
            ..color = const Color(0xffe6dbc4));
        }
      }
      if (n < 1) continue;
      final mid = (x + view.wire(n - 1.0)) / 2;
      if (mid < 13 || mid > 507) continue;
      _label(canvas, '$n', Offset(mid, 24), 16, _silver);
      if (const [3,5,7,9].contains(n % 12)) {
        canvas.drawCircle(Offset(mid,120.5), 6, Paint()..color = const Color(0x779caab4));
      } else if (n % 12 == 0) {
        for (final y in [99.5,141.5]) {
          canvas.drawCircle(Offset(mid,y), 5, Paint()..color = const Color(0x779caab4));
        }
      }
    }
  }

  void _strings(Canvas canvas, Color tint) {
    for (var s = 1; s <= 6; s++) {
      final y = stringY(s.toDouble());
      canvas.drawLine(Offset(-20, y), Offset(540, y), Paint()
        ..strokeWidth = .65 + s * .26
        ..color = const Color(0xff98a6ac));
    }
    final y = stringY(pose.string);
    for (final width in [13.0, 7.0, 2.8]) {
      canvas.drawLine(Offset(-20, y), Offset(540, y), Paint()
        ..color = tint.withValues(alpha: (width < 3 ? .95 : .13) *
            (.5 + glow * .5))
        ..strokeWidth = width);
    }
  }

  void _vectorHand(Canvas c, Offset base, List<_Digit> fingers, Color tint) {
    const mid = Color(0xff495866);
    c.save();
    c.translate(base.dx, base.dy);
    final back = Path()
      ..moveTo(-145, 162)
      ..cubicTo(-112, 90, -98, 71, -99, 21)
      ..cubicTo(-103, -24, -77, -22, -53, -28)
      ..cubicTo(-16, -37, 45, -41, 79, -33)
      ..cubicTo(105, -28, 106, 4, 93, 24)
      ..cubicTo(66, 65, 27, 63, 1, 162)
      ..close();
    c.drawPath(back, Paint()..shader = ui.Gradient.linear(
      const Offset(-96, 9), const Offset(98, 63),
      const [Color(0xff44515f), Color(0xff566779), mid, Color(0xff263646)],
      const [0, .31, .55, 1],
    ));
    // Lengthwise shading keeps the wrist continuous in the vector path.
    c.clipPath(back);
    for (final root in _roots) {
      final end = Offset(root.dx * .48 - 22, root.dy + 106);
      c.drawLine(root, end, Paint()
        ..strokeWidth = 9
        ..shader = ui.Gradient.linear(root, end,
            const [Color(0x177f98ae), Color(0x007f98ae)]));
    }
    c.restore();
    for (var i = 0; i < 4; i++) {
      final f = fingers[i];
      final root = base + _roots[i];
      final r = f.radius;
      final pad = f.pad;
      final edge = Offset(r, 0);
      final upper = edge * .93;
      final cap = edge * .79;
      final p = Path()
        ..moveTo(root.dx - r, root.dy)
        ..lineTo(f.pip.dx - r, f.pip.dy + 6)
        ..quadraticBezierTo(f.pip.dx - r, f.pip.dy, (f.dip - upper).dx, f.dip.dy)
        ..lineTo(pad.dx - cap.dx, pad.dy)
        ..cubicTo(pad.dx - cap.dx, pad.dy - 1.242*r,
            pad.dx + cap.dx, pad.dy - 1.242*r, pad.dx + cap.dx, pad.dy)
        ..lineTo((f.dip + upper).dx, f.dip.dy)
        ..quadraticBezierTo(f.pip.dx + r, f.pip.dy, f.pip.dx + r, f.pip.dy + 6)
        ..lineTo(root.dx + r, root.dy)
        ..quadraticBezierTo(root.dx, root.dy + 1.7*r, root.dx - r, root.dy);
      c.drawPath(p, Paint()..shader = ui.Gradient.linear(pad, root,
        [Color.lerp(_silver, tint, f.press)!,
          Color.lerp(mid, tint, f.press * .8)!, mid], const [0, .35, 1]));
      c.save();
      c.clipPath(p);
      c.drawPath(p, Paint()..shader = ui.Gradient.linear(
        f.pad - Offset(0, .6*r), f.dip + Offset(0, 1.1*r),
        const [Color(0x9906111e), Color(0x7006111e),
          Color(0x2ce3edf9), Color(0x00ffffff)],
        const [0, .35, .63, 1],
      ));
      _vectorNail(c, f);
      c.restore();
    }
  }

  // Local Y runs from the pad towards the last joint, as in the shader.
  void _vectorNail(Canvas c, _Digit finger) {
    final delta = finger.dip - finger.pad;
    final vertical = math.cos(NeckView.elevation);
    final axis = Offset(delta.dx, delta.dy * vertical);
    final span = axis.distance;
    final r = finger.radius;
    c.save();
    c.translate(finger.pad.dx, finger.pad.dy);
    c.scale(1, 1 / vertical);
    c.rotate(-math.atan2(axis.dx, axis.dy));
    final crease = Paint()
      ..style = PaintingStyle.stroke
      ..color = const Color(0x410a1320)
      ..strokeWidth = 1.15;
    for (final y in [span - .07*r, span - .21*r]) {
      c.drawPath(Path()..moveTo(-.62*r, y-2)
          ..quadraticBezierTo(0, y+1.6, .62*r, y-2), crease);
    }
    final k = finger.projection;
    c.translate(0, .57 * span - .76 * r * math.sqrt(1 - k*k));
    final nail = RRect.fromRectAndRadius(
      Rect.fromCenter(center: Offset.zero, width: .98*r, height: 1.11*r*k),
      Radius.circular(.24*r),
    );
    c.drawRRect(nail, Paint()..shader = ui.Gradient.linear(
      Offset(-.5*r, 0), Offset(.5*r, 0),
      const [Color(0x205e7083), Color(0x42e2ebf5), Color(0x30748594)],
      const [0, .35, 1],
    ));
    c.restore();
  }

  void _halo(Canvas canvas, Offset p, Color color, double r, double alpha) {
    canvas.drawCircle(p, r, Paint()..shader = ui.Gradient.radial(
      p, r, [color.withValues(alpha: alpha), color.withValues(alpha: 0)],
    ));
  }

  void _label(Canvas canvas, String text, Offset center, double size, Color color) {
    final label = TextPainter(
      text: TextSpan(text: text, style: TextStyle(
        fontFamily: 'IBM Plex Sans Arabic', color: color, fontSize: size, fontWeight: FontWeight.w800, height: 1,
      )),
      textDirection: TextDirection.ltr,
    )..layout();
    label.paint(canvas, center - Offset(label.width, label.height) / 2);
    label.dispose();
  }

  @override
  bool shouldRepaint(HandPainter old) => pose != old.pose || glow != old.glow ||
      follow != old.follow || shader != old.shader;
}
