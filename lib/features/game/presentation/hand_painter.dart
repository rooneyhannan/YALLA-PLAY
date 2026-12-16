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

class HandPose {
  final double position;
  final double string;
  final List<double> pressure;
  const HandPose(this.position, this.string, this.pressure);

  factory HandPose.at(HandStop stop) => HandPose(
    stop.position.toDouble(),
    stop.string.toDouble(),
    [for (var k = 1; k <= 4; k++) k == stop.finger ? 1.0 : 0.0],
  );
}

class _Reach extends Tween<HandPose> {
  _Reach(HandPose pose) : super(begin: pose, end: pose);

  @override
  HandPose lerp(double t) {
    final a = begin!, b = end!;
    double mix(double x, double y) => x + (y - x) * t;
    return HandPose(
      mix(a.position, b.position),
      mix(a.string, b.string),
      [for (var i = 0; i < 4; i++) mix(a.pressure[i], b.pressure[i])],
    );
  }
}

class FrettingHand extends StatelessWidget {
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
  Widget build(BuildContext context) => TweenAnimationBuilder<HandPose>(
    tween: _Reach(target),
    duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : duration,
    curve: Curves.easeInOut,
    builder: (context, pose, _) => CustomPaint(
      key: const ValueKey('finger-hand'),
      size: Size.infinite,
      painter: HandPainter(pose, glow),
    ),
  );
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

class HandPainter extends CustomPainter {
  final HandPose pose;
  final double glow;
  const HandPainter(this.pose, this.glow);

  static const _silver = Color(0xffa4b9c9);
  static const _night = Color(0xff14212c);

  static double stringY(double s) => 158 - (s - 1) * 21;
  static double wireX(double relative) =>
      452 - 100 * (1 - math.pow(2, -relative / 12)) / (1 - math.pow(2, -1 / 12));

  static Offset project(Joint p) =>
      Offset(p.x - p.z * .065, p.y + p.z * .15);

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final scale = math.min(size.width / 480, size.height / 306);
    canvas.save();
    canvas.translate((size.width - 480 * scale) / 2, (size.height - 306 * scale) / 2);
    canvas.scale(scale);
    const frame = Rect.fromLTWH(0, 0, 480, 306);
    canvas.clipRRect(RRect.fromRectAndRadius(frame, const Radius.circular(16)));
    canvas.drawRect(frame, Paint()..shader = const RadialGradient(
      colors: [Color(0xff243742), Color(0xff0d1318)],
      radius: .85,
    ).createShader(frame));

    // The camera follows the shift after the first two frets.
    final camera = math.max(1.0, pose.position - .65);
    final shift = pose.position - camera;
    final cx = 262 - shift * 85;
    final palm = Path()
      ..moveTo(cx - 165, 310)
      ..quadraticBezierTo(cx - 88, 272, cx - 119, 207)
      ..cubicTo(cx - 144, 158, cx + 19, 129, cx + 70, 65)
      ..cubicTo(cx + 87, -13, cx + 137, 11, cx + 116, 71)
      ..cubicTo(cx + 85, 130, cx + 145, 227, cx + 62, 262)
      ..quadraticBezierTo(cx + 5, 283, cx - 12, 318)
      ..close();
    canvas.drawPath(palm, Paint()..shader = ui.Gradient.linear(
      Offset(cx - 60, 25), Offset(cx + 18, 310),
      const [Color(0xaa99aab4), Color(0x99566b7e), Color(0x33233242)],
      const [0, .5, 1],
    ));
    const neck = Rect.fromLTRB(0, 40, 480, 171);
    canvas.drawRect(neck, Paint()..shader = ui.Gradient.linear(
      neck.topCenter, neck.bottomCenter,
      const [Color(0xf02c353e), Color(0xe4151c24), Color(0xec313c43)],
      const [0, .5, 1],
    ));
    for (var n = camera.floor() - 1; n <= camera.ceil() + 5; n++) {
      final x = wireX(n - camera + 1);
      if (x < -5 || x > 485) continue;
      canvas.drawLine(Offset(x, 40), Offset(x, 171), Paint()
        ..strokeWidth = n == 0 ? 8 : 3
        ..color = n == 0 ? const Color(0xffe6dbc4) : const Color(0xff89959e));
      if (n > 0) {
        final mid = (x + wireX(n - camera)) / 2;
        if (mid > 10 && mid < 470) _label(canvas, '$n', Offset(mid, 24), 15, _silver);
      }
    }
    for (var s = 1; s <= 6; s++) {
      final y = stringY(s.toDouble());
      canvas.drawLine(Offset(0, y), Offset(480, y), Paint()
        ..strokeWidth = .7 + s * .32
        ..color = const Color(0xffbbc3c9));
    }
    // Draw the contacting fingertip last for clear overlaps.
    final lineY = stringY(pose.string);
    final light = Color.lerp(const Color(0xffbe86ff), const Color(0xff65e3ff),
        pose.pressure.reduce((a, b) => math.max(a, b)))!;
    for (final width in [13.0, 7.0, 2.8]) {
      canvas.drawLine(Offset(0, lineY), Offset(480, lineY), Paint()
        ..color = light.withValues(alpha: (width < 3 ? .95 : .13) * (.5 + glow * .5))
        ..strokeWidth = width);
    }
    final order = [0, 1, 2, 3]..sort((a, b) => pose.pressure[a].compareTo(pose.pressure[b]));
    for (final i in order) {
      final press = pose.pressure[i];
      final x = wireX(shift + i + 1) + 22;
      final rest = 95 + (pose.string - 3.5) * -10 + const [-13, -4, 6, 25][i];
      final root = (x: cx + 88 - i * 59, y: 233.0 + const [0, 9, 7, -5][i], z: 8.0);
      final tip = (x: x + (1 - press) * (i - 1.5) * 7,
          y: rest + (stringY(pose.string) - rest) * press, z: (1 - press) * 34);
      final bend = knuckle(root, tip, i == 3 ? 97 : 103, (1.5 - i) * .17);
      _finger(canvas, project(root), project(bend), project(tip), i, press);
    }
    canvas.restore();
  }

  void _finger(Canvas canvas, Offset base, Offset joint, Offset tip, int index, double press) {
    final r = index == 3 ? 19.0 : 23.0;
    final tint = Color.lerp(_silver, fingerColors[index + 1], press)!;
    final body = Path()
      ..moveTo(base.dx - r, base.dy)
      ..quadraticBezierTo(joint.dx - r * 1.25, joint.dy, tip.dx - r * .79, tip.dy)
      ..cubicTo(tip.dx - r * .8, tip.dy - r * 1.12,
          tip.dx + r * .8, tip.dy - r * 1.12, tip.dx + r * .79, tip.dy)
      ..quadraticBezierTo(joint.dx + r * 1.25, joint.dy, base.dx + r, base.dy)
      ..quadraticBezierTo(base.dx, base.dy + r * 1.85, base.dx - r, base.dy)
      ..close();
    final side = Offset(base.dy - tip.dy, tip.dx - base.dx);
    final normal = side * (r / math.max(1.0, side.distance));
    final mid = (base + tip + joint * 2) / 4;
    canvas.drawPath(body, Paint()..shader = ui.Gradient.linear(
      mid - normal, mid + normal,
      [_night, Color.lerp(_night, tint, .58)!, tint, Color.lerp(_night, tint, .52)!, _night]
        .map((c) => c.withValues(alpha: .64 + press * .21)).toList(),
      const [0, .18, .38, .82, 1],
    ));
    canvas.drawPath(body, Paint()..shader = ui.Gradient.linear(
      tip, base, [tint.withValues(alpha: .22), _night.withValues(alpha: .52)],
    ));
    canvas.drawPath(body, Paint()
      ..style = PaintingStyle.stroke
      ..color = tint.withValues(alpha: .44)
      ..strokeWidth = 1.4);
    if (press > 0) _halo(canvas, tip, tint, 42, press * glow);
    canvas.drawCircle(tip, 16, Paint()..color = _night);
    canvas.drawCircle(tip, 13.5, Paint()..color = tint);
    _label(canvas, '${index + 1}', tip, 19, _night);
  }

  void _halo(Canvas canvas, Offset p, Color color, double r, double alpha) {
    canvas.drawCircle(p, r, Paint()..shader = ui.Gradient.radial(
      p, r, [color.withValues(alpha: alpha), color.withValues(alpha: 0)],
    ));
  }

  void _label(Canvas canvas, String text, Offset center, double size, Color color) {
    final label = TextPainter(
      text: TextSpan(text: text, style: TextStyle(
        color: color, fontSize: size, fontWeight: FontWeight.w800, height: 1,
      )),
      textDirection: TextDirection.ltr,
    )..layout();
    label.paint(canvas, center - Offset(label.width, label.height) / 2);
    label.dispose();
  }

  @override
  bool shouldRepaint(HandPainter old) => pose != old.pose || glow != old.glow;
}
